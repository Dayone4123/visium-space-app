import React, { useState } from 'react';
import { X } from 'lucide-react';
import { User, UserRole } from '../types';
import { TELEGRAM_BOT_USERNAME } from '../constants';
import { openTelegramLink } from '../services/telegramLink';
import { isTelegramLinked } from '../services/dataService';

const SESSION_PREFIX = 'vizium.tgNudge.dismissed.';
const OPT_OUT_PREFIX = 'vizium.tgNudge.optOut.';

const sessionKey = (userId: string) => `${SESSION_PREFIX}${userId}`;
const optOutKey = (userId: string) => `${OPT_OUT_PREFIX}${userId}`;

const readFlag = (storage: Storage, key: string) => {
  try {
    return storage.getItem(key) === '1';
  } catch {
    return false;
  }
};

const writeFlag = (storage: Storage, key: string) => {
  try {
    storage.setItem(key, '1');
  } catch {
    /* private mode */
  }
};

export const isTelegramNudgeOptedOut = (userId: string) => readFlag(localStorage, optOutKey(userId));

export const isTelegramNudgeDismissed = (userId: string) =>
  isTelegramNudgeOptedOut(userId) || readFlag(sessionStorage, sessionKey(userId));

export const dismissTelegramNudge = (userId: string, permanently = false) => {
  if (permanently) writeFlag(localStorage, optOutKey(userId));
  writeFlag(sessionStorage, sessionKey(userId));
};

export const clearTelegramNudgeDismissals = () => {
  try {
    Object.keys(sessionStorage)
      .filter((key) => key.startsWith(SESSION_PREFIX))
      .forEach((key) => sessionStorage.removeItem(key));
  } catch {
    /* private mode */
  }
};

export const shouldOfferTelegramNudge = (user: User) =>
  (user.role === UserRole.CLIENT || user.role === UserRole.DESIGNER) &&
  !isTelegramLinked(user) &&
  !isTelegramNudgeOptedOut(user.id);

const TelegramMark: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden>
    <path
      fill="currentColor"
      d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"
    />
  </svg>
);

interface TelegramNudgeProps {
  user: User;
  onClose: (opts?: { permanently?: boolean }) => void;
  onConnect?: () => void;
}

export const TelegramNudge: React.FC<TelegramNudgeProps> = ({ user, onClose, onConnect }) => {
  const [dontAsk, setDontAsk] = useState(false);
  const isDesigner = user.role === UserRole.DESIGNER;
  const body = isDesigner
    ? 'Если удобно — бот коротко напомнит, когда клиент согласовал работу, попросил правки или написал в чат. Файлы и поддержка тоже.'
    : 'Если удобно — бот коротко напомнит, когда дизайнер выложил файлы, ответил в чате или ждёт согласование. Туда же можно написать в поддержку.';

  return (
    <aside
      role="dialog"
      aria-labelledby="telegram-nudge-title"
      className="fixed top-[4.6rem] right-3 z-[1050] w-[min(22.5rem,calc(100vw-1.5rem))] animate-slide-in-right"
    >
      <div
        className="rounded-xl overflow-hidden border shadow-[0_16px_40px_rgba(28,64,96,0.12)]"
        style={{
          background: 'linear-gradient(180deg, #F7FBFE 0%, #EDF4FA 100%)',
          borderColor: 'rgba(42, 171, 238, 0.28)',
        }}
      >
        <div
          className="flex items-center gap-2.5 px-4 py-2.5 border-b"
          style={{
            background: 'rgba(255, 255, 255, 0.72)',
            borderColor: 'rgba(42, 171, 238, 0.16)',
          }}
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#2AABEE] text-white shrink-0">
            <TelegramMark className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p id="telegram-nudge-title" className="text-[11px] font-bold uppercase tracking-widest text-brand-800">
              Удобнее с Telegram
            </p>
            <p className="text-[11px] text-brand-500 truncate">@{TELEGRAM_BOT_USERNAME} · по желанию</p>
          </div>
          <button
            type="button"
            onClick={() => onClose({ permanently: dontAsk })}
            className="text-brand-400 hover:text-brand-800 p-1 rounded-sm transition-colors duration-150"
            aria-label="Закрыть"
          >
            <X size={16} />
          </button>
        </div>

        <div className="px-4 pt-3 pb-4">
          <p className="text-[13px] leading-snug text-brand-700">
            Работать по-прежнему удобно в кабинете. Бот — просто напоминание, чтобы не заходить на сайт лишний раз.
          </p>
          <p className="text-[12px] leading-relaxed text-brand-500 mt-2">{body}</p>
          <ul className="mt-3 space-y-1 text-[12px] text-brand-600">
            <li className="flex gap-2"><span className="text-[#2AABEE]">·</span> напомнит о новых файлах</li>
            <li className="flex gap-2"><span className="text-[#2AABEE]">·</span> о сообщении в чате</li>
            <li className="flex gap-2"><span className="text-[#2AABEE]">·</span> о согласовании и поддержке</li>
          </ul>
          <button
            type="button"
            onClick={async () => {
              try {
                await openTelegramLink();
                onConnect?.();
              } catch {
                alert('Не удалось открыть Telegram. Попробуйте ещё раз.');
              }
            }}
            className="mt-4 flex items-center justify-center gap-2 w-full py-2.5 rounded-sm text-[10px] font-bold uppercase tracking-widest text-white bg-[#0088cc] hover:bg-[#0077b5] transition-colors duration-150 active:scale-[0.97]"
          >
            <TelegramMark className="h-3.5 w-3.5" />
            Подключить бота
          </button>
          <label className="mt-3 flex items-start gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={dontAsk}
              onChange={(e) => setDontAsk(e.target.checked)}
              className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[#0088cc]"
            />
            <span className="text-[12px] leading-snug text-brand-600">Больше не спрашивать</span>
          </label>
          <button
            type="button"
            onClick={() => onClose({ permanently: dontAsk })}
            className="mt-3 w-full py-2.5 rounded-sm text-[10px] font-bold uppercase tracking-widest text-brand-800 bg-white border border-brand-200 hover:bg-brand-50 transition-colors duration-150 active:scale-[0.97]"
          >
            Принять
          </button>
        </div>
      </div>
    </aside>
  );
};
