import { setTimeout as delay } from "node:timers/promises";
import type { Configuration } from "../shared/rpc";
import type { NotificationPart } from "./result";

const tokenUrl = "https://accounts.feishu.cn/oauth/v3/token";
const messageUrl = "https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=email";

export class DeliveryError extends Error {}
class CardRejected extends DeliveryError {}

export interface MessageReceipt {
  message_id?: string;
  chat_id?: string;
}

// React Native's global declarations omit these Node static methods.
const signals = AbortSignal as typeof AbortSignal & {
  timeout(ms: number): AbortSignal;
  any(signals: AbortSignal[]): AbortSignal;
};

async function post(url: string, body: object, signal: AbortSignal, token?: string) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, {
      method: "POST",
      redirect: "error",
      signal: signals.any([signal, signals.timeout(4500)]),
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: JSON.stringify(body),
    }).catch(() => null);
    if (!response || response.status === 429 || response.status >= 500) {
      if (attempt) throw new DeliveryError("飞书服务暂时不可用，请检查网络或稍后重试。");
      await delay(1100, undefined, { signal });
      continue;
    }
    const result = await response.json() as {
      code?: number;
      msg?: string;
      access_token?: string;
      expires_in?: number;
      data?: MessageReceipt;
    };
    if (response.ok && result.code === 0) return result;
    const code = typeof result.code === "number" ? result.code : response.status;
    if (code === 230099) {
      const detail = result.msg?.match(/ErrCode:\s*(\d+)/)?.[1];
      throw new CardRejected("飞书卡片创建失败，错误码 230099" + (detail ? "/" + detail : "") + "。");
    }
    if (code === 99991672 || code === 20068) {
      throw new DeliveryError("请在飞书开通并发布「以应用的身份发消息」权限。");
    }
    const hint = token ? "请核对收件邮箱、应用可用范围和发消息权限。" : "请核对 App ID、App Secret 和应用状态。";
    throw new DeliveryError("飞书返回 " + code + "，" + hint);
  }
}

function sanitize(value: string) {
  // Keep model-generated Feishu mention tags as text when rendering Markdown.
  return value.replace(/<\/?at(?=[\s/>])/gi, (tag) => "&lt;" + tag.slice(1));
}

function notificationCard(part: NotificationPart) {
  const elements = [
    { tag: "markdown", content: `**会话标题**\n${sanitize(part.title)}` },
  ];
  const meta: string[] = [];
  if (part.computer) meta.push(`**💻 电脑**：${sanitize(part.computer)}`);
  if (part.workspace) meta.push(`**📁 工作区**：${sanitize(part.workspace)}`);
  if (part.time) meta.push(`**🕒 时间**：${sanitize(part.time)}`);
  if (meta.length) elements.push({ tag: "markdown", content: meta.join("\n") });
  elements.push({ tag: "markdown", content: sanitize(part.body) });
  const suffix = part.total > 1 ? `（${part.part}/${part.total}）` : "";
  return {
    schema: "2.0",
    config: { update_multi: true },
    header: {
      title: { tag: "plain_text", content: "Paseo 任务通知" },
      subtitle: { tag: "plain_text", content: `${part.status}${suffix}` },
      template: part.tone === "error" ? "red" : part.tone === "info" ? "blue" : "green",
    },
    body: {
      padding: "8px 12px",
      vertical_spacing: "6px",
      elements,
    },
  };
}

export function createSender(config: Configuration) {
  let token = "";
  let refreshAt = 0;
  return async (part: NotificationPart | string, uuid: string, signal = signals.timeout(15000)) => {
    if (!token || Date.now() >= refreshAt) {
      const auth = await post(tokenUrl, {
        grant_type: "client_credentials",
        client_id: config.appId,
        client_secret: config.appSecret,
      }, signal);
      if (!auth.access_token) throw new DeliveryError("飞书未返回应用访问凭证。");
      token = auth.access_token;
      refreshAt = Date.now() + ((auth.expires_in ?? 0) - 60) * 1000;
    }
    const deliver = (type: "text" | "interactive", content: object, id: string) => post(messageUrl, {
      receive_id: config.email,
      msg_type: type,
      content: JSON.stringify(content),
      uuid: id,
    }, signal, token);
    try {
      if (typeof part === "string") return (await deliver("text", { text: part }, uuid)).data;
      const card = notificationCard(part);
      const result = await deliver("interactive", card, uuid).catch((error) => {
        if (!(error instanceof CardRejected)) throw error;
        console.warn(error.message + "改用文字发送本段通知。");
        const text = [
          card.header.title.content + " · " + card.header.subtitle.content,
          ...card.body.elements.map((element) => element.content),
        ].join("\n\n");
        return deliver("text", { text }, uuid + "-text");
      });
      return result.data;
    } catch (error) {
      token = "";
      throw error;
    }
  };
}
