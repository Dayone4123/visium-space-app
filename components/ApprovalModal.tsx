
import React, { useRef, useState } from 'react';
import { Modal } from './Modal';
import { Loader2 } from 'lucide-react';
import { acquireSyncLock, releaseSyncLock } from '../services/syncSubmitLock';

interface ApprovalModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (comment: string) => void | Promise<void>;
}

export const ApprovalModal: React.FC<ApprovalModalProps> = ({ isOpen, onClose, onSubmit }) => {
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = comment.trim();
    if (!text) return;
    if (!acquireSyncLock(submitLockRef)) return;
    setSubmitting(true);
    try {
      await onSubmit(text);
      setComment('');
      onClose();
    } catch {
      // ProjectWorkspace already shows the error toast.
    } finally {
      releaseSyncLock(submitLockRef);
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Что нужно исправить?">
      <form className="space-y-4" onSubmit={(e) => { void handleSubmit(e); }}>
        <p className="text-sm text-brand-500">Пожалуйста, опишите необходимые правки для дизайнера.</p>
        <textarea
          className="w-full p-3 border border-brand-200 rounded-sm text-sm focus:ring-1 focus:ring-brand-900 outline-none"
          rows={5}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Например: Цвет стен слишком темный, давайте попробуем оттенок светлее..."
          autoFocus
          disabled={submitting}
        />
        <div className="flex justify-end space-x-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-brand-500 text-sm hover:text-brand-700 transition-colors"
            disabled={submitting}
          >
            Отмена
          </button>
          <button
            type="submit"
            disabled={!comment.trim() || submitting}
            className="px-6 py-2 bg-yellow-400 hover:bg-yellow-500 text-yellow-900 rounded-sm text-sm font-medium transition-colors disabled:opacity-50 flex items-center"
          >
            {submitting && <Loader2 className="animate-spin mr-2" size={14} />}
            Отправить правки
          </button>
        </div>
      </form>
    </Modal>
  );
};
