import type { PluginServerContext } from "@getpaseo/plugin/server";
import { runAcpProvider } from "@getpaseo/plugin/server/acp";
import { connectFreehand } from "./server/connection.ts";
import { freehandInstallation } from "./server/installation.ts";
import { defaultLaunch } from "./server/models.ts";
import { draftEffortEnv, effortMetadataKey, readEffort } from "./shared/effort.ts";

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
    installation: { ...freehandInstallation, installUrl: docsUrl },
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
  return server.addHook("agent.open.before", async ({ request }) => {
    if (request.provider !== "freehand" || request.reason !== "create") return;
    const effort = readEffort(request.metadata[effortMetadataKey]);
    if (effort) return { ...request, env: { ...request.env, [draftEffortEnv]: effort } };
  });
}
