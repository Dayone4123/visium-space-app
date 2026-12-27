/** Reversible outbound pause. Only the exact server value "on" sends. */
export const TELEGRAM_OUTBOUND_ENV = "TELEGRAM_OUTBOUND";
export const TELEGRAM_OUTBOUND_PAUSE_LOG = "telegram outbound paused";

export const telegramOutboundEnabled = (raw: string | null | undefined): boolean =>
  raw === "on";

export const readTelegramOutboundEnabled = (): boolean => {
  const env = (globalThis as { Deno?: { env?: { get?: (name: string) => string | undefined } } }).Deno?.env;
  return telegramOutboundEnabled(env?.get?.(TELEGRAM_OUTBOUND_ENV));
};

/** One recipient attempt. A pause does not add a dispatch row or a Bot API call. */
export const recordTelegramAttempt = (
  raw: string | null | undefined,
  alreadyQueued: number,
) => {
  if (!telegramOutboundEnabled(raw)) {
    return { queued: alreadyQueued, botCalls: 0, completed: true, paused: true };
  }
  return { queued: alreadyQueued + 1, botCalls: 1, completed: true, paused: false };
};
