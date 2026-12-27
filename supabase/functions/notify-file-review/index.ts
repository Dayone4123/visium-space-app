import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { corsHeadersFor } from "../_shared/cors.ts";
import { UUID_RE, bearerToken, callerCanAccessProject, createInAppNotification, json, notifyUserLimited, parseObjectBody, rejectForbiddenKeys } from "../_shared/notifyCommon.ts";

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
    if (!body || rejectForbiddenKeys(body, ["file_version_id"])) return json(req, { error: "invalid_payload" }, 400);
    const versionId = String(body.file_version_id || "").trim();
    if (!UUID_RE.test(versionId)) return json(req, { error: "invalid_payload" }, 400);

    const { data: version, error: versionError } = await admin
      .from("file_versions")
      .select("id, file_id, name, review_state, submitted_for_review_at, submitted_by")
      .eq("id", versionId)
      .maybeSingle();
    if (versionError) throw versionError;
    if (!version) return json(req, { error: "not_found" }, 404);
    const { data: file, error: fileError } = await admin
      .from("files")
      .select("id, project_id, tab_id, review_version_id, material_kind")
      .eq("id", version.file_id)
      .maybeSingle();
    if (fileError) throw fileError;
    if (!file || file.review_version_id !== version.id || version.review_state !== "SUBMITTED") {
      return json(req, { ok: true, skipped: "not_current_review" });
    }
    const { data: project, error: projectError } = await admin
      .from("projects")
      .select("id, name, client_id, designer_id, organization_id")
      .eq("id", file.project_id)
      .maybeSingle();
    if (projectError) throw projectError;
    const { data: caller, error: callerError } = await admin
      .from("profiles")
      .select("id, name, role, organization_id")
      .eq("id", user.id)
      .maybeSingle();
    if (callerError) throw callerError;
    if (!project || !caller || !callerCanAccessProject(project, user.id, caller) || caller.role === "CLIENT") {
      return json(req, { error: "forbidden" }, 403);
    }
    if (file.tab_id === 'FINAL_PROJECT' || file.tab_id === 'OTHER') {
      return json(req, { ok: true, skipped: 'section_without_review' });
    }
    if (file.material_kind === 'PROCUREMENT') {
      const scoped = createClient(url, Deno.env.get('SUPABASE_ANON_KEY') || '', { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
      const {data: snapshot,error: accessError} = await scoped.rpc('procurement_read_snapshot', {p_project_id: project.id});
      const {data: canEdit,error: editError} = await scoped.rpc('can_edit_project_tab', {p_project_id: project.id,p_tab_id:'PROCUREMENT'});
      if (accessError || editError || canEdit !== true || !snapshot?.versions?.some((v:{id:string;review_state:string})=>v.id===version.id&&v.review_state==='SUBMITTED')) return json(req,{error:'forbidden'},403);
    }
    if (!project.client_id) return json(req, { ok: true, skipped: "no_client" });

    const actorId = String(version.submitted_by || user.id);
    const { data: submitter } = actorId === user.id
      ? { data: caller }
      : await admin.from("profiles").select("id, name, role").eq("id", actorId).maybeSingle();

    await createInAppNotification(admin, "FILE_REVIEW_SUBMITTED", version.id, project.client_id, {
      category: "FILE",
      title: file.material_kind === 'PROCUREMENT' ? 'Предложение комплектации ждёт решения' : "Материал ждёт вашего решения",
      message: file.material_kind === 'PROCUREMENT' ? 'Откройте позицию и согласуйте вариант или попросите замену.' : "Откройте материал, проверьте замечания и примите решение.",
      projectId: project.id,
      tab: file.tab_id,
      fileId: file.id,
      fileVersionId: version.id,
      focus: "review",
      itemNames: [String(version.name || "").trim()].filter(Boolean),
      actorName: submitter?.name || caller.name,
      actorRole: submitter?.role || caller.role,
    });
    return json(req, { ok: true });
  } catch (error) {
    console.error("notify-file-review failed", error instanceof Error ? error.message : "unknown");
    return json(req, { error: "notify_failed" }, 500);
  }
});
