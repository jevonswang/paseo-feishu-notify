# 飞书任务助手

[English](README.md)

在飞书私聊里接收 Paseo 任务结果，回复通知就能继续原会话。比如 A、B 两个任务同时完成，先回复 A 的通知，之后直接发文字就能继续追问 A。要切换到 B，回复 B 的通知即可。新通知到达时会保留当前选择。

**适用范围**　插件使用中国版飞书（feishu.cn），每台 Paseo 主机配置一个收件人。设置页支持简体中文和英文。卡片使用中文标签，指令和回答保留原文。

**启用后的行为**　主机上所有前台顶层会话每轮完成或失败后，插件都会向该收件人发送结果。收件人可以用原 Agent 的现有权限发起新任务。请选用有权查看并继续处理这台主机上所有工作区任务的飞书账号。

![任务通知、引用回复和连续追问示例](assets/conversation.zh-CN.png)

图中使用示例数据，根据插件生成的卡片内容和设置控件离线渲染。实际布局随客户端而异。

## 安装

在运行 Paseo 服务的主机上使用 Paseo 0.22.3 或更高版本，并在「设置 → 插件」开启插件功能。已验证环境为 Linux、Node.js 24 和 npm。Paseo 服务需提供本机所有者套接字（owner socket），运行环境需支持 `node:sqlite`。主机需保持在线，能通过 HTTPS 和 WebSocket 访问飞书，无需公网回调地址。

以下两种方式任选其一。每台主机只安装一个实例，保留默认插件 ID `paseo-feishu-notify`，接收端会用它定位飞书 SDK 和已保存的配置。

### 从本地目录安装

进入解压或克隆得到的目录，确认目录中有 `paseo-plugin.json`。Paseo 会直接从这里运行插件，请保留该目录。

```sh
npm ci --ignore-scripts
npm run typecheck
paseo plugin install "$PWD"
```

### 从 GitHub 安装

Paseo 服务需要能调用 Git 和 npm。它会检出源码，并按插件清单运行 `npm ci --omit=dev --ignore-scripts`，从锁文件安装运行依赖。

```sh
paseo plugin add git:jevonswang/paseo-feishu-notify --ref v1.0.1
```

执行 `paseo plugin ls paseo-feishu-notify`。状态为 `running` 时，插件已加载。完成下方配置后，插件才会连接飞书。

## 连接机器人

### 1. 发布飞书应用权限

在[飞书开发者后台](https://open.feishu.cn/app)创建企业自建应用，添加「机器人」能力。将收件账号加入应用可用范围，开通以下应用身份权限，创建并发布版本。若企业要求管理员审批，请等待权限生效。

| 权限 | 用途 |
| --- | --- |
| `im:message:send_as_bot` | 以机器人身份发送测试消息、任务通知和会话选择提示。 |
| `im:message.p2p_msg:readonly` | 接收用户发给机器人的单聊消息。 |

权限说明见飞书官方文档。[发送消息](https://open.feishu.cn/document/server-docs/im-v1/message/create) · [接收消息](https://open.feishu.cn/document/server-docs/im-v1/message/events/receive)

### 2. 从 Paseo 启动长连接

1. 在目标主机上打开「设置 → 插件 → 飞书任务助手」。
2. 从飞书应用的「凭证与基础信息」复制 **App ID** 和 **App Secret**。「收件邮箱」填写收件人在飞书绑定的企业邮箱。
3. 点「测试并启用」，在机器人私聊中查看测试消息。飞书接受测试消息后，插件会保存配置、启用推送并启动 WebSocket 客户端。
4. 运行 `paseo plugin logs paseo-feishu-notify`，看到「飞书私聊长连接已建立。」即可继续配置接收事件。

![使用示例数据的飞书任务助手设置页](assets/settings.zh-CN.png)

### 3. 订阅接收消息事件

保持插件运行。在飞书开发者后台进入「事件与回调 → 事件配置」。选择「使用长连接接收事件」并保存，以应用身份订阅「接收消息 v2.0」（`im.message.receive_v1`），然后发布新版本。

保存长连接模式时，飞书会检查客户端是否在线。同一应用有多个客户端时，飞书会将事件分配给其中一个客户端。建议每个接收端使用独立的飞书应用。[飞书长连接文档](https://open.feishu.cn/document/uAjLw4CM/ukTMukTMukTM/event-subscription-guide/long-connection-mode)

## 用两条会话验证

1. 在一个普通 Paseo 会话中发「记住雪松，回复已记住」，在另一个会话中发「记住枫树，回复已记住」。等待两条任务通知。设置页发出的测试消息没有关联会话。
2. 在飞书长按第一条任务通知，或打开它的消息菜单。点「回复」并问「我让你记住了什么？」。回到 Paseo，确认问题出现在第一条会话中。
3. 直接在同一私聊里发「把它翻译成英文」。这条追问应继续进入第一条会话。
4. 回复第二条通知，再问「我让你记住了什么？」。确认第二条会话收到问题。此后直接发文字会继续第二条会话。

长通知的每一段都能选中同一会话。若飞书返回 `230099` 拒绝创建卡片，插件会将这一段改用文字发送，引用该文字同样可以追问。Agent 正忙时，追问会排队等待。插件只处理收件人私聊中的文字消息，跳过群聊、机器人消息和附件。

## 排查问题

| 现象 | 处理方式 |
| --- | --- |
| 测试消息发送失败 | 核对应用凭据、收件邮箱、应用可用范围以及发送权限是否已发布。测试失败时沿用之前保存的配置。 |
| 可以收通知，回复却没有进入 Paseo | 核对最新的长连接日志、已发布的事件订阅和单聊权限。检查同一应用是否有多个接收端，以及 Paseo 服务是否提供本机所有者套接字。 |
| 机器人提示先选会话 | 在当前插件发出的真实任务通知上点「回复」。引用无法识别的消息会清空当前选择。会话已归档或删除时，请选择另一项任务。 |
| 机器人提示无法确认送达 | 先检查 Paseo 原会话，确认指令是否已收到，再决定是否重发。 |

## 更新或暂停

本地安装的用户更新源码后，在插件目录执行 `npm ci --ignore-scripts` 和 `npm run typecheck`。通过 Git 安装的用户执行 `paseo plugin update paseo-feishu-notify`。两种方式更新后，都可以运行 `paseo plugin reload paseo-feishu-notify`，从新目录加载 SDK，再次通过日志确认长连接状态。

在 Paseo 中停用插件即可暂停推送和接收指令。再次启动时，插件会使用已保存的凭据重连，并继续处理本地队列中的待发消息。

## 数据与权限

- **发送到飞书**　插件读取会话时间线、工作区信息和主机名，将收件邮箱、任务标题、主机名、工作区名称或路径、本机时间、用户指令、最终回答及失败信息发送到飞书。已取消的轮次、后台 Agent 和子 Agent 会被跳过。认证使用 `accounts.feishu.cn`，发消息使用 `open.feishu.cn`，接收事件使用飞书 SDK 的 WebSocket 长连接。
- **从飞书提交指令**　插件核对飞书应用、私聊和发送人，按被引用的消息 ID 找到原 Agent，通过本机所有者套接字提交文字。Agent 可执行当前 Paseo 配置允许的操作。指令、会话上下文和工具结果可能会发送给配置的模型服务商。
- **本机存储**　插件从 `config.json` 定位 SDK，从 `paseo.pid` 获取本机连接地址，必要时从 `projects/workspaces.v2.json` 和 `projects/projects.json` 补充工作区和项目信息。通知中的工作区优先显示项目自定义名称，其次显示项目名称，避免误用 Git 分支名。插件自己的数据保存在 `$PASEO_HOME/plugin-data/paseo-feishu-notify/`，通常是 `~/.paseo/plugin-data/paseo-feishu-notify/`。`destination.json` 明文保存 App ID、App Secret 和邮箱。每组应用与邮箱使用独立的 `replies-*.sqlite` 数据库，记录任务对应关系、私聊 ID、发送人 ID、消息 ID、时间戳及待处理文字。处理完毕后清空指令字段，保留会话对应关系和去重记录，供重启后使用。Linux 上凭据文件和数据库的权限均为 `0600`。
