import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { corsHeadersFor } from "../_shared/cors.ts";
import { adminMfaSatisfied } from "../_shared/adminMfa.ts";
import {
  UUID_RE,
  bearerToken,
  callerIsAssignmentActor,
  claimAndSendTelegram,
  json,
  normalizeNotifyEmail,
  parseObjectBody,
  projectQuoted,
  rejectInexactKeys,
  notifyUserLimited,
} from "../_shared/notifyCommon.ts";

declare const Deno: any;

const ASSIGN_PAYLOAD_KEYS = ["project_id"];

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeadersFor(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!url || !serviceKey) return json(req, { error: "service_unconfigured" }, 500);

    const body = parseObjectBody(await req.json().catch(() => null));
    if (!body || rejectInexactKeys(body, ASSIGN_PAYLOAD_KEYS)) {
      return json(req, { error: "invalid_payload" }, 400);
    }
    const projectId = String(body.project_id || "").trim();
    if (!UUID_RE.test(projectId)) return json(req, { error: "invalid_payload" }, 400);

    const token = bearerToken(req);
    if (!token) return json(req, { error: "unauthorized" }, 401);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: authError } = await admin.auth.getUser(token);
    if (authError || !user?.id) return json(req, { error: "unauthorized" }, 401);
    const limited = await notifyUserLimited(admin, req, user.id);
    if (limited) return limited;

    const { data: project, error: projectError } = await admin
      .from("projects")
      .select("id, name, client_id, client_email, designer_id, assignment_notify_version")
      .eq("id", projectId)
      .maybeSingle();
    if (projectError) throw projectError;
    if (!project) return json(req, { error: "not_found" }, 404);

    const { data: caller, error: callerError } = await admin
      .from("profiles")
      .select("id, name, role")
      .eq("id", user.id)
      .maybeSingle();
    if (callerError) throw callerError;
    if (!await adminMfaSatisfied(req.headers.get("Authorization"), caller?.role)) {
      return json(req, { error: "mfa_required" }, 403);
    }
    if (!caller || !callerIsAssignmentActor(project, user.id, caller)) {
      return json(req, { error: "forbidden" }, 403);
    }

    const version = Number(project.assignment_notify_version || 0);
    if (version <= 0) return json(req, { error: "no_notifiable_assignment" }, 409);

    // Prefer explicit client_id. Do not fall back to a different email-resolved profile.
    let recipientId: string | null = null;
    if (project.client_id) {
      const { data: linked, error: linkedError } = await admin
        .from("profiles")
        .select("id")
        .eq("id", project.client_id)
        .maybeSingle();
      if (linkedError) throw linkedError;
      recipientId = linked?.id || null;
    } else {
      const email = normalizeNotifyEmail(project.client_email);
      if (email) {
        const escaped = email.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
        const { data: rows, error: emailError } = await admin
          .from("profiles")
          .select("id, email")
          .ilike("email", escaped)
          .limit(8);
        if (emailError) throw emailError;
        const match = (rows || []).find((row: { id?: string; email?: string | null }) =>
          normalizeNotifyEmail(row.email) === email
        );
        recipientId = match?.id || null;
      }
    }

    if (!recipientId) return json(req, { ok: true, skipped: "client_not_registered", version });
    if (recipientId === user.id) return json(req, { ok: true, skipped: "self", version });

    const eventType = `PROJECT_ASSIGNED_V${version}`;
    const payload = {
      category: "PROJECT",
      title: "Новый проект",
      projectId: project.id,
      message: "",
      actorName: caller.name,
      actorRole: caller.role,
    };
    const status = await claimAndSendTelegram(
      admin,
      url,
      serviceKey,
      eventType,
      project.id,
      recipientId,
      payload,
    );
    return json(req, {
      ok: true,
      results: [{ recipient: recipientId, status }],
      version,
      already_sent: status === "already_sent",
    });
  } catch (error) {
    console.error("notify-project-assigned failed", error instanceof Error ? error.message : "unknown");
    return json(req, { error: "notify_failed" }, 500);
  }
});
