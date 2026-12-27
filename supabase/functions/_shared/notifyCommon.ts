import { corsHeadersFor } from "./cors.ts";
import { readTelegramOutboundEnabled, TELEGRAM_OUTBOUND_PAUSE_LOG } from "./telegramOutbound.ts";
import { dispatchMaxNotification } from "./maxOutbound.ts";

export { TELEGRAM_OUTBOUND_PAUSE_LOG, readTelegramOutboundEnabled };

declare const Deno: any;

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isMarkedTelegramEvent = (details: unknown) => {
  if (!details || typeof details !== "object" || Array.isArray(details)) return false;
  return Number((details as { telegram_event_version?: unknown }).telegram_event_version) === 1;
};

export const markedEventRecipientId = (details: unknown) => {
  if (!details || typeof details !== "object" || Array.isArray(details)) return null;
  const raw = String((details as { telegram_recipient_user_id?: unknown }).telegram_recipient_user_id || "").trim();
  return UUID_RE.test(raw) ? raw : null;
};

export const markedEventStudioName = (details: unknown) => {
  if (!details || typeof details !== "object" || Array.isArray(details)) return "";
  const row = details as { studio_name?: unknown; name?: unknown };
  return String(row.studio_name || row.name || "").trim();
};

export const markedEventRole = (details: unknown) => {
  if (!details || typeof details !== "object" || Array.isArray(details)) return "";
  return String((details as { role?: unknown }).role || "").trim();
};

export const markedEventScheduledAt = (details: unknown) => {
  if (!details || typeof details !== "object" || Array.isArray(details)) return "";
  return String((details as { scheduled_at?: unknown }).scheduled_at || "").trim();
};

export const formatScheduledRu = (iso?: string | null) => {
  const raw = String(iso || "").trim();
  if (!raw) return "";
  const at = new Date(raw);
  if (Number.isNaN(at.getTime())) return "";
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Europe/Moscow",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  }).format(at);
};
export const BODY_MAX = 3200;
/** Existing admin-broadcast sentinel from notify-support-message. One dispatch row, not per admin chat. */
export const ADMIN_FANOUT_RECIPIENT = "00000000-0000-0000-0000-000000000001";

export const FILE_NOTIFY_FORBIDDEN = new Set([
  "userId",
  "recipient",
  "recipientId",
  "chatId",
  "message",
  "title",
  "projectId",
  "projectName",
  "url",
  "user_id",
  "recipient_id",
  "chat_id",
  "project_id",
  "category",
  "tab",
  "room",
  "html",
  "text",
  "status",
  "decision",
  "comment",
  "role",
  "toUserId",
  "senderId",
  "clientId",
  "designerId",
  "directorId",
  "organizationId",
  "epoch",
  "telegram_epoch",
  "filename",
  "fileName",
  "stageLabel",
  "stage_label",
  "version",
  "workflow_notify_version",
  "from",
  "reason",
  "approved",
  "kind",
  "request_kind",
  "requestKind",
  "targetUserId",
  "target_user_id",
  "requesterId",
  "requester_id",
  "deletion_reason",
]);

export const deletionKindIsDesignerFiled = (kind?: string | null) =>
  kind === "designer_client" || kind === "designer_project";

/** Target Telegram recipient for FILED. Matches DesignerDashboard: user_id if not requester. */
export const deletionFiledTargetUserId = (row: {
  request_kind?: string | null;
  user_id?: string | null;
  requester_id?: string | null;
}) => {
  if (!deletionKindIsDesignerFiled(row.request_kind)) return null;
  if (!row.user_id || row.user_id === row.requester_id) return null;
  return row.user_id;
};

export const deletionKindCabinetLabel = (kind?: string | null) =>
  kind === "designer_project" ? "проекта" : "кабинета";

export const cabinetNotice = (opts: {
  category: string;
  title: string;
  projectId?: string | null;
  tab?: string | null;
}) => {
  const payload: {
    category: string;
    title: string;
    message: string;
    projectId?: string;
    tab?: string;
  } = { category: opts.category, title: opts.title, message: "" };
  const projectId = String(opts.projectId || "").trim();
  if (projectId) payload.projectId = projectId;
  const tab = String(opts.tab || "").trim();
  if (tab) payload.tab = tab;
  return payload;
};

export const deletionRequestTelegramCopy = (opts: {
  phase: "filed" | "resolved";
  status?: string | null;
  kind?: string | null;
}) => {
  const isProject = opts.kind === "designer_project";
  if (opts.phase === "filed") {
    return {
      title: isProject ? "Запрос на удаление проекта" : "Запрос на удаление",
      message: "",
    };
  }
  const approved = opts.status === "approved";
  return {
    title: approved ? "Удаление выполнено" : "Запрос на удаление отклонён",
    message: "",
  };
};

export const WORKFLOW_STAGE_IDS = [
  "MEASUREMENTS",
  "QUESTIONNAIRE",
  "CONTRACT",
  "LAYOUTS",
  "VISUALIZATIONS",
  "DRAWINGS",
  "PROCUREMENT",
  "FINAL_PROJECT",
  "COMPLETED",
] as const;

export type WorkflowStageId = (typeof WORKFLOW_STAGE_IDS)[number];

const STAGE_LABELS: Record<WorkflowStageId, string> = {
  MEASUREMENTS: "Замеры",
  QUESTIONNAIRE: "Анкета",
  CONTRACT: "Договор",
  LAYOUTS: "Планировки",
  VISUALIZATIONS: "Визуализации",
  DRAWINGS: "Чертежи",
  PROCUREMENT: "Комплектация",
  FINAL_PROJECT: "Итоговый проект",
  COMPLETED: "Выполнено",
};

export const isWorkflowStageId = (value: string): value is WorkflowStageId =>
  (WORKFLOW_STAGE_IDS as readonly string[]).includes(value);

export const stageLabel = (stageId: string) =>
  isWorkflowStageId(stageId) ? STAGE_LABELS[stageId] : "";

export const platformRole = (role?: string | null) => String(role || "").trim().toUpperCase();

export const notifyRoleLabel = (role?: string | null) => {
  const value = platformRole(role);
  if (value === "DESIGNER") return "Дизайнер";
  if (value === "CLIENT") return "Клиент";
  if (value === "ADMIN") return "Администратор";
  return "Участник";
};

export const orgRoleLabel = (role?: string | null) => {
  const value = String(role || "").trim().toUpperCase();
  if (value === "ORG_DIRECTOR") return "Директор";
  if (value === "LEAD_DESIGNER") return "Ведущий дизайнер";
  if (value === "EMPLOYEE") return "Сотрудник";
  if (value === "CLIENT") return "Заказчик";
  return "сотрудник";
};

export const studioQuoted = (name: string) => `«${escapeHtml(name || "Студия")}»`;

export const permissionList = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  return [];
};

export const callerIsQuestionnaireStaffEditor = (
  project: { designer_id?: string | null; organization_id?: string | null },
  callerId: string,
  caller: {
    role?: string | null;
    organization_id?: string | null;
    org_role?: string | null;
    permissions?: unknown;
  },
) => {
  if (platformRole(caller.role) !== "DESIGNER") return false;
  if (project.designer_id === callerId && !caller.organization_id) return true;
  const sameOrg = Boolean(
    project.organization_id &&
      caller.organization_id &&
      project.organization_id === caller.organization_id,
  );
  if (!sameOrg) return false;
  const orgRole = String(caller.org_role || "");
  if (orgRole === "ORG_DIRECTOR" || orgRole === "LEAD_DESIGNER") return true;
  return permissionList(caller.permissions).includes("edit:questionnaire");
};

export const callerIsStageEditor = (
  project: { designer_id?: string | null; client_id?: string | null; organization_id?: string | null },
  callerId: string,
  caller: { role?: string | null; organization_id?: string | null },
) => {
  if (platformRole(caller.role) !== "DESIGNER") return false;
  if (!callerCanAccessProject(project, callerId, caller)) return false;
  if (project.client_id === callerId && project.designer_id !== callerId) return false;
  return true;
};

/** invite-client semantics: project designer or platform ADMIN. Not org staff by membership. */
export const callerIsAssignmentActor = (
  project: { designer_id?: string | null },
  callerId: string,
  caller: { role?: string | null },
) => {
  if (platformRole(caller.role) === "ADMIN") return true;
  return project.designer_id === callerId;
};

export const normalizeNotifyEmail = (value: unknown) => {
  const email = String(value || "").trim().toLowerCase();
  return email || null;
};

const TAB_LABELS: Record<string, string> = {
  ABOUT: "Об объекте",
  MEASUREMENTS: "Замеры",
  QUESTIONNAIRE: "Анкета",
  CONTRACT: "Договор",
  LAYOUTS: "Планировки",
  VISUALIZATIONS: "Визуализации",
  DRAWINGS: "Чертежи",
  PROCUREMENT: "Комплектация",
  FINAL_PROJECT: "Итоговый проект",
  OTHER: "Прочие файлы",
  ACTIVITY_LOG: "Журнал работы",
  CONTACT: "Связь с дизайнером",
};

export const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeadersFor(req), "Content-Type": "application/json" },
  });

export type AbuseBudgetResult = "ok" | "limited" | "error";

export const consumeAbuseBudget = async (
  admin: { rpc: (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }> },
  bucket: string,
  key: string,
  limit: number,
  windowSeconds: number,
  failClosed: boolean,
): Promise<AbuseBudgetResult> => {
  const { data, error } = await admin.rpc("consume_abuse_budget", {
    p_bucket: bucket,
    p_key: key,
    p_limit: limit,
    p_window_seconds: windowSeconds,
  });
  if (error) return failClosed ? "limited" : "error";
  if (data === true) return "ok";
  if (data === false) return "limited";
  return failClosed ? "limited" : "error";
};

/** Authenticated notify fan-out: 60 calls / 10 minutes / verified user. Fail-open on RPC errors. */
export const notifyUserLimited = async (
  admin: { rpc: (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }> },
  req: Request,
  userId: string,
) => {
  const result = await consumeAbuseBudget(admin, "notify_user", userId, 60, 600, false);
  if (result === "limited") return json(req, { error: "rate_limited" }, 429);
  return null;
};

export const bearerToken = (req: Request) =>
  String(req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();

export const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export const clipText = (value: string, max = BODY_MAX) => {
  const trimmed = value.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1)}…`;
};

export const quote = (value: string) => `<i>${escapeHtml(clipText(value, 1200))}</i>`;

export const projectQuoted = (name: string) => `«${escapeHtml(name || "Проект")}»`;

export const tabLabel = (tabId?: string | null) => TAB_LABELS[String(tabId || "")] || "Файлы";

export const fileWord = (n: number) => {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return "файл";
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return "файла";
  return "файлов";
};

export const callerCanAccessProject = (
  project: { designer_id?: string | null; client_id?: string | null; organization_id?: string | null },
  callerId: string,
  caller: { role?: string | null; organization_id?: string | null },
) => {
  if (caller.role === "ADMIN") return true;
  if (project.designer_id === callerId || project.client_id === callerId) return true;
  return Boolean(
    project.organization_id &&
      caller.organization_id &&
      project.organization_id === caller.organization_id,
  );
};

export const derivePeerRecipients = (
  project: { client_id?: string | null; designer_id?: string | null },
  senderId: string,
  directorId?: string | null,
) => {
  const ids = new Set<string>();
  if (project.client_id && project.client_id !== senderId) ids.add(project.client_id);
  if (project.designer_id && project.designer_id !== senderId) ids.add(project.designer_id);
  if (directorId && directorId !== senderId) ids.add(directorId);
  return [...ids];
};

export const parseObjectBody = (body: unknown): Record<string, unknown> | null => {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  return body as Record<string, unknown>;
};

export const rejectForbiddenKeys = (body: Record<string, unknown>, allowed: string[]) => {
  const keys = Object.keys(body);
  if (keys.some((key) => FILE_NOTIFY_FORBIDDEN.has(key))) return true;
  if (keys.length !== allowed.length) return true;
  return allowed.some((key) => !Object.prototype.hasOwnProperty.call(body, key));
};

/** Exact key-set check. Does not consult FILE_NOTIFY_FORBIDDEN, so intended inputs like project_id can pass. */
export const rejectInexactKeys = (body: Record<string, unknown>, allowed: string[]) => {
  const keys = Object.keys(body);
  if (keys.length !== allowed.length) return true;
  const seen = new Set(keys);
  return allowed.some((key) => !seen.has(key));
};

export const normalizeUuidList = (value: unknown): string[] | null => {
  if (!Array.isArray(value)) return null;
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string" || !UUID_RE.test(item.trim())) return null;
    const id = item.trim().toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
};

export const sendAppNotification = async (
  url: string,
  serviceKey: string,
  payload: Record<string, unknown>,
) => {
  if (!readTelegramOutboundEnabled()) {
    console.log(TELEGRAM_OUTBOUND_PAUSE_LOG);
    return null;
  }
  return await fetch(`${url}/functions/v1/telegram-webhook`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: Deno.env.get("SUPABASE_ANON_KEY") || "",
      Authorization: `Bearer ${serviceKey}`,
    },
    body: JSON.stringify({ type: "SEND_NOTIFICATION", ...payload }),
  }).catch(() => null);
};

type AppNotificationAdmin = {
  from: (table: string) => any;
  rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
};

const notificationText = (value: unknown, max: number) =>
  String(value || "").trim().slice(0, max);

/**
 * Persists the event in the Russian-hosted application database before any
 * optional messenger delivery is attempted. The unique key makes retries safe.
 */
export const createInAppNotification = async (
  admin: AppNotificationAdmin,
  eventType: string,
  entityKey: string,
  recipientId: string,
  payload: Record<string, unknown>,
) => {
  const base = {
    event_type: notificationText(eventType, 120),
    entity_key: notificationText(entityKey, 4000),
    category: notificationText(payload.category, 80) || "GENERAL",
    title: notificationText(payload.title, 240) || "Новое событие",
    message: notificationText(payload.message, 1000),
    project_id: notificationText(payload.projectId, 120) || null,
    tab: notificationText(payload.tab, 80) || null,
    file_id: notificationText(payload.fileId, 120) || null,
    file_version_id: notificationText(payload.fileVersionId, 120) || null,
    focus: notificationText(payload.focus, 40) || null,
    item_names: Array.isArray(payload.itemNames)
      ? payload.itemNames.map((item) => notificationText(item, 240)).filter(Boolean).slice(0, 5)
      : [],
  };

  let recipientIds = [recipientId];
  if (recipientId === ADMIN_FANOUT_RECIPIENT) {
    const { data, error } = await admin.from("profiles").select("id").eq("role", "ADMIN");
    if (error) throw error;
    recipientIds = (data || []).map((row: { id?: string }) => String(row.id || "")).filter(Boolean);
  }

  if (base.project_id) {
    const allowed: string[] = [];
    for (const id of recipientIds) {
      const { data, error } = await admin.rpc("can_receive_max_project_target", {
        p_recipient: id, p_project: base.project_id, p_tab: base.tab || "ABOUT",
        p_file: base.file_id, p_version: base.file_version_id,
      });
      if (error) throw error;
      if (data === true) allowed.push(id);
    }
    recipientIds = allowed;
  }
  if (!recipientIds.length) return;
  const rows = recipientIds.map((id) => ({ ...base, recipient_user_id: id }));
  const { error } = await admin
    .from("app_notifications")
    .upsert(rows, { onConflict: "recipient_user_id,event_type,entity_key", ignoreDuplicates: true });
  if (error) throw error;

  await Promise.allSettled(recipientIds.map((id) =>
    dispatchMaxNotification(admin as any, eventType, entityKey, id, payload)
  ));
};

export const loadDirectorId = async (
  admin: { from: (table: string) => any },
  organizationId?: string | null,
) => {
  if (!organizationId) return null;
  const { data } = await admin
    .from("profiles")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("org_role", "ORG_DIRECTOR")
    .limit(1)
    .maybeSingle();
  return data?.id || null;
};

export const deriveStageRecipients = (
  project: { client_id?: string | null },
  senderId: string,
  directorId?: string | null,
) => {
  const ids = new Set<string>();
  if (project.client_id && project.client_id !== senderId) ids.add(project.client_id);
  if (directorId && directorId !== senderId) ids.add(directorId);
  return [...ids];
};

export const claimAndSendTelegram = async (
  admin: {
    rpc: (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
    from: (table: string) => any;
  },
  url: string,
  serviceKey: string,
  eventType: string,
  entityId: string,
  recipientId: string,
  payload: Record<string, unknown>,
  opts?: { omitUserId?: boolean },
): Promise<string> => {
  await createInAppNotification(admin, eventType, entityId, recipientId, payload);
  if (!readTelegramOutboundEnabled()) {
    console.log(TELEGRAM_OUTBOUND_PAUSE_LOG);
    return "paused";
  }
  const { data: claim, error: claimError } = await admin.rpc("claim_telegram_dispatch_enabled", {
    p_event_type: eventType,
    p_entity_id: entityId,
    p_recipient_user_id: recipientId,
  });
  if (claimError) throw claimError;
  if (claim === "already_sent" || claim === "in_flight") return String(claim);
  if (claim !== "claimed") return "skipped";
  const sendPayload = opts?.omitUserId ? payload : { ...payload, userId: recipientId };
  const sendRes = await sendAppNotification(url, serviceKey, sendPayload);
  const ok = Boolean(sendRes?.ok);
  await admin.rpc("mark_telegram_dispatch", {
    p_event_type: eventType,
    p_entity_id: entityId,
    p_recipient_user_id: recipientId,
    p_status: ok ? "sent" : "failed",
    p_last_error: ok ? null : `http_${sendRes?.status || 0}`,
  });
  return ok ? "sent" : "failed";
};
