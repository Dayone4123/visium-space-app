/**
 * Live negative probes for execute-project-deletion.
 * No account creation, no OTP, no job, no Storage.
 * Prints status codes only.
 */
const API = process.env.VIZIUM_FUNCTIONS_BASE || "https://api.vizium-space.ru/functions/v1/execute-project-deletion";
const NIL = "00000000-0000-4000-8000-000000000000";
const INVALID_JWT = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.invalid";

const call = async (method, { headers = {}, body } = {}) => {
  const init = { method, headers: { ...headers } };
  if (body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = body;
  }
  const response = await fetch(API, init);
  const text = await response.text();
  if (/service_role|SUPABASE_SERVICE_ROLE|SMTP_PASS|TELEGRAM_BOT_TOKEN|source_object_path|archive_object_path/i.test(text)) {
    throw new Error("probe response leaked");
  }
  let error = "";
  try {
    const parsed = JSON.parse(text);
    error = typeof parsed.error === "string" && /^[a-z0-9_]{1,40}$/.test(parsed.error) ? parsed.error : "";
  } catch {
    error = "";
  }
  return { status: response.status, error };
};

const expect = (name, ok, detail) => {
  if (!ok) {
    console.error(`FAIL ${name} ${detail}`);
    process.exitCode = 1;
    return;
  }
  console.log(`OK ${name} ${detail}`);
};

const anon = process.env.VIZIUM_ANON_KEY || "";
if (!anon) throw new Error("anon key missing");

const noJwt = await call("POST", {
  headers: { apikey: anon },
  body: JSON.stringify({ request_id: NIL }),
});
expect("no-jwt", noJwt.status === 401, String(noJwt.status));

const invalid = await call("POST", {
  headers: {
    apikey: anon,
    Authorization: `Bearer ${INVALID_JWT}`,
  },
  body: JSON.stringify({ request_id: NIL }),
});
expect("invalid-jwt", invalid.status === 401, String(invalid.status));

const get = await call("GET", { headers: { apikey: anon, Authorization: `Bearer ${anon}` } });
expect("get", get.status === 405, String(get.status));

const malformed = await call("POST", {
  headers: { apikey: anon, Authorization: `Bearer ${anon}` },
  body: "{",
});
expect("malformed", malformed.status === 400 && malformed.error === "invalid_request", String(malformed.status));

const extra = await call("POST", {
  headers: { apikey: anon, Authorization: `Bearer ${anon}` },
  body: JSON.stringify({ request_id: NIL, bucket: "project-files", source_path: "hidden" }),
});
expect("unknown-fields", extra.status === 400 && extra.error === "invalid_request", String(extra.status));

if (process.exitCode) {
  console.error("project-deletion-edge-probes FAILED");
  process.exit(process.exitCode);
}
console.log("project-deletion-edge-probes OK");
