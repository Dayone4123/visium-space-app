/** Allowed browser origins for edge functions invoked from the SPA. */
const DEFAULT_ORIGIN = "https://vizium-space.ru";

const ALLOWED_ORIGINS = new Set([
  DEFAULT_ORIGIN,
  "https://www.vizium-space.ru",
  "http://localhost:5173",
  "http://localhost:3000",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:3000",
]);

export const MAX_JSON_BYTES = 64 * 1024;
export const MAX_WEBHOOK_JSON_BYTES = 256 * 1024;

/**
 * Reflect Origin only when it is on the allow-list.
 * Server-to-server callers (Telegram, cron) often omit Origin — fall back to the site origin.
 */
export const corsHeadersFor = (req: Request): Record<string, string> => {
  const origin = req.headers.get("Origin") || "";
  const allowOrigin = ALLOWED_ORIGINS.has(origin) ? origin : DEFAULT_ORIGIN;
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
};

export const jsonResponse = (
  req: Request,
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeadersFor(req),
      "Content-Type": "application/json",
      ...(extraHeaders || {}),
    },
  });

/** OPTIONS 200, non-POST 405, oversized Content-Length 413. */
export const rejectUnwantedRequest = (
  req: Request,
  maxBytes = MAX_JSON_BYTES,
): Response | null => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeadersFor(req) });
  }
  if (req.method !== "POST") {
    return jsonResponse(req, { error: "method_not_allowed" }, 405);
  }
  const raw = req.headers.get("content-length");
  if (raw != null && raw !== "") {
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) {
      return jsonResponse(req, { error: "invalid_payload" }, 400);
    }
    if (n > maxBytes) {
      return jsonResponse(req, { error: "payload_too_large" }, 413);
    }
  }
  return null;
};
