import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { corsHeadersFor } from "../_shared/cors.ts";
import {
  UUID_RE,
  bearerToken,
  claimAndSendTelegram,
  escapeHtml,
  formatScheduledRu,
  isMarkedTelegramEvent,
  json,
  markedEventRecipientId,
  markedEventScheduledAt,
  markedEventStudioName,
  parseObjectBody,
  rejectInexactKeys,
  notifyUserLimited,
} from "../_shared/notifyCommon.ts";

declare const Deno: any;

const REQUESTED_PAYLOAD_KEYS = ["event_id"];

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeadersFor(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!url || !serviceKey) return json(req, { error: "service_unconfigured" }, 500);

    const body = parseObjectBody(await req.json().catch(() => null));
    if (!body || rejectInexactKeys(body, REQUESTED_PAYLOAD_KEYS)) {
      return json(req, { error: "invalid_payload" }, 400);
    }
    const eventId = String(body.event_id || "").trim();
    if (!UUID_RE.test(eventId)) return json(req, { error: "invalid_payload" }, 400);

    const token = bearerToken(req);
    if (!token) return json(req, { error: "unauthorized" }, 401);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: authError } = await admin.auth.getUser(token);
    if (authError || !user?.id) return json(req, { error: "unauthorized" }, 401);
    const limited = await notifyUserLimited(admin, req, user.id);
    if (limited) return limited;

    const { data: event, error: eventError } = await admin
      .from("activity_logs")
      .select("id, user_id, action, entity_type, details")
      .eq("id", eventId)
      .maybeSingle();
    if (eventError) throw eventError;
    if (!event || event.action !== "REQUEST_ORG_DELETE" || event.entity_type !== "ORGANIZATION") {
      return json(req, { error: "not_found" }, 404);
    }
    if (!isMarkedTelegramEvent(event.details)) {
      return json(req, { error: "no_notifiable_deletion_request" }, 409);
    }
    if (event.user_id !== user.id) return json(req, { error: "forbidden" }, 403);

    const recipientId = markedEventRecipientId(event.details);
    const studioName = markedEventStudioName(event.details);
    if (!recipientId || !studioName) {
      return json(req, { error: "no_notifiable_deletion_request" }, 409);
    }
    const when = formatScheduledRu(markedEventScheduledAt(event.details));
    const message = when
      ? `Закрытие запланировано на ${escapeHtml(when)}.\nДо этой даты заявку можно отменить в кабинете. Проекты останутся у дизайнеров.`
      : "Заявку можно отменить в кабинете. Проекты останутся у дизайнеров.";

    const status = await claimAndSendTelegram(
      admin,
      url,
      serviceKey,
      "STUDIO_DELETION_REQUESTED",
      event.id,
      recipientId,
      {
        category: "DELETION",
        title: "Заявка на удаление студии",
        message,
      },
    );

    return json(req, {
      ok: true,
      results: [{ recipient: recipientId, status }],
      already_sent: status === "already_sent" || status === "in_flight",
    });
  } catch (error) {
    console.error("notify-studio-deletion-requested failed", error instanceof Error ? error.message : "unknown");
    return json(req, { error: "notify_failed" }, 500);
  }
});
