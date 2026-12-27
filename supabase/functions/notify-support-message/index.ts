import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { adminMfaSatisfied } from "../_shared/adminMfa.ts";
import { corsHeadersFor } from "../_shared/cors.ts";
import { createInAppNotification, notifyUserLimited, readTelegramOutboundEnabled, TELEGRAM_OUTBOUND_PAUSE_LOG } from "../_shared/notifyCommon.ts";

declare const Deno: any;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EVENT_TYPE = "SUPPORT_MESSAGE";
const ADMIN_FANOUT_RECIPIENT = "00000000-0000-0000-0000-000000000001";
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
  "role",
  "guestId",
  "guest_id",
  "channel",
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
  if (role === "ADMIN") return "Администратор";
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

const isGuestRow = (row: { user_id?: string | null; guest_id?: string | null }) =>
  Boolean(row.guest_id) || !row.user_id;

const buildUserToAdminPayload = (opts: {
  senderRole?: string | null;
  text?: string | null;
  attachmentUrl?: string | null;
}) => {
  const text = (opts.text || "").trim();
  const fileName = attachmentName(opts.attachmentUrl);
  const voice = isVoiceAttachment(opts.attachmentUrl, fileName) || text === VOICE_MESSAGE_TEXT;
  const hasAttachment = Boolean(opts.attachmentUrl);
  if (!text && !hasAttachment) return null;
  const title = voice ? "Голосовое сообщение поддержки" : "Новое сообщение поддержки";
  return { title, message: "", supportBody: text, itemNames: fileName ? [fileName] : [] };
};

const buildAdminReplyPayload = (opts: { text?: string | null; attachmentUrl?: string | null }) => {
  const text = (opts.text || "").trim();
  const fileName = attachmentName(opts.attachmentUrl);
  const voice = isVoiceAttachment(opts.attachmentUrl, fileName) || text === VOICE_MESSAGE_TEXT;
  const hasAttachment = Boolean(opts.attachmentUrl);
  if (!text && !hasAttachment) return null;
  const title = voice ? "Голосовой ответ поддержки" : "Ответ поддержки";
  return { title, message: "", supportBody: text, itemNames: fileName ? [fileName] : [] };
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
      .from("support_messages")
      .select("id, user_id, guest_id, sender_type, payload, attachment_url, created_at")
      .eq("id", messageId)
      .maybeSingle();
    if (messageError) throw messageError;
    if (!message) return json(req, { error: "not_found" }, 404);
    if (isGuestRow(message)) return json(req, { error: "unsupported_guest_message" }, 409);

    const { data: caller, error: callerError } = await admin
      .from("profiles")
      .select("id, role, name, email, phone, telegram_username")
      .eq("id", user.id)
      .maybeSingle();
    if (callerError) throw callerError;
    if (!caller) return json(req, { error: "forbidden" }, 403);
    if (!await adminMfaSatisfied(req.headers.get("Authorization"), caller.role)) {
      return json(req, { error: "mfa_required" }, 403);
    }

    const senderType = String(message.sender_type || "");
    if (senderType === "user") {
      if (message.user_id !== user.id) return json(req, { error: "forbidden" }, 403);
    } else if (senderType === "admin") {
      if (caller.role !== "ADMIN") return json(req, { error: "forbidden" }, 403);
    } else {
      return json(req, { error: "forbidden" }, 403);
    }

    const { data: threadUser } = await admin
      .from("profiles")
      .select("id, role, name, email, phone, telegram_username")
      .eq("id", message.user_id)
      .maybeSingle();

    const payload = senderType === "admin"
      ? buildAdminReplyPayload({ text: message.payload, attachmentUrl: message.attachment_url })
      : buildUserToAdminPayload({
        senderRole: threadUser?.role || caller.role,
        text: message.payload,
        attachmentUrl: message.attachment_url,
      });
    if (!payload) return json(req, { ok: true, skipped: "empty" });

    const recipientUserId = senderType === "admin" ? String(message.user_id) : ADMIN_FANOUT_RECIPIENT;
    if (senderType === "admin" && recipientUserId === user.id) {
      return json(req, { ok: true, skipped: "self" });
    }
    await createInAppNotification(admin, EVENT_TYPE, message.id, recipientUserId, {
      category: "SUPPORT",
      title: payload.title,
      message: payload.message,
      supportBody: payload.supportBody,
      itemNames: payload.itemNames,
      actorName: senderType === "admin" ? caller.name : threadUser?.name || caller.name,
      actorRole: senderType === "admin" ? caller.role : threadUser?.role || caller.role,
      contactInfo: senderType === "user"
        ? [threadUser?.email, threadUser?.phone, threadUser?.telegram_username ? `Telegram: @${String(threadUser.telegram_username).replace(/^@/, "")}` : ""]
          .filter(Boolean).join(" · ")
        : "",
    });
    if (!readTelegramOutboundEnabled()) {
      console.log(TELEGRAM_OUTBOUND_PAUSE_LOG);
      return json(req, { ok: true, messengerPaused: true, inApp: true });
    }

    const { data: claim, error: claimError } = await admin.rpc("claim_telegram_dispatch_enabled", {
      p_event_type: EVENT_TYPE,
      p_entity_id: message.id,
      p_recipient_user_id: recipientUserId,
    });
    if (claimError) throw claimError;
    if (claim === "already_sent" || claim === "in_flight") {
      return json(req, { ok: true, results: [{ recipient: recipientUserId, status: String(claim) }] });
    }
    if (claim !== "claimed") {
      return json(req, { ok: true, skipped: String(claim || "skipped") });
    }

    const sendBody: Record<string, string> = {
      type: "SEND_NOTIFICATION",
      category: "SUPPORT",
      title: payload.title,
      message: payload.message,
    };
    if (senderType === "admin") sendBody.userId = recipientUserId;

    const sendRes = await fetch(`${url}/functions/v1/telegram-webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: Deno.env.get("SUPABASE_ANON_KEY") || "",
        Authorization: `Bearer ${serviceKey}`,
      },
      body: JSON.stringify(sendBody),
    }).catch(() => null);

    const ok = Boolean(sendRes?.ok);
    await admin.rpc("mark_telegram_dispatch", {
      p_event_type: EVENT_TYPE,
      p_entity_id: message.id,
      p_recipient_user_id: recipientUserId,
      p_status: ok ? "sent" : "failed",
      p_last_error: ok ? null : `http_${sendRes?.status || 0}`,
    });

    return json(req, { ok: true, results: [{ recipient: recipientUserId, status: ok ? "sent" : "failed" }] });
  } catch (error) {
    console.error("notify-support-message failed", error instanceof Error ? error.message : "unknown");
    return json(req, { error: "notify_failed" }, 500);
  }
});
