import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { corsHeadersFor } from "../_shared/cors.ts";
import { UUID_RE, bearerToken, callerCanAccessProject, createInAppNotification, derivePeerRecipients, json, loadDirectorId, notifyUserLimited, parseObjectBody, rejectForbiddenKeys } from "../_shared/notifyCommon.ts";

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
    if (!body || rejectForbiddenKeys(body, ["remark_id"])) return json(req, { error: "invalid_payload" }, 400);
    const remarkId = String(body.remark_id || "").trim();
    if (!UUID_RE.test(remarkId)) return json(req, { error: "invalid_payload" }, 400);
    const { data: remark, error: remarkError } = await admin.from("file_remarks")
      .select("id, file_id, file_version_id, project_id, author_user_id, status, last_changed_at")
      .eq("id", remarkId).maybeSingle();
    if (remarkError) throw remarkError;
    if (!remark) return json(req, { error: "not_found" }, 404);
    const { data: event, error: eventError } = await admin.from("file_remark_events")
      .select("id, actor_user_id, event_type, occurred_at")
      .eq("remark_id", remark.id)
      .order("occurred_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (eventError) throw eventError;
    if (!event || event.actor_user_id !== user.id) return json(req, { error: "forbidden" }, 403);
    const { data: file, error: fileError } = await admin.from("files")
      .select("id, name, tab_id").eq("id", remark.file_id).maybeSingle();
    if (fileError) throw fileError;
    const { data: project, error: projectError } = await admin.from("projects")
      .select("id, client_id, designer_id, organization_id").eq("id", remark.project_id).maybeSingle();
    if (projectError) throw projectError;
    const { data: caller, error: callerError } = await admin.from("profiles")
      .select("id, name, role, organization_id").eq("id", user.id).maybeSingle();
    if (callerError) throw callerError;
    if (!file || !project || !caller || !callerCanAccessProject(project, user.id, caller)) return json(req, { error: "forbidden" }, 403);
    const directorId = await loadDirectorId(admin, project.organization_id);
    const recipients = derivePeerRecipients(project, user.id, directorId);
    const eventType = event.event_type === "DONE" ? "FILE_REMARK_DONE" : "FILE_REMARK_OPEN";
    const title = event.event_type === "DONE" ? "Замечание выполнено" : event.event_type === "CREATED" ? "Новое замечание" : "Замечание открыто снова";
    const entityKey = String(event.id);
    for (const recipientId of recipients) {
      await createInAppNotification(admin, eventType, entityKey, recipientId, {
        category: "COMMENT", title, message: "", projectId: project.id, tab: file.tab_id,
        fileId: file.id, fileVersionId: remark.file_version_id, focus: "remarks",
        itemNames: [String(file.name || "").trim()].filter(Boolean), actorName: caller.name, actorRole: caller.role,
      });
    }
    return json(req, { ok: true });
  } catch (error) {
    console.error("notify-file-remark failed", error instanceof Error ? error.message : "unknown");
    return json(req, { error: "notify_failed" }, 500);
  }
});
