export type DeletionArchiveResumeRow = {
  id?: string | null;
  status?: string | null;
};

export type DeletionArchiveResume =
  | { action: "create" }
  | { action: "complete"; id: string }
  | { action: "idempotent"; id: string }
  | { action: "keep"; id: string };

export type DeletionArchiveOutcome = {
  badge: "Выполнено" | "Ошибка" | "Архивировано" | "Прежняя попытка";
  priorAttemptCompleted: boolean;
  note: string | null;
};

export function deletionSourceMissingNote(count: unknown): string | null {
  const value = typeof count === "number"
    ? count
    : typeof count === "string" && /^[0-9]+$/.test(count)
      ? Number(count)
      : Number.NaN;
  if (!Number.isInteger(value) || value <= 0) return null;
  return `Удаление завершено; ${value} объектов отсутствовали до операции`;
}

export function claimDeletionAttempt(gate: { current: boolean }): boolean {
  if (gate.current) return false;
  gate.current = true;
  return true;
}

export function describeDeletionArchiveOutcome(input: {
  archiveStatus?: string | null;
  linkedRequestStatus?: string | null;
  sourceMissingCount?: unknown;
}): DeletionArchiveOutcome {
  if (input.archiveStatus === "FAILED" && input.linkedRequestStatus === "approved") {
    return {
      badge: "Прежняя попытка",
      priorAttemptCompleted: true,
      note: "Удаление затем выполнено",
    };
  }
  if (input.archiveStatus === "COMPLETED") {
    return {
      badge: "Выполнено",
      priorAttemptCompleted: false,
      note: deletionSourceMissingNote(input.sourceMissingCount),
    };
  }
  if (input.archiveStatus === "FAILED") {
    return { badge: "Ошибка", priorAttemptCompleted: false, note: null };
  }
  return { badge: "Архивировано", priorAttemptCompleted: false, note: null };
}

export function chooseDeletionArchiveResume(
  rows: ReadonlyArray<DeletionArchiveResumeRow>,
): DeletionArchiveResume {
  const usable = rows.filter((row): row is { id: string; status?: string | null } =>
    typeof row?.id === "string" && row.id.length > 0
  );
  const completed = usable.find((row) => row.status === "COMPLETED");
  if (completed) return { action: "idempotent", id: completed.id };
  const archived = usable.find((row) => row.status === "ARCHIVED");
  if (archived) return { action: "complete", id: archived.id };
  const failed = usable.find((row) => row.status === "FAILED");
  if (failed) return { action: "keep", id: failed.id };
  return { action: "create" };
}
