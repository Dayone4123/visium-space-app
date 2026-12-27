import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { adminMfaSatisfied } from "../_shared/adminMfa.ts";
import nodemailerImport from "npm:nodemailer@6.9.16";
import { corsHeadersFor, MAX_JSON_BYTES, rejectUnwantedRequest } from "../_shared/cors.ts";
import { consumeAbuseBudget } from "../_shared/notifyCommon.ts";

declare const Deno: {
  env: { get: (key: string) => string | undefined };
  serve: (handler: (req: Request) => Promise<Response> | Response) => void;
};

const SITE_URL = "https://vizium-space.ru/";
const LOGO_URL = "https://vizium-space.ru/email-logo.png";

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const normalizeEmail = (value: unknown) => String(value || "").trim().toLowerCase();

const buildHtml = (intro: string, email: string) => `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Приглашение в сервис</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f1ec;font-family:Arial,Helvetica,sans-serif;color:#111827;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f4f1ec;padding:32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="560" cellspacing="0" cellpadding="0" style="max-width:560px;width:100%;background-color:#ffffff;border-radius:12px;">
          <tr>
            <td align="center" style="padding:32px 24px 20px 24px;">
              <img src="${LOGO_URL}" width="360" alt="Пространство ВИЗИУМ" style="display:block;border:0;outline:none;text-decoration:none;width:100%;max-width:360px;height:auto;" />
            </td>
          </tr>
          <tr>
            <td style="padding:28px 28px 8px 28px;font-size:16px;line-height:1.55;color:#111827;">
              Здравствуйте.
            </td>
          </tr>
          <tr>
            <td style="padding:0 28px 16px 28px;font-size:16px;line-height:1.55;color:#111827;">
              ${intro}
            </td>
          </tr>
          <tr>
            <td style="padding:0 28px 12px 28px;font-size:16px;line-height:1.55;color:#111827;">
              Чтобы открыть материалы проекта:
            </td>
          </tr>
          <tr>
            <td style="padding:0 28px 8px 28px;font-size:16px;line-height:1.55;color:#111827;">
              1. Перейдите на сайт по ссылке ниже.
            </td>
          </tr>
          <tr>
            <td style="padding:0 28px 8px 28px;font-size:16px;line-height:1.55;color:#111827;">
              2. Если вы ещё не в сервисе — нажмите «Регистрация» и укажите эту почту: <strong>${email}</strong>. На неё придёт следующее письмо с кодом входа.
            </td>
          </tr>
          <tr>
            <td style="padding:0 28px 8px 28px;font-size:16px;line-height:1.55;color:#111827;">
              3. Если вы уже зарегистрированы — войдите с этой же почтой.
            </td>
          </tr>
          <tr>
            <td style="padding:0 28px 20px 28px;font-size:16px;line-height:1.55;color:#111827;">
              4. После входа проект появится в вашем кабинете.
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:8px 28px 20px 28px;">
              <a href="${SITE_URL}" style="display:inline-block;font-size:16px;letter-spacing:0.04em;font-weight:bold;color:#111827;background-color:#f4f1ec;padding:14px 22px;border-radius:8px;text-decoration:none;">
                vizium-space.ru
              </a>
            </td>
          </tr>
          <tr>
            <td style="padding:0 28px 36px 28px;font-size:14px;line-height:1.55;color:#4b5563;">
              Если вы не ожидали это письмо, проигнорируйте его.
            </td>
          </tr>
          <tr>
            <td style="padding:0 28px 32px 28px;font-size:12px;line-height:1.5;color:#9ca3af;border-top:1px solid #eee;">
              <p style="margin:16px 0 0 0;">Письмо отправлено автоматически, отвечать на него не нужно.</p>
              <p style="margin:8px 0 0 0;">Пространство ВИЗИУМ · vizium-space.ru</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

const buildIntro = (designerName: string, projectName: string) => {
  const project = projectName ? `проект «${escapeHtml(projectName)}»` : "проект";
  if (designerName) {
    return `Дизайнер ${escapeHtml(designerName)} приглашает вас в ${project} в сервисе «Пространство ВИЗИУМ».`;
  }
  return `Вас пригласили в ${project} в сервисе «Пространство ВИЗИУМ».`;
};

const sendInviteEmail = async (to: string, html: string, text: string) => {
  const host = Deno.env.get("SMTP_HOST") || "";
  const port = Number(Deno.env.get("SMTP_PORT") || "587");
  const user = Deno.env.get("SMTP_USER") || "";
  const pass = Deno.env.get("SMTP_PASS") || "";
  const fromEmail = Deno.env.get("SMTP_ADMIN_EMAIL") || user;
  const senderName = (Deno.env.get("SMTP_SENDER_NAME") || "Пространство ВИЗИУМ").replace(/^["']|["']$/g, "");

  if (!host || !user || !pass || !fromEmail) {
    throw new Error("SMTP is not configured on the functions container");
  }

  const nodemailer = (nodemailerImport as any).createTransport
    ? nodemailerImport
    : (nodemailerImport as any).default;

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    auth: { user, pass },
    connectionTimeout: 12000,
    greetingTimeout: 12000,
    socketTimeout: 15000,
  });

  await transporter.sendMail({
    from: `"${senderName}" <${fromEmail}>`,
    to,
    subject: "Вас пригласили в Пространство ВИЗИУМ",
    html,
    text,
  });
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INVITE_KEYS = new Set(["projectId", "clientEmail", "projectName", "designerName"]);
const EMAIL_MAX = 254;
const NAME_MAX = 200;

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
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) return json({ error: "unauthorized" }, 401);

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) return json({ error: "unauthorized" }, 401);
    const inviteBudget = await consumeAbuseBudget(supabase, "invite_user", user.id, 10, 3600, true);
    if (inviteBudget !== "ok") return json({ error: "rate_limited" }, 429);

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "invalid_payload" }, 400);
    }
    const keys = Object.keys(body);
    if (keys.some((key) => !INVITE_KEYS.has(key))) return json({ error: "invalid_payload" }, 400);

    const projectId = String((body as { projectId?: unknown }).projectId || "").trim();
    const requestedEmail = normalizeEmail((body as { clientEmail?: unknown }).clientEmail);
    const designerName = String((body as { designerName?: unknown }).designerName || "").trim().slice(0, NAME_MAX);
    const projectName = String((body as { projectName?: unknown }).projectName || "").trim().slice(0, NAME_MAX);
    if (!UUID_RE.test(projectId) || !requestedEmail || !requestedEmail.includes("@") || requestedEmail.length > EMAIL_MAX) {
      return json({ error: "invalid_payload" }, 400);
    }

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("role, name")
      .eq("id", user.id)
      .maybeSingle();
    if (profileError || !profile) return json({ error: "unauthorized" }, 401);

    const { data: project, error: projectError } = await supabase
      .from("projects")
      .select("id, name, designer_id, client_email")
      .eq("id", projectId)
      .maybeSingle();
    if (projectError || !project) return json({ error: "not_found" }, 404);

    const isAdmin = profile.role === "ADMIN";
    const isDesigner = project.designer_id === user.id;
    if (isAdmin && !await adminMfaSatisfied(req.headers.get("Authorization"), profile.role)) {
      return json({ error: "mfa_required" }, 403);
    }
    if (!isAdmin && !isDesigner) return json({ error: "forbidden" }, 403);

    const storedEmail = normalizeEmail(project.client_email);
    if (storedEmail !== requestedEmail) {
      return json({ error: "email_mismatch" }, 409);
    }

    const resolvedDesigner = (designerName || profile.name || "").trim().slice(0, NAME_MAX);
    const resolvedProject = (projectName || project.name || "").trim().slice(0, NAME_MAX);
    const intro = buildIntro(resolvedDesigner, resolvedProject);
    const html = buildHtml(intro, escapeHtml(requestedEmail));
    const text = [
      "Здравствуйте.",
      "",
      intro.replace(/<[^>]+>/g, ""),
      "",
      "Чтобы открыть материалы проекта:",
      "1. Перейдите на сайт https://vizium-space.ru/",
      `2. Если вы ещё не в сервисе — зарегистрируйтесь с почтой ${requestedEmail}. На неё придёт письмо с кодом входа.`,
      "3. Если вы уже зарегистрированы — войдите с этой же почтой.",
      "4. После входа проект появится в вашем кабинете.",
      "",
      "Если вы не ожидали это письмо, проигнорируйте его.",
      "",
      "Письмо отправлено автоматически, отвечать на него не нужно.",
      "Пространство ВИЗИУМ · vizium-space.ru",
    ].join("\n");

    await sendInviteEmail(requestedEmail, html, text);

    return json({ success: true }, 200);
  } catch (error: any) {
    console.error("invite-client failed", error instanceof Error ? error.message : "unknown");
    return json({ error: "invite_failed" }, 500);
  }
});
