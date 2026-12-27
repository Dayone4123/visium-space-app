import React, { useRef, useState } from "react";
import { Project, ProjectStatus, UserRole } from "../../types";
import { Modal } from "../Modal";
import { ProjectCard } from "../ProjectCard";
import { ProjectDeletionJobs } from "./ProjectDeletionJobs";
import { PROJECT_DELETION_STATUSES, ProjectDeletionJob } from "../../services/projectDeletionFlow";

const JOB = "11111111-1111-4111-8111-111111111111";
const PROJECT = "44444444-4444-4444-8444-444444444444";

const jobs: ProjectDeletionJob[] = PROJECT_DELETION_STATUSES.map((status, index) => ({
  jobId: `${JOB.slice(0, -1)}${index}`,
  requestId: index % 2 === 0 ? null : "55555555-5555-4555-8555-555555555555",
  projectId: PROJECT,
  status,
  itemCount: 2,
  copiedCount: status === "archive_preparing" ? 0 : 2,
  cleanedCount: status === "completed" ? 2 : 0,
  errorCode: status === "failed_manual_review" ? "archive_conflict" : null,
  createdAt: "2026-09-25T09:00:00.000Z",
  updatedAt: "2026-09-25T09:05:00.000Z",
  canContinue: status !== "failed_manual_review" && status !== "completed",
}));

const project: Project = {
  id: PROJECT,
  name: "Демонстрационный проект",
  status: ProjectStatus.IN_PROGRESS,
  designerId: "22222222-2222-4222-8222-222222222222",
  clientId: null,
  address: "Город",
  area: "40",
  description: "",
  files: [],
};

export function ProjectDeletionPreview() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [calls, setCalls] = useState(0);
  const lock = useRef(false);

  const confirm = () => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setCalls((count) => count + 1);
    window.setTimeout(() => {
      lock.current = false;
      setBusy(false);
      setOpen(false);
    }, 600);
  };

  return (
    <div className="min-h-screen bg-brand-50 p-6 space-y-8">
      <ProjectDeletionJobs jobs={jobs} loadError={false} busyJobId={busy ? jobs[0]?.jobId ?? null : null} onContinue={() => undefined} />
      <div className="max-w-sm space-y-4">
        <ProjectCard project={project} currentUserRole={UserRole.DESIGNER} onClick={() => undefined} pendingDeletion />
        <button type="button" onClick={() => setOpen(true)} className="rounded-sm bg-red-600 px-4 py-2 text-xs font-bold uppercase tracking-widest text-white">
          Удалить проект
        </button>
        <p className="text-xs text-slate-500" data-preview-calls={calls}>Подтверждений: {calls}</p>
      </div>
      <Modal isOpen={open} onClose={() => { if (!busy) setOpen(false); }} title="Удалить проект">
        <p className="text-sm text-slate-700">Удалить выбранный проект из рабочей базы? Сначала будет подготовлен архив.</p>
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" disabled={busy} onClick={() => setOpen(false)} className="rounded-sm border border-slate-200 px-4 py-2 text-xs font-bold uppercase tracking-widest text-slate-600 disabled:opacity-50">Отмена</button>
          <button type="button" disabled={busy} aria-disabled={busy} onClick={confirm} className="rounded-sm bg-red-600 px-4 py-2 text-xs font-bold uppercase tracking-widest text-white disabled:cursor-not-allowed disabled:opacity-50">
            {busy ? "Выполняется" : "Удалить проект"}
          </button>
        </div>
      </Modal>
    </div>
  );
}
