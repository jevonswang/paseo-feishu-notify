import { useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { defineTranslations, type PluginSurfaceProps, useRpc, useTranslation } from "@getpaseo/plugin/client";
import {
  SettingsAction, SettingsCard, SettingsInput, SettingsRow, SettingsSection,
  type SettingsInputHandle,
} from "@getpaseo/plugin/client/ui";
import { activate, configuration, readDestination } from "../shared/rpc";

export const messages = defineTranslations({
  resources: {
    en: {
      title: "Feishu Connect",
      section: "Feishu direct messages",
      loading: "Loading settings…",
      loadFailed: "Could not load settings",
      retry: "Retry",
      enabled: "Enabled · {{email}}",
      unconfigured: "Set up notifications",
      summary: "Feishu receives the title, host, workspace, time, prompt and reply or error for each top-level turn.",
      credentials: "Find both values in Feishu under Credentials & Basic Info.",
      secret: "App secret",
      replaceSecret: "Re-enter to save changes",
      email: "Recipient email",
      emailHint: "This Feishu account can send instructions to your Paseo agents.",
      invalid: "Check the App ID, App Secret and Feishu email address.",
      saveFailed: "Could not confirm the save. Reopen settings to check.",
      test: "Send a test message",
      tested: "Test sent · Notifications enabled",
      testHint: "Settings are saved on this host after Feishu accepts the test message.",
      send: "Test and enable",
      sending: "Sending…",
      setup: "Enable replies",
      setupHint: "In Feishu, enable a persistent connection, subscribe to im.message.receive_v1 and publish the app.",
      usage: "Continue a conversation",
      usageHint: "Reply to a task card to select a chat. Send text to follow up, or reply to another card to switch chats.",
    },
    zh: {
      title: "飞书任务助手",
      section: "飞书私聊",
      loading: "正在读取通知设置…",
      loadFailed: "无法读取通知设置",
      retry: "重试",
      enabled: "已启用 · {{email}}",
      unconfigured: "待配置",
      summary: "每轮顶层会话结束后，机器人会把会话标题、电脑、工作区、时间、指令、回复或错误信息发到飞书。",
      credentials: "在飞书开发者后台的「凭证与基础信息」中获取 App ID 和 App Secret。",
      secret: "应用密钥",
      replaceSecret: "修改设置时重新填写",
      email: "收件邮箱",
      emailHint: "填写飞书绑定的企业邮箱。该账号能在私聊中向 Paseo 发送指令。",
      invalid: "请核对 App ID、App Secret 和飞书账号邮箱。",
      saveFailed: "无法确认保存结果，请重新打开设置页查看。",
      test: "发送一条测试消息",
      tested: "测试消息已发送，通知已启用",
      testHint: "飞书接收测试消息后，设置会保存在本机。",
      send: "测试并启用",
      sending: "发送中…",
      setup: "开启回复",
      setupHint: "启用后，在飞书开发者后台选择「使用长连接接收事件」，订阅 im.message.receive_v1 并发布应用版本。",
      usage: "继续对话",
      usageHint: "回复任务卡片选中会话，之后直接发文字即可追问。回复另一张卡片可以切换会话。",
    },
  },
});

export function NotificationSettings({ host }: PluginSurfaceProps) {
  const { t } = useTranslation(messages);
  const read = useRpc(readDestination);
  const save = useRpc(activate);
  const current = useQuery({
    queryKey: ["paseo-feishu-notify", host.id],
    queryFn: () => read({}),
    retry: false,
  });
  const appId = useRef<SettingsInputHandle>(null);
  const secret = useRef<SettingsInputHandle>(null);
  const email = useRef<SettingsInputHandle>(null);
  const [error, setError] = useState<string>();
  const [tested, setTested] = useState(false);
  function edited() {
    setError(undefined);
    setTested(false);
  }
  const submit = useMutation({
    retry: false,
    mutationFn: async () => {
      const draft = configuration.safeParse({
        appId: appId.current?.getText(),
        appSecret: secret.current?.getText(),
        email: email.current?.getText(),
      });
      if (!draft.success) return { error: t("invalid") };
      return save(draft.data);
    },
    onSuccess: async (result) => {
      if (result.error) {
        setError(result.error);
        return;
      }
      secret.current?.replaceText("");
      setError(undefined);
      setTested(true);
      await current.refetch();
    },
    onError: () => setError(t("saveFailed")),
  });

  if (current.isPending) return <SettingsRow label={t("loading")} />;
  if (current.isError) {
    return <SettingsAction label={t("loadFailed")} actionLabel={t("retry")} onPress={() => void current.refetch()} />;
  }
  const destination = current.data;
  return (
    <SettingsSection title={t("section")}>
      <SettingsCard>
        <SettingsRow
          label={destination ? t("enabled", { email: destination.email }) : t("unconfigured")}
          hint={t("summary")}
        />
        <SettingsInput label="App ID" initialValue={destination?.appId} placeholder="cli_…"
          ref={appId} onChangeText={edited} disabled={submit.isPending} />
        <SettingsInput label="App Secret" hint={t("credentials")}
          placeholder={destination ? t("replaceSecret") : t("secret")} secureTextEntry
          ref={secret} onChangeText={edited} disabled={submit.isPending} />
        <SettingsInput label={t("email")} hint={t("emailHint")}
          initialValue={destination?.email} placeholder="name@example.com"
          ref={email} onChangeText={edited} disabled={submit.isPending} />
        <SettingsAction
          label={tested ? t("tested") : t("test")}
          hint={t("testHint")}
          actionLabel={submit.isPending ? t("sending") : t("send")}
          error={error} disabled={submit.isPending} onPress={() => submit.mutate()}
        />
      </SettingsCard>
      <SettingsCard>
        <SettingsRow label={t("setup")} hint={t("setupHint")} />
        <SettingsRow label={t("usage")} hint={t("usageHint")} />
      </SettingsCard>
    </SettingsSection>
  );
}
