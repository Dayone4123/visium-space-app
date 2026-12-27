declare const Deno: any;

import { fetchMaxApi } from "./maxHttpClient.ts";
import { isMaxNotificationEnabled } from "./maxNotificationFilters.ts";

export const MAX_OUTBOUND_ENV = "MAX_OUTBOUND";
export const MAX_OUTBOUND_PAUSE_LOG = "max outbound paused";
const MAX_API_BASE = "https://platform-api2.max.ru";
const SITE_URL = (Deno.env.get("MAX_SITE_URL") || "https://vizium-space.ru").replace(/\/+$/, "");
const FETCH_TIMEOUT_MS = 12000;

type MaxAdmin = {
  from: (table: string) => any;
  rpc: (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
};

type MaxPayload = {
  category?: unknown;
  title?: unknown;
  projectId?: unknown;
  tab?: unknown;
  fileId?: unknown;
  fileVersionId?: unknown;
  focus?: unknown;
  itemNames?: unknown;
  actorName?: unknown;
  actorRole?: unknown;
  supportBody?: unknown;
  contactInfo?: unknown;
};

export const maxOutboundEnabled = (raw: string | null | undefined) => raw === "on";
export const readMaxOutboundEnabled = () => maxOutboundEnabled(Deno.env.get(MAX_OUTBOUND_ENV));

const TAB_LABELS: Record<string, string> = {
  ABOUT: "Об объекте", MEASUREMENTS: "Замеры", QUESTIONNAIRE: "Анкета", CONTRACT: "Договор",
  LAYOUTS: "Планировки", VISUALIZATIONS: "Визуализации", DRAWINGS: "Чертежи",
  PROCUREMENT: "Комплектация", FINAL_PROJECT: "Итоговый проект", OTHER: "Прочие файлы",
  ACTIVITY_LOG: "Журнал работы", CONTACT: "Связь с дизайнером",
};

const emojiFor = (category: string) => ({
  FILE: "📄", COMMENT: "💬", CHAT: "📩", SUPPORT: "🆘", DELETION: "🛑",
  CONTACT: "📬", PROJECT: "📌",
}[category] || "🔔");

const safeLabel = (value: unknown, max = 240) => String(value || "")
  .replace(/[\u0000-\u001f\u007f]/g, " ")
  .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[контакт скрыт]")
  .replace(/(?:\+?7|8)[\s().-]*\d(?:[\s().-]*\d){9}/g, "[контакт скрыт]")
  .replace(/(?:https?:\/\/)?(?:t\.me|max\.ru)\/@?[A-Za-z0-9_]{3,64}/gi, "[контакт скрыт]")
  .replace(/@[A-Za-z0-9_]{3,64}/g, "[контакт скрыт]")
  .replace(/\s+/g, " ")
  .trim()
  .slice(0, max);

const supportText = (value: unknown, max: number) => String(value || "")
  .replace(/\r\n?/g, "\n")
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
  .replace(/[ \t]+/g, " ")
  .replace(/\n{3,}/g, "\n\n")
  .trim()
  .slice(0, max);

const fetchWithTimeout = async (url: string, init: RequestInit) => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetchMaxApi(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
};

const formatMessage = (payload: MaxPayload, projectName: string) => {
  const category = safeLabel(payload.category, 80);
  const title = safeLabel(payload.title, 200) || "Новое событие";
  const lines = [`${emojiFor(category)} ${title}`];
  const actorName = safeLabel(payload.actorName, 200);
  const rawRole = safeLabel(payload.actorRole, 40).toUpperCase();
  const actorRole = rawRole === "DESIGNER" ? "Дизайнер" : rawRole === "CLIENT" ? "Клиент" : rawRole === "ADMIN" ? "Администратор" : "Участник";
  if (actorName) lines.push(`${actorRole}: ${actorName}`);
  const project = safeLabel(projectName, 240);
  if (project) lines.push(`Проект: ${project}`);
  const names = Array.isArray(payload.itemNames)
    ? payload.itemNames.map((item) => safeLabel(item, 180)).filter(Boolean).slice(0, 5)
    : [];
  if (names.length) lines.push(`${names.length === 1 ? "Файл" : "Файлы"}: ${names.join(", ")}`);
  const tab = TAB_LABELS[safeLabel(payload.tab, 80)];
  if (tab) lines.push(`Раздел: ${tab}`);
  if (category === "SUPPORT") {
    const contact = supportText(payload.contactInfo, 500);
    const body = supportText(payload.supportBody, 2400);
    if (contact) lines.push(`Контакт для ответа: ${contact}`);
    if (body) lines.push(`Сообщение:\n${body}`);
  }
  lines.push("Подробности доступны в пространстве ВИЗИУМ.");
  return lines.join("\n\n").slice(0, 4000);
};

export const dispatchMaxNotification = async (
  admin: MaxAdmin,
  eventType: string,
  entityKey: string,
  recipientId: string,
  payload: MaxPayload,
) => {
  if (!readMaxOutboundEnabled()) {
    console.log(MAX_OUTBOUND_PAUSE_LOG);
    return "paused";
  }

  const token = String(Deno.env.get("MAX_BOT_TOKEN") || "").trim();
  if (!token) {
    console.error("MAX_BOT_TOKEN is empty");
    return "unconfigured";
  }

  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("max_user_id, blocked_at")
    .eq("id", recipientId)
    .maybeSingle();
  if (profileError) throw profileError;
  if (profile?.blocked_at) return "access_revoked";
  const maxUserId = String(profile?.max_user_id || "").trim();
  if (!/^\d{1,20}$/.test(maxUserId)) return "not_linked";

  const { data: claim, error: claimError } = await admin.rpc("claim_max_dispatch", {
    p_event_type: eventType,
    p_entity_key: entityKey,
    p_recipient_user_id: recipientId,
  });
  if (claimError) throw claimError;
  if (claim !== "claimed") return String(claim || "skipped");

  // Fail open if preferences cannot be read: a settings outage must not silently
  // suppress operational notifications. A claimed filtered event is finalized so
  // a later retry cannot deliver an old notification after the filter changes.
  const { data: preferences, error: preferencesError } = await admin
    .from("max_notification_preferences")
    .select("disabled_categories")
    .eq("user_id", recipientId)
    .maybeSingle();
  if (!preferencesError && !isMaxNotificationEnabled(preferences?.disabled_categories, eventType, payload.category)) {
    await admin.rpc("mark_max_dispatch", {
      p_event_type: eventType,
      p_entity_key: entityKey,
      p_recipient_user_id: recipientId,
      p_status: "sent",
      p_last_error: null,
    });
    return "filtered";
  }

  let projectName = "";
  const projectId = String(payload.projectId || "").trim();
  if (/^[0-9a-f-]{36}$/i.test(projectId)) {
    const { data } = await admin.from("projects").select("name").eq("id", projectId).maybeSingle();
    projectName = String(data?.name || "");
  }

  let actionUrl = SITE_URL;
  if (/^[0-9a-f-]{36}$/i.test(projectId)) {
    const fileId = String(payload.fileId || "").trim();
    const fileVersionId = String(payload.fileVersionId || "").trim();
    const { data: permitted, error: accessError } = await admin.rpc("can_receive_max_project_target", {
      p_recipient: recipientId, p_project: projectId,
      p_tab: safeLabel(payload.tab, 80) || "ABOUT",
      p_file: /^[0-9a-f-]{36}$/i.test(fileId) ? fileId : null,
      p_version: /^[0-9a-f-]{36}$/i.test(fileVersionId) ? fileVersionId : null,
    });
    if (accessError || permitted !== true) {
      await admin.rpc("mark_max_dispatch", {
        p_event_type: eventType,
        p_entity_key: entityKey,
        p_recipient_user_id: recipientId,
        p_status: accessError ? "failed" : "sent",
        p_last_error: accessError ? "target_access_error" : null,
      });
      return accessError ? "failed" : "access_revoked";
    }
    const focus = String(payload.focus || "").trim();
    const { data: link, error: linkError } = await admin
      .from("app_deep_links")
      .upsert({
        recipient_user_id: recipientId,
        event_type: eventType,
        entity_key: entityKey,
        project_id: projectId,
        tab: safeLabel(payload.tab, 80) || null,
        file_id: /^[0-9a-f-]{36}$/i.test(fileId) ? fileId : null,
        file_version_id: /^[0-9a-f-]{36}$/i.test(fileVersionId) ? fileVersionId : null,
        focus: ["material", "review", "remarks", "questionnaire", "chat"].includes(focus) ? focus : null,
      }, { onConflict: "recipient_user_id,event_type,entity_key" })
      .select("id")
      .single();
    if (linkError || !link?.id) {
      await admin.rpc("mark_max_dispatch", {
        p_event_type: eventType,
        p_entity_key: entityKey,
        p_recipient_user_id: recipientId,
        p_status: "failed",
        p_last_error: "deep_link_error",
      });
      return "failed";
    }
    actionUrl = `${SITE_URL}/#/open/${link.id}`;
  }
  let status: "sent" | "failed" = "failed";
  let lastError = "network_error";
  try {
    const response = await fetchWithTimeout(
      `${MAX_API_BASE}/messages?user_id=${encodeURIComponent(maxUserId)}&disable_link_preview=true`,
      {
        method: "POST",
        headers: { Authorization: token, "Content-Type": "application/json" },
        body: JSON.stringify({
          text: formatMessage(payload, projectName),
          attachments: [{
            type: "inline_keyboard",
            payload: { buttons: [[{ type: "link", text: "Открыть пространство", url: actionUrl }]] },
          }],
        }),
      },
    );
    if (response.ok) {
      status = "sent";
      lastError = "";
    } else {
      lastError = `http_${response.status}`;
    }
  } catch (error) {
    lastError = error instanceof DOMException && error.name === "AbortError" ? "timeout" : "network_error";
  }

  await admin.rpc("mark_max_dispatch", {
    p_event_type: eventType,
    p_entity_key: entityKey,
    p_recipient_user_id: recipientId,
    p_status: status,
    p_last_error: lastError || null,
  });
  return status;
};
