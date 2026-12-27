import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { corsHeadersFor } from "../_shared/cors.ts";
import {
  ADMIN_FANOUT_RECIPIENT,
  bearerToken,
  claimAndSendTelegram,
  json,
  notifyRoleLabel,
  parseObjectBody,
  platformRole,
  projectQuoted,
  rejectInexactKeys,
  notifyUserLimited,
} from "../_shared/notifyCommon.ts";

declare const Deno: any;

const REGISTRATION_PAYLOAD_KEYS: string[] = [];

type NotifyTarget = {
  id: string;
  target_type: string;
  project_id?: string | null;
  recipient_user_id?: string | null;
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeadersFor(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!url || !serviceKey) return json(req, { error: "service_unconfigured" }, 500);

    const body = parseObjectBody(await req.json().catch(() => null));
    if (!body || rejectInexactKeys(body, REGISTRATION_PAYLOAD_KEYS)) {
      return json(req, { error: "invalid_payload" }, 400);
    }

    const token = bearerToken(req);
    if (!token) return json(req, { error: "unauthorized" }, 401);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: authError } = await admin.auth.getUser(token);
    if (authError || !user?.id) return json(req, { error: "unauthorized" }, 401);
    const limited = await notifyUserLimited(admin, req, user.id);
    if (limited) return limited;

    const { data: caller, error: callerError } = await admin
      .from("profiles")
      .select("id, name, role")
      .eq("id", user.id)
      .maybeSingle();
    if (callerError) throw callerError;
    if (!caller) return json(req, { error: "not_found" }, 404);

    const role = platformRole(caller.role);
    if (role !== "CLIENT" && role !== "DESIGNER") {
      return json(req, { error: "forbidden" }, 403);
    }

    const { data: targets, error: targetError } = await admin
      .from("registration_notify_targets")
      .select("id, target_type, project_id, recipient_user_id")
      .eq("profile_id", user.id);
    if (targetError) throw targetError;
    if (!targets?.length) {
      return json(req, { error: "no_notifiable_registration" }, 409);
    }

    const results: { target_type: string; status: string }[] = [];

    for (const target of targets as NotifyTarget[]) {
      if (target.target_type === "REGISTRATION_ADMIN") {
        const payload = {
          category: "CONTACT",
          title: "Новая регистрация",
          message: "Новая регистрация.",
          actorName: caller.name,
          actorRole: caller.role,
        };
        const status = await claimAndSendTelegram(
          admin,
          url,
          serviceKey,
          "REGISTRATION",
          target.id,
          ADMIN_FANOUT_RECIPIENT,
          payload,
          { omitUserId: true },
        );
        results.push({ target_type: target.target_type, status });
        continue;
      }

      if (target.target_type !== "DESIGNER_CLIENT_JOINED") {
        results.push({ target_type: target.target_type, status: "skipped" });
        continue;
      }

      const recipientId = target.recipient_user_id || "";
      if (!recipientId || recipientId === user.id) {
        results.push({ target_type: target.target_type, status: "skipped" });
        continue;
      }

      const { data: recipient, error: recipientError } = await admin
        .from("profiles")
        .select("id")
        .eq("id", recipientId)
        .maybeSingle();
      if (recipientError) throw recipientError;
      if (!recipient) {
        results.push({ target_type: target.target_type, status: "skipped" });
        continue;
      }

      if (!target.project_id) {
        results.push({ target_type: target.target_type, status: "skipped" });
        continue;
      }

      const { data: project, error: projectError } = await admin
        .from("projects")
        .select("id, name")
        .eq("id", target.project_id)
        .maybeSingle();
      if (projectError) throw projectError;
      if (!project) {
        results.push({ target_type: target.target_type, status: "skipped" });
        continue;
      }

      const projectName = String(project.name || "").trim();
      const payload = {
        category: "CONTACT",
        title: "Клиент зарегистрировался",
        projectId: project.id,
        message: "Клиент зарегистрировался.",
        actorName: caller.name,
        actorRole: caller.role,
      };
      const status = await claimAndSendTelegram(
        admin,
        url,
        serviceKey,
        "DESIGNER_CLIENT_JOINED",
        target.id,
        recipientId,
        payload,
      );
      results.push({ target_type: target.target_type, status });
    }

    return json(req, { ok: true, results });
  } catch (error) {
    console.error("notify-registration failed", error instanceof Error ? error.message : "unknown");
    return json(req, { error: "notify_failed" }, 500);
  }
});
