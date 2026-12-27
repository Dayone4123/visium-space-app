// Date-only legacy records must not acquire an invented midnight or timezone shift.
export const formatFileAdded = (value?: string): string => {
  if (!value) return '';
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00(?:\.0+)?(?:Z|\+00:00))?$/.exec(value);
  if (dateOnly) {
    const day = `${dateOnly[1]}-${dateOnly[2]}-${dateOnly[3]}`;
    const parsed = new Date(`${day}T00:00:00Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day
      ? `Добавлено ${dateOnly[3]}.${dateOnly[2]}.${dateOnly[1]}` : '';
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return `Добавлено ${date.toLocaleDateString('ru-RU')}, ${date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`;
};

export const formatFileSize = (bytes?: number): string => {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return '';
  const unit = bytes > 0 ? Math.max(0, Math.min(3, Math.floor(Math.log(bytes) / Math.log(1024)))) : 0;
  return `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(bytes / 1024 ** unit)} ${['Б', 'КБ', 'МБ', 'ГБ'][Math.max(0, unit)]}`;
};

export const formatFileMetadata = (date?: string, bytes?: number) =>
  [formatFileAdded(date), formatFileSize(bytes)].filter(Boolean).join(' · ');

export const versionUploadTime = (row: { origin?: string; uploaded_at?: string; created_at?: string }): string => {
  const uploaded = row.uploaded_at || '';
  // Initial versions previously inherited files.upload_date (a SQL date). Only
  // an actual upload created on that same day can supply the lost server time.
  if (row.origin === 'UPLOADED' && row.created_at
    && /^\d{4}-\d{2}-\d{2}T00:00:00(?:\.0+)?(?:Z|\+00:00)$/.test(uploaded)
    && row.created_at.slice(0, 10) === uploaded.slice(0, 10)) return row.created_at;
  return uploaded;
};
