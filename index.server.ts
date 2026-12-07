import { execCommand, type PluginServerContext } from "@getpaseo/plugin/server";
import { runAcpProvider } from "@getpaseo/plugin/server/acp";
import type { ProviderConnection, ProviderEvent } from "@getpaseo/plugin/server/provider";

const docsUrl = "https://github.com/microsoft/FreeHand/blob/main/docs/acp.md";

const freehand = runAcpProvider({
  id: "freehand",
  label: "Freehand",
  description: "Microsoft's local agent harness. Runs commands without approval prompts.",
  command: ["freehand", "acp"],
});

export default function contribute(server: PluginServerContext) {
  server.registerProvider({
    ...freehand,
    docsUrl,
    installation: {
      installUrl: docsUrl,
      async inspect({ launch, signal }) {
        if (!launch?.resolved) return { status: "not_installed" };
        // A wrapper can enter ACP internally without exposing the subcommand in its arguments.
        if (launch.args.at(-1) !== "acp") return { status: "installed" };
        // Preserve launch overrides, but don't enter ACP or open a model session.
        const args = launch.args.slice(0, -1);
        const { stdout } = await execCommand(launch.command, [...args, "--version"], {
          env: launch.env,
          signal,
          timeout: 5000,
          maxBuffer: 8192,
        }).catch(() => {
          throw new Error("Could not read the Freehand CLI version. Run freehand --version on the daemon host.");
        });
        const version = /^freehand[ \t]+(\d[^\s]*)$/im.exec(stdout.trim())?.[1];
        return version ? { status: "installed", version } : { status: "installed" };
      },
    },
    async connect(request) {
      return withEmptyCatalog(await freehand.connect(request));
    },
  });
  return () => {};
}

// Freehand writes a native session on every session/new but returns no model or mode choices.
function withEmptyCatalog(connection: ProviderConnection): ProviderConnection {
  const listeners = new Set<(event: ProviderEvent) => void>();
  const unsubscribe = connection.onEvent(publish);
  let closed = false;

  function publish(event: ProviderEvent) {
    for (const listener of listeners) listener(event);
  }

  return {
    version: connection.version,
    capabilities: connection.capabilities,
    async send(input) {
      if (closed) throw new Error("Freehand provider connection is closed");
      if (input.type !== "catalog") return connection.send(input);
      publish({
        type: "catalog",
        requestId: input.requestId,
        catalog: { models: [], modes: [] },
      });
    },
    onEvent(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async close() {
      closed = true;
      unsubscribe();
      listeners.clear();
      await connection.close();
    },
  };
}
