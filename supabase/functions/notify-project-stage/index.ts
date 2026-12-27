import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { corsHeadersFor } from "../_shared/cors.ts";
import {
  UUID_RE,
  bearerToken,
  callerIsStageEditor,
  claimAndSendTelegram,
  deriveStageRecipients,
  escapeHtml,
  isWorkflowStageId,
  json,
  loadDirectorId,
  parseObjectBody,
  projectQuoted,
  rejectInexactKeys,
  stageLabel,
  notifyUserLimited,
} from "../_shared/notifyCommon.ts";

declare const Deno: any;

const STAGE_PAYLOAD_KEYS = ["project_id", "stage_id"];

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeadersFor(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!url || !serviceKey) return json(req, { error: "service_unconfigured" }, 500);

    const body = parseObjectBody(await req.json().catch(() => null));
    if (!body || rejectInexactKeys(body, STAGE_PAYLOAD_KEYS)) {
      return json(req, { error: "invalid_payload" }, 400);
    }
    const projectId = String(body.project_id || "").trim();
    const stageId = String(body.stage_id || "").trim();
    if (!UUID_RE.test(projectId)) return json(req, { error: "invalid_payload" }, 400);
    if (!isWorkflowStageId(stageId)) return json(req, { error: "invalid_payload" }, 400);

    const token = bearerToken(req);
    if (!token) return json(req, { error: "unauthorized" }, 401);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: authError } = await admin.auth.getUser(token);
    if (authError || !user?.id) return json(req, { error: "unauthorized" }, 401);
    const limited = await notifyUserLimited(admin, req, user.id);
    if (limited) return limited;

    const { data: project, error: projectError } = await admin
      .from("projects")
      .select(
        "id, name, client_id, designer_id, organization_id, workflow_completed, workflow_notify_version, workflow_last_added_stage",
      )
      .eq("id", projectId)
      .maybeSingle();
    if (projectError) throw projectError;
    if (!project) return json(req, { error: "not_found" }, 404);

    const { data: caller, error: callerError } = await admin
      .from("profiles")
      .select("id, name, role, organization_id")
      .eq("id", user.id)
      .maybeSingle();
    if (callerError) throw callerError;
    if (!caller || !callerIsStageEditor(project, user.id, caller)) {
      return json(req, { error: "forbidden" }, 403);
    }

    const completed = Array.isArray(project.workflow_completed) ? project.workflow_completed : [];
    const version = Number(project.workflow_notify_version || 0);
    const lastAdded = project.workflow_last_added_stage || null;
    if (
      version <= 0 ||
      lastAdded !== stageId ||
      !completed.some((id: unknown) => id === stageId)
    ) {
      return json(req, { error: "no_notifiable_stage_transition" }, 409);
    }

    const directorId = await loadDirectorId(admin, project.organization_id);
    const recipients = deriveStageRecipients(project, user.id, directorId);
    if (!recipients.length) return json(req, { ok: true, skipped: "no_recipients" });

    const label = stageLabel(stageId);
    const eventType = `PROJECT_STAGE_${stageId}_V${version}`;
    const payload = {
      category: "PROJECT",
      title: "Этап проекта",
      projectId: project.id,
      message: "",
      actorName: caller.name,
      actorRole: caller.role,
    };

    const results: Array<{ recipient: string; status: string }> = [];
    for (const recipientId of recipients) {
      const status = await claimAndSendTelegram(
        admin,
        url,
        serviceKey,
        eventType,
        project.id,
        recipientId,
        payload,
      );
      results.push({ recipient: recipientId, status });
    }

    return json(req, { ok: true, results, version, stage_id: stageId });
  } catch (error) {
    console.error("notify-project-stage failed", error instanceof Error ? error.message : "unknown");
    return json(req, { error: "notify_failed" }, 500);
  }
});
