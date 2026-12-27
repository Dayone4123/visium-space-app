import { FileStatus, ProjectFile } from '../types';

export const materialReviewStatus = (file: ProjectFile) => {
  const version = file.versions?.find(item => item.id === (file.displayedVersionId || file.reviewVersionId || file.currentVersionId));
  if (version?.reviewState === 'DRAFT') return { label: 'Черновик', className: 'bg-brand-100 text-brand-600' };
  if (version?.reviewState === 'SUPERSEDED') return { label: 'Заменена', className: 'bg-brand-100 text-brand-600' };
  if (version?.reviewState === 'SUBMITTED') return { label: 'На согласовании', className: 'bg-brand-100 text-brand-600' };
  const decision = version?.decisionStatus;
  if (decision === 'approved' || (!decision && file.status === FileStatus.APPROVED)) return { label: 'Утверждено', className: 'bg-emerald-50 text-emerald-700' };
  if (decision === 'edits' || (!decision && file.status === FileStatus.REVISION)) return { label: 'Нужны правки', className: 'bg-amber-50 text-amber-700' };
  if (decision === 'rejected' || (!decision && file.status === FileStatus.REJECTED)) return { label: 'Отклонено', className: 'bg-red-50 text-red-700' };
  return { label: 'На согласовании', className: 'bg-brand-100 text-brand-600' };
};
