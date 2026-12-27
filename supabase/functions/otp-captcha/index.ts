import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { hashIpKey, hashTargetKey, trustedClientIp } from "../_shared/clientIp.ts";
import { registrationIdentity } from "../_shared/registrationIdentity.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

declare const Deno: any;

const json = (body: unknown, status = 200, extra?: Record<string, string>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", ...(extra || {}) },
  });

const serviceClient = () => {
  const url = Deno.env.get("SUPABASE_URL") || "";
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !key) throw new Error("service_unconfigured");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
};

const authBase = () =>
  (Deno.env.get("GOTRUE_URL") || "http://auth:9999").replace(/\/$/, "");

const anonKey = () =>
  Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("ANON_KEY") || "";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_MAX = 254;
const OTP_JSON_MAX = 16 * 1024;

const consume = async (
  supabase: ReturnType<typeof serviceClient>,
  bucket: string,
  key: string,
  limit: number,
  windowSeconds: number,
) => {
  const { data, error } = await supabase.rpc("consume_abuse_budget", {
    p_bucket: bucket,
    p_key: key,
    p_limit: limit,
    p_window_seconds: windowSeconds,
  });
  if (error) return false;
  return data === true;
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const rawLen = req.headers.get("content-length");
  if (rawLen != null && rawLen !== "") {
    const n = Number(rawLen);
    if (!Number.isFinite(n) || n < 0) return json({ error: "invalid_payload" }, 400);
    if (n > OTP_JSON_MAX) return json({ error: "payload_too_large" }, 413);
  }

  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");
    const ip = trustedClientIp(req);
    const ipHash = await hashIpKey(ip);
    const supabase = serviceClient();

    if (action === "challenge") {
      const allowed = await consume(supabase, "otp_challenge_ip", ipHash, 20, 3600);
      if (!allowed) {
        return json({ error: "Слишком много проверок. Подождите час." }, 429, { "Retry-After": "3600" });
      }

      const a = 2 + Math.floor(Math.random() * 8);
      const b = 1 + Math.floor(Math.random() * 9);
      const expires = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      const { data, error } = await supabase
        .from("otp_captcha_challenges")
        .insert({ answer: a + b, ip_hash: ipHash, expires_at: expires })
        .select("id")
        .single();
      if (error || !data?.id) throw new Error("challenge_failed");
      return json({ id: data.id, question: `${a} + ${b}` });
    }

    if (action === "send") {
      if (String(body.honeypot || "").trim()) {
        return json({ ok: true });
      }

      const email = String(body.email || "").trim().toLowerCase();
      const challengeId = String(body.challengeId || "");
      const answer = Number.parseInt(String(body.answer || "").trim(), 10);
      if (
        !email ||
        email.length > EMAIL_MAX ||
        !email.includes("@") ||
        !UUID_RE.test(challengeId) ||
        Number.isNaN(answer)
      ) {
        return json({ error: "Проверьте почту и ответ на пример." }, 400);
      }

      const { data: verdict, error: consumeErr } = await supabase.rpc("consume_otp_captcha", {
        p_id: challengeId,
        p_answer: answer,
        p_ip_hash: ipHash,
      });
      if (consumeErr) return json({ error: "otp_captcha_failed" }, 500);
      if (verdict === "wrong") return json({ error: "Неверный ответ на пример." }, 400);
      if (verdict === "used") return json({ error: "Пример уже использован. Обновите его." }, 400);
      if (verdict === "expired") return json({ error: "Пример устарел. Обновите его." }, 400);
      if (verdict !== "ok") return json({ error: "Обновите пример и попробуйте снова." }, 400);

      const emailKey = await hashTargetKey("email", email);
      const ipOk = await consume(supabase, "otp_send_ip", ipHash, 8, 3600);
      const emailOk = await consume(supabase, "otp_send_email", emailKey, 5, 3600);
      const globalOk = await consume(supabase, "otp_global", "all", 80, 3600);
      if (!ipOk || !emailOk || !globalOk) {
        return json(
          { error: "Сервис временно не рассылает коды. Попробуйте позже." },
          429,
          { "Retry-After": "3600" },
        );
      }

      const base = authBase();
      const key = anonKey();
      if (!base || !key) throw new Error("auth_unconfigured");

      const payload: Record<string, unknown> = {
        email,
        create_user: body.shouldCreateUser === true,
      };
      const registrationNonce = body.shouldCreateUser === true ? crypto.randomUUID() : null;
      if (registrationNonce) {
        try { payload.data = registrationIdentity(body.data, registrationNonce); }
        catch { return json({ error: "Проверьте данные регистрации и обязательные согласия." }, 400); }
      }

      const res = await fetch(`${base}/otp`, {
        method: "POST",
        signal: AbortSignal.timeout(15000),
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
          "X-Forwarded-For": ip,
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        return json({ error: "Не удалось отправить код. Попробуйте позже." }, 400);
      }
      return json({ ok: true, registrationNonce });
    }

    return json({ error: "unknown_action" }, 400);
  } catch {
    return json({ error: "otp_captcha_failed" }, 500);
  }
});
