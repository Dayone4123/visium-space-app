import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { corsHeadersFor } from "../_shared/cors.ts";
import {
  bearerToken,
  claimAndSendTelegram,
  isMarkedTelegramEvent,
  json,
  markedEventRecipientId,
  markedEventStudioName,
  parseObjectBody,
  rejectInexactKeys,
  studioQuoted,
  notifyUserLimited,
} from "../_shared/notifyCommon.ts";

declare const Deno: any;

const ACCEPTED_PAYLOAD_KEYS: string[] = [];
const ACCEPTED_EVENT_LIMIT = 20;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeadersFor(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!url || !serviceKey) return json(req, { error: "service_unconfigured" }, 500);

    const body = parseObjectBody(await req.json().catch(() => null));
    if (!body || rejectInexactKeys(body, ACCEPTED_PAYLOAD_KEYS)) {
      return json(req, { error: "invalid_payload" }, 400);
    }

    const token = bearerToken(req);
    if (!token) return json(req, { error: "unauthorized" }, 401);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: authError } = await admin.auth.getUser(token);
    if (authError || !user?.id) return json(req, { error: "unauthorized" }, 401);
    const limited = await notifyUserLimited(admin, req, user.id);
    if (limited) return limited;

    const { data: events, error: eventError } = await admin
      .from("activity_logs")
      .select("id, user_id, action, details")
      .eq("user_id", user.id)
      .eq("action", "ACCEPT_INVITE")
      .filter("details->>telegram_event_version", "eq", "1")
      .order("created_at", { ascending: false })
      .limit(ACCEPTED_EVENT_LIMIT);
    if (eventError) throw eventError;

    const marked = (events || []).filter((row) => isMarkedTelegramEvent(row.details) && row.id);
    let sent = 0;
    let alreadySent = 0;
    let skipped = 0;
    let failed = 0;

    for (const event of marked) {
      const recipientId = markedEventRecipientId(event.details);
      const studioName = markedEventStudioName(event.details);
      if (!recipientId || recipientId === user.id || !studioName) {
        skipped += 1;
        continue;
      }

      const status = await claimAndSendTelegram(
        admin,
        url,
        serviceKey,
        "STUDIO_INVITE_ACCEPTED",
        event.id,
        recipientId,
        {
          category: "CONTACT",
          title: "Сотрудник в студии",
          message: "Сотрудник присоединился к студии.",
        },
      );
      if (status === "sent") sent += 1;
      else if (status === "already_sent" || status === "in_flight") alreadySent += 1;
      else if (status === "failed") failed += 1;
      else skipped += 1;
    }

    return json(req, {
      ok: true,
      processed: marked.length,
      sent,
      already_sent: alreadySent,
      skipped,
      failed,
    });
  } catch (error) {
    console.error("notify-studio-invite-accepted failed", error instanceof Error ? error.message : "unknown");
    return json(req, { error: "notify_failed" }, 500);
  }
});
