import React, { useState } from 'react';
import { X } from 'lucide-react';
import { User, UserRole } from '../types';
import { openMaxLink } from '../services/maxLink';

interface MaxNudgeProps {
  user: User;
  onClose: (permanently: boolean) => void | Promise<void>;
}

export const shouldOfferMaxNudge = (user: User) =>
  (user.role === UserRole.CLIENT || user.role === UserRole.DESIGNER || user.role === UserRole.ADMIN) &&
  !user.maxUserId &&
  !user.maxNudgeOptOut;

export const MaxNudge: React.FC<MaxNudgeProps> = ({ user, onClose }) => {
  const [dontAsk, setDontAsk] = useState(false);
  const [connecting, setConnecting] = useState(false);

  const connect = async () => {
    if (connecting) return;
    setConnecting(true);
    try {
      await openMaxLink();
      await onClose(false);
    } catch {
      alert('Не удалось открыть MAX. Попробуйте ещё раз.');
      setConnecting(false);
    }
  };

  return (
    <aside role="dialog" aria-labelledby="max-nudge-title" className="fixed top-[4.6rem] right-3 z-[1050] w-[min(22.5rem,calc(100vw-1.5rem))] animate-slide-in-right">
      <div className="overflow-hidden rounded-xl border border-[#7a6cff]/25 bg-gradient-to-b from-[#faf9ff] to-[#f1efff] shadow-[0_16px_40px_rgba(61,51,126,0.14)]">
        <div className="flex items-center gap-2.5 border-b border-[#7a6cff]/15 bg-white/75 px-4 py-2.5">
          <img src="/max-logo.svg" alt="" className="h-8 w-8 shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p id="max-nudge-title" className="text-[11px] font-bold uppercase tracking-widest text-brand-800">Удобнее с MAX</p>
            <p className="truncate text-[11px] text-brand-500">Уведомления и поддержка ВИЗИУМ</p>
          </div>
          <button type="button" onClick={() => void onClose(dontAsk)} className="rounded-sm p-1 text-brand-400 transition-colors hover:text-brand-800" aria-label="Закрыть">
            <X size={16} />
          </button>
        </div>
        <div className="px-4 pb-4 pt-3">
          <p className="text-[13px] leading-snug text-brand-700">Подключите бота, чтобы сразу узнавать о новых файлах, комментариях, согласованиях и сообщениях.</p>
          <p className="mt-2 text-[12px] leading-relaxed text-brand-500">В MAX также можно написать в поддержку пространства ВИЗИУМ обычным сообщением.</p>
          <button type="button" disabled={connecting} onClick={() => void connect()} className="mt-4 flex w-full items-center justify-center gap-2 rounded-sm bg-[#635bff] py-2.5 text-[10px] font-bold uppercase tracking-widest text-white transition-colors hover:bg-[#5048e5] disabled:opacity-60">
            <img src="/max-logo.svg" alt="" className="h-4 w-4" aria-hidden="true" />
            {connecting ? 'Открываем MAX…' : 'Подключить MAX'}
          </button>
          <label className="mt-3 flex cursor-pointer select-none items-start gap-2.5">
            <input type="checkbox" checked={dontAsk} onChange={(event) => setDontAsk(event.target.checked)} className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[#635bff]" />
            <span className="text-[12px] leading-snug text-brand-600">Больше не показывать для этого профиля</span>
          </label>
          <button type="button" onClick={() => void onClose(dontAsk)} className="mt-3 w-full rounded-sm border border-brand-200 bg-white py-2.5 text-[10px] font-bold uppercase tracking-widest text-brand-800 transition-colors hover:bg-brand-50">
            Скрыть
          </button>
        </div>
      </div>
    </aside>
  );
};
