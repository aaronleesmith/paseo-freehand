# Freehand provider for Paseo

Run [Microsoft Freehand](https://github.com/microsoft/FreeHand) in [Paseo](https://paseo.sh). This plugin runs `freehand acp` on the Paseo daemon host. You can start a chat, watch shell output, stop a turn, and reopen a chat from Paseo. Freehand owns the model connection and stores the native session.

## Install

1. Use Paseo 0.19.3 or later. On the daemon host, [install Freehand with ACP support](https://github.com/microsoft/FreeHand/blob/main/docs/acp.md), configure its model connection, and verify that `freehand acp --help` works.
2. Enable plugins on the target daemon. Only install code you trust: Paseo server plugins run unsandboxed on the daemon host.
3. Install from GitHub:

   ```bash
   paseo plugin install git:aaronleesmith/paseo-freehand
   ```

4. In the new-chat model picker, select **Freehand** and choose a model. **Default** uses your Freehand configuration, including any `--model` flag in the launch command.

In **Provider Settings**, inspect Freehand to see whether the daemon can find its CLI and which version it reports. Paseo's version check runs `--version` when the launch command ends in `acp`. If a wrapper starts ACP internally, the check only reports whether the wrapper executable was found. The check does not contact the model provider or create a chat.

Paseo checks stable CLI versions against the public `freehand-ai` package on PyPI. When it finds a newer release, **Update** runs `freehand update` on the daemon host and displays its output. Freehand uses the installer that manages that CLI. Source checkouts are updated with Git.

If Paseo can't find the binary, run `command -v freehand` on the daemon host and use that path in the daemon's `config.json`. Run `paseo reload` after changing it.

```json
{
  "agents": {
    "providers": {
      "freehand": { "command": ["/absolute/path/to/freehand", "acp"] }
    }
  }
}
```

Put any Freehand CLI options before `acp`.

## Model picker

Model selection applies only to **new chats**. The plugin passes the selected model to Freehand at launch. Reopening a chat uses the model Freehand saved with it; to change models, start a new chat.

The new-chat composer also offers **Thinking effort** for Freehand. **Default** uses the existing Freehand configuration, including a launch `--effort` flag. For other choices, Freehand adjusts the requested effort to the selected model's supported levels. Reopened chats keep their saved effort. Explicit choices require a launch command ending in `acp`.

The plugin uses `freehand models` for on-demand discovery. This can contact your model provider, but never opens a chat. If model discovery fails or the launch command overrides `--api-base` or `--api-key-env`, the picker falls back to **Default**. You can configure the endpoint in Freehand itself to enable discovery, or supply an explicit comma-separated list in the Paseo daemon's `config.json`:

```json
{
  "agents": {
    "providers": {
      "freehand": { "env": { "PASEO_FREEHAND_MODELS": "provider/model-a,model-b" } }
    }
  }
}
```

An explicit list replaces discovery. Set it to `""` to keep only **Default** without requesting a model list. Run `paseo reload` after changing the daemon configuration. If you override the command, leave `acp` as the last argument so the plugin can apply the selection.

## Images and MCP

- You can paste or attach PNG, JPEG, GIF, or WebP images (up to eight per prompt). The selected model must support vision. Freehand keeps the images in the native chat and can use them after reopening. Paseo's ACP adapter does not recreate image attachments when rebuilding a timeline from native history.
- Paseo can pass stdio and Streamable HTTP MCP servers to new or reopened Freehand chats. Freehand calls them through its shell tool with `freehand mcp`. Legacy SSE is not supported, and a server supplied by Paseo must not reuse a name configured globally in Freehand. Use only trusted MCP servers.

## Limits

- Freehand runs commands with the daemon user's access and doesn't ask Paseo for approval. Use trusted workspaces. Prompts and tool results go to the model service configured in Freehand.
- Chats started in Freehand cannot be imported into Paseo.

## Develop

Use Node.js 22.18 or later to run the local checks. Paseo supplies the SDK at runtime and does not install the plugin's development dependencies.

```bash
npm ci
npm run typecheck
npm test
paseo plugin install "$PWD"
```

After editing the plugin, run `paseo plugin reload freehand-provider`. From a Paseo source checkout, use `npm run cli -- plugin install /absolute/path/to/paseo-freehand` to target that checkout's dev daemon instead of the packaged daemon.

To check model picking, images, and MCP against an installed Freehand binary, run `npm run test:freehand` (tested with Freehand 0.1.3). Set `FREEHAND_BIN` to an absolute path to override the binary on `PATH`. The tests use a temporary Freehand home and workspace, a loopback model stub, and local MCP fixtures. They do not need credentials, call a real model, or test the Paseo UI.
