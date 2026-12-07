import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { text } from "node:stream/consumers";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import contribute from "../index.server.ts";
import { mcpResult } from "./mcp-fixture.mjs";

const stdioFixture = fileURLToPath(new URL("./mcp-fixture.mjs", import.meta.url));
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const image = { type: "image", mimeType: "image/png", data: png };
const imageUrl = `data:image/png;base64,${png}`;
const capabilities = ["prompt.message", "prompt.image", "session.persistence"];

async function setup(t, settings = {}) {
  const root = await mkdtemp(path.join(tmpdir(), "paseo-freehand-live-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const home = path.join(root, "home");
  const cwd = path.join(root, "workspace");
  await mkdir(home);
  await mkdir(cwd);
  await writeFile(path.join(home, "config.json"), JSON.stringify({
    session_titles: "off",
    model_catalog_url: null,
    ...settings,
  }));
  const command = process.env.FREEHAND_BIN || execFileSync("which", ["freehand"], { encoding: "utf8" }).trim();
  assert.ok(path.isAbsolute(command), "FREEHAND_BIN must be an absolute path");
  let provider;
  let beforeOpen;
  contribute({
    registerProvider: (registration) => (provider = registration),
    addHook(name, handler) {
      assert.equal(name, "agent.open.before");
      beforeOpen = handler;
      return () => {};
    },
  });

  async function run(args, exercise) {
    const connection = await provider.connect({
      versions: [1],
      capabilities,
      launch: {
        command,
        args: [...args, "acp"],
        env: { HOME: home, FREEHAND_HOME: home, PATH: process.env.PATH, OFFLINE_MODEL_KEY: "fake" },
      },
    });
    const events = [];
    connection.onEvent((event) => events.push(event));
    try {
      return await exercise(connection, events);
    } finally {
      await connection.close();
    }
  }
  async function draftEnv(effort, reason = "create") {
    const request = { provider: "freehand", reason, env: {}, metadata: { "freehand.thinkingEffort": effort } };
    return ((await beforeOpen?.({ request })) ?? request).env;
  }
  return { cwd, run, command, draftEnv };
}

async function waitFor(events, predicate) {
  const deadline = Date.now() + 6000;
  while (Date.now() < deadline) {
    const event = events.find(predicate);
    if (event) return event;
    await sleep(10);
  }
  assert.fail(`Timed out waiting for a provider event. Received: ${JSON.stringify(events)}`);
}

function open(cwd, sessionId, mcpServers, persistence, model, env = {}) {
  return {
    type: "session.open",
    requestId: `${sessionId}-open`,
    sessionId,
    config: { cwd, env, mcpServers, settings: {}, persist: true, model },
    history: persistence ? "replay" : "skip",
    ...(persistence ? { persistence } : {}),
  };
}

async function sendAndWaitForOpen(connection, events, input) {
  await connection.send(input);
  return waitFor(events, (event) => event.requestId === input.requestId &&
    (event.type === "session.ready" || event.type === "request.failed"));
}

async function prompt(connection, events, sessionId, content) {
  await connection.send({
    type: "session.prompt",
    sessionId,
    prompt: { clientMessageId: `${sessionId}-message`, delivery: "auto", input: { type: "message", content } },
  });
  const turn = await waitFor(events, (event) => event.sessionId === sessionId && (
    (event.type === "session.turn" && event.state !== "started") ||
    (event.type === "session.prompt_result" && event.result.type === "failed")));
  assert.equal(turn.state, "completed", JSON.stringify(turn));
}

function json(res, status, value) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(value));
}

async function listenOnLoopback(t, handler) {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  t.after(() => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  await once(server, "listening");
  return `http://127.0.0.1:${server.address().port}`;
}

// This test uses a real Freehand binary, real MCP transports, and a loopback-only model stub.
test("Freehand receives images and injected MCP servers, and can load the chat with fresh bindings", { timeout: 25000 }, async (t) => {
  const { cwd, run, command } = await setup(t);
  const modelRequests = [];
  const httpCalls = [];
  const shellQuote = (value) => `'${value.replaceAll("'", "'\\''")}'`;
  const bash = ["stdio", "http"].map((name) => `${shellQuote(command)} mcp call ${name} echo '{}'`).join(" && ");
  const url = await listenOnLoopback(t, async (req, res) => {
    try {
      if (req.method !== "POST") return json(res, 405, {});
      const message = JSON.parse(await text(req));
      if (req.url === "/v1/chat/completions") {
        modelRequests.push(message);
        const n = modelRequests.length;
        const useTool = n % 2 === 1;
        const reply = useTool ? {
          tool_calls: [{
            id: `call_${n}`,
            type: "function",
            function: { name: "bash", arguments: JSON.stringify({ command: bash, description: "Call test MCP servers" }) },
          }],
        } : { content: `Saw the MCP results (${n}).` };
        return json(res, 200, {
          choices: [{ message: { role: "assistant", ...reply }, finish_reason: useTool ? "tool_calls" : "stop" }],
          usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 },
        });
      }
      if (req.url === "/mcp") {
        const label = req.headers["x-test-binding"];
        if (!label) return json(res, 401, {});
        if (message.id === undefined) return res.writeHead(202).end();
        if (message.method === "tools/call") httpCalls.push(label);
        return json(res, 200, { jsonrpc: "2.0", id: message.id, result: mcpResult(message.method, label) });
      }
      json(res, 404, {});
    } catch (error) {
      json(res, 500, { error: String(error) });
    }
  });
  const args = ["--provider", "openai-chat", "--api-base", `${url}/v1`, "--api-key-env", "OFFLINE_MODEL_KEY", "--model", "offline-test"];
  const servers = (key) => ({
    stdio: { type: "stdio", command: process.execPath, args: [stdioFixture, "stdio"], env: { TEST_MCP_LABEL: `stdio-${key}` } },
    http: { type: "http", url: `${url}/mcp`, headers: { "X-Test-Binding": `http-${key}` } },
  });

  const persistence = await run(args, async (connection, events) => {
    assert.ok(connection.capabilities.includes("prompt.image"));
    const ready = await sendAndWaitForOpen(connection, events, open(cwd, "first", servers("first")));
    assert.equal(ready.type, "session.ready", JSON.stringify(ready));
    await prompt(connection, events, "first", [{ type: "text", text: "Check this image and MCP." }, image]);
    const { persistence } = events.find((event) => event.type === "session.opened");
    assert.ok(persistence?.data.sessionId);
    return persistence;
  });

  await run(args, async (connection, events) => {
    const ready = await sendAndWaitForOpen(connection, events, open(cwd, "loaded", servers("new"), persistence));
    assert.equal(ready.type, "session.ready", JSON.stringify(ready));
    assert.ok(events.some((event) => event.type === "timeline.item" &&
      event.item.type === "user_message" && event.item.text === "Check this image and MCP."));
    await prompt(connection, events, "loaded", [{ type: "text", text: "Check MCP again." }]);
  });

  assert.equal(modelRequests.length, 4);
  for (const n of [0, 2]) {
    assert.ok(modelRequests[n].messages.some((message) => Array.isArray(message.content) &&
      message.content.some((part) => part.type === "image_url" && part.image_url.url === imageUrl)),
    `Image was missing in model request ${n + 1}`);
  }
  for (const [n, label] of [[1, "first"], [3, "new"]]) {
    const reply = modelRequests[n].messages.find(
      (message) => message.role === "tool" && message.tool_call_id === `call_${n}`,
    );
    assert.ok(reply, `MCP tool result was missing in model request ${n + 1}`);
    assert.match(reply.content, new RegExp(`stdio-${label}`));
    assert.match(reply.content, new RegExp(`http-${label}`));
  }
  assert.deepEqual(httpCalls, ["http-first", "http-new"]);
});

test("Freehand rejects legacy SSE and collisions with global MCP names", { timeout: 10000 }, async (t) => {
  const { cwd, run } = await setup(t, { mcp_servers: { global: { command: "unused" } } });
  await run([], async (connection, events) => {
    const invalid = [
      { legacy: { type: "sse", url: "http://127.0.0.1:1/legacy" } },
      { global: { type: "stdio", command: "unused" } },
    ];
    for (const [i, servers] of invalid.entries()) {
      const failure = await sendAndWaitForOpen(connection, events, open(cwd, `invalid-${i}`, servers));
      assert.equal(failure.type, "request.failed");
      assert.match(failure.error.message, /Invalid session or MCP configuration/);
    }
  });
});


test("Paseo launches Freehand with selected models and thinking levels, and restores saved settings", { timeout: 20000 }, async (t) => {
  const models = ["gpt-6-test-a", "team/model-b"];
  const requests = new Map();
  let modelLookups = 0;
  const url = await listenOnLoopback(t, async (req, res) => {
    if (req.method === "GET" && req.url === "/v1/models") {
      modelLookups++;
      return json(res, 200, { models: [
        { slug: models[0], display_name: "Team Model A" },
        { slug: models[1] },
      ] });
    }
    if (req.method !== "POST" || req.url !== "/v1/chat/completions") return json(res, 404, {});
    const body = JSON.parse(await text(req));
    const message = body.messages.findLast((entry) => entry.role === "user");
    requests.set(message.content.trim().split("\n").at(-1), [body.model, body.reasoning_effort]);
    return json(res, 200, {
      choices: [{ message: { role: "assistant", content: "OK" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 },
    });
  });
  const { cwd, run, draftEnv } = await setup(t, {
    provider: "openai-chat",
    api_base: `${url}/v1`,
    api_key_env: "OFFLINE_MODEL_KEY",
    model: "configured-default",
  });
  const handles = await run(["--model", "gpt-6-launch-default", "--effort", "high"], async (connection, events) => {
    await connection.send({ type: "catalog", requestId: "models" });
    const catalog = await waitFor(events, (event) => event.type === "catalog");
    assert.deepEqual(catalog.catalog.models.map(({ id, label }) => [id, label]), [
      ["default", "Default"], [models[0], "Team Model A"], [models[1], models[1]],
    ]);
    await Promise.all(["default", ...models, "default"].map(async (model, i) => {
      const id = `chat-${i}`;
      const env = await draftEnv(["low", "medium", "default", "default"][i]);
      const ready = await sendAndWaitForOpen(connection, events, open(cwd, id, {}, undefined, model, env));
      assert.equal(ready.type, "session.ready", JSON.stringify(ready));
      await prompt(connection, events, id, [{ type: "text", text: id }]);
    }));
    await connection.send({ type: "session.close", requestId: "close-named-chat", sessionId: "chat-1" });
    await waitFor(events, (event) => event.type === "request.completed" && event.requestId === "close-named-chat");
    return models.map((_, i) => events.find((event) =>
      event.type === "session.opened" && event.sessionId === `chat-${i + 1}`).persistence);
  });
  await run(["--model", "different-launch-default", "--effort", "high"], async (connection, events) => {
    await Promise.all(handles.map(async (persistence, i) => {
      const id = `reopened-${i}`;
      const env = await draftEnv("low", "resume");
      const ready = await sendAndWaitForOpen(connection, events, open(cwd, id, {}, persistence, models[1 - i], env));
      assert.equal(ready.type, "session.ready", JSON.stringify(ready));
      await prompt(connection, events, id, [{ type: "text", text: id }]);
    }));
  });
  await run(["--api-base", `${url}/v1`], async (connection, events) => {
    await connection.send({ type: "catalog", requestId: "override" });
    const catalog = await waitFor(events, (event) => event.type === "catalog");
    assert.deepEqual(catalog.catalog.models.map(({ id }) => id), ["default"]);
  });
  assert.equal(modelLookups, 1);
  assert.deepEqual(requests, new Map([
    ["chat-0", ["gpt-6-launch-default", "low"]],
    ["chat-1", [models[0], "medium"]], ["reopened-0", [models[0], "medium"]],
    ["chat-2", [models[1], undefined]], ["reopened-1", [models[1], undefined]],
    ["chat-3", ["gpt-6-launch-default", "high"]],
  ]));
});
