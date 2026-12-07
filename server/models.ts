import { execCommand } from "@getpaseo/plugin/server";
import type { ProviderCatalog, ProviderLaunch, ProviderModel } from "@getpaseo/plugin/server/provider";

export const defaultModel = "default";
export const defaultLaunch = ["freehand", "acp"] as const;
const modelId = /^[a-z0-9][a-z0-9_.:@/+\-]{0,255}$/i;

export function isModelId(value: string) {
  return value !== defaultModel && modelId.test(value);
}

// `freehand models` accepts --provider but not the session-level URL or key overrides.
function discoveryArgs(args: readonly string[]): string[] | undefined {
  if (args.at(-1) !== "acp") return;
  let provider: string | undefined;
  const overrides = args.slice(0, -1);
  for (let i = 0; i < overrides.length; i++) {
    const [option, inlineValue] = overrides[i].split(/=(.*)/s, 2);
    if (!["--provider", "--model", "--effort"].includes(option)) return;
    const value = inlineValue ?? overrides[++i];
    if (!value || value.startsWith("-")) return;
    if (option === "--provider") provider = value;
  }
  return provider ? ["models", "--provider", provider] : ["models"];
}

function modelEntries(lines: string[]): ProviderModel[] {
  const models = new Map<string, ProviderModel>();
  for (const line of lines) {
    const match = /^(\S+?)(?: {2,}\((.+)\))?$/.exec(line.trim());
    if (!match) continue;
    const [, id, name] = match;
    if (!isModelId(id) || models.has(id)) continue;
    models.set(id, { id, label: name || id });
  }
  return [...models.values()];
}

export async function readCatalog(launch: ProviderLaunch, signal: AbortSignal): Promise<ProviderCatalog> {
  const manual = launch.env.PASEO_FREEHAND_MODELS;
  const args = discoveryArgs(launch.args);
  let models: ProviderModel[] = [];
  if (manual !== undefined) {
    models = modelEntries(manual.split(/[\n,]/));
  } else if (args) {
    try {
      const { stdout } = await execCommand(launch.command, args, {
        env: launch.env,
        signal,
        timeout: 10000,
        maxBuffer: 1024 * 1024,
      });
      models = modelEntries(stdout.split(/\r?\n/));
    } catch {
      // A missing credential or unsupported listing endpoint must not hide the default.
    }
  }
  return {
    defaultModel,
    models: [{ id: defaultModel, label: "Default", isDefault: true }, ...models],
    modes: [],
  };
}

export function launchWithSelection(launch: ProviderLaunch, model?: string, effort?: string): ProviderLaunch {
  if (model && !isModelId(model)) throw new Error("Invalid Freehand model ID");
  if (launch.args.at(-1) !== "acp") {
    throw new Error("Freehand model and thinking selection requires a launch command ending in 'acp'");
  }
  // Argparse uses the last value; keep other launch overrides and the user's wrapper.
  const args = launch.args.slice(0, -1);
  if (model) args.push(`--model=${model}`);
  if (effort) args.push(`--effort=${effort}`);
  return { ...launch, args: [...args, "acp"] };
}
