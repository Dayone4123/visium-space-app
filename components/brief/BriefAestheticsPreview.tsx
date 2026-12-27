import React from 'react';
import { QuestionnaireWizard } from '../QuestionnaireWizard';
import { DEFAULT_QUESTIONNAIRE } from '../../data/defaultQuestionnaire';

/** Только в DEV: `#/preview-brief` — вкладка «Характер интерьера» без авторизации. */
export const BriefAestheticsPreview: React.FC = () => (
  <div className="min-h-screen bg-[#f9f8f7] p-4 md:p-8">
    <div className="max-w-5xl mx-auto bg-white rounded-xl border border-subtle shadow-sm p-6 md:p-8">
      <p className="text-xs text-brand-400 mb-4 uppercase tracking-wider">
        Предпросмотр · Характер интерьера
      </p>
      <QuestionnaireWizard
        steps={DEFAULT_QUESTIONNAIRE}
        initialAnswers={{}}
        initialStep={3}
        isCompleted={false}
        onSave={async () => undefined}
        onComplete={async () => undefined}
        allowPdfDownload
      />
    </div>
  </div>
);
