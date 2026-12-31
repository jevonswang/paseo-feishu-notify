import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHostClient, parseHostTarget } from "@getpaseo/client/node";

// A WebSocket event arrives outside the lifetime of a Paseo hook or RPC.
export async function sendToAgent(home: string, agentId: string, text: string, messageId: string, signal: AbortSignal) {
  const { ownerEndpoint } = JSON.parse(readFileSync(join(home, "paseo.pid"), "utf8"));
  if (typeof ownerEndpoint !== "string" || parseHostTarget(ownerEndpoint).kind !== "socket") {
    throw new Error("Paseo 本地连接尚未就绪。");
  }
  const client = createHostClient(ownerEndpoint, {
    clientId: "paseo-feishu-notify",
    clientType: "cli",
    capabilities: { projectless_workspaces: true },
    connectTimeoutMs: 5000,
    reconnect: { enabled: false },
    logger: { debug() {}, info() {}, warn() {}, error() {} },
  });
  try {
    await client.connect();
    const snapshot = await client.fetchAgent({ agentId, timeout: 5000 });
    if (signal.aborted || !snapshot || snapshot.agent.archivedAt) return false;
    await client.sendMessage(agentId, text, {
      messageId: "feishu:" + messageId,
      activeTurnBehavior: "queue",
    });
    return true;
  } finally {
    await client.close();
  }
}
