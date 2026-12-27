import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { corsHeadersFor } from "../_shared/cors.ts";
import {
  UUID_RE,
  bearerToken,
  callerIsQuestionnaireStaffEditor,
  claimAndSendTelegram,
  json,
  parseObjectBody,
  platformRole,
  projectQuoted,
  rejectForbiddenKeys,
  notifyUserLimited,
} from "../_shared/notifyCommon.ts";

declare const Deno: any;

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

    const body = parseObjectBody(await req.json().catch(() => null));
    if (!body || rejectForbiddenKeys(body, ["questionnaire_id", "slot"])) {
      return json(req, { error: "invalid_payload" }, 400);
    }
    const questionnaireId = String(body.questionnaire_id || "").trim();
    const slot = String(body.slot || "").trim();
    if (!UUID_RE.test(questionnaireId) || (slot !== "designer" && slot !== "client")) {
      return json(req, { error: "invalid_payload" }, 400);
    }

    const { data: questionnaire, error: qError } = await admin
      .from("project_questionnaires")
      .select("id, project_id, mode, designer_file_url, client_response_url, telegram_epoch")
      .eq("id", questionnaireId)
      .maybeSingle();
    if (qError) throw qError;
    if (!questionnaire) return json(req, { error: "not_found" }, 404);
    if (questionnaire.mode !== "custom") return json(req, { error: "invalid_mode" }, 409);

    const { data: project, error: projectError } = await admin
      .from("projects")
      .select("id, name, client_id, designer_id, organization_id")
      .eq("id", questionnaire.project_id)
      .maybeSingle();
    if (projectError) throw projectError;
    if (!project) return json(req, { error: "not_found" }, 404);

    const { data: caller, error: callerError } = await admin
      .from("profiles")
      .select("id, name, role, organization_id, org_role, permissions")
      .eq("id", user.id)
      .maybeSingle();
    if (callerError) throw callerError;
    if (!caller) return json(req, { error: "forbidden" }, 403);

    const epoch = Number(questionnaire.telegram_epoch || 0);
    let eventType = "";
    let recipientId: string | null = null;
    let title = "";
    let message = "";

    if (slot === "designer") {
      if (!questionnaire.designer_file_url) return json(req, { error: "missing_file" }, 409);
      if (!callerIsQuestionnaireStaffEditor(project, user.id, caller)) {
        return json(req, { error: "forbidden" }, 403);
      }
      recipientId = project.client_id || null;
      eventType = `QUESTIONNAIRE_FILE_DESIGNER_E${epoch}`;
      title = "Файл анкеты";
      message = "";
    } else {
      if (!questionnaire.client_response_url) return json(req, { error: "missing_file" }, 409);
      if (platformRole(caller.role) !== "CLIENT" || project.client_id !== user.id) {
        return json(req, { error: "forbidden" }, 403);
      }
      recipientId = project.designer_id || null;
      eventType = `QUESTIONNAIRE_FILE_CLIENT_E${epoch}`;
      title = "Ответ по анкете";
      message = "";
    }

    if (!recipientId || recipientId === user.id) {
      return json(req, { ok: true, skipped: recipientId ? "self" : "no_recipients" });
    }

    const payload = {
      category: "FILE",
      title,
      projectId: project.id,
      tab: "QUESTIONNAIRE",
      message,
      actorName: caller.name,
      actorRole: caller.role,
    };
    const status = await claimAndSendTelegram(
      admin,
      url,
      serviceKey,
      eventType,
      questionnaire.id,
      recipientId,
      payload,
    );
    return json(req, { ok: true, results: [{ recipient: recipientId, status }], epoch, slot });
  } catch (error) {
    console.error("notify-questionnaire-file failed", error instanceof Error ? error.message : "unknown");
    return json(req, { error: "notify_failed" }, 500);
  }
});
