import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { corsHeadersFor } from "../_shared/cors.ts";
import {
  UUID_RE,
  bearerToken,
  claimAndSendTelegram,
  isMarkedTelegramEvent,
  json,
  markedEventStudioName,
  parseObjectBody,
  rejectInexactKeys,
  studioQuoted,
  notifyUserLimited,
} from "../_shared/notifyCommon.ts";

declare const Deno: any;

const CREATED_PAYLOAD_KEYS = ["organization_id"];

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeadersFor(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!url || !serviceKey) return json(req, { error: "service_unconfigured" }, 500);

    const body = parseObjectBody(await req.json().catch(() => null));
    if (!body || rejectInexactKeys(body, CREATED_PAYLOAD_KEYS)) {
      return json(req, { error: "invalid_payload" }, 400);
    }
    const organizationId = String(body.organization_id || "").trim();
    if (!UUID_RE.test(organizationId)) return json(req, { error: "invalid_payload" }, 400);

    const token = bearerToken(req);
    if (!token) return json(req, { error: "unauthorized" }, 401);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: authError } = await admin.auth.getUser(token);
    if (authError || !user?.id) return json(req, { error: "unauthorized" }, 401);
    const limited = await notifyUserLimited(admin, req, user.id);
    if (limited) return limited;

    const { data: marked, error: eventError } = await admin
      .from("activity_logs")
      .select("id, user_id, action, organization_id, entity_id, details")
      .eq("action", "CREATE_ORGANIZATION")
      .eq("entity_id", organizationId)
      .filter("details->>telegram_event_version", "eq", "1")
      .maybeSingle();
    if (eventError) throw eventError;

    if (!marked?.id || !isMarkedTelegramEvent(marked.details)) {
      const { data: organization, error: orgError } = await admin
        .from("organizations")
        .select("id")
        .eq("id", organizationId)
        .maybeSingle();
      if (orgError) throw orgError;
      if (!organization) return json(req, { error: "not_found" }, 404);
      return json(req, { error: "no_notifiable_creation" }, 409);
    }
    if (marked.user_id !== user.id) return json(req, { error: "forbidden" }, 403);

    const studioName = markedEventStudioName(marked.details);
    if (!studioName) return json(req, { error: "no_notifiable_creation" }, 409);

    const status = await claimAndSendTelegram(
      admin,
      url,
      serviceKey,
      "STUDIO_CREATED",
      marked.id,
      marked.user_id,
      {
        category: "PROJECT",
        title: "Студия создана",
        message: "Студия создана.",
      },
    );

    return json(req, {
      ok: true,
      results: [{ recipient: marked.user_id, status }],
      already_sent: status === "already_sent" || status === "in_flight",
    });
  } catch (error) {
    console.error("notify-studio-created failed", error instanceof Error ? error.message : "unknown");
    return json(req, { error: "notify_failed" }, 500);
  }
});
