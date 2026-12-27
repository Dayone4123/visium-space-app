import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { corsHeadersFor, rejectUnwantedRequest } from "../_shared/cors.ts";
import { trustedClientIp, hashIpKey, hashTargetKey } from "../_shared/clientIp.ts";
declare const Deno: any;

Deno.serve(async (req: Request) => {
  const rejected = rejectUnwantedRequest(req, 4096);
  if (rejected) return rejected;
  const headers = { ...corsHeadersFor(req), "Content-Type": "application/json", "Cache-Control": "no-store" };
  const json = (body: unknown, status = 400) => new Response(JSON.stringify(body), { status, headers });
  const invalid = () => json({ error: "invalid_credentials", error_code: "invalid_credentials", msg: "Invalid login credentials" });
  try {
    const raw = await req.text();
    if (new TextEncoder().encode(raw).length > 4096) return json({ error: "payload_too_large" }, 413);
    const body = JSON.parse(raw);
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!email || email.length > 254 || !email.includes("@") || !password || password.length > 1024) return invalid();
    const db = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false, autoRefreshToken: false } });
    const ip = trustedClientIp(req);
    const budgets = await Promise.all([
      db.rpc("consume_abuse_budget", { p_bucket: "password_login_ip", p_key: await hashIpKey(ip), p_limit: 8, p_window_seconds: 60 }),
      db.rpc("consume_abuse_budget", { p_bucket: "password_login_account", p_key: await hashTargetKey("email", email), p_limit: 5, p_window_seconds: 300 }),
    ]);
    if (budgets.some(x => x.error || x.data !== true)) return json({ error: "rate_limit", error_code: "over_request_rate_limit", msg: "Too many attempts" }, 429);
    const auth = (Deno.env.get("GOTRUE_URL") || "http://auth:9999").replace(/\/$/, "");
    const response = await fetch(`${auth}/token?grant_type=password`, {
      method: "POST", signal: AbortSignal.timeout(8000),
      headers: { "Content-Type": "application/json", "X-Forwarded-For": ip, apikey: Deno.env.get("SUPABASE_ANON_KEY") },
      body: JSON.stringify({ email, password }),
    });
    if (!response.ok) return response.status === 429 ? json({ error: "rate_limit", msg: "Too many attempts" }, 429) : invalid();
    const session = await response.json();
    const { data: profile, error } = await db.from("profiles").select("blocked_at").eq("id", session.user?.id).maybeSingle();
    if (error || profile?.blocked_at) {
      await fetch(`${auth}/logout?scope=local`, { method: "POST", headers: { Authorization: `Bearer ${session.access_token}` }, signal: AbortSignal.timeout(5000) }).catch(() => {});
      return invalid();
    }
    return json(session, 200);
  } catch {
    return json({ error: "auth_unavailable", msg: "Authentication temporarily unavailable" }, 503);
  }
});
