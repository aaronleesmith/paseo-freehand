import { execCommand, spawnProcess, terminateProcess } from "@getpaseo/plugin/server";
import type { ProviderInstallation, ProviderInstallationLaunch } from "@getpaseo/plugin/server/provider";

const packageMetadataUrl = "https://pypi.org/pypi/freehand-ai/json";

function stableVersion(value: unknown) {
  if (typeof value !== "string" || !/^\d+\.\d+\.\d+$/.test(value)) return undefined;
  return value.split(".").map(BigInt);
}

async function readVersion(launch: ProviderInstallationLaunch, signal: AbortSignal) {
  const { stdout } = await execCommand(launch.command, [...launch.args.slice(0, -1), "--version"], {
    env: launch.env,
    signal,
    timeout: 5000,
    maxBuffer: 8192,
  }).catch(() => {
    throw new Error("Could not read the Freehand CLI version. Run freehand --version on the daemon host.");
  });
  return /^freehand[ \t]+(\d[^\s]*)$/im.exec(stdout.trim())?.[1];
}

export const freehandInstallation: ProviderInstallation = {
  async inspect({ launch, signal }) {
    if (!launch?.resolved) return { status: "not_installed" };
    // A wrapper can enter ACP internally without exposing the subcommand in its arguments.
    if (launch.args.at(-1) !== "acp") return { status: "installed" };
    const version = await readVersion(launch, signal);
    return version ? { status: "installed", version } : { status: "installed" };
  },

  async checkForUpdates({ launch, installedVersion, signal }) {
    const installed = stableVersion(installedVersion);
    if (!launch?.resolved || !installed) return { status: "unknown" };

    try {
      const response = await fetch(packageMetadataUrl, { signal });
      if (!response.ok) return { status: "unknown", message: "Could not reach PyPI for Freehand releases." };

      const metadata = await response.json() as { info?: { version?: string }; urls?: { yanked?: boolean }[] };
      const version = metadata.info?.version;
      const latest = stableVersion(version);
      if (!version || !latest || !metadata.urls?.some((file) => file.yanked === false)) return { status: "unknown" };

      const different = latest.findIndex((part, index) => part !== installed[index]);
      if (different >= 0 && latest[different] > installed[different]) {
        return { status: "available", versions: [version] };
      }
      return { status: "current" };
    } catch {
      return { status: "unknown", message: "Could not check PyPI for Freehand releases." };
    }
  },

  async update({ launch, signal, report }) {
    if (!launch?.resolved || launch.args.at(-1) !== "acp") {
      return { status: "failed", message: "Paseo needs a Freehand launch command ending in 'acp' to update it." };
    }
    const before = await readVersion(launch, signal);
    if (!before) return { status: "failed", message: "Could not identify the installed Freehand CLI version." };

    signal.throwIfAborted();
    const child = spawnProcess(launch.command, [...launch.args.slice(0, -1), "update"], {
      env: launch.env,
      stdio: "pipe",
    });
    child.stdin?.end();
    child.stdout?.setEncoding("utf8").on("data", (text: string) => report({ type: "stdout", text }));
    child.stderr?.setEncoding("utf8").on("data", (text: string) => report({ type: "stderr", text }));

    const stop = () => { void terminateProcess(child).catch(() => {}); };
    signal.addEventListener("abort", stop, { once: true });
    const code = await new Promise<number | null>((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    }).finally(() => signal.removeEventListener("abort", stop));

    if (signal.aborted) return { status: "failed", message: "Freehand update was cancelled." };
    if (code === null) return { status: "failed", message: "The Freehand updater stopped before completing." };
    if (code !== 0) return { status: "failed", message: `The Freehand updater exited with code ${code}.` };

    const after = await readVersion(launch, signal);
    if (!after || after === before) {
      return { status: "failed", message: `The updater finished, but Paseo could not verify a change from Freehand ${before}.` };
    }
    return { status: "succeeded", message: `Freehand now reports version ${after}. New chats use the updated CLI.` };
  },
};
