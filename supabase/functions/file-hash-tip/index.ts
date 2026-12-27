import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { corsHeadersFor, MAX_JSON_BYTES, rejectUnwantedRequest } from "../_shared/cors.ts";

declare const Deno: any;

const SHA_RE = /^[a-f0-9]{64}$/i;

type TipVerdict = "CLEAN" | "PENDING" | "REJECTED";

const isPrivateHostname = (hostname: string) => {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost")) {
    return true;
  }
  if (host === "::1" || host === "[::1]") return true;
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!ipv4) return false;
  const parts = ipv4.slice(1).map((n) => Number(n));
  if (parts.some((n) => n > 255)) return true;
  const [a, b] = parts;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
};

const isSafeTipUrl = (value: string) => {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    if (isPrivateHostname(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
};

const lookupCloudTip = async (sha256: string): Promise<{
  verdict: TipVerdict;
  details: Record<string, unknown>;
}> => {
  const endpoint = Deno.env.get("FILE_TIP_URL") || "";
  const apiKey = Deno.env.get("FILE_TIP_API_KEY") || "";
  if (!endpoint || !apiKey) {
    return {
      verdict: "PENDING",
      details: { tip: "skipped", reason: "unconfigured" },
    };
  }
  if (!isSafeTipUrl(endpoint)) {
    return {
      verdict: "PENDING",
      details: { tip: "skipped", reason: "unsafe_endpoint" },
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ hash: sha256, hash_type: "sha256" }),
      signal: controller.signal,
    });
    const payload = await response.json().catch(() => ({}));
    const raw = String(payload?.verdict || payload?.status || payload?.detection || "").toLowerCase();
    let verdict: TipVerdict = "CLEAN";
    if (raw.includes("malic") || raw.includes("detect") || raw === "rejected" || raw === "infected") {
      verdict = "REJECTED";
    } else if (raw.includes("pend") || raw.includes("unknown") || response.status === 202) {
      verdict = "PENDING";
    }
    return {
      verdict,
      details: { tip: "cloud", http_status: response.status },
    };
  } catch {
    return {
      verdict: "PENDING",
      details: { tip: "error" },
    };
  } finally {
    clearTimeout(timer);
  }
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIP_KEYS = new Set(["fileId", "sha256", "fileName"]);

Deno.serve(async (req: Request) => {
  const blocked = rejectUnwantedRequest(req, MAX_JSON_BYTES);
  if (blocked) return blocked;
  const corsHeaders = corsHeadersFor(req);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "invalid_payload" }, 400);
    }
    if (Object.keys(body).some((key) => !TIP_KEYS.has(key))) {
      return json({ error: "invalid_payload" }, 400);
    }
    const fileId = String((body as { fileId?: unknown }).fileId || "").trim();
    const sha256 = String((body as { sha256?: unknown }).sha256 || "").toLowerCase();
    const fileName = String((body as { fileName?: unknown }).fileName || "").slice(0, 200);

    if (!UUID_RE.test(fileId) || !SHA_RE.test(sha256)) {
      return json({ error: "invalid_payload" }, 400);
    }

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "unauthorized" }, 401);
    const { data: { user }, error: authError } = await supabase.auth.getUser(
      authHeader.replace("Bearer ", ""),
    );
    if (authError || !user) return json({ error: "unauthorized" }, 401);

    const { data: fileRow, error: fileError } = await supabase
      .from("files")
      .select("id, uploader_id, name, storage_path, content_validation_status, content_validation_details, content_sha256")
      .eq("id", fileId)
      .maybeSingle();
    if (fileError || !fileRow) return json({ error: "not_found" }, 404);
    if (fileRow.uploader_id !== user.id) return json({ error: "forbidden" }, 403);

    const storagePath = String(fileRow.storage_path || "").trim();
    const serverSha256 = String(fileRow.content_sha256 || "").toLowerCase();
    if (!storagePath || !["FORMAT_VERIFIED", "SCREENED"].includes(fileRow.content_validation_status) || !SHA_RE.test(serverSha256)) {
      return json({ error: "storage_object_not_verified" }, 409);
    }
    const tip = await lookupCloudTip(serverSha256);
    const tipVerdict: TipVerdict = tip.verdict === "CLEAN" ? "PENDING" : tip.verdict;
    const scanDetails = {
      sha256: serverSha256, sha256_source: "server_full_object", file_name: fileRow.name,
      checked_at: new Date().toISOString(), format_validation: fileRow.content_validation_details, ...tip.details,
    };
    const { error: updateError } = await supabase.from("files").update({
      scan_status: tipVerdict, scan_details: scanDetails,
    }).eq("id", fileId);
    if (updateError) {
      console.error("file_hash_tip_update_failed", { code: updateError.code, status: "database_update_failed" });
      return json({ error: "tip_update_failed" }, 500);
    }
    if (tipVerdict === "REJECTED") {
      await supabase.storage.from("project-files").remove([storagePath]).catch(() => undefined);
      return json({ error: "file_scan_rejected" }, 422);
    }
    return json({ status: tipVerdict, contentStatus: fileRow.content_validation_status });
  } catch (error) {
    console.error("file_hash_tip_failed", { name: error instanceof Error ? error.name : "unknown" });
    return json({ error: "tip_failed" }, 500);
  }
});
