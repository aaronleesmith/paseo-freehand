Freehand Provider adds Microsoft Freehand to Paseo's model picker. Start and reopen Freehand chats, follow shell output as it runs, and stop an active turn from Paseo.

Paseo launches the Freehand CLI on the daemon host and communicates with it over the Agent Client Protocol (ACP). Freehand connects to your configured model service and saves chat history on the daemon host.

## Setup

- Use Paseo 0.19.3 or later and enable plugins on the daemon that will run Freehand.
- Install the Freehand CLI with ACP support on that host. Freehand supports macOS and Linux, including Linux under WSL2 when the daemon and CLI run in the same environment.
- Configure a model service in Freehand and sign in or supply the credentials it requires on the daemon host. Freehand handles authentication. If the daemon cannot find the CLI, set its absolute path in the provider's launch command.

[Freehand ACP setup](https://github.com/microsoft/FreeHand/blob/main/docs/acp.md) · [Plugin configuration](https://github.com/aaronleesmith/paseo-freehand#model-picker)

## Models and chats

- Choose a model and thinking effort when starting a chat. **Default** uses your Freehand configuration. Reopened chats keep their saved model and effort. Chats created outside Paseo cannot be imported.
- Model discovery can query the configured service. You can provide a fixed model list in the daemon configuration or limit the picker to **Default**.
- Attach up to eight PNG, JPEG, GIF, or WebP images per prompt with a model that supports image input. Freehand retains the images in its saved chat. Paseo's reconstructed timeline omits the original image attachments.
- Paseo can pass stdio and Streamable HTTP MCP servers to new and reopened chats. Freehand calls those tools through its shell. Legacy SSE servers are unsupported.

## Data and permissions

Freehand sends prompts, attached images, and tool results to the model service configured in Freehand. Shell commands and local MCP processes run with the daemon user's file and network access. Paseo does not ask for approval before Freehand runs a command.

## CLI updates

Provider settings show the installed Freehand CLI version when it is available and check PyPI's `freehand-ai` package for stable releases. The initial CLI installation is manual. Selecting **Update** explicitly starts `freehand update` on the daemon host, which downloads and applies updates through the installer that manages the CLI. Source checkouts are updated through Git.
