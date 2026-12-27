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
  rejectInexactKeys,
} from "../_shared/notifyCommon.ts";

declare const Deno: any;

const PAYLOAD_KEYS = ["confirmation"];
const CONFIRMATION = "УДАЛИТЬ";
const ALLOWED_ROLES = new Set(["CLIENT", "DESIGNER", "ADMIN"]);

type NotifyTarget = {
  id: string;
  actor_user_id: string;
  role: string;
  completed_at?: string | null;
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeadersFor(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("ANON_KEY") || "";
    if (!url || !serviceKey || !anonKey) return json(req, { error: "service_unconfigured" }, 500);

    const body = parseObjectBody(await req.json().catch(() => null));
    if (!body || rejectInexactKeys(body, PAYLOAD_KEYS)) {
      return json(req, { error: "invalid_payload" }, 400);
    }
    const confirmation = String(body.confirmation || "");
    if (confirmation !== CONFIRMATION) return json(req, { error: "invalid_payload" }, 400);

    const authorization = req.headers.get("Authorization") || "";
    const token = bearerToken(req);
    if (!token) return json(req, { error: "unauthorized" }, 401);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const userDb = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authorization } },
    });

    const { data: { user }, error: authError } = await admin.auth.getUser(token);
    if (authError || !user?.id) return json(req, { error: "unauthorized" }, 401);

    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("id, role")
      .eq("id", user.id)
      .maybeSingle();
    if (profileError) throw profileError;

    const { data: existingTarget, error: existingError } = await admin
      .from("account_deletion_notify_targets")
      .select("id, actor_user_id, role, completed_at")
      .eq("actor_user_id", user.id)
      .maybeSingle();
    if (existingError) throw existingError;

    const telegramPayload = (role: string) => ({
      category: "DELETION",
      title: "Удаление аккаунта",
      message: `Запрос на удаление аккаунта.\nРоль: ${notifyRoleLabel(role)}`,
    });

    if (!profile) {
      if (existingTarget?.completed_at) {
        let telegram = "skipped";
        try {
          telegram = await claimAndSendTelegram(
            admin,
            url,
            serviceKey,
            "ACCOUNT_DELETION",
            existingTarget.id,
            ADMIN_FANOUT_RECIPIENT,
            telegramPayload(existingTarget.role),
            { omitUserId: true },
          );
        } catch (sendError) {
          console.error(
            "terminate-own-account telegram failed",
            sendError instanceof Error ? sendError.message : "unknown",
          );
          telegram = "failed";
        }
        return json(req, { ok: true, already_deleted: true, telegram });
      }
      // completed_at is atomic with delete. Profile missing + marker NULL is
      // incomplete: do not infer success, do not set completed_at here, do not notify.
      return json(req, { error: existingTarget ? "incomplete_deletion" : "not_found" }, existingTarget ? 409 : 404);
    }

    const role = platformRole(profile.role);
    if (!ALLOWED_ROLES.has(role)) return json(req, { error: "forbidden" }, 403);

    let target = existingTarget as NotifyTarget | null;
    if (!target) {
      const inserted = await admin
        .from("account_deletion_notify_targets")
        .insert({ actor_user_id: user.id, role })
        .select("id, actor_user_id, role, completed_at")
        .maybeSingle();
      const duplicate = inserted.error?.code === "23505" ||
        String(inserted.error?.message || "").toLowerCase().includes("duplicate");
      if (inserted.error && !duplicate) throw inserted.error;
      const loaded = await admin
        .from("account_deletion_notify_targets")
        .select("id, actor_user_id, role, completed_at")
        .eq("actor_user_id", user.id)
        .maybeSingle();
      if (loaded.error) throw loaded.error;
      target = loaded.data as NotifyTarget | null;
    }
    if (!target?.id) return json(req, { error: "notify_failed" }, 500);

    if (!target.completed_at) {
      const { error: rpcError } = await userDb.rpc("terminate_own_account_with_notify_target", {
        p_confirmation: confirmation,
        p_notify_target_id: target.id,
      });
      const reloadTarget = async () => {
        const reloaded = await admin
          .from("account_deletion_notify_targets")
          .select("id, actor_user_id, role, completed_at")
          .eq("id", target!.id)
          .maybeSingle();
        if (reloaded.error) throw reloaded.error;
        if (reloaded.data) target = reloaded.data as NotifyTarget;
      };
      if (rpcError) {
        const message = String(rpcError.message || "");
        if (message.includes("УДАЛИТЬ") || message.includes("invalid_payload")) {
          return json(req, { error: "invalid_payload" }, 400);
        }
        if (message.includes("invalid_notify_target")) return json(req, { error: "forbidden" }, 403);
        if (message.includes("already_terminated") || message.includes("авторизац")) {
          await reloadTarget();
          if (!target.completed_at) {
            if (message.includes("авторизац")) return json(req, { error: "unauthorized" }, 401);
            return json(req, { error: "terminate_failed" }, 500);
          }
        } else {
          console.error("terminate-own-account rpc failed");
          return json(req, { error: "terminate_failed" }, 500);
        }
      } else {
        await reloadTarget();
      }
    }

    if (!target.completed_at) {
      return json(req, { error: "terminate_failed" }, 500);
    }

    let telegram = "skipped";
    try {
      telegram = await claimAndSendTelegram(
        admin,
        url,
        serviceKey,
        "ACCOUNT_DELETION",
        target.id,
        ADMIN_FANOUT_RECIPIENT,
        telegramPayload(target.role),
        { omitUserId: true },
      );
    } catch (sendError) {
      console.error(
        "terminate-own-account telegram failed",
        sendError instanceof Error ? sendError.message : "unknown",
      );
      telegram = "failed";
    }

    return json(req, { ok: true, telegram });
  } catch (error) {
    console.error("terminate-own-account failed", error instanceof Error ? error.message : "unknown");
    return json(req, { error: "notify_failed" }, 500);
  }
});
