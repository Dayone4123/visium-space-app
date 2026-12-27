import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { handleExecuteProjectDeletion, mapThrown, type ClaimedItem, type Summary } from "./orchestrator.ts";
import { createStorageAdapter } from "./storage.ts";

declare const Deno: { env: { get(name: string): string | undefined }; serve: (handler: (req: Request) => Promise<Response>) => void };

const asSummary = (data: unknown): Summary => {
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
  if (!row || typeof row.job_id !== "string" || typeof row.status !== "string") {
    throw new Error("project_deletion_bad_input");
  }
  return {
    jobId: row.job_id,
    status: row.status,
    itemCount: Number(row.item_count ?? 0),
    copiedCount: Number(row.copied_count ?? 0),
    cleanedCount: Number(row.cleaned_count ?? 0),
    errorCode: row.error_code == null ? null : String(row.error_code),
  };
};

const asItems = (data: unknown): ClaimedItem[] => {
  const rows = Array.isArray(data) ? data : [];
  return rows.map((row) => {
    const item = row as Record<string, unknown>;
    return {
      itemId: String(item.item_id || ""),
      claimToken: String(item.claim_token || ""),
      sourceBucket: String(item.source_bucket || ""),
      sourceObjectPath: String(item.source_object_path || ""),
      archiveObjectPath: String(item.archive_object_path || ""),
    };
  });
};

Deno.serve(async (req) => {
  const url = Deno.env.get("SUPABASE_URL") || "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !anonKey || !serviceKey) {
    return handleExecuteProjectDeletion(req, {
      auth: { async identify() { return "unauthorized"; } },
      db: unavailableDb(),
      storage: unavailableStorage(),
    });
  }
  const authorization = req.headers.get("Authorization") || "";
  const userDb = createClient(url, anonKey, { global: { headers: { Authorization: authorization, 'x-client-info': req.headers.get('x-client-info') || '' } } });
  const serviceDb = createClient(url, serviceKey);
  const call = async (client: ReturnType<typeof createClient>, fn: string, args: Record<string, unknown>) => {
    const { data, error } = await client.rpc(fn, args);
    if (error) throw error;
    return data;
  };
  try {
    return await handleExecuteProjectDeletion(req, {
      auth: {
        async identify(header) {
          const token = header.replace(/^Bearer\s+/i, "").trim();
          if (!token || token.length === header.length) return "unauthorized";
          const { data, error } = await serviceDb.auth.getUser(token);
          if (error || !data.user) return "unauthorized";
          const admin = await userDb.rpc("is_platform_admin");
          if (admin.error || admin.data !== true) return "forbidden";
          const active = await userDb.rpc("session_is_active");
          if (active.error || active.data !== true) return "forbidden";
          return "ok";
        },
      },
      db: {
        async acquireRun(jobId) { return await call(userDb,'project_deletion_acquire_run',{p_job_id:jobId}) as string | null; },
        async releaseRun(jobId, token) { await call(userDb,'project_deletion_release_run',{p_job_id:jobId,p_token:token}); },
        async begin(input) {
          return asSummary(await call(userDb, "begin_project_deletion", {
            p_request_id: input.requestId,
            p_project_id: input.projectId,
          }));
        },
        async summary(jobId) {
          return asSummary(await call(userDb, "project_deletion_job_summary", { p_job_id: jobId }));
        },
        async copyBatch(jobId, limit) {
          return asItems(await call(serviceDb, "project_deletion_copy_batch", { p_job_id: jobId, p_limit: limit }));
        },
        async markCopied(itemId, claimToken) {
          await call(serviceDb, "project_deletion_mark_item_copied", { p_item_id: itemId, p_claim_token: claimToken });
        },
        async markCopyFailed(itemId, claimToken, code) {
          await call(serviceDb, "project_deletion_mark_item_copy_failed", {
            p_item_id: itemId,
            p_claim_token: claimToken,
            p_error_code: code,
          });
        },
        async markSourceMissing(itemId, claimToken) {
          await call(serviceDb, "project_deletion_mark_item_source_missing", {
            p_item_id: itemId,
            p_claim_token: claimToken,
          });
        },
        async abortArchiveAttempt(jobId) {
          const data = await call(serviceDb, "project_deletion_abort_archive_attempt", { p_job_id: jobId });
          const rows = Array.isArray(data) ? data : [];
          return rows
            .map((row) => String((row as { archive_object_path?: unknown }).archive_object_path || ""))
            .filter((path) => path.length > 0);
        },
        async finishArchive(jobId) {
          const data = await call(serviceDb, "project_deletion_finish_archive", { p_job_id: jobId });
          return String(data ?? "");
        },
        async commit(jobId) {
          const data = await call(userDb, "commit_project_deletion", { p_job_id: jobId });
          return String(data ?? "");
        },
        async recordCommitError(jobId, code) {
          await call(userDb, 'project_deletion_record_commit_error', { p_job_id: jobId, p_error_code: code });
        },
        async cleanupBatch(jobId, limit) {
          return asItems(await call(serviceDb, "project_deletion_cleanup_batch", { p_job_id: jobId, p_limit: limit }));
        },
        async markCleaned(itemId, claimToken) {
          await call(serviceDb, "project_deletion_mark_item_cleaned", { p_item_id: itemId, p_claim_token: claimToken });
        },
        async markCleanupFailed(itemId, claimToken, code) {
          await call(serviceDb, "project_deletion_mark_item_cleanup_failed", {
            p_item_id: itemId,
            p_claim_token: claimToken,
            p_error_code: code,
          });
        },
        async finishCleanup(jobId) {
          const data = await call(serviceDb, "project_deletion_finish_cleanup", { p_job_id: jobId });
          return String(data ?? "");
        },
      },
      storage: createStorageAdapter(serviceDb, {
        url,
        serviceKey,
        fetch,
      }),
      log: (event) => {
        if (/^[a-z0-9_:.-]{1,180}$/i.test(event)) console.log(event);
      },
    });
  } catch (error) {
    const mapped = mapThrown(error);
    return new Response(JSON.stringify({ error: mapped.error }), {
      status: mapped.status,
      headers: { "Content-Type": "application/json" },
    });
  }
});

function unavailableDb() {
  const fail = async () => {
    throw new Error("internal_error");
  };
  return {
    begin: fail,
    summary: fail,
    copyBatch: async () => [],
    markCopied: fail,
    markCopyFailed: fail,
    markSourceMissing: fail,
    abortArchiveAttempt: async () => [],
    finishArchive: fail,
    commit: fail,
    cleanupBatch: async () => [],
    markCleaned: fail,
    markCleanupFailed: fail,
    finishCleanup: fail,
  };
}

function unavailableStorage() {
  const fail = async () => {
    throw new Error("internal_error");
  };
  return {
    stat: async () => null,
    copy: fail,
    confirmPresent: fail,
    discardAttemptCopy: fail,
    remove: async () => "missing" as const,
  };
}
