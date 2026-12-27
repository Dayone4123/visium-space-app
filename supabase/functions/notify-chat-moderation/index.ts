import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { corsHeadersFor } from "../_shared/cors.ts";
import {
  ADMIN_FANOUT_RECIPIENT,
  UUID_RE,
  bearerToken,
  claimAndSendTelegram,
  json,
  parseObjectBody,
  rejectInexactKeys,
  notifyUserLimited,
} from "../_shared/notifyCommon.ts";

declare const Deno: any;

const EVENT_TYPE = "CHAT_MODERATION_ALERT";
const PAYLOAD_KEYS = ["message_id"];
const ALERT_LIMIT = 50;

type ProjectMessage = { id: string; sender_id: string; project_id: string };
type SupportMessage = {
  id: string;
  user_id: string | null;
  guest_id: string | null;
  sender_type: string | null;
};
type ModerationAlert = {
  id: string;
  created_at: string;
  channel: string;
  message_id: string;
  project_id: string | null;
  actor_id: string | null;
  categories: string[] | null;
};

const sha256Bytes = async (value: string) => {
  const bytes = new TextEncoder().encode(value);
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
};

const secretsEqual = async (incoming: string, expected: string) => {
  if (!incoming || !expected) return false;
  const left = await sha256Bytes(incoming);
  const right = await sha256Bytes(expected);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left[i] ^ right[i];
  return diff === 0;
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeadersFor(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!url || !serviceKey) return json(req, { error: "service_unconfigured" }, 500);

    const body = parseObjectBody(await req.json().catch(() => null));
    if (!body || rejectInexactKeys(body, PAYLOAD_KEYS)) {
      return json(req, { error: "invalid_payload" }, 400);
    }
    const messageId = String(body.message_id || "").trim();
    if (!UUID_RE.test(messageId)) return json(req, { error: "invalid_payload" }, 400);

    const token = bearerToken(req);
    if (!token) return json(req, { error: "unauthorized" }, 401);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const isServiceRole = await secretsEqual(token, serviceKey);
    let userId: string | null = null;
    let callerRole = "";

    if (!isServiceRole) {
      const { data: { user }, error: authError } = await admin.auth.getUser(token);
      if (authError || !user?.id) return json(req, { error: "unauthorized" }, 401);
      userId = user.id;
      const limited = await notifyUserLimited(admin, req, userId);
      if (limited) return limited;
      const { data: caller, error: callerError } = await admin
        .from("profiles")
        .select("role")
        .eq("id", userId)
        .maybeSingle();
      if (callerError) throw callerError;
      callerRole = String(caller?.role || "").trim().toUpperCase();
    }

    const { data: projectMessage, error: projectError } = await admin
      .from("messages")
      .select("id, sender_id, project_id")
      .eq("id", messageId)
      .maybeSingle();
    if (projectError) throw projectError;

    const { data: supportMessage, error: supportError } = await admin
      .from("support_messages")
      .select("id, user_id, guest_id, sender_type")
      .eq("id", messageId)
      .maybeSingle();
    if (supportError) throw supportError;

    const projectRow = (projectMessage || null) as ProjectMessage | null;
    const supportRow = (supportMessage || null) as SupportMessage | null;
    if (!projectRow && !supportRow) return json(req, { error: "not_found" }, 404);

    const senderType = String(supportRow?.sender_type || "").trim().toLowerCase();
    const isGuestSupport = Boolean(supportRow?.guest_id) && senderType === "user";
    const ownsProject = Boolean(userId && projectRow && projectRow.sender_id === userId);
    const ownsSupportUser = Boolean(
      userId && supportRow && senderType === "user" && supportRow.user_id === userId,
    );
    const ownsSupportAdmin = Boolean(
      userId && supportRow && senderType === "admin" && callerRole === "ADMIN",
    );

    if (isServiceRole) {
      if (!isGuestSupport) return json(req, { error: "forbidden" }, 403);
    } else if (!ownsProject && !ownsSupportUser && !ownsSupportAdmin) {
      return json(req, { error: "forbidden" }, 403);
    }

    const { data: alerts, error: alertsError } = await admin
      .from("moderation_alerts")
      .select("id, created_at, channel, message_id, project_id, actor_id, categories")
      .eq("message_id", messageId)
      .eq("telegram_event_version", 1)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(ALERT_LIMIT);
    if (alertsError) throw alertsError;

    const version1 = ((alerts || []) as ModerationAlert[]).filter((alert) => alert.message_id === messageId);
    if (!version1.length) {
      const { count, error: histError } = await admin
        .from("moderation_alerts")
        .select("id", { count: "exact", head: true })
        .eq("message_id", messageId)
        .eq("telegram_event_version", 0);
      if (histError) throw histError;
      if ((count || 0) > 0) return json(req, { error: "no_notifiable" }, 409);
      return json(req, { ok: true, processed: 0, sent: 0, already_sent: 0, failed: 0, skipped: 0, results: [] });
    }

    const results: Array<{ alert_id: string; status: string }> = [];

    for (const alert of version1) {
      const channel = String(alert.channel || "");
      let eligible = false;
      if (channel === "project") {
        eligible = ownsProject && Boolean(projectRow);
        if (
          eligible &&
          alert.project_id &&
          projectRow &&
          alert.project_id !== projectRow.project_id
        ) {
          results.push({ alert_id: alert.id, status: "skipped" });
          continue;
        }
      } else if (channel === "support") {
        eligible = isServiceRole ? isGuestSupport : (ownsSupportUser || ownsSupportAdmin);
        if (eligible && !supportRow) {
          results.push({ alert_id: alert.id, status: "skipped" });
          continue;
        }
      } else {
        results.push({ alert_id: alert.id, status: "skipped" });
        continue;
      }
      if (!eligible) {
        results.push({ alert_id: alert.id, status: "skipped" });
        continue;
      }

      let recentQuery = admin
        .from("moderation_alerts")
        .select("id", { count: "exact", head: true })
        .gte("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
      recentQuery = alert.actor_id
        ? recentQuery.eq("actor_id", alert.actor_id)
        : recentQuery.is("actor_id", null);
      const { count: recent, error: recentError } = await recentQuery;
      if (recentError) throw recentError;
      const repeat = (recent || 0) >= 3;
      const projectId = channel === "project" ? projectRow?.project_id || undefined : undefined;
      const status = await claimAndSendTelegram(
        admin,
        url,
        serviceKey,
        EVENT_TYPE,
        alert.id,
        ADMIN_FANOUT_RECIPIENT,
        {
          category: "CHAT",
          title: repeat ? "Модерация чата — повтор" : "Модерация чата",
          message: channel === "support" ? "Канал: поддержка" : "Канал: чат проекта",
          ...(projectId ? { projectId, tab: "CONTACT" } : {}),
        },
        { omitUserId: true },
      );
      results.push({ alert_id: alert.id, status });
    }

    const tally = (status: string) => results.filter((row) => row.status === status).length;
    const already = tally("already_sent") + tally("in_flight");
    return json(req, {
      ok: true,
      processed: results.length,
      sent: tally("sent"),
      already_sent: already,
      failed: tally("failed"),
      skipped: tally("skipped"),
      results,
    });
  } catch (error) {
    console.error("notify-chat-moderation failed", error instanceof Error ? error.message : "unknown");
    return json(req, { error: "notify_failed" }, 500);
  }
});
