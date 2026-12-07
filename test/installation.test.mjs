import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import contribute from "../index.server.ts";

function installation() {
  let provider;
  contribute({ registerProvider: (registration) => (provider = registration), addHook() {} });
  return provider.installation;
}

function inspect(launch) {
  return installation().inspect({ launch, signal: AbortSignal.timeout(6000) });
}

test("inspection does not run an unresolved executable", async () => {
  assert.deepEqual(await inspect(), { status: "not_installed" });
  assert.deepEqual(
    await inspect({ resolved: false, command: process.execPath, args: ["acp"], env: {} }),
    { status: "not_installed" },
  );
});

test("inspection uses the resolved command, flags, and environment, not the ACP subcommand", async () => {
  const probe = `
    if (process.argv.slice(1).join(' ') !== '--model demo --version') process.exit(1);
    console.log('freehand ' + process.env.TEST_VERSION);
  `;
  assert.deepEqual(
    await inspect({
      resolved: true,
      command: process.execPath,
      args: ["-e", probe, "--", "--model", "demo", "acp"],
      env: { TEST_VERSION: "1.2.3rc1" },
    }),
    { status: "installed", version: "1.2.3rc1" },
  );
});

test("inspection reports a resolved ACP wrapper without running it", { skip: process.platform === "win32" }, async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "freehand-inspect-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const command = path.join(root, "freehand-wrapper");
  await writeFile(command, '#!/bin/sh\nprintf started > "$MARKER"\n[ "$1" = wrapper-arg ]\n', { mode: 0o700 });

  assert.deepEqual(
    await inspect({
      resolved: true,
      command,
      args: ["wrapper-arg"],
      env: { MARKER: path.join(root, "started") },
    }),
    { status: "installed" },
  );
  assert.deepEqual(await readdir(root), ["freehand-wrapper"]);
});

test("inspection reports a failed probe without exposing command output", async () => {
  await assert.rejects(
    inspect({
      resolved: true,
      command: process.execPath,
      args: ["-e", "console.error('private value'); process.exit(1)", "--", "acp"],
      env: {},
    }),
    { message: "Could not read the Freehand CLI version. Run freehand --version on the daemon host." },
  );
});

test("update checks compare numeric versions against the public Freehand package", async (t) => {
  let response = Response.json({ info: { version: "0.10.0" }, urls: [{ yanked: false }] });
  const fetch = t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(String(url), "https://pypi.org/pypi/freehand-ai/json");
    return response.clone();
  });
  const check = (installedVersion) => installation().checkForUpdates({
    launch: { resolved: true, command: "freehand", args: ["acp"], env: {} },
    installedVersion,
    signal: AbortSignal.timeout(6000),
  });

  assert.equal((await check(undefined)).status, "unknown");
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(await check("0.9.0"), { status: "available", versions: ["0.10.0"] });
  assert.deepEqual(await check("0.10.0"), { status: "current" });
  assert.deepEqual(await check("0.11.0"), { status: "current" });
  response = Response.json({ info: { version: "invalid" } });
  assert.equal((await check("0.9.0")).status, "unknown");
  response = Response.json({ info: { version: "0.10.0" }, urls: [{ yanked: true }] });
  assert.equal((await check("0.9.0")).status, "unknown");
  response = new Response(null, { status: 503 });
  assert.equal((await check("0.9.0")).status, "unknown");
});

test("update runs the configured Freehand updater, streams output, and verifies the new version", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "freehand-update-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const versionFile = path.join(root, "version");
  await writeFile(versionFile, "0.1.0");
  const fixture = `
    const fs = require('node:fs');
    const args = process.argv.slice(1).join(' ');
    if (args === '--model demo --version') {
      console.log('freehand ' + fs.readFileSync(process.env.VERSION_FILE, 'utf8'));
    } else if (args === '--model demo update') {
      console.log('running updater');
      console.error('updater detail');
      if (process.env.OUTCOME === 'fail') process.exitCode = 4;
      if (process.env.OUTCOME === 'upgrade') fs.writeFileSync(process.env.VERSION_FILE, '0.2.0');
    } else {
      process.exitCode = 5;
    }
  `;
  const events = [];
  const update = (outcome, subcommand = "acp") => installation().update({
    launch: {
      resolved: true,
      command: process.execPath,
      args: ["-e", fixture, "--", "--model", "demo", subcommand],
      env: { VERSION_FILE: versionFile, OUTCOME: outcome },
    },
    signal: AbortSignal.timeout(6000),
    report: (event) => events.push(event),
  });

  assert.equal((await update("upgrade", "wrapper-arg")).status, "failed");
  assert.deepEqual(events, []);
  assert.equal((await update("fail")).status, "failed");
  assert.equal((await update("unchanged")).status, "failed");
  events.length = 0;
  const result = await update("upgrade");
  assert.equal(result.status, "succeeded");
  assert.match(result.message, /0\.2\.0/);
  assert.equal(events.filter(({ type }) => type === "stdout").map(({ text }) => text).join(""), "running updater\n");
  assert.equal(events.filter(({ type }) => type === "stderr").map(({ text }) => text).join(""), "updater detail\n");
  assert.equal(await readFile(versionFile, "utf8"), "0.2.0");
});
