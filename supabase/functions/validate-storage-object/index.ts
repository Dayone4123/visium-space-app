import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { corsHeadersFor, rejectUnwantedRequest } from "../_shared/cors.ts";
import { validateFileContent } from "../_shared/fileContentValidation.mjs";

const MAX_JSON_BYTES = 4096;
const ALLOWED_BUCKETS = new Set(["project-files", "chat-attachments", "avatars"]);
const SHA_RE = /^[0-9a-f]{64}$/;

const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes))
  .map((value) => value.toString(16).padStart(2, "0")).join("");

Deno.serve(async (req: Request) => {
  const blocked = rejectUnwantedRequest(req, MAX_JSON_BYTES);
  if (blocked) return blocked;
  const corsHeaders = corsHeadersFor(req);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "invalid_payload" }, 400);
    if (Object.keys(body).some((key) => !["bucket", "path"].includes(key))) return json({ error: "invalid_payload" }, 400);
    const bucket = String((body as { bucket?: unknown }).bucket || "");
    const path = String((body as { path?: unknown }).path || "");
    if (!ALLOWED_BUCKETS.has(bucket) || !path || path.length > 900 || path.includes("..") || path.startsWith("/")) {
      return json({ error: "invalid_payload" }, 400);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    const admin = createClient(supabaseUrl, serviceKey);
    const { data: { user }, error: authError } = await admin.auth.getUser(token);
    if (authError || !user) return json({ error: "unauthorized" }, 401);
    const userDb = createClient(supabaseUrl, serviceKey, { global: { headers: { Authorization: `Bearer ${token}` } } });
    const { data: allowed, error: allowedError } = await userDb.rpc("can_validate_storage_object", {
      p_bucket: bucket,
      p_name: path,
    });
    if (allowedError || allowed !== true) return json({ error: "forbidden" }, 403);

    const { data: object, error: downloadError } = await admin.storage.from(bucket).download(path);
    if (downloadError || !object) return json({ error: "storage_object_unavailable" }, 409);
    const content = new Uint8Array(await object.arrayBuffer());
    const fileName = path.split("/").pop() || "file";
    const validation = validateFileContent(fileName, content, object.type);
    const sha256 = hex(await crypto.subtle.digest("SHA-256", content));
    if (!SHA_RE.test(sha256)) throw new Error("hash_failed");
    const details = {
      code: validation.code,
      method: "server_full_sha256_and_format_v3",
      checked_at: new Date().toISOString(),
      antivirus_scanned: false,
    };
    const status = !validation.ok
      ? "REJECTED"
      : validation.code === "safe_unrecognized_format" ? "SCREENED" : "FORMAT_VERIFIED";
    const { error: updateError } = await admin.from("storage_object_validations").update({
      status,
      sha256,
      byte_size: content.byteLength,
      details,
      validated_at: new Date().toISOString(),
    }).eq("bucket_id", bucket).eq("object_name", path);
    if (updateError) throw updateError;

    if (!validation.ok) {
      await admin.storage.from(bucket).remove([path]).catch(() => undefined);
      return json({ error: "file_content_rejected", code: validation.code }, 422);
    }
    await admin.from("files").update({
      content_validation_status: status,
      content_validation_details: details,
      content_sha256: sha256,
    }).eq("storage_path", path);
    return json({ status, sha256, antivirusScanned: false });
  } catch {
    const corsHeaders = corsHeadersFor(req);
    return new Response(JSON.stringify({ error: "validation_failed" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
