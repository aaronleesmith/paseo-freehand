import assert from "node:assert/strict";
import { test } from "node:test";
import contribute from "../index.server.ts";

function inspect() {
  let provider;
  contribute({ registerProvider: (registration) => (provider = registration) });
  return provider.installation.inspect;
}

const signal = AbortSignal.timeout(3000);

test("inspection does not run an unresolved executable", async () => {
  assert.deepEqual(await inspect()({ signal }), { status: "not_installed" });
  assert.deepEqual(
    await inspect()({
      signal,
      launch: { resolved: false, command: process.execPath, args: ["acp"], env: {} },
    }),
    { status: "not_installed" },
  );
});

test("inspection uses the resolved command, flags, and environment, not the ACP subcommand", async () => {
  const probe = `
    if (process.argv.slice(1).join(' ') !== '--model demo --version') process.exit(1);
    console.log('freehand ' + process.env.TEST_VERSION);
  `;
  assert.deepEqual(
    await inspect()({
      signal,
      launch: {
        resolved: true,
        command: process.execPath,
        args: ["-e", probe, "--", "--model", "demo", "acp"],
        env: { TEST_VERSION: "1.2.3rc1" },
      },
    }),
    { status: "installed", version: "1.2.3rc1" },
  );
});

test("inspection reports a failed probe without exposing command output", async () => {
  await assert.rejects(
    inspect()({
      signal,
      launch: {
        resolved: true,
        command: process.execPath,
        args: ["-e", "console.error('private value'); process.exit(1)", "--", "acp"],
        env: {},
      },
    }),
    { message: "Could not read the Freehand CLI version. Run freehand --version on the daemon host." },
  );
});
