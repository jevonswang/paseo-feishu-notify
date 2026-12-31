import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { activate, configuration, readDestination, type Configuration } from "./shared/rpc";
import { createSender, DeliveryError } from "./server/feishu";
import { startReplies } from "./server/replies";
import { notificationMessages } from "./server/result";

const home = process.env.PASEO_HOME || join(homedir(), ".paseo");
const directory = join(home, "plugin-data", "paseo-feishu-notify");
const file = join(directory, "destination.json");

function save(config: Configuration) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const temporary = join(directory, randomUUID() + ".tmp");
  try {
    writeFileSync(temporary, JSON.stringify(config), { flag: "wx", mode: 0o600 });
    renameSync(temporary, file);
  } finally {
    rmSync(temporary, { force: true });
  }
}

function load(): Configuration | undefined {
  if (!existsSync(file)) return;
  try {
    return configuration.parse(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    console.error("飞书通知配置读取失败，请在插件设置中重新填写。");
  }
}

function connect(config: Configuration, send = createSender(config)) {
  let replies: ReturnType<typeof startReplies> | undefined;
  try {
    replies = startReplies(home, directory, config, send);
  } catch {
    console.error("飞书私聊接收启动失败，请检查插件数据目录和依赖。");
  }
  return { appId: config.appId, email: config.email, send, replies };
}

export default function contribute(server: PluginServerContext) {
  const saved = load();
  let current = saved && connect(saved);
  let testing = false;
  let stopped = false;

  server.handle(readDestination, () => current ? { appId: current.appId, email: current.email } : null);
  server.handle(activate, async (draft) => {
    if (testing) return { error: "正在发送测试消息，请稍后重试。" };
    testing = true;
    try {
      const candidate = createSender(draft);
      await candidate({
        status: "测试",
        tone: "info",
        title: "Paseo · 飞书任务通知测试",
        computer: "",
        workspace: "",
        time: "",
        part: 1,
        total: 1,
        body: "收到任务卡片后，点「回复」选择会话。之后直接发文字即可追问，回复另一张任务卡片可切换会话。",
      }, randomUUID());
      if (stopped) return { error: "插件已停止，请重新打开设置页。" };
      save(draft);
      current?.replies?.stop();
      current = connect(draft, candidate);
      return { error: null };
    } catch (error) {
      return { error: error instanceof DeliveryError ? error.message : "配置失败，请检查网络和本机写入权限。" };
    } finally {
      testing = false;
    }
  });

  const removeHook = server.addHook("agent.turn.after", async (turn, context) => {
    const destination = current;
    if (!destination) return;
    const messages = await notificationMessages(turn, context);
    if (!messages.length) return;
    const base = turn.turnId
      ? createHash("sha256").update(JSON.stringify([turn.agent.id, turn.turnId])).digest("hex").slice(0, 40)
      : randomUUID();
    for (const [index, part] of messages.entries()) {
      const id = turn.turnId
        ? createHash("sha256").update(JSON.stringify([turn.agent.id, turn.turnId, index])).digest("hex").slice(0, 40)
        : `${base}-${index}`;
      if (stopped || destination !== current) break;
      let receipt;
      try {
        receipt = await destination.send(part, id, context.signal);
      } catch (error) {
        console.error(error instanceof DeliveryError ? error.message : "飞书任务通知未能送达。");
        break;
      }
      try {
        destination.replies?.record(receipt, turn.agent.id);
      } catch {
        console.error("飞书卡片已发送，会话关联保存失败。");
      }
    }
  });
  return () => {
    stopped = true;
    removeHook();
    current?.replies?.stop();
  };
}
