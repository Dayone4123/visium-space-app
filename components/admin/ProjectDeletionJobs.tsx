import React from "react";
import {
  ProjectDeletionJob,
  errorLabel,
  showsRetry,
  statusLabel,
} from "../../services/projectDeletionFlow";

export function ProjectDeletionJobs({
  jobs,
  loadError,
  busyJobId,
  onContinue,
}: {
  jobs: ProjectDeletionJob[];
  loadError: boolean;
  busyJobId: string | null;
  onContinue: (job: ProjectDeletionJob) => void;
}) {
  return (
    <section className="vz-admin-panel overflow-hidden" aria-labelledby="project-deletion-jobs-title">
      <div className="vz-admin-panel-heading p-4">
        <h3 id="project-deletion-jobs-title" className="vz-admin-section-title">
          Операции удаления проектов
        </h3>
      </div>
      {loadError && (
        <p className="px-4 py-4 text-sm text-slate-600" role="status">Не удалось загрузить операции. Это не значит, что удаление завершено.</p>
      )}
      {!loadError && jobs.length === 0 && (
        <p className="px-4 py-6 text-sm text-slate-500">Незавершённых операций нет.</p>
      )}
      {jobs.length > 0 && (
        <ul className="divide-y divide-brand-100">
          {jobs.map((job) => {
            const label = statusLabel(job.status);
            const detail = job.status === 'failed_manual_review' && job.errorCode === 'archive_copy_failed' && job.itemCount === 0
              ? 'Архив не завершён. Можно повторно подготовить.' : errorLabel(job.errorCode);
            const retry = showsRetry(job.status);
            const emptyArchiveRetry = job.status === 'failed_manual_review' && job.errorCode === 'archive_copy_failed' && job.itemCount === 0;
            const continuable = job.canContinue && !retry;
            const busy = busyJobId === job.jobId;
            return (
              <li key={job.jobId} className="p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 break-words" role="status" aria-live="polite">
                    {busy || job.errorCode === 'job_conflict' ? `Выполняется: ${job.status === 'ready_for_database_delete' ? 'удаление данных' : label}` : job.errorCode ? 'Остановлено с ошибкой' : label}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 break-words">
                    {job.requestId ? "По заявке" : "Прямое удаление"}
                    {detail ? ` · ${detail}` : ""}
                    {` · Операция ${job.jobId}`}
                  </p>
                </div>
                {(retry || continuable || emptyArchiveRetry) && (
                  <button
                    type="button"
                    disabled={busyJobId !== null}
                    aria-disabled={busyJobId !== null}
                    onClick={() => onContinue(job)}
                    className="vz-secondary-action shrink-0 px-4 py-2 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {emptyArchiveRetry ? "Выполнить" : retry ? "Повторить" : "Продолжить"}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
