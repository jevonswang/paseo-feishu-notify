import type { PluginClientContext } from "@getpaseo/plugin/client";
import { messages, NotificationSettings } from "./client/settings";

export default function contribute(client: PluginClientContext) {
  return client.addSettingsScreen({
    id: "settings",
    title: messages.message("title"),
    icon: "Bell",
    Component: NotificationSettings,
  });
}
