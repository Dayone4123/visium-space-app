import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { corsHeadersFor } from "../_shared/cors.ts";
import {
  UUID_RE,
  bearerToken,
  claimAndSendTelegram,
  isMarkedTelegramEvent,
  json,
  markedEventRole,
  markedEventStudioName,
  orgRoleLabel,
  parseObjectBody,
  rejectInexactKeys,
  studioQuoted,
  notifyUserLimited,
} from "../_shared/notifyCommon.ts";

declare const Deno: any;

const SENT_PAYLOAD_KEYS = ["event_id"];

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeadersFor(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!url || !serviceKey) return json(req, { error: "service_unconfigured" }, 500);

    const body = parseObjectBody(await req.json().catch(() => null));
    if (!body || rejectInexactKeys(body, SENT_PAYLOAD_KEYS)) {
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
      .select("id, user_id, action, entity_type, organization_id, entity_id, details")
      .eq("id", eventId)
      .maybeSingle();
    if (eventError) throw eventError;
    if (!event || event.action !== "SEND_ORG_INVITE" || event.entity_type !== "INVITE") {
      return json(req, { error: "not_found" }, 404);
    }
    if (!isMarkedTelegramEvent(event.details)) {
      return json(req, { error: "no_notifiable_invite" }, 409);
    }
    if (event.user_id !== user.id) return json(req, { error: "forbidden" }, 403);

    const inviteId = String(event.entity_id || "").trim();
    if (!UUID_RE.test(inviteId) || !event.organization_id) {
      return json(req, { error: "no_notifiable_invite" }, 409);
    }

    const { data: invite, error: inviteError } = await admin
      .from("invites")
      .select("id, organization_id, role")
      .eq("id", inviteId)
      .maybeSingle();
    if (inviteError) throw inviteError;
    if (invite && invite.organization_id !== event.organization_id) {
      return json(req, { error: "no_notifiable_invite" }, 409);
    }

    const role = markedEventRole(event.details) || String(invite?.role || "").trim();
    const studioName = markedEventStudioName(event.details);
    if (!studioName || !role) return json(req, { error: "no_notifiable_invite" }, 409);

    const status = await claimAndSendTelegram(
      admin,
      url,
      serviceKey,
      "STUDIO_INVITE_SENT",
      event.id,
      event.user_id,
      {
        category: "CONTACT",
        title: "Приглашение в студию",
        message: "Приглашение в студию отправлено.",
      },
    );

    return json(req, {
      ok: true,
      results: [{ recipient: event.user_id, status }],
      already_sent: status === "already_sent" || status === "in_flight",
    });
  } catch (error) {
    console.error("notify-studio-invite-sent failed", error instanceof Error ? error.message : "unknown");
    return json(req, { error: "notify_failed" }, 500);
  }
});
