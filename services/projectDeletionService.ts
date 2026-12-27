import { supabase } from "./supabase";
import {
  ProjectDeletionClientError,
  ProjectDeletionJob,
  mapListedJob,
  publicErrorCode,
  runProjectDeletion,
  sanitizeEdgePayload,
} from "./projectDeletionFlow";

const readFunctionBody = async (error: { context?: { json?: () => Promise<unknown> } } | null) => {
  try {
    if (error?.context && typeof error.context.json === "function") {
      return sanitizeEdgePayload(await error.context.json());
    }
  } catch {
    return null;
  }
  return null;
};

export const invokeProjectDeletion = async (body: Record<string, unknown>) => {
  const { data, error } = await supabase.functions.invoke("execute-project-deletion", { body });
  if (!error) return sanitizeEdgePayload(data);
  const payload = await readFunctionBody(error as { context?: { json?: () => Promise<unknown> } });
  if (payload?.job_id) return payload;
  throw new ProjectDeletionClientError(publicErrorCode(payload?.error));
};

export const listProjectDeletionJobs = async (): Promise<ProjectDeletionJob[]> => {
  const { data, error } = await supabase.rpc("list_project_deletion_jobs", {
    p_limit: 20,
    p_before: null,
  });
  if (error) throw new ProjectDeletionClientError(publicErrorCode(error.code === "42501" ? "forbidden" : ""));
  return (Array.isArray(data) ? data : [])
    .map((row) => mapListedJob(row as Record<string, unknown>))
    .filter((row): row is ProjectDeletionJob => Boolean(row));
};

export const loadProjectDeletionJob = async (jobId: string): Promise<ProjectDeletionJob | null> => {
  const jobs = await listProjectDeletionJobs();
  return jobs.find((job) => job.jobId === jobId) ?? null;
};

export const sleepWithSignal = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal.aborted) {
    reject(new ProjectDeletionClientError("aborted"));
    return;
  }
  const timer = setTimeout(resolve, ms);
  const stop = () => {
    clearTimeout(timer);
    reject(new ProjectDeletionClientError("aborted"));
  };
  signal.addEventListener("abort", stop, { once: true });
});

export const executeProjectDeletion = (
  mode: { requestId: string } | { projectId: string } | { jobId: string },
  signal: AbortSignal,
  onUpdate?: (job: ProjectDeletionJob) => void,
) => runProjectDeletion({
  mode,
  call: invokeProjectDeletion,
  loadJob: loadProjectDeletionJob,
  sleep: sleepWithSignal,
  signal,
  onUpdate,
});
