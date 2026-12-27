import React from 'react';
import { Check } from 'lucide-react';
import { TabId, User, UserRole } from '../types';

export type WorkflowStageId =
  | 'MEASUREMENTS'
  | 'QUESTIONNAIRE'
  | 'CONTRACT'
  | 'LAYOUTS'
  | 'VISUALIZATIONS'
  | 'DRAWINGS'
  | 'PROCUREMENT'
  | 'FINAL_PROJECT'
  | 'COMPLETED';

export type WorkflowStageState = 'done' | 'pending';

export const WORKFLOW_STAGES: { id: WorkflowStageId; label: string; detail: string; tabId?: TabId }[] = [
  { id: 'MEASUREMENTS', label: 'Замеры', detail: 'Обмеры и фотофиксация', tabId: TabId.MEASUREMENTS },
  { id: 'QUESTIONNAIRE', label: 'Анкета', detail: 'Пожелания и техническое задание', tabId: TabId.QUESTIONNAIRE },
  { id: 'CONTRACT', label: 'Договор', detail: 'Документы и условия работ', tabId: TabId.CONTRACT },
  { id: 'LAYOUTS', label: 'Планировки', detail: 'Варианты организации пространства', tabId: TabId.LAYOUTS },
  { id: 'VISUALIZATIONS', label: 'Визуализации', detail: 'Рендеры по комнатам', tabId: TabId.VISUALIZATIONS },
  { id: 'DRAWINGS', label: 'Чертежи', detail: 'Рабочая документация', tabId: TabId.DRAWINGS },
  { id: 'PROCUREMENT', label: 'Комплектация', detail: 'Материалы, мебель, свет', tabId: TabId.PROCUREMENT },
  { id: 'FINAL_PROJECT', label: 'Итоговый проект', detail: 'Сводный альбом реализации', tabId: TabId.FINAL_PROJECT },
  { id: 'COMPLETED', label: 'Выполнено', detail: 'Все этапы закрыты, проект сдан' },
];

export const isWorkflowStageId = (value: string): value is WorkflowStageId =>
  WORKFLOW_STAGES.some((stage) => stage.id === value);

interface ProjectTimelineProps {
  completedIds: WorkflowStageId[];
  currentUser: User;
  saving?: boolean;
  onToggleStage: (stageId: WorkflowStageId) => void;
}

export const ProjectTimeline: React.FC<ProjectTimelineProps> = ({
  completedIds,
  currentUser,
  saving = false,
  onToggleStage,
}) => {
  const canEdit = currentUser.role === UserRole.DESIGNER || currentUser.role === UserRole.ADMIN;
  const done = new Set(completedIds);
  const doneCount = WORKFLOW_STAGES.filter((stage) => done.has(stage.id)).length;
  const progress = (doneCount / WORKFLOW_STAGES.length) * 100;
  return (
    <section className="vz-timeline" aria-label="Ход работы" aria-busy={saving}>
      <div>
        <div className="vz-timeline-head">
          <div>
            <h2>Ход работы</h2>
            <p aria-live="polite">Завершено {doneCount} из {WORKFLOW_STAGES.length} этапов</p>
          </div>
          <svg width="48" height="48" viewBox="0 0 48 48" aria-hidden="true" fill="none" strokeWidth="4.5">
            <circle cx="24" cy="24" r="20" stroke="#ede9e4" />
            <circle cx="24" cy="24" r="20" stroke="#79654e" strokeLinecap="round" pathLength="100"
              transform="rotate(-90 24 24)" strokeDasharray="100" strokeDashoffset={100-progress}
              visibility={doneCount ? 'visible' : 'hidden'}/>
          </svg>
        </div>
        {canEdit && (
          <p className="mt-3 text-[13px] text-brand-500 leading-snug">
            Нажмите этап, чтобы отметить или снять выполнение. Другие этапы не меняются. «Выполнено» закрывает проект.
          </p>
        )}
      </div>

      <ol className="mt-3 flex flex-col">
        {WORKFLOW_STAGES.map((stage, index) => {
          const state: WorkflowStageState = done.has(stage.id) ? 'done' : 'pending';
          const isLast = index === WORKFLOW_STAGES.length - 1;
          const rowClass = 'vz-stage-row';
          const content = (
            <>
              <StageMark state={state} />
              <span className="min-w-0">
                <span className="block font-medium text-[15px]">{stage.label}</span>
                <span className="block text-[13px] text-brand-500">{stage.detail}</span>
                <span className="sr-only">{state === 'done' ? 'Выполнено' : 'Ожидает'}</span>
              </span>
            </>
          );

          return (
            <li key={stage.id} className="relative">
              {!isLast && (
                <span
                  className="absolute left-[13px] top-1/2 h-full w-px bg-brand-100"
                  aria-hidden
                />
              )}
              {canEdit ? (
                <button
                  type="button"
                  className={rowClass}
                  disabled={saving}
                  onClick={() => onToggleStage(stage.id)}
                  aria-pressed={state === 'done'}
                >
                  {content}
                </button>
              ) : (
                <div className={rowClass}>
                  {content}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
};

const StageMark: React.FC<{ state: WorkflowStageState }> = ({ state }) => (
  <span aria-hidden="true" className="vz-mark" data-state={state}>
    {state === 'done' && <Check size={15} strokeWidth={2.5} />}
  </span>
);
