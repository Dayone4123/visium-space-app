import React from 'react';
import { OrgRole } from '../../types';
import {
  APPROVE_DELETION,
  REQUEST_DELETE,
  TAB_PERMISSIONS,
  TabAccess,
  accessForTab,
} from '../../services/orgPermissions';

interface PermissionMatrixProps {
  role: OrgRole.LEAD_DESIGNER | OrgRole.EMPLOYEE;
  permissions: string[];
  onChange: (next: string[]) => void;
}

const Segment: React.FC<{
  value: TabAccess;
  onChange: (value: TabAccess) => void;
}> = ({ value, onChange }) => (
  <div className="inline-flex rounded-md border border-brand-200 bg-brand-50 p-0.5">
    <button
      type="button"
      onClick={() => onChange('view')}
      className={`px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider rounded-sm transition-colors duration-150 active:scale-[0.97] ${
        value === 'view' ? 'bg-white text-brand-900 shadow-sm' : 'text-brand-400 hover:text-brand-700'
      }`}
    >
      Только чтение
    </button>
    <button
      type="button"
      onClick={() => onChange('edit')}
      className={`px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider rounded-sm transition-colors duration-150 active:scale-[0.97] ${
        value === 'edit' ? 'bg-white text-brand-900 shadow-sm' : 'text-brand-400 hover:text-brand-700'
      }`}
    >
      Редактирование
    </button>
  </div>
);

export const PermissionMatrix: React.FC<PermissionMatrixProps> = ({ role, permissions, onChange }) => {
  const setTabAccess = (key: string, access: TabAccess) => {
    const next = new Set(permissions);
    const tab = TAB_PERMISSIONS.find((item) => item.key === key);
    if (!tab) return;
    next.add(tab.view);
    if (access === 'edit') next.add(tab.edit);
    else next.delete(tab.edit);
    onChange(Array.from(next));
  };

  const toggleExtra = (key: string) => {
    const next = new Set(permissions);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onChange(Array.from(next));
  };

  return (
    <div className="space-y-4">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-widest text-brand-400 mb-2">Разделы проекта</p>
        <div className="border border-brand-100 rounded-xl overflow-hidden divide-y divide-brand-50">
          {TAB_PERMISSIONS.map((tab) => (
            <div
              key={tab.key}
              className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-3.5 py-2.5 bg-white"
            >
              <span className="text-sm font-medium text-brand-800">{tab.label}</span>
              <Segment value={accessForTab(permissions, tab)} onChange={(value) => setTabAccess(tab.key, value)} />
            </div>
          ))}
        </div>
      </div>

      <div>
        <p className="text-[10px] font-bold uppercase tracking-widest text-brand-400 mb-2">Удаление файлов</p>
        <div className="space-y-2">
          <label className="flex items-start gap-3 cursor-pointer rounded-xl border border-brand-100 bg-white px-3.5 py-3">
            <input
              type="checkbox"
              checked={permissions.includes(REQUEST_DELETE)}
              onChange={() => toggleExtra(REQUEST_DELETE)}
              className="mt-0.5 w-4 h-4 rounded border-brand-300 text-brand-900"
            />
            <span>
              <span className="block text-sm font-medium text-brand-800">Запрос на удаление файлов проекта</span>
              <span className="block text-xs text-brand-400 mt-0.5">Сотрудник может отправить файл в корзину, но не удалить его сразу.</span>
            </span>
          </label>
          <label className="flex items-start gap-3 cursor-pointer rounded-xl border border-brand-100 bg-white px-3.5 py-3">
            <input
              type="checkbox"
              checked={permissions.includes(APPROVE_DELETION)}
              onChange={() => toggleExtra(APPROVE_DELETION)}
              className="mt-0.5 w-4 h-4 rounded border-brand-300 text-brand-900"
            />
            <span>
              <span className="block text-sm font-medium text-brand-800">Подтверждение удаления файлов</span>
              <span className="block text-xs text-brand-400 mt-0.5">
                {role === OrgRole.LEAD_DESIGNER
                  ? 'Включено по умолчанию для ведущего дизайнера.'
                  : 'Обычно только у ведущего дизайнера и директора.'}
              </span>
            </span>
          </label>
        </div>
      </div>
    </div>
  );
};
