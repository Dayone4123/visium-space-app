import { corsHeadersFor, MAX_JSON_BYTES, rejectUnwantedRequest } from "../_shared/cors.ts";

declare const Deno: any;

/**
 * Historical duplicate of telegram-webhook. Live Telegram inbound is registered
 * only at /functions/v1/telegram-webhook. This function must not consume link
 * tokens or send Telegram messages for unauthenticated callers.
 *
 * SEND_NOTIFICATION remains 404; the internal transport is telegram-webhook
 * with a service_role Bearer.
 */
Deno.serve(async (req: Request) => {
  const blocked = rejectUnwantedRequest(req, MAX_JSON_BYTES);
  if (blocked) return blocked;

  const headers = { ...corsHeadersFor(req), "Content-Type": "application/json" };
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers });

  try {
    const update = await req.json().catch(() => null);
    if (update && typeof update === "object" && !Array.isArray(update) &&
      (update as { type?: unknown }).type === "SEND_NOTIFICATION") {
      return json({ error: "unsupported" }, 404);
    }
    return json({ error: "unsupported" }, 404);
  } catch {
    return json({ error: "unsupported" }, 404);
  }
});
