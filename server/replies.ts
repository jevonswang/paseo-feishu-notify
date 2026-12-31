import { createHash } from "node:crypto";
import { chmodSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import type { EventHandles } from "@larksuiteoapi/node-sdk";
import type { Configuration } from "../shared/rpc";
import type { createSender, MessageReceipt } from "./feishu";
import { sendToAgent } from "./paseo";

type Incoming = Parameters<NonNullable<EventHandles["im.message.receive_v1"]>>[0];
type Pending = {
  rowid: number;
  id: string;
  chat: string;
  sender: string;
  sentAt: number;
  quoted: number;
  agent: string | null;
  prompt: string;
};

export function startReplies(home: string, directory: string, config: Configuration, send: ReturnType<typeof createSender>) {
  // The SDK reads its own package.json via __dirname, which Paseo's bundle does not define.
  const host = JSON.parse(readFileSync(join(home, "config.json"), "utf8"));
  const pluginPath = host.plugins["paseo-feishu-notify"].path;
  const requirePlugin = createRequire(join(pluginPath, "package.json"));
  const { EventDispatcher, WSClient } = requirePlugin("@larksuiteoapi/node-sdk") as typeof import("@larksuiteoapi/node-sdk");
  const { appId, appSecret, email } = config;
  const destination = createHash("sha256").update(JSON.stringify([appId, email])).digest("hex");
  const file = join(directory, "replies-" + destination + ".sqlite");
  const db = new DatabaseSync(file);
  chmodSync(file, 0o600);
  db.exec(`
    CREATE TABLE IF NOT EXISTS cards (id TEXT PRIMARY KEY, chat TEXT NOT NULL, agent TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS card_chat ON cards(chat);
    CREATE TABLE IF NOT EXISTS inbox (
      id TEXT PRIMARY KEY, chat TEXT NOT NULL, sender TEXT NOT NULL, sentAt INTEGER NOT NULL,
      quoted INTEGER NOT NULL, agent TEXT, prompt TEXT
    );
    CREATE INDEX IF NOT EXISTS switches ON inbox(chat, sender, sentAt) WHERE quoted = 1;
    CREATE INDEX IF NOT EXISTS pending ON inbox(id) WHERE prompt IS NOT NULL;
  `);
  const controller = new AbortController();
  const { signal } = controller;
  const card = db.prepare("SELECT agent FROM cards WHERE chat = ? AND id = ?");
  const selected = db.prepare(`
    SELECT agent FROM inbox WHERE chat = ? AND sender = ? AND quoted = 1 AND (sentAt, rowid) < (?, ?)
    ORDER BY sentAt DESC, rowid DESC LIMIT 1
  `);
  const next = db.prepare("SELECT rowid, * FROM inbox WHERE prompt IS NOT NULL ORDER BY sentAt, rowid LIMIT 1");
  let busy = false;
  let waitForQuotesUntil = 0;

  async function dispatch(item: Pending) {
    if (!item.quoted && !item.agent) {
      const target = selected.get(item.chat, item.sender, item.sentAt, item.rowid);
      if (typeof target?.agent === "string") {
        // Pin the destination before dispatch so an interrupted send retries on the same agent.
        item.agent = target.agent;
        db.prepare("UPDATE inbox SET agent = ? WHERE id = ?").run(item.agent, item.id);
      }
    }
    if (!item.agent) {
      if (item.quoted) return "找不到这条引用对应的会话。请长按一张新的任务卡片，点「回复」并重新发送问题。";
      return "还没选中会话。请长按想继续的任务卡片，点「回复」并发送问题。之后直接发文字就能接着聊，切换会话时再引用另一张卡片。";
    }
    try {
      const accepted = await sendToAgent(home, item.agent, item.prompt, item.id, signal);
      if (!accepted) return "该会话已归档或已删除，请回复另一张任务卡片。";
    } catch {
      return "无法确认 Paseo 是否收到这条消息，请先查看原会话。";
    }
  }

  async function drain() {
    if (busy) return;
    busy = true;
    try {
      while (!signal.aborted) {
        const remaining = waitForQuotesUntil - Date.now();
        if (remaining > 0) {
          await delay(remaining, undefined, { signal });
          continue;
        }
        const item = next.get() as Pending | undefined;
        if (!item) break;
        const hint = await dispatch(item);
        if (signal.aborted) break;
        if (hint) {
          const uuid = createHash("sha256").update(item.id).digest("hex").slice(0, 40);
          await send(hint, uuid, signal).catch(() => console.error("飞书回复提示发送失败。"));
        }
        // Keep the message ID for deduplication and the selection for follow-ups.
        if (!signal.aborted) db.prepare("UPDATE inbox SET prompt = NULL WHERE id = ?").run(item.id);
      }
    } catch {
      if (!signal.aborted) console.error("飞书回复队列读取或更新失败。");
    } finally {
      busy = false;
    }
  }

  function receive({ app_id, sender, message }: Incoming) {
    const user = sender?.sender_id?.open_id;
    if (signal.aborted || app_id !== appId || !user || sender.sender_type !== "user") return;
    if (message?.chat_type !== "p2p" || message.message_type !== "text") return;
    const { chat_id: chat, message_id: id, parent_id: parent, root_id: root } = message;
    const sentAt = Number(message.create_time);
    if (!chat || !id || !Number.isSafeInteger(sentAt)) return;
    // Only the one-to-one chat reached by sending to the configured email can issue commands.
    if (!db.prepare("SELECT 1 FROM cards WHERE chat = ?").get(chat)) return;
    const owner = db.prepare("SELECT sender FROM inbox WHERE chat = ? LIMIT 1").get(chat);
    if (owner && owner.sender !== user) return;
    let text: unknown;
    try {
      text = JSON.parse(message.content).text;
    } catch {
      return;
    }
    if (typeof text !== "string" || !text.trim()) return;

    // An unknown quote clears the selection. Never route it to an unrelated active task.
    const reference = parent || root;
    let target = reference ? card.get(chat, reference) : undefined;
    if (!target && root && root !== reference) target = card.get(chat, root);
    const { changes } = db.prepare(`
      INSERT OR IGNORE INTO inbox (id, chat, sender, sentAt, quoted, agent, prompt)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, chat, user, sentAt, reference ? 1 : 0, target?.agent ?? null, text.trim());
    if (!changes) return;
    // Feishu may deliver a quick follow-up just before the quote that selected its agent.
    if (!reference) waitForQuotesUntil = Date.now() + 350;
    void drain();
  }

  const logger = { error() {}, warn() {}, info() {}, debug() {}, trace() {} };
  const dispatcher = new EventDispatcher({ logger }).register({ "im.message.receive_v1": receive });
  const online = () => console.log("飞书私聊长连接已建立。");
  const failed = () => console.error("飞书私聊长连接失败，请检查网络、应用凭据和事件订阅。");
  const socket = new WSClient({
    appId, appSecret, logger, handshakeTimeoutMs: 15000,
    onReady: online, onReconnected: online, onError: failed,
    onReconnecting: () => console.log("飞书私聊长连接正在重连。"),
  });
  void socket.start({ eventDispatcher: dispatcher }).catch(failed);
  void drain();
  return {
    record(receipt: MessageReceipt | undefined, agentId: string) {
      if (signal.aborted) return;
      if (!receipt?.message_id || !receipt.chat_id) {
        console.error("飞书未返回完整的消息回执，该卡片无法关联会话。");
        return;
      }
      db.prepare("INSERT OR IGNORE INTO cards (id, chat, agent) VALUES (?, ?, ?)")
        .run(receipt.message_id, receipt.chat_id, agentId);
    },
    stop() {
      controller.abort();
      socket.close({ force: true });
      db.close();
    },
  };
}
