import assert from "node:assert/strict";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import contribute from "../index.server.ts";

function inspect(launch) {
  let provider;
  contribute({ registerProvider: (registration) => (provider = registration) });
  return provider.installation.inspect({ launch, signal: AbortSignal.timeout(6000) });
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
