import { readFile } from "node:fs/promises";
import { homedir, hostname } from "node:os";
import { join, resolve } from "node:path";
import type { PluginHookContext, PluginHookPayload } from "@getpaseo/plugin/server";

type Turn = PluginHookPayload<"agent.turn.after">;

const MAX_BODY_CHARS = 3000;
const MAX_FIELD_CHARS = 200;

function excerpt(value: string, limit: number) {
  const chars = Array.from(value);
  if (chars.length <= limit) return value;
  return chars.slice(0, limit - 1).join("") + "…";
}

function paseoHome() {
  const raw = process.env.PASEO_HOME ?? "~/.paseo";
  if (raw === "~") return homedir();
  if (raw.startsWith("~/")) return join(homedir(), raw.slice(2));
  return resolve(raw);
}

async function readTurn(turn: Turn, context: PluginHookContext) {
  try {
    const page = await context.paseo.agents.ref(turn.agent.id).timeline.refetch({
      direction: "tail",
      limit: 1,
      wholeTurns: true,
    });
    if (page.error) return {};
    const title = page.agent?.title?.trim() || undefined;
    if (!turn.turnId) return { title };
    const instructions: string[] = [];
    let reply: string | undefined;
    for (const entry of page.entries) {
      if (entry.turnId !== turn.turnId) continue;
      if (entry.item.type === "user_message") {
        const text = entry.item.text.trim();
        if (text) instructions.push(text);
      } else if (entry.item.type === "assistant_message") {
        const text = entry.item.text.trim();
        if (text) reply = text;
      }
    }
    return { instruction: instructions.join("\n\n"), reply, title };
  } catch {
    return {};
  }
}

async function conversationTitle(agent: Turn["agent"], { paseo }: PluginHookContext, timelineTitle?: string) {
  if (timelineTitle) return timelineTitle;
  try {
    const current = await paseo.agents.ref(agent.id).refresh();
    const title = current?.agent?.title?.trim();
    if (title) return title;
  } catch {
    // Fall back to the title carried by the hook payload.
  }
  return agent.title?.trim() || undefined;
}

async function storedRecord(file: string, key: string, id: string) {
  try {
    const raw = await readFile(join(paseoHome(), "projects", file), "utf8");
    const records: unknown = JSON.parse(raw);
    if (!Array.isArray(records)) return;
    return records.find(
      (item): item is Record<string, unknown> =>
        typeof item === "object" && item !== null && item[key] === id,
    );
  } catch {
    // The local registry may be unavailable.
    return undefined;
  }
}

function storedName(value: unknown) {
  return typeof value === "string" ? value.trim() : undefined;
}

async function workspaceInfo(agent: Turn["agent"], { paseo }: PluginHookContext) {
  if (!agent.workspaceId) return {};
  let workspace;
  try {
    workspace = await paseo.workspaces.ref(agent.workspaceId).refresh();
  } catch {
    // Fall back to the stored workspace and project records.
  }
  const apiTitle = workspace?.title?.trim();
  // A checkout's workspace displayName can be its Git branch.
  let name = workspace?.projectCustomName?.trim() || workspace?.projectDisplayName?.trim();
  if (apiTitle && name) return { title: apiTitle, name };

  const stored = await storedRecord("workspaces.v2.json", "workspaceId", agent.workspaceId);
  const title = apiTitle || storedName(stored?.title);
  const projectId = workspace ? workspace.projectId : storedName(stored?.projectId);
  if (!name && projectId) {
    const project = await storedRecord("projects.json", "projectId", projectId);
    name = storedName(project?.customName) || storedName(project?.displayName);
  } else if (!name) {
    name = storedName(stored?.displayName) || workspace?.name?.trim();
  }
  return { title, name };
}

function formatTime(date: Date) {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      ...(zone ? { timeZone: zone } : {}),
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(date);
    const value = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((part) => part.type === type)?.value ?? "";
    const stamp = `${value("year")}-${value("month")}-${value("day")} ${value("hour")}:${value("minute")}:${value("second")}`;
    return zone ? `${stamp}（${zone}）` : stamp;
  } catch {
    return date.toLocaleString("zh-CN", { hour12: false });
  }
}

function splitText(text: string, limit: number) {
  const chars = Array.from(text);
  if (!chars.length) return [""];
  const chunks: string[] = [];
  let start = 0;
  while (start < chars.length) {
    const end = Math.min(start + limit, chars.length);
    if (end === chars.length) {
      chunks.push(chars.slice(start, end).join(""));
      break;
    }
    let cut = end;
    const earliest = start + Math.floor(limit / 2);
    for (let index = end - 1; index >= earliest; index--) {
      if (chars[index] === "\n") {
        cut = index + 1;
        break;
      }
    }
    chunks.push(chars.slice(start, cut).join(""));
    start = cut;
  }
  return chunks;
}

export interface NotificationPart {
  status: string;
  tone: "success" | "error" | "info";
  title: string;
  computer: string;
  workspace: string;
  time: string;
  part: number;
  total: number;
  body: string;
}

interface Notification {
  status: "已完成" | "执行失败";
  tone: "success" | "error";
  title: string;
  computer: string;
  workspace: string;
  time: string;
  instruction?: string;
  reply?: string;
  error?: string;
}

function render(details: Notification): NotificationPart[] {
  const sections = [`**💬 我的指令**\n${details.instruction || "（无法读取本轮指令）"}`];
  if (details.reply) sections.push(`**🤖 回复**\n${details.reply}`);
  if (details.error) sections.push(`**⚠️ 失败原因**\n${details.error}`);
  if (!details.reply && !details.error) {
    sections.push("**🤖 回复**\n（无文字回复，请在 Paseo 中查看本轮详情。）");
  }
  const body = sections.join("\n\n");
  const bodies = splitText(body, MAX_BODY_CHARS);
  return bodies.map((chunk, index) => ({
    status: details.status,
    tone: details.tone,
    title: details.title,
    computer: details.computer,
    workspace: details.workspace,
    time: details.time,
    part: index + 1,
    total: bodies.length,
    body: chunk,
  }));
}

export async function notificationMessages(turn: Turn, context: PluginHookContext): Promise<NotificationPart[]> {
  const { agent, outcome } = turn;
  if (outcome.kind === "canceled" || agent.background || agent.parentAgentId) return [];

  const turnData = await readTurn(turn, context);
  const workspace = await workspaceInfo(agent, context);
  const conversation = await conversationTitle(agent, context, turnData.title);
  const details: Notification = {
    status: outcome.kind === "failed" ? "执行失败" : "已完成",
    tone: outcome.kind === "failed" ? "error" : "success",
    title: excerpt(workspace.title || conversation || `${agent.provider} · ${agent.id.slice(0, 8)}`, MAX_FIELD_CHARS),
    computer: excerpt(hostname() || "未知", 80),
    workspace: excerpt(workspace.name || agent.cwd || agent.workspaceId || "未知", MAX_FIELD_CHARS),
    time: formatTime(new Date()),
    instruction: turnData.instruction,
    reply: turnData.reply,
  };
  if (outcome.kind === "failed") {
    details.error = outcome.error.message?.trim() || "未知错误";
  }
  return render(details);
}
