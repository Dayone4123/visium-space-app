import React from 'react';
import type { RequiredAction } from '../types';
import { useNavigate } from 'react-router-dom';
import { requiredActionPath } from '../services/fileReviewService';
import { ArrowRight, Loader2 } from 'lucide-react';
import { openRequiredActions, useRequiredActions } from '../services/useRequiredActions';

export const RequiredActionCard: React.FC<{ projectId: string; userId: string; client?: boolean }> = ({ projectId, userId, client }) => {
  const navigate = useNavigate();
  const { actions, loading, error } = useRequiredActions(userId, projectId);
  if (loading) return <div className="mb-5 flex items-center gap-2 px-1 py-2 text-xs text-brand-400"><Loader2 size={14} className="animate-spin" /> Проверяем действия по проекту</div>;
  if (error) return <button type="button" onClick={() => openRequiredActions(projectId)} className="mb-5 text-xs text-brand-500 underline">Не удалось проверить действия. Открыть и повторить</button>;
  return <ProjectNext actions={actions.filter(a => a.projectId === projectId)} client={client}
    onOpen={a => navigate(requiredActionPath(a))} onList={() => openRequiredActions(projectId)} />;
};

interface NextProps {
  actions: RequiredAction[];
  client?: boolean;
  onOpen: (action: RequiredAction) => void;
  onList: () => void;
}

const prompts = {
  MATERIAL_REVIEW: ['На согласовании', 'Открыть на согласование'],
  OPEN_REMARK: ['Открытое замечание', 'Перейти к замечаниям'],
  QUESTIONNAIRE: ['Анкета проекта', 'Открыть анкету'],
};

export function ProjectNext({ actions, client, onOpen, onList }: NextProps) {
  if (!actions.length) return null;
  const reminder = client ? actions
    .filter(a => a.actionType === 'MATERIAL_REVIEW' && a.fileId && a.fileVersionId
      && Date.now() - Date.parse(a.requiredSince) >= 48 * 3600000)
    .sort((a,b) => Date.parse(a.requiredSince) - Date.parse(b.requiredSince))[0] : undefined;
  const next = reminder || actions[0];
  const [label, cta] = prompts[next.actionType] || ['По проекту', 'Открыть список'];
  const direct = next.actionType === 'QUESTIONNAIRE' || (next.fileId && next.fileVersionId);
  return (
    <section aria-label="Следующий шаг" className="vz-next mb-5 flex flex-wrap items-center gap-x-5 gap-y-2 py-4 text-brand-800">
      <div className="min-w-0 flex-[1_1_16rem]">
        <p className="text-[14px] font-medium text-brand-500">
          {label}{reminder && ' · Ждёт решения уже два дня или дольше'}
        </p>
        <h2 className="mt-1 break-words text-[18px] font-semibold">{next.title}</h2>
      </div>
      {direct && <button type="button" onClick={() => onOpen(next)}
        className="vz-action max-sm:w-full">
        {cta}<span aria-hidden="true"><ArrowRight size={17} /></span>
      </button>}
      <button type="button" className="min-h-[44px] text-[14px] font-medium text-brand-500 hover:underline underline-offset-4 max-sm:mx-auto" onClick={onList}>
        Все действия · {actions.length}
      </button>
    </section>
  );
}
