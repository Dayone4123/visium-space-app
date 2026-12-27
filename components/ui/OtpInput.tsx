import React, { useEffect, useRef } from 'react';

interface OtpInputProps {
  value: string[];
  onChange: (value: string[]) => void;
  autoFocus?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  label?: string;
}

export const OtpInput: React.FC<OtpInputProps> = ({
  value,
  onChange,
  autoFocus = false,
  disabled = false,
  invalid = false,
  label = 'Одноразовый код подтверждения',
}) => {
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const previousValue = useRef(value.join(''));
  const length = value.length;

  useEffect(() => {
    if (autoFocus) inputRefs.current[0]?.focus();
  }, [autoFocus]);

  useEffect(() => {
    const currentValue = value.join('');
    if (autoFocus && !currentValue && previousValue.current) {
      inputRefs.current[0]?.focus();
    }
    previousValue.current = currentValue;
  }, [autoFocus, value]);

  const applyDigits = (startIndex: number, rawValue: string) => {
    const digits = rawValue.replace(/\D/g, '');
    if (!digits && rawValue !== '') return;

    const next = [...value];
    if (!digits) {
      next[startIndex] = '';
      onChange(next);
      return;
    }

    digits.slice(0, length - startIndex).split('').forEach((digit, offset) => {
      next[startIndex + offset] = digit;
    });
    onChange(next);
    const nextIndex = Math.min(startIndex + digits.length, length - 1);
    inputRefs.current[nextIndex]?.focus();
    inputRefs.current[nextIndex]?.select();
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    const digits = event.clipboardData.getData('text/plain').replace(/\D/g, '').slice(0, length);
    if (!digits) return;
    const next = Array.from({ length }, (_, index) => digits[index] || '');
    onChange(next);
    const nextIndex = Math.min(digits.length, length - 1);
    inputRefs.current[nextIndex]?.focus();
    inputRefs.current[nextIndex]?.select();
  };

  const handleKeyDown = (index: number, event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Backspace' && !value[index] && index > 0) {
      event.preventDefault();
      const next = [...value];
      next[index - 1] = '';
      onChange(next);
      inputRefs.current[index - 1]?.focus();
    } else if (event.key === 'ArrowLeft' && index > 0) {
      event.preventDefault();
      inputRefs.current[index - 1]?.focus();
    } else if (event.key === 'ArrowRight' && index < length - 1) {
      event.preventDefault();
      inputRefs.current[index + 1]?.focus();
    }
  };

  return (
    <div
      role="group"
      aria-label={label}
      aria-invalid={invalid || undefined}
      className="mx-auto flex w-full max-w-[19rem] justify-center gap-2 sm:gap-2.5"
    >
      {value.map((digit, index) => (
        <input
          key={index}
          ref={(element) => { inputRefs.current[index] = element; }}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          maxLength={index === 0 ? length : 1}
          value={digit}
          disabled={disabled}
          aria-label={`Цифра ${index + 1} из ${length}`}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => applyDigits(index, event.target.value)}
          onKeyDown={(event) => handleKeyDown(index, event)}
          onPaste={handlePaste}
          className={`h-11 min-w-0 flex-1 rounded-lg border bg-white text-center text-lg font-bold text-brand-900 outline-none transition-all sm:h-12 sm:max-w-11
            ${invalid ? 'border-red-300' : digit ? 'border-brand-700' : 'border-brand-200'}
            focus:border-brand-900 focus:ring-2 focus:ring-brand-100 disabled:cursor-not-allowed disabled:opacity-60`}
        />
      ))}
    </div>
  );
};
