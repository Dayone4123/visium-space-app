import React from 'react';
import { RotateCw } from 'lucide-react';

interface ArithmeticChallengeProps {
  question: string;
  value: string;
  onChange: (value: string) => void;
  onRefresh: () => void;
  inputRef?: React.RefObject<HTMLInputElement>;
  disabled?: boolean;
  invalid?: boolean;
}

export const ArithmeticChallenge: React.FC<ArithmeticChallengeProps> = ({
  question,
  value,
  onChange,
  onRefresh,
  inputRef,
  disabled = false,
  invalid = false,
}) => (
  <div className="flex items-center gap-3">
    <p
      id="auth-captcha-question"
      className="shrink-0 text-lg font-medium tabular-nums text-brand-900 lg:text-xl"
    >
      {question} =
    </p>
    <label className="sr-only" htmlFor="auth-captcha-answer">
      Ответ на арифметическую проверку
    </label>
    <input
      id="auth-captcha-answer"
      ref={inputRef}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      aria-describedby="auth-captcha-question"
      aria-invalid={invalid || undefined}
      value={value}
      onChange={(event) => onChange(event.target.value.replace(/[^\d]/g, '').slice(0, 3))}
      disabled={disabled}
      required
      className={`min-w-0 flex-1 rounded-lg border bg-white p-2.5 text-center text-sm text-brand-900 outline-none placeholder:font-normal placeholder:text-brand-300 focus:ring-1 focus:ring-brand-900 disabled:opacity-60 lg:text-base
        ${invalid ? 'border-red-300' : 'border-brand-200'}`}
      placeholder="Ответ"
    />
    <button
      type="button"
      onClick={onRefresh}
      disabled={disabled}
      className="shrink-0 rounded-lg p-2 text-brand-400 transition-colors hover:bg-brand-50 hover:text-brand-900 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-200 disabled:opacity-60"
      aria-label="Другой пример"
      title="Другой пример"
    >
      <RotateCw size={16} aria-hidden="true" />
    </button>
  </div>
);
