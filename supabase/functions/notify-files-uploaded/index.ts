import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { corsHeadersFor } from "../_shared/cors.ts";
import {
  UUID_RE,
  bearerToken,
  callerCanAccessProject,
  derivePeerRecipients,
  escapeHtml,
  fileWord,
  json,
  loadDirectorId,
  normalizeUuidList,
  parseObjectBody,
  projectQuoted,
  rejectForbiddenKeys,
  sendAppNotification,
  tabLabel,
  notifyUserLimited,
  createInAppNotification,
  readTelegramOutboundEnabled,
  TELEGRAM_OUTBOUND_PAUSE_LOG,
} from "../_shared/notifyCommon.ts";

declare const Deno: any;

const EVENT_TYPE = "FILE_UPLOAD";
const roomKey = (value: string | null | undefined) => value ?? "";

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
    if (!body || rejectForbiddenKeys(body, ["file_ids"])) return json(req, { error: "invalid_payload" }, 400);
    const fileIds = normalizeUuidList(body.file_ids);
    if (!fileIds || fileIds.length < 1 || fileIds.length > 40) return json(req, { error: "invalid_payload" }, 400);

    const { data: files, error: filesError } = await admin
      .from("files")
      .select("id, project_id, name, tab_id, room, uploader_id, current_version_id")
      .in("id", fileIds);
    if (filesError) throw filesError;
    if (!files || files.length !== fileIds.length) return json(req, { error: "not_found" }, 404);

    const first = files[0];
    const sameBatch = files.every((row: any) =>
      row.project_id === first.project_id &&
      row.tab_id === first.tab_id &&
      roomKey(row.room) === roomKey(first.room)
    );
    if (!sameBatch) return json(req, { error: "invalid_batch" }, 400);
    if (files.some((row: any) => row.uploader_id !== user.id)) return json(req, { error: "forbidden" }, 403);

    const { data: caller, error: callerError } = await admin
      .from("profiles")
      .select("id, name, role, organization_id")
      .eq("id", user.id)
      .maybeSingle();
    if (callerError) throw callerError;
    if (!caller) return json(req, { error: "forbidden" }, 403);
    if (caller.role === "ADMIN") return json(req, { ok: true, skipped: "admin" });

    const { data: project, error: projectError } = await admin
      .from("projects")
      .select("id, name, client_id, designer_id, organization_id")
      .eq("id", first.project_id)
      .maybeSingle();
    if (projectError) throw projectError;
    if (!project || !callerCanAccessProject(project, user.id, caller)) {
      return json(req, { error: "forbidden" }, 403);
    }

    const directorId = await loadDirectorId(admin, project.organization_id);
    let recipients = derivePeerRecipients(project, user.id, directorId);
    // Historical endpoint must not expose new drafts, even through a direct call.
    if (project.client_id && recipients.includes(project.client_id)) {
      const { data: published, error: publishedError } = await admin.from("file_versions")
        .select("id").in("file_id", fileIds).not("client_visible_at", "is", null);
      if (publishedError) throw publishedError;
      const visibleIds = new Set((published || []).map((row: { id: string }) => row.id));
      if (files.some((row: { current_version_id?: string }) => !visibleIds.has(row.current_version_id || ""))) {
        recipients = recipients.filter((id: string) => id !== project.client_id);
      }
    }
    const names = files.map((row: any) => String(row.name || "").trim()).filter(Boolean);
    if (!names.length || recipients.length === 0) {
      return json(req, { ok: true, skipped: names.length ? "no_recipients" : "empty" });
    }

    const title = names.length === 1 ? "Новый файл" : "Новые файлы";
    const message = "";

    const sortedIds = [...fileIds].sort();
    const entityKey = sortedIds.join(",");
    for (const recipientId of recipients) {
      await createInAppNotification(admin, EVENT_TYPE, entityKey, recipientId, {
        category: "FILE",
        title,
        message,
        projectId: project.id,
        tab: first.tab_id,
        itemNames: names.slice(0, 5),
        actorName: caller.name,
        actorRole: caller.role,
      });
    }

    if (!readTelegramOutboundEnabled()) {
      console.log(TELEGRAM_OUTBOUND_PAUSE_LOG);
      return json(req, { ok: true, messengerPaused: true, inApp: true });
    }

    const results: Array<{ recipient: string; status: string }> = [];
    for (const recipientId of recipients) {
      const { data: claim, error: claimError } = await admin.rpc("claim_telegram_dispatch_batch_enabled", {
        p_event_type: EVENT_TYPE,
        p_entity_ids: sortedIds,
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

      const sendRes = await sendAppNotification(url, serviceKey, {
        userId: recipientId,
        category: "FILE",
        title,
        message,
        projectId: project.id,
        tab: first.tab_id,
        itemNames: names.slice(0, 5),
      });
      const ok = Boolean(sendRes?.ok);
      await admin.rpc("mark_telegram_dispatch_batch", {
        p_event_type: EVENT_TYPE,
        p_entity_ids: sortedIds,
        p_recipient_user_id: recipientId,
        p_status: ok ? "sent" : "failed",
        p_last_error: ok ? null : `http_${sendRes?.status || 0}`,
      });
      results.push({ recipient: recipientId, status: ok ? "sent" : "failed" });
    }

    return json(req, { ok: true, results });
  } catch (error) {
    console.error("notify-files-uploaded failed", error instanceof Error ? error.message : "unknown");
    return json(req, { error: "notify_failed" }, 500);
  }
});
