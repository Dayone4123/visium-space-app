import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { corsHeadersFor, MAX_JSON_BYTES, rejectUnwantedRequest } from "../_shared/cors.ts";
import { approvalCanonicalPayload, createApprovalCertificatePdf, sha256Text } from "../_shared/approvalCertificate.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  const blocked = rejectUnwantedRequest(req, MAX_JSON_BYTES);
  if (blocked) return blocked;
  const headers = { ...corsHeadersFor(req), "Content-Type": "application/json" };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "invalid_payload" }, 400);
    if (Object.keys(body).some((key) => !["fileId", "approvalVersion"].includes(key))) return json({ error: "invalid_payload" }, 400);
    const fileId = String((body as { fileId?: unknown }).fileId || "");
    const approvalVersion = Number((body as { approvalVersion?: unknown }).approvalVersion);
    if (!UUID_RE.test(fileId) || !Number.isSafeInteger(approvalVersion) || approvalVersion < 1) return json({ error: "invalid_payload" }, 400);

    const url = Deno.env.get("SUPABASE_URL") || "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const authorization = req.headers.get("Authorization") || "";
    const token = authorization.replace(/^Bearer\s+/i, "");
    const service = createClient(url, serviceKey);
    const { data: { user }, error: userError } = await service.auth.getUser(token);
    if (userError || !user) return json({ error: "unauthorized" }, 401);
    const caller = createClient(url, anonKey, { global: { headers: { Authorization: authorization } } });
    const { data: event, error: eventError } = await caller.from("file_approval_events")
      .select("id,file_id,project_id,actor_user_id,actor_role,approval_status,approval_version,client_comment,file_name,storage_path,content_sha256,occurred_at")
      .eq("file_id", fileId).eq("approval_version", approvalVersion).single();
    if (eventError || !event) return json({ error: "not_found" }, 404);

    const [{ data: actor }, { data: project }] = await Promise.all([
      service.from("profiles").select("name").eq("id", event.actor_user_id).maybeSingle(),
      service.from("projects").select("name").eq("id", event.project_id).maybeSingle(),
    ]);
    const payload = approvalCanonicalPayload({
      eventId: event.id, fileId: event.file_id, projectId: event.project_id,
      actorUserId: event.actor_user_id, actorRole: event.actor_role,
      approvalStatus: event.approval_status, approvalVersion: event.approval_version,
      fileName: event.file_name, storagePath: event.storage_path, contentSha256: event.content_sha256,
      occurredAt: event.occurred_at, clientComment: event.client_comment,
    });
    const payloadSha256 = await sha256Text(payload);
    const path = `approvals/${event.id}.pdf`;
    const existing = await service.storage.from("consent-logs").download(path);
    if (existing.error || !existing.data) {
      const pdf = createApprovalCertificatePdf({ projectName: project?.name || "", actorName: actor?.name || "", payload, payloadSha256 });
      const upload = await service.storage.from("consent-logs").upload(path, pdf, { contentType: "application/pdf", upsert: false });
      if (upload.error && !/already exists|duplicate/i.test(upload.error.message || "")) throw upload.error;
    }
    const { data: signed, error: signedError } = await service.storage.from("consent-logs")
      .createSignedUrl(path, 300, { download: `approval_${event.id}.pdf` });
    if (signedError || !signed?.signedUrl) throw signedError || new Error("signed_url_failed");
    const publicUrl = new URL(signed.signedUrl);
    const publicOrigin = new URL(
      Deno.env.get("SUPABASE_PUBLIC_URL") || "https://api.vizium-space.ru",
    );
    publicUrl.protocol = publicOrigin.protocol; publicUrl.host = publicOrigin.host; publicUrl.port = publicOrigin.port;
    return json({ url: publicUrl.toString(), payloadSha256 });
  } catch {
    return json({ error: "certificate_failed" }, 500);
  }
});
