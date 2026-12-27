import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { corsHeadersFor, rejectUnwantedRequest } from "../_shared/cors.ts";
declare const Deno: any;

Deno.serve(async (req: Request) => {
  const rejected = rejectUnwantedRequest(req, 4096);
  if (rejected) return rejected;
  const headers = { ...corsHeadersFor(req), "Content-Type": "application/json", "Cache-Control": "no-store" };
  const json = (body: unknown, status = 400) => new Response(JSON.stringify(body), { status, headers });
  try {
    const token = String(req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
    const client = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_ANON_KEY"), { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await client.auth.getUser(token);
    if (error || !data.user?.id || !data.user.email_confirmed_at) return json({ error: "unauthorized" }, 401);
    const { data: active, error: activeError } = await client.rpc("session_is_active");
    if (activeError || active !== true) return json({ error: "unauthorized" }, 401);
    // The JWT has just been verified by GoTrue; AMR timestamps are server-issued.
    const encoded = token.split(".")[1];
    const claims = JSON.parse(atob(encoded.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - encoded.length % 4) % 4)));
    const now = Math.floor(Date.now() / 1000);
    const fresh = Array.isArray(claims.amr) && claims.amr.some((proof: { method?: string; timestamp?: number }) =>
      ["otp", "password", "recovery", "totp"].includes(proof.method || "") && typeof proof.timestamp === "number" && proof.timestamp <= now + 30 && now - proof.timestamp <= 300);
    if (!fresh) return json({ error: "reauthentication_required" }, 403);
    const { data: profile, error: profileError } = await client.from("profiles").select("role").eq("id", data.user.id).maybeSingle();
    if (profileError) return json({ error: "auth_unavailable" }, 503);
    if (String(profile?.role || "").toUpperCase() === "ADMIN" && claims.aal !== "aal2") return json({ error: "mfa_required" }, 403);
    const raw = await req.text();
    if (new TextEncoder().encode(raw).length > 4096) return json({ error: "payload_too_large" }, 413);
    const body = JSON.parse(raw);
    if (Object.keys(body).some(key => key !== "password") || typeof body.password !== "string" || Array.from(body.password).length < 8 || new TextEncoder().encode(body.password).length > 72) return json({ error: "invalid_password" });
    const auth = (Deno.env.get("GOTRUE_URL") || "http://auth:9999").replace(/\/$/, "");
    const response = await fetch(`${auth}/user`, { method: "PUT", signal: AbortSignal.timeout(8000), headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ password: body.password, data: { password_setup_pending: false } }) });
    if (!response.ok) return json({ error: "password_update_failed" });
    let revoked = false;
    try { revoked = (await fetch(`${auth}/logout?scope=others`, { method: "POST", signal: AbortSignal.timeout(5000), headers: { Authorization: `Bearer ${token}` } })).ok; } catch { /* report partial failure */ }
    return json({ ok: true, otherSessionsRevoked: revoked }, 200);
  } catch { return json({ error: "auth_unavailable" }, 503); }
});
