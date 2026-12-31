# Feishu Connect

[简体中文](README.zh-CN.md)

Receive Paseo task results in a Feishu direct chat and reply to the agent that produced each result. If tasks A and B finish together, reply to A, then send another message in the chat to continue A. Reply to B when you want to switch. New task notifications leave your selection in place.

**Who can use it.** This release targets Feishu China (feishu.cn) and a single recipient per Paseo host. The settings page supports English and Simplified Chinese. Cards use Chinese labels and preserve the language of your prompts and answers.

**What enabling it does.** Every completed or failed turn in a top-level, foreground conversation on this host goes to the configured recipient. That account can send instructions to those agents with their existing permissions. Choose an account authorized to see and continue work across all workspaces on the host.

![Notification, quoted reply and follow-up with sample data](assets/conversation.png)

The images in this guide are offline previews rendered from the plugin's card payload and settings controls with sample data. Layout varies by client.

## Install

On the machine running the Paseo daemon, use Paseo 0.22.3 or later with **Settings → Plugins → Enable plugins** turned on. The tested environment is Linux with Node.js 24 and npm. The daemon must expose a local owner socket and support `node:sqlite`. Keep it online with outbound HTTPS and WebSocket access to Feishu. A public callback URL is unnecessary.

Choose one installation method. Use one instance per host and keep the default plugin ID `paseo-feishu-notify`. The receiver uses this ID to locate its SDK and saved configuration.

### From a local copy

Open the extracted or cloned project directory containing `paseo-plugin.json`. Paseo runs local plugins from this directory, so keep it in place.

```sh
npm ci --ignore-scripts
npm run typecheck
paseo plugin install "$PWD"
```

### From GitHub

The daemon needs Git and npm on its executable path. Paseo checks out the source and runs the manifest's locked dependency setup, `npm ci --omit=dev --ignore-scripts`.

```sh
paseo plugin add git:jevonswang/paseo-feishu-notify --ref v1.0.1
```

Run `paseo plugin ls paseo-feishu-notify`. A status of `running` means the plugin loaded. The bot connects after you configure it.

## Connect the bot

### 1. Publish the Feishu app permissions

In the [Feishu developer console](https://open.feishu.cn/app), create a company-built app (企业自建应用) and add the bot capability (机器人). Include your Feishu account in the app's availability scope. Grant these app permissions and publish a version. Complete any approval required by your organization.

| Permission | Purpose |
| --- | --- |
| `im:message:send_as_bot` | Send the test message, task notifications and routing hints. |
| `im:message.p2p_msg:readonly` | Receive direct messages addressed to the bot. |

Feishu documents the exact scopes on its [send message](https://open.feishu.cn/document/server-docs/im-v1/message/create) and [receive message](https://open.feishu.cn/document/server-docs/im-v1/message/events/receive) pages.

### 2. Start the connection from Paseo

1. Open **Settings → Plugins → Feishu Connect** on the intended host.
2. Copy **App ID** and **App Secret** from the app's **Credentials & Basic Info** (凭证与基础信息). Set **Recipient email** to the work email linked to your Feishu account.
3. Select **Test and enable**. Look for the test message in the bot's direct chat. Once Feishu accepts the message, the plugin saves the configuration, enables notifications and starts its WebSocket client.
4. Run `paseo plugin logs paseo-feishu-notify`. Wait for `飞书私聊长连接已建立。`, which confirms the connection is online.

![Feishu Connect settings with sample values](assets/settings.png)

### 3. Subscribe to incoming messages

Keep the plugin running. In the Feishu developer console, open **Events & Callbacks → Event configuration** (事件与回调 → 事件配置). Choose **Receive events through a long connection** (使用长连接接收事件), save, and subscribe to **Receive message v2.0** (`im.message.receive_v1`) under the app identity. Publish the updated version.

Feishu checks that a connection is online before saving this mode. It distributes events across clients of the same app, so use a dedicated app for each active receiver. [Feishu long connection guide](https://open.feishu.cn/document/uAjLw4CM/ukTMukTMukTM/event-subscription-guide/long-connection-mode)

## Verify with two conversations

1. In a regular Paseo conversation, ask the agent to remember the word “cedar” and reply “ready”. In a second conversation, repeat with “maple”. Wait for both task notifications. The settings test message has no agent attached.
2. In Feishu, long-press the first result or open its message menu. Select **Reply** (回复) and ask “Which word did I give you?” The first Paseo conversation should show the question.
3. Send “Spell it backwards” as plain text in the same chat. Check that it enters the first conversation again.
4. Reply to the second result and repeat the question. The second conversation should receive it. Subsequent plain text follows that conversation.

Each part of a long notification identifies the same agent. If Feishu rejects a card with code `230099`, the plugin retries that part as text. You can reply to that text too. A busy agent queues your message for the next turn. The plugin accepts plain text in the recipient's direct chat and skips groups, bot messages and attachments.

## Diagnose delivery

| Symptom | What to check |
| --- | --- |
| Test message fails | Check the credentials, recipient email, app availability and published send permission. A failed test leaves the previous saved destination active. |
| Notifications arrive, but replies do not | Check the latest connection log, published message subscription and direct-message permission. Verify that only one receiver is using the app and that the daemon has a local owner socket. |
| The bot asks you to choose a task | Use **Reply** on a real task notification sent by this installation. An unknown quote clears the current selection. For an archived or deleted agent, choose another task. |
| The bot cannot confirm delivery | Check the original Paseo conversation before resending. |

## Update or pause

For a local copy, update the source and run `npm ci --ignore-scripts` and `npm run typecheck` in the plugin directory. For a Git install, run `paseo plugin update paseo-feishu-notify`. After either update, run `paseo plugin reload paseo-feishu-notify` to load the SDK from the updated directory and check the connection log again.

Disable the plugin in Paseo to pause notifications and incoming commands. When it starts again, the plugin reconnects using saved credentials and resumes locally queued messages.

## Data and access

- **Outbound.** The plugin reads the agent timeline, workspace information and host name. It sends the recipient email, task title, host name, workspace name or path, local time, user instructions, final answer and any failure message to Feishu. Canceled turns, background agents and subagents are skipped. Authentication uses `accounts.feishu.cn`, messaging uses `open.feishu.cn` and incoming events use the Feishu SDK's WebSocket connection.
- **Inbound.** The plugin checks the Feishu app, direct chat and sender. It maps the quoted message ID to the original agent and submits the text through the daemon's local owner socket. The agent can take actions allowed by its Paseo configuration. Prompts, context and tool results may go to the configured agent provider.
- **Local.** The plugin reads `config.json` to locate the SDK, `paseo.pid` for the local endpoint and `projects/workspaces.v2.json` and `projects/projects.json` as fallbacks for workspace and project details. The workspace field prefers the project’s custom name, then its display name, to avoid showing a Git branch as the project name. It stores its own files under `$PASEO_HOME/plugin-data/paseo-feishu-notify/`, normally `~/.paseo/plugin-data/paseo-feishu-notify/`. `destination.json` holds the App ID, App Secret and email in plaintext. Each app and email pair has a `replies-*.sqlite` database for task mappings, chat and sender IDs, message IDs, timestamps and pending text. Processed entries clear the prompt field and keep routing and deduplication metadata across restarts. The credentials file and database use mode `0600` on Linux.
