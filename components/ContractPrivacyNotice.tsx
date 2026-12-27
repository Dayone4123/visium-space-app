import React from 'react';
import { Shield } from 'lucide-react';

export const ContractPrivacyNotice: React.FC = () => (
  <aside
    role="note"
    aria-label="Запрещено загружать договор с паспортными данными"
    className="mb-4 w-full bg-white border border-brand-100 rounded-sm overflow-hidden"
  >
    <div className="flex w-full">
      <div className="w-1 bg-brand-900 shrink-0" aria-hidden="true" />
      <div className="flex-1 min-w-0 px-4 py-3 md:px-5">
        <div className="flex items-start gap-2.5">
          <div className="mt-px flex h-6 w-6 shrink-0 items-center justify-center rounded-sm border border-brand-200 bg-brand-50 text-brand-800">
            <Shield size={13} strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1 w-full">
            <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-brand-400 leading-none">
              Обязательное требование
            </p>
            <h3 className="mt-1 font-serif text-base font-bold text-brand-900 leading-snug">
              Договор с паспортными данными загружать нельзя
            </h3>
            <p className="mt-1.5 text-sm text-brand-500 leading-snug">
              Не выкладывайте в кабинет скан или файл договора с серией и номером паспорта,
              пропиской или иными паспортными реквизитами. Это конфиденциальные персональные
              данные: их видят участники проекта, а при утечке они могут быть скомпрометированы.
            </p>
            <p className="mt-1 text-sm text-brand-600 leading-snug">
              В кабинет — рабочая копия: стороны, объект, сроки и суммы без паспортных реквизитов.
              Полный экземпляр с паспортом храните у себя.
            </p>
            <p className="mt-1 text-sm text-brand-600 leading-snug">
              Если модератор или администратор платформы обнаружит в файле паспортные данные,
              такой договор может быть удалён из кабинета.
            </p>
          </div>
        </div>
      </div>
    </div>
  </aside>
);
