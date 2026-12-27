import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { corsHeadersFor, MAX_JSON_BYTES, rejectUnwantedRequest } from "../_shared/cors.ts";

declare const Deno: any;

const BOT_USERNAME = String(Deno.env.get("MAX_BOT_USERNAME") || "se14531948_bot")
  .trim()
  .replace(/^@/, "");

const sha256Hex = async (value: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
};

Deno.serve(async (req: Request) => {
  const blocked = rejectUnwantedRequest(req, MAX_JSON_BYTES);
  if (blocked) return blocked;
  const headers = { ...corsHeadersFor(req), "Content-Type": "application/json" };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });

  try {
    const url = Deno.env.get("SUPABASE_URL") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!url || !serviceKey) return json({ error: "service_unconfigured" }, 500);
    const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const token = String(req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
    const { data: { user }, error } = await db.auth.getUser(token);
    if (error || !user?.id) return json({ error: "unauthorized" }, 401);

    const body = await req.json().catch(() => ({}));
    const action = body?.action === "disconnect" ? "disconnect" : "connect";
    if (Object.keys(body || {}).some((key) => key !== "action")) return json({ error: "invalid_payload" }, 400);

    if (action === "disconnect") {
      const { error: updateError } = await db.from("profiles").update({
        max_user_id: null,
        max_chat_id: null,
        max_linked_at: null,
      }).eq("id", user.id);
      if (updateError) throw updateError;
      await db.from("max_link_tokens").delete().eq("user_id", user.id);
      return json({ ok: true });
    }

    const maxToken = String(Deno.env.get("MAX_BOT_TOKEN") || "").trim();
    const webhookSecret = String(Deno.env.get("MAX_WEBHOOK_SECRET") || "").trim();
    if (!maxToken || !webhookSecret || !/^[A-Za-z0-9_]{3,64}$/.test(BOT_USERNAME)) {
      return json({ error: "bot_unconfigured" }, 503);
    }
    const raw = crypto.randomUUID();
    await db.from("max_link_tokens").delete().eq("user_id", user.id);
    const { error: insertError } = await db.from("max_link_tokens").insert({
      token_hash: await sha256Hex(raw),
      user_id: user.id,
      expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    });
    if (insertError) throw insertError;
    return json({ url: `https://max.ru/${BOT_USERNAME}?start=${encodeURIComponent(raw)}` });
  } catch (error) {
    console.error("max-link failed", error instanceof Error ? error.message : "unknown");
    return json({ error: "Не удалось подготовить безопасную ссылку MAX" }, 500);
  }
});
