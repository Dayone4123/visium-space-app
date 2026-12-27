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
  tabLabel,
  notifyUserLimited,
  createInAppNotification,
  readTelegramOutboundEnabled,
  TELEGRAM_OUTBOUND_PAUSE_LOG,
} from "../_shared/notifyCommon.ts";

declare const Deno: any;

const EVENT_TYPE = "FILE_COMMENT";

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
    if (!body || rejectForbiddenKeys(body, ["comment_id"])) return json(req, { error: "invalid_payload" }, 400);
    const commentId = String(body.comment_id || "").trim();
    if (!UUID_RE.test(commentId)) return json(req, { error: "invalid_payload" }, 400);

    const { data: comment, error: commentError } = await admin
      .from("file_comments")
      .select("id, file_id, file_version_id, author_id, body")
      .eq("id", commentId)
      .maybeSingle();
    if (commentError) throw commentError;
    if (!comment) return json(req, { error: "not_found" }, 404);
    if (comment.author_id !== user.id) return json(req, { error: "forbidden" }, 403);

    const { data: caller, error: callerError } = await admin
      .from("profiles")
      .select("id, name, role, organization_id")
      .eq("id", user.id)
      .maybeSingle();
    if (callerError) throw callerError;
    if (!caller) return json(req, { error: "forbidden" }, 403);
    if (caller.role === "ADMIN") return json(req, { ok: true, skipped: "admin" });

    const { data: file, error: fileError } = await admin
      .from("files")
      .select("id, project_id, name, tab_id")
      .eq("id", comment.file_id)
      .maybeSingle();
    if (fileError) throw fileError;
    if (!file) return json(req, { error: "not_found" }, 404);

    const { data: project, error: projectError } = await admin
      .from("projects")
      .select("id, name, client_id, designer_id, organization_id")
      .eq("id", file.project_id)
      .maybeSingle();
    if (projectError) throw projectError;
    if (!project || !callerCanAccessProject(project, user.id, caller)) {
      return json(req, { error: "forbidden" }, 403);
    }

    const text = String(comment.body || "").trim();
    if (!text) return json(req, { ok: true, skipped: "empty" });

    const directorId = await loadDirectorId(admin, project.organization_id);
    const recipients = derivePeerRecipients(project, user.id, directorId);
    if (!recipients.length) return json(req, { ok: true, skipped: "no_recipients" });

    const payload = {
      category: "COMMENT",
      title: "Новый комментарий к файлу",
      projectId: project.id,
      tab: file.tab_id,
      fileId: file.id,
      fileVersionId: comment.file_version_id,
      focus: "remarks",
      itemNames: [String(file.name || '').trim()].filter(Boolean),
      message: "",
      actorName: caller.name,
      actorRole: caller.role,
    };

    for (const recipientId of recipients) {
      await createInAppNotification(admin, EVENT_TYPE, comment.id, recipientId, payload);
    }

    if (!readTelegramOutboundEnabled()) {
      console.log(TELEGRAM_OUTBOUND_PAUSE_LOG);
      return json(req, { ok: true, messengerPaused: true, inApp: true });
    }

    const results: Array<{ recipient: string; status: string }> = [];
    for (const recipientId of recipients) {
      const { data: claim, error: claimError } = await admin.rpc("claim_telegram_dispatch_enabled", {
        p_event_type: EVENT_TYPE,
        p_entity_id: comment.id,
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
        p_event_type: EVENT_TYPE,
        p_entity_id: comment.id,
        p_recipient_user_id: recipientId,
        p_status: ok ? "sent" : "failed",
        p_last_error: ok ? null : `http_${sendRes?.status || 0}`,
      });
      results.push({ recipient: recipientId, status: ok ? "sent" : "failed" });
    }

    return json(req, { ok: true, results });
  } catch (error) {
    console.error("notify-file-comment failed", error instanceof Error ? error.message : "unknown");
    return json(req, { error: "notify_failed" }, 500);
  }
});
