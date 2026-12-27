import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { corsHeadersFor } from "../_shared/cors.ts";
import { createInAppNotification, notifyUserLimited, readTelegramOutboundEnabled, TELEGRAM_OUTBOUND_PAUSE_LOG } from "../_shared/notifyCommon.ts";

declare const Deno: any;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EVENT_TYPE = "CHAT_MESSAGE";
const VOICE_MESSAGE_TEXT = "Голосовое сообщение";
const AUDIO_EXT_RE = /\.(webm|ogg|opus|m4a|mp3|wav|aac)(?:$|\?)/i;
const VOICE_NAME_RE = /(?:^|\/)voice[-_]/i;
const BODY_MAX = 3200;
const FORBIDDEN_KEYS = new Set([
  "userId",
  "recipientId",
  "chatId",
  "message",
  "title",
  "projectId",
  "url",
  "user_id",
  "recipient_id",
  "chat_id",
  "project_id",
  "category",
  "tab",
  "html",
  "text",
]);

const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeadersFor(req), "Content-Type": "application/json" },
  });

const bearerToken = (req: Request) =>
  String(req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const clipText = (value: string, max = BODY_MAX) => {
  const trimmed = value.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1)}…`;
};

const quote = (value: string) => `<i>${escapeHtml(clipText(value, 1200))}</i>`;

const roleLabel = (role?: string | null) => {
  if (role === "DESIGNER") return "Дизайнер";
  if (role === "CLIENT") return "Клиент";
  return "Участник";
};

const attachmentName = (url?: string | null) => {
  if (!url) return "";
  const raw = decodeURIComponent(String(url).split("?")[0]);
  const base = raw.split(/[\\/]/).pop() || "";
  return base.replace(/^[0-9]{10,}_/, "") || base;
};

const isVoiceAttachment = (url?: string | null, fileName?: string | null) => {
  const name = (fileName || "").split(/[\\/]/).pop() || "";
  const fromUrl = (url || "").split("?")[0];
  return VOICE_NAME_RE.test(name) || VOICE_NAME_RE.test(fromUrl) || AUDIO_EXT_RE.test(name) || AUDIO_EXT_RE.test(fromUrl);
};

const callerCanAccessProject = (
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

const deriveRecipients = (
  project: { client_id?: string | null; designer_id?: string | null; organization_id?: string | null },
  senderId: string,
  senderRole?: string | null,
  directorId?: string | null,
) => {
  const ids = new Set<string>();
  if (senderId === project.client_id && project.designer_id) {
    ids.add(project.designer_id);
  } else if (senderId === project.designer_id && project.client_id) {
    ids.add(project.client_id);
  } else if (project.organization_id) {
    if (senderRole === "DESIGNER" && project.client_id) ids.add(project.client_id);
    else if (senderRole === "CLIENT" && project.designer_id) ids.add(project.designer_id);
  }
  if (directorId) ids.add(directorId);
  ids.delete(senderId);
  return [...ids];
};

const buildChatPayload = (opts: {
  projectName: string;
  senderRole?: string | null;
  text?: string | null;
  attachmentUrl?: string | null;
}) => {
  const text = (opts.text || "").trim();
  const fileName = attachmentName(opts.attachmentUrl);
  const voice = isVoiceAttachment(opts.attachmentUrl, fileName) || text === VOICE_MESSAGE_TEXT;
  const hasAttachment = Boolean(opts.attachmentUrl);
  if (!text && !hasAttachment) return null;
  let title = "Новое сообщение в проекте";
  if (voice) title = "Голосовое сообщение в проекте";
  else if (!text && hasAttachment) title = "Файл в проекте";
  return { title, message: "", itemNames: fileName ? [fileName] : [] };
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeadersFor(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!url || !serviceKey) return json(req, { error: "service_unconfigured" }, 500);

    const token = bearerToken(req);
    if (!token) return json(req, { error: "unauthorized" }, 401);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: authError } = await admin.auth.getUser(token);
    if (authError || !user?.id) return json(req, { error: "unauthorized" }, 401);
    const limited = await notifyUserLimited(admin, req, user.id);
    if (limited) return limited;

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json(req, { error: "invalid_payload" }, 400);
    }
    const keys = Object.keys(body);
    if (keys.length !== 1 || keys[0] !== "message_id" || keys.some((key) => FORBIDDEN_KEYS.has(key))) {
      return json(req, { error: "invalid_payload" }, 400);
    }
    const messageId = String((body as { message_id?: unknown }).message_id || "").trim();
    if (!UUID_RE.test(messageId)) return json(req, { error: "invalid_payload" }, 400);

    const { data: message, error: messageError } = await admin
      .from("messages")
      .select("id, project_id, sender_id, text, attachment_url, created_at")
      .eq("id", messageId)
      .maybeSingle();
    if (messageError) throw messageError;
    if (!message) return json(req, { error: "not_found" }, 404);
    if (message.sender_id !== user.id) return json(req, { error: "forbidden" }, 403);

    const { data: project, error: projectError } = await admin
      .from("projects")
      .select("id, name, client_id, designer_id, organization_id")
      .eq("id", message.project_id)
      .maybeSingle();
    if (projectError) throw projectError;
    if (!project) return json(req, { error: "forbidden" }, 403);

    const { data: caller, error: callerError } = await admin
      .from("profiles")
      .select("id, name, role, organization_id")
      .eq("id", user.id)
      .maybeSingle();
    if (callerError) throw callerError;
    if (!caller || !callerCanAccessProject(project, user.id, caller)) {
      return json(req, { error: "forbidden" }, 403);
    }
    if (caller.role === "ADMIN") {
      return json(req, { ok: true, skipped: "admin" });
    }

    let directorId: string | null = null;
    if (project.organization_id) {
      const { data: director } = await admin
        .from("profiles")
        .select("id")
        .eq("organization_id", project.organization_id)
        .eq("org_role", "ORG_DIRECTOR")
        .limit(1)
        .maybeSingle();
      directorId = director?.id || null;
    }

    const recipients = deriveRecipients(project, message.sender_id, caller.role, directorId);
    const payload = buildChatPayload({
      projectName: project.name || "Проект",
      senderRole: caller.role,
      text: message.text,
      attachmentUrl: message.attachment_url,
    });
    if (!payload || recipients.length === 0) {
      return json(req, { ok: true, skipped: payload ? "no_recipients" : "empty" });
    }

    for (const recipientId of recipients) {
      await createInAppNotification(admin, EVENT_TYPE, message.id, recipientId, {
        category: "CHAT",
        title: payload.title,
        message: payload.message,
        projectId: project.id,
        tab: "CONTACT",
        itemNames: payload.itemNames,
        actorName: caller.name,
        actorRole: caller.role,
      });
    }

    if (!readTelegramOutboundEnabled()) {
      console.log(TELEGRAM_OUTBOUND_PAUSE_LOG);
      return json(req, { ok: true, messengerPaused: true, inApp: true });
    }

    const results: Array<{ recipient: string; status: string }> = [];
    for (const recipientId of recipients) {
      const { data: claim, error: claimError } = await admin.rpc("claim_telegram_dispatch_enabled", {
        p_event_type: EVENT_TYPE,
        p_entity_id: message.id,
        p_recipient_user_id: recipientId,
      });
      if (claimError) throw claimError;
      if (claim === "already_sent" || claim === "in_flight") {
        results.push({ recipient: recipientId, status: String(claim) });
        continue;
      }
      if (claim !== "claimed") {
        results.push({ recipient: recipientId, status: "skipped" });
        continue;
      }

      const sendRes = await fetch(`${url}/functions/v1/telegram-webhook`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: Deno.env.get("SUPABASE_ANON_KEY") || "",
          Authorization: `Bearer ${serviceKey}`,
        },
        body: JSON.stringify({
          type: "SEND_NOTIFICATION",
          userId: recipientId,
          category: "CHAT",
          title: payload.title,
          message: payload.message,
          projectId: project.id,
          tab: "CONTACT",
          itemNames: payload.itemNames,
        }),
      }).catch(() => null);

      const ok = Boolean(sendRes?.ok);
      await admin.rpc("mark_telegram_dispatch", {
        p_event_type: EVENT_TYPE,
        p_entity_id: message.id,
        p_recipient_user_id: recipientId,
        p_status: ok ? "sent" : "failed",
        p_last_error: ok ? null : `http_${sendRes?.status || 0}`,
      });
      results.push({ recipient: recipientId, status: ok ? "sent" : "failed" });
    }

    return json(req, { ok: true, results });
  } catch (error) {
    console.error("notify-chat-message failed", error instanceof Error ? error.message : "unknown");
    return json(req, { error: "notify_failed" }, 500);
  }
});
