Feishu Connect sends completed and failed turns from all top-level conversations on one Paseo host to a single Feishu direct chat. Cards show the prompt and answer in their original language, with Chinese labels. Long results arrive in numbered parts.

Use **Reply** on any part of a task notification to send a follow-up to the original agent. Keep typing in the same chat to continue. Reply to a different task to switch agents. New notifications leave your selection in place. Messages queue while the selected agent is busy.

## Setup

Use Paseo 0.22.3 or later with plugins enabled, Git and npm on the daemon host, and a local Paseo owner socket. The plugin has been tested on Linux. It uses Feishu China (feishu.cn) and needs outbound HTTPS and WebSocket access.

1. Create a company-built app in the [Feishu developer console](https://open.feishu.cn/app), enable its bot and grant `im:message:send_as_bot` and `im:message.p2p_msg:readonly`. Include the recipient in the app's availability scope and publish the version.
2. In **Settings → Plugins → Feishu Connect**, enter the App ID, App Secret and the recipient's Feishu work email. Select **Test and enable**. A successful test saves the settings, starts notifications and connects the bot.
3. With the plugin online, choose long connection delivery in the app's event settings. Subscribe to `im.message.receive_v1` and publish the change. Run a task in Paseo and reply to its result. The test message has no agent attached.

## Data and access

The plugin reads turn history and workspace metadata. It sends the recipient email, machine name, workspace name or path, title, time, prompts, answers and failure details to Feishu. It skips canceled turns, background agents and subagents.

The recipient can start new turns with the selected agent's permissions. The plugin accepts text from the configured direct chat, checks the sender and queues it through the local daemon. Paseo may send prompts, conversation context and tool results to the configured agent provider.

The host stores the app credentials and recipient email in a plaintext file. Local SQLite storage keeps message and chat IDs, sender IDs, agent mappings and pending text. Processed messages retain routing data so selection survives restarts. Both files use mode `0600` on Linux. Use one receiver per Feishu app because concurrent connections share event delivery.
