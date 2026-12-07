# Freehand provider for Paseo

Run [Microsoft Freehand](https://github.com/microsoft/FreeHand) as an agent in Paseo. Paseo starts `freehand acp` on the daemon host. Freehand owns model selection, credentials, and native session storage; Paseo shows the conversation and shell output and can stop and resume the agent.

## Install

1. Use Paseo 0.19.3 or later. On the same host, [install a Freehand build with ACP](https://github.com/microsoft/FreeHand/blob/main/docs/acp.md), configure its model connection, and check that `freehand acp --help` works.
2. Enable plugins on the target daemon if they are off. Only install code you trust: Paseo server plugins run unsandboxed on the daemon host.
3. Install this directory, then select **Freehand** in the new-agent composer:

   ```bash
   paseo plugin install /absolute/path/to/paseo-freehand
   ```

   From a Paseo source checkout, use `npm run cli -- plugin install /absolute/path/to/paseo-freehand` to target that checkout's dev daemon instead of the packaged one. You can also install a Git URL after the repository is hosted.

If Paseo can't find the binary, add an absolute command override under `agents.providers` in the daemon's `config.json`, then run `paseo reload`:

```json
{
  "agents": {
    "providers": {
      "freehand": { "command": ["/absolute/path/to/freehand", "acp"] }
    }
  }
}
```

Put any Freehand CLI overrides before `acp`. Model and thinking selections are set in Freehand, not Paseo.

## Limits

- Freehand executes commands with the daemon user's access without asking Paseo for approval. Use trusted workspaces. Prompts and tool results go to the model connection you configured in Freehand.
- Paseo can reopen Freehand agents it started. Freehand ACP can't list sessions or attach to a session already running in a terminal or Freehand's web interface, so those sessions don't appear in Paseo.

## Develop

```bash
npm ci
npm run typecheck
paseo plugin reload freehand-provider
```

Paseo supplies the SDK at runtime. You don't need to install Node dependencies to install this plugin into Paseo.
