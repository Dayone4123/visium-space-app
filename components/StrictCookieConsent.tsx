import React, { useEffect, useRef, useState } from 'react';
import {
  COOKIE_CONSENT_KEY,
  COOKIE_CONSENT_VERSION,
  type CookieConsentRecord,
  necessaryCookieRecord,
  readCookieConsent,
} from '../services/publicGate';

export { COOKIE_CONSENT_KEY, COOKIE_CONSENT_VERSION, readCookieConsent };
export type CookieConsent = CookieConsentRecord;

const OPEN_COOKIE_SETTINGS_EVENT = 'vizium:open-cookie-settings';
export const ANALYTICS_CONSENT_EVENT = 'vizium:analytics-consent';

export function analyticsAllowed(): boolean {
  return false;
}

export function runWithAnalyticsConsent(load: () => void | Promise<void>): void {
  const run = () => {
    if (analyticsAllowed()) void load();
  };
  run();
  window.addEventListener(ANALYTICS_CONSENT_EVENT, run);
}

export function openCookieSettings(): void {
  window.dispatchEvent(new Event(OPEN_COOKIE_SETTINGS_EVENT));
}

export const StrictCookieConsent: React.FC = () => {
  const [visible, setVisible] = useState(false);
  const acknowledgeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const open = () => setVisible(true);
    window.addEventListener(OPEN_COOKIE_SETTINGS_EVENT, open);
    return () => window.removeEventListener(OPEN_COOKIE_SETTINGS_EVENT, open);
  }, []);

  useEffect(() => {
    document.documentElement.toggleAttribute('data-cookie-sheet', visible);
    return () => document.documentElement.removeAttribute('data-cookie-sheet');
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const lift = () => {
      const sheet = document.querySelector('[aria-labelledby="cookie-consent-title"]');
      if (!(sheet instanceof HTMLElement)) return;
      const scroller = document.scrollingElement;
      if (!scroller) return;
      for (let pass = 0; pass < 8; pass += 1) {
        const limit = sheet.getBoundingClientRect().top;
        const covered = [...document.querySelectorAll('.auth-shell a, .auth-shell button, .legal-page-main a, .invite-gate a, .invite-gate button')]
          .filter((el) => {
            if (sheet.contains(el)) return false;
            const r = el.getBoundingClientRect();
            return r.width >= 2 && r.height >= 2 && r.top < window.innerHeight && r.bottom > limit + 1;
          })
          .sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
        const lowest = covered[0];
        if (!lowest) return;
        const delta = lowest.getBoundingClientRect().bottom - limit + 12;
        if (delta <= 0) return;
        const before = scroller.scrollTop;
        scroller.scrollTop += delta;
        if (scroller.scrollTop === before) return;
      }
    };
    const first = window.requestAnimationFrame(() => {
      lift();
      window.requestAnimationFrame(lift);
    });
    const observer = new ResizeObserver(() => lift());
    observer.observe(document.documentElement);
    window.addEventListener('resize', lift);
    return () => {
      window.cancelAnimationFrame(first);
      observer.disconnect();
      window.removeEventListener('resize', lift);
    };
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const id = window.requestAnimationFrame(() => {
      acknowledgeRef.current?.focus({ preventScroll: true, focusVisible: true });
    });
    return () => window.cancelAnimationFrame(id);
  }, [visible]);

  const acknowledge = () => {
    if (!readCookieConsent()) {
      const payload: CookieConsent = necessaryCookieRecord(new Date().toISOString());
      try {
        localStorage.setItem(COOKIE_CONSENT_KEY, JSON.stringify(payload));
      } catch {
        return;
      }
      window.dispatchEvent(new Event(ANALYTICS_CONSENT_EVENT));
    }
    setVisible(false);
  };

  return (
    <>
      {!visible && (
        <button
          type="button"
          onClick={() => setVisible(true)}
          className="cookie-settings-control fixed z-[1100] rounded-full border border-brand-200 bg-white/95 px-3 py-2 text-[10px] font-bold uppercase tracking-[0.14em] text-brand-800 shadow-lg backdrop-blur-sm transition-colors hover:border-brand-900 hover:text-brand-900"
        >
          Настройки cookie
        </button>
      )}

      {visible && (
        <div
          role="dialog"
          aria-modal="false"
          aria-labelledby="cookie-consent-title"
          className="fixed bottom-0 left-0 right-0 z-[1100] border-t border-brand-200 bg-white shadow-[0_-12px_40px_rgba(28,23,18,0.08)]"
        >
          <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-4 pb-[max(1rem,var(--vz-safe-bottom))] md:px-6 md:py-5">
            <div>
              <p id="cookie-consent-title" className="text-sm font-semibold text-brand-900">
                Файлы cookie
              </p>
              <p className="mt-2 text-sm leading-6 text-brand-600">
                Сервис сохраняет в браузере только данные, без которых нельзя войти и работать в кабинете: сессия, защита входа и ваш ответ на это сообщение. Рекламные и аналитические cookie не используются. Это не согласие на обработку персональных данных.
              </p>
            </div>
            <button
              ref={acknowledgeRef}
              type="button"
              onClick={acknowledge}
              className="cookie-ack w-full rounded-sm bg-brand-900 px-4 py-3 text-[11px] font-bold uppercase tracking-widest text-white transition-colors hover:bg-black md:w-auto"
            >
              Понятно
            </button>
          </div>
        </div>
      )}
    </>
  );
};
