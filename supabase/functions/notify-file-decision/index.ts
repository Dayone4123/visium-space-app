import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { corsHeadersFor } from "../_shared/cors.ts";
import {
  UUID_RE,
  bearerToken,
  callerCanAccessProject,
  derivePeerRecipients,
  escapeHtml,
  json,
  loadDirectorId,
  parseObjectBody,
  projectQuoted,
  quote,
  rejectForbiddenKeys,
  sendAppNotification,
  notifyUserLimited,
  createInAppNotification,
  readTelegramOutboundEnabled,
  TELEGRAM_OUTBOUND_PAUSE_LOG,
} from "../_shared/notifyCommon.ts";

declare const Deno: any;

const STATUS_COPY: Record<string, { event: string; title: string; label: string }> = {
  approved: { event: "APPROVED", title: "Файл утверждён", label: "утверждён" },
  edits: { event: "EDITS", title: "Нужны правки", label: "нужны правки" },
  rejected: { event: "REJECTED", title: "Файл не подходит", label: "не подходит" },
};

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
    if (!body || rejectForbiddenKeys(body, ["file_id"])) return json(req, { error: "invalid_payload" }, 400);
    const fileId = String(body.file_id || "").trim();
    if (!UUID_RE.test(fileId)) return json(req, { error: "invalid_payload" }, 400);

    const { data: file, error: fileError } = await admin
      .from("files")
      .select("id, project_id, name, tab_id, approval_status, approval_status_version, client_comment, review_version_id, material_kind")
      .eq("id", fileId)
      .maybeSingle();
    if (fileError) throw fileError;
    if (!file) return json(req, { error: "not_found" }, 404);

    const { data: project, error: projectError } = await admin
      .from("projects")
      .select("id, name, client_id, designer_id, organization_id")
      .eq("id", file.project_id)
      .maybeSingle();
    if (projectError) throw projectError;
    if (!project) return json(req, { error: "not_found" }, 404);
    if (project.client_id !== user.id) return json(req, { error: "forbidden" }, 403);

    const { data: caller, error: callerError } = await admin
      .from("profiles")
      .select("id, name, role, organization_id")
      .eq("id", user.id)
      .maybeSingle();
    if (callerError) throw callerError;
    if (!caller || !callerCanAccessProject(project, user.id, caller)) {
      return json(req, { error: "forbidden" }, 403);
    }
    if (file.material_kind === 'PROCUREMENT') {
      const scoped = createClient(url, Deno.env.get('SUPABASE_ANON_KEY') || '', { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
      const {data: snapshot,error: accessError} = await scoped.rpc('procurement_read_snapshot', {p_project_id: project.id});
      if (accessError || !snapshot?.versions?.some((v:{id:string;review_state:string})=>v.id===file.review_version_id&&v.review_state==='DECIDED')) return json(req,{error:'forbidden'},403);
    }

    const copy = STATUS_COPY[String(file.approval_status || "")];
    if (!copy) return json(req, { ok: true, skipped: "pending" });

    const version = Number(file.approval_status_version || 0);
    const { data: decision, error: decisionError } = await admin
      .from("file_approval_events")
      .select("file_version_id, file_name, actor_user_id, approval_status")
      .eq("file_id", file.id)
      .eq("approval_version", version)
      .maybeSingle();
    if (decisionError) throw decisionError;
    if (!decision || decision.actor_user_id !== user.id || decision.approval_status !== file.approval_status) {
      return json(req, { ok: true, skipped: "decision_changed" });
    }
    const eventType = `FILE_DECISION_${copy.event}_V${version}`;
    const directorId = await loadDirectorId(admin, project.organization_id);
    const recipients = derivePeerRecipients(project, user.id, directorId);
    if (!recipients.length) return json(req, { ok: true, skipped: "no_recipients" });

    const payload = {
      category: "COMMENT",
      title: file.material_kind === 'PROCUREMENT' ? (file.approval_status === 'approved' ? 'Позиция комплектации согласована' : 'Запрошена замена в комплектации') : copy.title,
      projectId: project.id,
      tab: file.tab_id,
      fileId: file.id,
      fileVersionId: decision.file_version_id,
      focus: "review",
      itemNames: [String(decision.file_name || '').trim()].filter(Boolean),
      message: "",
      actorName: caller.name,
      actorRole: caller.role,
    };

    for (const recipientId of recipients) {
      await createInAppNotification(admin, eventType, file.id, recipientId, payload);
    }

    if (!readTelegramOutboundEnabled()) {
      console.log(TELEGRAM_OUTBOUND_PAUSE_LOG);
      return json(req, { ok: true, messengerPaused: true, inApp: true });
    }

    const results: Array<{ recipient: string; status: string }> = [];
    for (const recipientId of recipients) {
      const { data: claim, error: claimError } = await admin.rpc("claim_telegram_dispatch_enabled", {
        p_event_type: eventType,
        p_entity_id: file.id,
        p_recipient_user_id: recipientId,
      });
      if (claimError) throw claimError;
      if (claim === "already_sent" || claim === "in_flight") {
        results.push({ recipient: recipientId, status: String(claim) });
        continue;
      }
      if (claim !== "claimed") {
        results.push({ recipient: recipientId, status: "skipped" });
        continue;
      }
      const sendRes = await sendAppNotification(url, serviceKey, { ...payload, userId: recipientId });
      const ok = Boolean(sendRes?.ok);
      await admin.rpc("mark_telegram_dispatch", {
        p_event_type: eventType,
        p_entity_id: file.id,
        p_recipient_user_id: recipientId,
        p_status: ok ? "sent" : "failed",
        p_last_error: ok ? null : `http_${sendRes?.status || 0}`,
      });
      results.push({ recipient: recipientId, status: ok ? "sent" : "failed" });
    }

    return json(req, { ok: true, results, version, status: file.approval_status });
  } catch (error) {
    console.error("notify-file-decision failed", error instanceof Error ? error.message : "unknown");
    return json(req, { error: "notify_failed" }, 500);
  }
});
