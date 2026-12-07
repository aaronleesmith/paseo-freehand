import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import contribute from "../index.server.ts";

const fixture = fileURLToPath(new URL("./acp-fixture.mjs", import.meta.url));

function registerProvider() {
  let provider;
  contribute({ registerProvider: (registration) => (provider = registration), addHook() {} });
  return provider;
}

test(
  "catalog discovery never creates Freehand sessions, but opening a chat does",
  { timeout: 5000 },
  async () => {
    const cwd = await mkdtemp(path.join(tmpdir(), "paseo-freehand-test-"));
    const sessions = path.join(cwd, "sessions.txt");
    await writeFile(sessions, "");
    const provider = registerProvider();
    try {
      const connection = await provider.connect({
        versions: [1],
        capabilities: ["prompt.message", "session.persistence"],
        launch: {
          command: process.execPath,
          args: [fixture],
          env: { FREEHAND_TEST_SESSIONS: sessions, PASEO_FREEHAND_MODELS: "team/model-a, model-b, team/model-a" },
        },
      });
      try {
        const events = [];
        const ready = Promise.withResolvers();
        connection.onEvent((event) => {
          events.push(event);
          if (event.type === "session.ready") ready.resolve(event);
          if (event.type === "request.failed") ready.resolve(event);
        });
        await connection.send({ type: "catalog", requestId: "global" });
        await connection.send({ type: "catalog", requestId: "workspace", cwd });
        const catalog = {
          defaultModel: "default",
          models: [
            { id: "default", label: "Default", isDefault: true },
            { id: "team/model-a", label: "team/model-a" },
            { id: "model-b", label: "model-b" },
          ],
          modes: [],
        };
        assert.deepEqual(events, [
          { type: "catalog", requestId: "global", catalog },
          { type: "catalog", requestId: "workspace", catalog },
        ]);
        assert.equal(await readFile(sessions, "utf8"), "");

        await connection.send({
          type: "session.open",
          requestId: "open",
          sessionId: "paseo-session",
          config: { cwd, env: {}, mcpServers: {}, settings: {}, persist: true, model: "default" },
          history: "skip",
        });
        assert.deepEqual(await ready.promise, {
          type: "session.ready",
          requestId: "open",
          sessionId: "paseo-session",
        });
        assert.equal(await readFile(sessions, "utf8"), "native-session\n");
      } finally {
        await connection.close();
      }
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  },
);
