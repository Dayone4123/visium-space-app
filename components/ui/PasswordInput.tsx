import React, { useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'>;

export const PasswordInput: React.FC<Props> = ({ className, disabled, ...props }) => {
  const [visible, setVisible] = useState(false);
  useEffect(() => { if (props.value === '') setVisible(false); }, [props.value]);
  return <div className="relative">
    <input {...props} disabled={disabled} type={visible ? 'text' : 'password'} className={`${className || ''} pr-12`} />
    <button type="button" disabled={disabled} aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'} aria-pressed={visible}
      className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-brand-500 hover:text-brand-900 focus-visible:outline-2 focus-visible:outline-brand-900 disabled:opacity-50"
      onClick={() => setVisible(v => !v)}>
      {visible ? <EyeOff size={18} /> : <Eye size={18} />}
    </button>
  </div>;
};
