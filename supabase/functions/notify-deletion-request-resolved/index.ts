import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { corsHeadersFor } from "../_shared/cors.ts";
import { adminMfaSatisfied } from "../_shared/adminMfa.ts";
import {
  ADMIN_FANOUT_RECIPIENT,
  UUID_RE,
  bearerToken,
  claimAndSendTelegram,
  deletionRequestTelegramCopy,
  json,
  parseObjectBody,
  platformRole,
  rejectInexactKeys,
  notifyUserLimited,
} from "../_shared/notifyCommon.ts";

declare const Deno: any;

const RESOLVED_PAYLOAD_KEYS = ["deletion_request_id"];

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeadersFor(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!url || !serviceKey) return json(req, { error: "service_unconfigured" }, 500);

    const body = parseObjectBody(await req.json().catch(() => null));
    if (!body || rejectInexactKeys(body, RESOLVED_PAYLOAD_KEYS)) {
      return json(req, { error: "invalid_payload" }, 400);
    }
    const requestId = String(body.deletion_request_id || "").trim();
    if (!UUID_RE.test(requestId)) return json(req, { error: "invalid_payload" }, 400);

    const token = bearerToken(req);
    if (!token) return json(req, { error: "unauthorized" }, 401);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: authError } = await admin.auth.getUser(token);
    if (authError || !user?.id) return json(req, { error: "unauthorized" }, 401);
    const limited = await notifyUserLimited(admin, req, user.id);
    if (limited) return limited;

    const { data: caller, error: callerError } = await admin
      .from("profiles")
      .select("id, role")
      .eq("id", user.id)
      .maybeSingle();
    if (callerError) throw callerError;
    if (!caller || platformRole(caller.role) !== "ADMIN") {
      return json(req, { error: "forbidden" }, 403);
    }
    if (!await adminMfaSatisfied(req.headers.get("Authorization"), caller.role)) {
      return json(req, { error: "mfa_required" }, 403);
    }

    const { data: request, error: requestError } = await admin
      .from("deletion_requests")
      .select("id, user_id, requester_id, request_kind, target_project_id, status")
      .eq("id", requestId)
      .maybeSingle();
    if (requestError) throw requestError;
    if (!request) return json(req, { error: "not_found" }, 404);

    if (request.status !== "approved" && request.status !== "rejected") {
      return json(req, { error: "no_notifiable_resolution" }, 409);
    }

    let projectName: string | null = null;
    let projectId: string | undefined;
    if (request.request_kind === "designer_project" && request.target_project_id) {
      const { data: project, error: projectError } = await admin
        .from("projects")
        .select("id, name")
        .eq("id", request.target_project_id)
        .maybeSingle();
      if (projectError) throw projectError;
      if (project?.id) {
        projectId = project.id;
        projectName = String(project.name || "").trim() || null;
      } else {
        const { data: archive, error: archiveError } = await admin
          .from("deletion_archives")
          .select("display_name")
          .eq("request_id", request.id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (archiveError) throw archiveError;
        projectName = String(archive?.display_name || "").trim() || null;
      }
    }

    const copy = deletionRequestTelegramCopy({
      phase: "resolved",
      status: request.status,
      kind: request.request_kind,
    });
    const payload: Record<string, unknown> = {
      category: "DELETION",
      title: copy.title,
      message: copy.message,
    };
    if (projectId) payload.projectId = projectId;

    const recipients: string[] = [];
    const seen = new Set<string>();
    const addRecipient = (id?: string | null) => {
      if (!id || seen.has(id)) return;
      seen.add(id);
      recipients.push(id);
    };
    addRecipient(ADMIN_FANOUT_RECIPIENT);
    addRecipient(request.user_id);
    addRecipient(request.requester_id);

    const eventType = request.status === "approved"
      ? "DELETION_REQUEST_RESOLVED_APPROVED"
      : "DELETION_REQUEST_RESOLVED_REJECTED";

    const results: { recipient: string; status: string }[] = [];
    for (const recipientId of recipients) {
      const status = await claimAndSendTelegram(
        admin,
        url,
        serviceKey,
        eventType,
        request.id,
        recipientId,
        payload,
        { omitUserId: recipientId === ADMIN_FANOUT_RECIPIENT },
      );
      results.push({ recipient: recipientId, status });
    }

    return json(req, {
      ok: true,
      results,
      already_sent: results.length > 0 && results.every((row) =>
        row.status === "already_sent" || row.status === "in_flight"
      ),
    });
  } catch (error) {
    console.error("notify-deletion-request-resolved failed", error instanceof Error ? error.message : "unknown");
    return json(req, { error: "notify_failed" }, 500);
  }
});
