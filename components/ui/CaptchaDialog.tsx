import React, { useEffect, useRef } from 'react';
import { Loader2, ShieldCheck } from 'lucide-react';
import { SkeletonBlock } from './LoadingSkeleton';
import { Modal } from '../Modal';
import { ArithmeticChallenge } from './ArithmeticChallenge';

interface CaptchaDialogProps {
  open: boolean;
  question?: string;
  value: string;
  loading?: boolean;
  challengeLoading?: boolean;
  challengeFailed?: boolean;
  error?: string | null;
  onChange: (value: string) => void;
  onRefresh: () => void;
  onSubmit: () => void;
  onClose: () => void;
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

export const CaptchaDialog: React.FC<CaptchaDialogProps> = ({
  open,
  question,
  value,
  loading = false,
  challengeLoading = false,
  challengeFailed = false,
  error = null,
  onChange,
  onRefresh,
  onSubmit,
  onClose,
}) => {
  const contentRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const closeRef = useRef(onClose);

  useEffect(() => {
    closeRef.current = onClose;
  });

  /* Фокус живёт внутри диалога и возвращается на кнопку, из которой он открыт. */
  useEffect(() => {
    if (!open) return;

    restoreRef.current = document.activeElement as HTMLElement | null;
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 30);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== 'Tab') return;

      const root = contentRef.current?.closest('[role="dialog"]') as HTMLElement | null;
      if (!root) return;

      const focusable = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE))
        .filter((element) => element.offsetParent !== null);
      if (!focusable.length) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (!active || !root.contains(active)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown, true);
      const restore = restoreRef.current;
      if (restore && document.contains(restore)) restore.focus();
    };
  }, [open]);

  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      title="Проверка"
      maxWidth="max-w-sm"
      animationClass="animate-dialog-pop"
      panelClassName="vz-captcha-dialog"
      followVisualViewport
    >
      <div ref={contentRef}>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          <div className="vz-captcha-intro"><span className="vz-captcha-symbol"><ShieldCheck size={23} aria-hidden="true"/></span><div><p className="vz-captcha-heading">Проверка безопасности</p><p className="text-sm leading-relaxed text-brand-500">Подтвердите, что вы не робот.</p></div></div>

          {challengeFailed && !challengeLoading ? (
            <div className="space-y-3">
              <p role="alert" className="vz-auth-otp-error p-3 text-xs leading-relaxed">
                Не удалось обновить проверку
              </p>
              <button
                type="button"
                onClick={onRefresh}
                className="vz-auth-text-action w-full"
              >
                Попробовать ещё раз
              </button>
            </div>
          ) : challengeLoading || !question ? (
            <div className="vz-captcha-loading" role="status" aria-label="Обновляем проверку" aria-live="polite"><SkeletonBlock className="h-6 w-16"/><SkeletonBlock className="h-12 flex-1"/><SkeletonBlock className="h-11 w-11 rounded-full"/></div>
          ) : (
            <div className="vz-captcha-challenge"><ArithmeticChallenge
              question={question}
              value={value}
              onChange={onChange}
              onRefresh={onRefresh}
              inputRef={inputRef}
              disabled={loading || challengeLoading}
              invalid={Boolean(error)}
            /></div>
          )}

          {error && (
            <p role="alert" className="vz-auth-otp-error p-3 text-xs leading-relaxed">
              {error}
            </p>
          )}

          <div className="pt-1">
            <button
              type="submit"
              disabled={loading || challengeLoading || challengeFailed || !question || !value.trim()}
              className="vz-auth-submit w-full"
            >
              {loading ? (
                <span className="flex items-center justify-center gap-2">
                  <Loader2 className="animate-spin" size={16} />
                  Отправка...
                </span>
              ) : (
                'Продолжить'
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="vz-auth-text-action mt-1 w-full"
            >
              Отмена
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
};
