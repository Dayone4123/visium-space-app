import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Modal } from './Modal';

export type DesignerDeletionKind = 'designer_client' | 'designer_project';

interface DeletionRequestModalProps {
  open: boolean;
  kind: DesignerDeletionKind;
  targetName: string;
  submitting?: boolean;
  onClose: () => void;
  onSubmit: (reason: string) => void | Promise<void>;
}

export const DeletionRequestModal: React.FC<DeletionRequestModalProps> = ({
  open,
  kind,
  targetName,
  submitting = false,
  onClose,
  onSubmit,
}) => {
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState(false);
  const trimmed = reason.trim();
  const client = kind === 'designer_client';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirm || trimmed.length < 8 || submitting) return;
    await onSubmit(trimmed);
    setReason('');
    setConfirm(false);
  };

  return (
    <Modal
      isOpen={open}
      onClose={submitting ? () => undefined : onClose}
      title={client ? 'Запрос на удаление клиента' : 'Запрос на удаление проекта'}
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <p className="text-sm text-brand-700 leading-relaxed">
          {client
            ? `Клиент «${targetName}» и его данные не удалятся сразу. Запрос уйдёт администратору. После одобрения кабинет клиента будет убран из рабочей базы и сохранён в архиве.`
            : `Проект «${targetName}» не удалится сразу. Запрос уйдёт администратору. После одобрения проект уберут из кабинета и сохранят в архиве.`}
        </p>
        <label className="block">
          <span className="block text-[10px] font-bold uppercase tracking-widest text-brand-400 mb-1.5">
            Почему удаляете
          </span>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={4}
            required
            minLength={8}
            disabled={submitting}
            placeholder="Коротко опишите причину — это увидит администратор и клиент."
            className="w-full p-3 bg-brand-50 border border-brand-100 rounded-sm text-sm text-brand-800 outline-none focus:border-brand-800 resize-y min-h-[96px]"
          />
          <span className="mt-1 block text-[11px] text-brand-400">Не меньше 8 символов</span>
        </label>
        <label className="flex items-start gap-2.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={confirm}
            onChange={(e) => setConfirm(e.target.checked)}
            disabled={submitting}
            className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-brand-800"
          />
          <span className="text-[12px] leading-snug text-brand-600">
            Подтверждаю, что хочу отправить запрос на удаление. Решение принимает администратор.
          </span>
        </label>
        <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2.5 rounded-sm text-[10px] font-bold uppercase tracking-widest border border-brand-200 text-brand-600 hover:bg-brand-50 disabled:opacity-50 active:scale-[0.97]"
          >
            Отмена
          </button>
          <button
            type="submit"
            disabled={!confirm || trimmed.length < 8 || submitting}
            className="px-4 py-2.5 rounded-sm text-[10px] font-bold uppercase tracking-widest bg-red-700 text-white hover:bg-red-800 disabled:opacity-50 flex items-center justify-center gap-2 active:scale-[0.97]"
          >
            {submitting ? <Loader2 size={14} className="animate-spin" /> : null}
            Отправить запрос
          </button>
        </div>
      </form>
    </Modal>
  );
};
