import { execCommand, type PluginServerContext } from "@getpaseo/plugin/server";
import { runAcpProvider } from "@getpaseo/plugin/server/acp";
import { connectFreehand } from "./server/connection.ts";
import { defaultLaunch } from "./server/models.ts";

const docsUrl = "https://github.com/microsoft/FreeHand/blob/main/docs/acp.md";

const freehand = runAcpProvider({
  id: "freehand",
  label: "Freehand",
  description: "Microsoft's local agent harness. Runs commands without approval prompts.",
  command: defaultLaunch,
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
    async getCatalogCacheKey(options) {
      // Do not reuse the deliberately empty catalog from 0.2.0.
      return `freehand-models-v1:${await freehand.getCatalogCacheKey?.(options)}`;
    },
    async connect(request) {
      const launch = request.launch ?? {
        command: defaultLaunch[0],
        args: defaultLaunch.slice(1),
        env: Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)),
      };
      return connectFreehand(freehand.connect, request, launch);
    },
  });
  return () => {};
}
