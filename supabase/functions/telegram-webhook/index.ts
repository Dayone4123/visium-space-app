import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { corsHeadersFor, MAX_WEBHOOK_JSON_BYTES, rejectUnwantedRequest } from "../_shared/cors.ts";
import {
  TELEGRAM_OUTBOUND_ENV,
  TELEGRAM_OUTBOUND_PAUSE_LOG,
  telegramOutboundEnabled,
} from "../_shared/telegramOutbound.ts";

declare const Deno: any;

const ADMIN_CHAT_ID = String(Deno.env.get('TELEGRAM_ADMIN_ID') || '');
const BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN');
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const TELEGRAM_WEBHOOK_SECRET = Deno.env.get('TELEGRAM_WEBHOOK_SECRET') || '';
const SITE_URL = 'https://vizium-space.ru';
const SUPPORT_EMAIL = 'support@vizium-space.ru';

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const sha256Bytes = async (value: string) => {
  const bytes = new TextEncoder().encode(value);
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
};

const sha256Hex = async (value: string) => {
  const digest = await sha256Bytes(value);
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
};

const secretsEqual = async (incoming: string, expected: string) => {
  if (!incoming || !expected) return false;
  const left = await sha256Bytes(incoming);
  const right = await sha256Bytes(expected);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
};

const inboundWebhookAuthorized = async (incoming: string) => {
  const dedicated = TELEGRAM_WEBHOOK_SECRET;
  if (!dedicated) return 'unavailable' as const;
  return await secretsEqual(incoming, dedicated) ? 'ok' as const : 'unauthorized' as const;
};

const NOTIFICATION_CATEGORIES = new Set([
  'FILE', 'COMMENT', 'CHAT', 'SUPPORT', 'DELETION', 'CONTACT', 'PROJECT',
]);
const TITLE_MAX = 200;
const MESSAGE_MAX = 4000;
const ITEM_NAME_MAX = 180;
const ITEM_NAMES_MAX = 5;
const FORBIDDEN_INBOUND_KEYS = [
  'callback_query',
  'update_id',
  'edited_message',
  'channel_post',
  'edited_channel_post',
] as const;

const jsonResponse = (corsHeaders: Record<string, string>, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

const getAdminChatIds = async () => {
  const fromDb = await withTimeout((async () => {
    const { data } = await supabase
      .from('profiles')
      .select('telegram_chat_id')
      .eq('role', 'ADMIN')
      .not('telegram_chat_id', 'is', null);
    return (data || []).map((d: any) => String(d.telegram_chat_id)).filter(Boolean);
  })(), 4000, [] as string[]);
  const ids = [...fromDb];
  if (ADMIN_CHAT_ID) ids.push(ADMIN_CHAT_ID);
  return [...new Set(ids.filter(Boolean))];
};

const isUuid = (value: unknown) => typeof value === 'string' && PROJECT_ID_RE.test(value.trim());

const parseSendNotification = (update: any): { ok: true; payload: {
  userId?: string;
  category?: string;
  title?: string;
  message?: string;
    projectId?: string;
    tab?: string;
    itemNames?: string[];
} } | { ok: false; error: string } => {
  if (update == null || typeof update !== 'object' || Array.isArray(update)) {
    return { ok: false, error: 'invalid_notification_payload' };
  }
  for (const key of FORBIDDEN_INBOUND_KEYS) {
    if (Object.prototype.hasOwnProperty.call(update, key)) {
      return { ok: false, error: 'invalid_notification_payload' };
    }
  }
  if (update.message != null && typeof update.message !== 'string') {
    return { ok: false, error: 'invalid_notification_payload' };
  }
  const optionalString = (value: unknown, max: number) => {
    if (value == null || value === '') return undefined;
    if (typeof value !== 'string') return null;
    return value.slice(0, max);
  };
  if (update.userId != null && update.userId !== '' && !isUuid(update.userId)) {
    return { ok: false, error: 'invalid_notification_payload' };
  }
  if (update.projectId != null && update.projectId !== '' && !isUuid(update.projectId)) {
    return { ok: false, error: 'invalid_notification_payload' };
  }
  if (update.tab != null && update.tab !== '' && (typeof update.tab !== 'string' || !TAB_RE.test(update.tab))) {
    return { ok: false, error: 'invalid_notification_payload' };
  }
  if (update.category != null && update.category !== '') {
    if (typeof update.category !== 'string' || !NOTIFICATION_CATEGORIES.has(update.category)) {
      return { ok: false, error: 'invalid_notification_payload' };
    }
  }
  const title = optionalString(update.title, TITLE_MAX);
  const message = optionalString(update.message, MESSAGE_MAX);
  if (title === null || message === null) {
    return { ok: false, error: 'invalid_notification_payload' };
  }
  if (update.itemNames != null && (
    !Array.isArray(update.itemNames) ||
    update.itemNames.length > ITEM_NAMES_MAX ||
    update.itemNames.some((item: unknown) => typeof item !== 'string' || item.length > ITEM_NAME_MAX)
  )) {
    return { ok: false, error: 'invalid_notification_payload' };
  }
  return {
    ok: true,
    payload: {
      userId: update.userId ? String(update.userId).trim() : undefined,
      category: update.category || undefined,
      title,
      message,
      projectId: update.projectId ? String(update.projectId).trim() : undefined,
      tab: update.tab || undefined,
      itemNames: update.itemNames?.map((item: string) => item.trim()).filter(Boolean),
    },
  };
};

const authenticateSendNotification = async (req: Request) => {
  const token = String(req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  return await secretsEqual(token, SUPABASE_SERVICE_ROLE_KEY);
};

const dispatchSendNotification = async (payload: {
  userId?: string;
  category?: string;
  title?: string;
  message?: string;
  projectId?: string;
  tab?: string;
  itemNames?: string[];
}) => {
  let projectName = '';
  if (payload.projectId) {
    const { data } = await withTimeout(
      supabase.from('projects').select('name').eq('id', payload.projectId).maybeSingle(),
      4000,
      { data: null, error: null } as any
    );
    projectName = String(data?.name || '');
  }
  const fullText = formatAppNotification(payload, projectName);
  if (!payload.userId) {
    const adminIds = await getAdminChatIds();
    await Promise.allSettled(adminIds.map((adminId) => sendTelegramMessage(adminId, fullText)));
    return;
  }
  const { data } = await withTimeout(
    supabase.from('profiles').select('telegram_chat_id').eq('id', payload.userId).maybeSingle(),
    4000,
    { data: null, error: null } as any
  );
  const targetChatId = data?.telegram_chat_id;
  if (targetChatId) {
    await sendTelegramMessage(targetChatId, fullText);
    return;
  }
  console.log('SEND_NOTIFICATION skipped: target has no Telegram binding');
};

const PROJECT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TAB_RE = /^(ABOUT|MEASUREMENTS|CONTRACT|QUESTIONNAIRE|LAYOUTS|DRAWINGS|VISUALIZATIONS|FINAL_PROJECT|OTHER|CONTACT|PROCUREMENT|ACTIVITY_LOG)$/;

const escapeHtml = (value: string) => value
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const safeMetadataLabel = (value: unknown, fallback = '') => {
  const redacted = String(value || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[контакт скрыт]')
    .replace(/(?:\+?7|8)[\s().-]*\d(?:[\s().-]*\d){9}/g, '[контакт скрыт]')
    .replace(/(?:https?:\/\/)?t\.me\/@?[A-Za-z0-9_]{3,32}/gi, '[контакт скрыт]')
    .replace(/@[A-Za-z0-9_]{3,32}/g, '[контакт скрыт]')
    .replace(/\s+/g, ' ')
    .trim();
  return escapeHtml((redacted || fallback).slice(0, ITEM_NAME_MAX));
};

const TAB_LABELS: Record<string, string> = {
  ABOUT: 'Об объекте', MEASUREMENTS: 'Замеры', CONTRACT: 'Договор',
  QUESTIONNAIRE: 'Анкета', LAYOUTS: 'Планировки', DRAWINGS: 'Чертежи',
  VISUALIZATIONS: 'Визуализации', FINAL_PROJECT: 'Итоговый проект',
  OTHER: 'Прочие файлы', CONTACT: 'Связь с дизайнером',
  PROCUREMENT: 'Комплектация', ACTIVITY_LOG: 'Журнал работы',
};

const emojiFor = (category?: string) => {
  if (category === 'FILE') return '📄';
  if (category === 'COMMENT') return '💬';
  if (category === 'CHAT') return '📩';
  if (category === 'SUPPORT') return '🆘';
  if (category === 'DELETION') return '🛑';
  if (category === 'CONTACT') return '📬';
  if (category === 'PROJECT') return '📌';
  return '🔔';
};

const formatAppNotification = (opts: {
  category?: string;
  title?: string;
  tab?: string;
  itemNames?: string[];
}, projectName = '') => {
  const defaultTitles: Record<string, string> = {
    FILE: 'Новые файлы', COMMENT: 'Новый комментарий', CHAT: 'Новое сообщение',
    SUPPORT: 'Сообщение поддержки', DELETION: 'Запрос на удаление',
    CONTACT: 'Новое обращение', PROJECT: 'Обновление проекта',
  };
  const lines = [`${emojiFor(opts.category)} <b>${safeMetadataLabel(opts.title, defaultTitles[opts.category || ''] || 'Уведомление ВИЗИУМ')}</b>`];
  const safeProject = safeMetadataLabel(projectName);
  if (safeProject) lines.push(`Проект: ${safeProject}`);
  const safeItems = (opts.itemNames || []).map((name) => safeMetadataLabel(name)).filter(Boolean);
  if (safeItems.length) lines.push(`Файл${safeItems.length > 1 ? 'ы' : ''}: ${safeItems.join(', ')}`);
  const location = TAB_LABELS[opts.tab || ''];
  if (location) lines.push(`Раздел: ${location}`);
  lines.push(`<a href="${SITE_URL}">Открыть кабинет</a>`);
  return lines.join('\n\n');
};

const FETCH_MS = 15000;
const TELEGRAM_API_BASE = String(Deno.env.get('TELEGRAM_API_BASE') || 'https://api.telegram.org').replace(/\/$/, '');
const outboundEnabled = () => telegramOutboundEnabled(Deno.env.get(TELEGRAM_OUTBOUND_ENV));

const fetchWithTimeout = async (url: string, init: RequestInit = {}, ms = FETCH_MS) => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
};

async function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(promise),
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function telegramApi(method: string, body: Record<string, unknown>) {
  if (!outboundEnabled()) {
    console.log(TELEGRAM_OUTBOUND_PAUSE_LOG);
    return;
  }
  if (!BOT_TOKEN) {
    console.error('TELEGRAM_BOT_TOKEN is empty');
    return;
  }
  const url = `${TELEGRAM_API_BASE}/bot${BOT_TOKEN}/${method}`;
  const json = JSON.stringify(body);
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const res = await fetchWithTimeout(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: json,
      });
      if (!res.ok) {
        const errText = await res.text();
        console.error(`Telegram ${method} failed ${res.status} (attempt ${attempt})`);
        continue;
      }
      console.log(`Telegram ${method} ok (attempt ${attempt})`);
      return;
    } catch (err) {
      console.error(`Telegram ${method} error (attempt ${attempt}):`, err);
    }
  }
}

async function sendTelegramMessage(chatId: number | string, text: string, replyToMessageId?: number, replyMarkup?: any) {
  const body: Record<string, unknown> = {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  };
  if (replyToMessageId) body.reply_to_message_id = replyToMessageId;
  if (replyMarkup) body.reply_markup = replyMarkup;
  await telegramApi('sendMessage', body);
}

async function answerCallback(id: string, text?: string) {
  await telegramApi('answerCallbackQuery', {
    callback_query_id: id,
    ...(text ? { text } : {}),
  });
}

/**
 * The support-only reply is deliberately fixed. It does not persist or forward
 * the incoming Telegram message, link a profile, or expose project data.
 */
async function sendTelegramSupportEntry(chatId: number | string) {
  if (!BOT_TOKEN) {
    console.error('TELEGRAM_BOT_TOKEN is empty');
    return;
  }
  const url = `${TELEGRAM_API_BASE}/bot${BOT_TOKEN}/sendMessage`;
  const body = JSON.stringify({
    chat_id: chatId,
    text:
      `Служба поддержки ВИЗИУМ работает в защищённом центре поддержки на сайте.\n\n` +
      `Откройте кабинет и выберите «Поддержка». Также можно написать на ${SUPPORT_EMAIL}.`,
    reply_markup: { inline_keyboard: [[{ text: 'Открыть поддержку', url: SITE_URL }]] },
    disable_web_page_preview: true,
  });
  try {
    const res = await fetchWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    if (!res.ok) console.error(`Telegram support reply failed ${res.status}`);
  } catch (err) {
    console.error('Telegram support reply error', err instanceof Error ? err.message : 'unknown');
  }
}

Deno.serve(async (req: any) => {
  const blocked = rejectUnwantedRequest(req, MAX_WEBHOOK_JSON_BYTES);
  if (blocked) return blocked;
  const corsHeaders = corsHeadersFor(req);

  try {
    const update = await req.json();

    if (update?.type === 'SEND_NOTIFICATION') {
      if (!await authenticateSendNotification(req)) {
        return jsonResponse(corsHeaders, { error: 'unauthorized' }, 401);
      }
      const parsed = parseSendNotification(update);
      if (!parsed.ok) {
        return jsonResponse(corsHeaders, { error: parsed.error }, 400);
      }
      if (!outboundEnabled()) {
        console.log(TELEGRAM_OUTBOUND_PAUSE_LOG);
        return jsonResponse(corsHeaders, { success: true, paused: true });
      }
      try {
        await dispatchSendNotification(parsed.payload);
      } catch (notifyErr) {
        console.error('SEND_NOTIFICATION failed', notifyErr);
      }
      return jsonResponse(corsHeaders, { success: true });
    }

    const telegramSecret = req.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
    const inboundAuth = await inboundWebhookAuthorized(telegramSecret);
    if (inboundAuth !== 'ok') {
      return jsonResponse(corsHeaders, { error: 'invalid_webhook_secret' }, inboundAuth === 'unavailable' ? 503 : 401);
    }
    if (!outboundEnabled()) {
      console.log(TELEGRAM_OUTBOUND_PAUSE_LOG);
      const supportChatId = update?.message?.chat?.id;
      if (supportChatId != null) await sendTelegramSupportEntry(String(supportChatId));
      return jsonResponse(corsHeaders, { success: true, notifications_paused: true });
    }

    // =========================================================================
    // 0. CALLBACK BUTTONS
    // =========================================================================
    if (update.callback_query) {
      const { id, data, message } = update.callback_query;

      if (data === 'help_info') {
        await sendTelegramMessage(
          message.chat.id,
          `Поддержка работает в личном кабинете: <a href="${SITE_URL}">открыть ВИЗИУМ</a>.`
        );
        await answerCallback(id);
        return new Response(JSON.stringify({ success: true }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }

      await answerCallback(id);
      return new Response(JSON.stringify({ success: true }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    // =========================================================================
    // 1. INCOMING TELEGRAM MESSAGES
    // =========================================================================
    if (update.message && typeof update.message === 'object') {
      const { message } = update;
      const chatId = String(message.chat.id);
      const text = String(message.text || message.caption || '');

      const commandMatch = text.match(/^\/([a-zA-Z]+)(?:@\w+)?(?:\s+([\s\S]+))?$/);
      const command = commandMatch?.[1]?.toLowerCase() || '';
      const commandArg = (commandMatch?.[2] || '').trim();

      if (command === 'start') {
        if (commandArg) {
          const rawLinkToken = commandArg.split(/\s+/)[0];
          const { data: webUserId } = await supabase.rpc('consume_telegram_link_token', {
            p_token_hash: await sha256Hex(rawLinkToken),
          });
          if (!webUserId) {
            await sendTelegramMessage(chatId, '❌ Ошибка привязки. Проверьте ссылку из личного кабинета.');
            return new Response(JSON.stringify({ success: false }));
          }

          const { data: profile } = await supabase
            .from('profiles')
            .select('id')
            .eq('id', webUserId)
            .single();

          if (profile) {
            await supabase
              .from('profiles')
              .update({
                telegram_chat_id: null,
                telegram_username: null,
                telegram_id: null,
              })
              .eq('telegram_chat_id', chatId)
              .neq('id', webUserId);

            const patch = {
              telegram_chat_id: chatId,
              telegram_username: null,
              telegram_id: null,
            };

            const { error } = await supabase.from('profiles').update(patch).eq('id', webUserId);

            if (!error) {
              await sendTelegramMessage(
                chatId,
                `Telegram привязан к кабинету.\n\n` +
                `Сюда будут приходить обезличенные уведомления о событиях. Подробности доступны только в кабинете.`,
                undefined,
                { inline_keyboard: [[{ text: 'Открыть кабинет', url: SITE_URL }]] }
              );
              return new Response(JSON.stringify({ success: true }));
            }
          }
          await sendTelegramMessage(chatId, '❌ Ошибка привязки. Проверьте ссылку из личного кабинета.');
          return new Response(JSON.stringify({ success: false }));
        }

        await sendTelegramMessage(chatId, 'Для уведомлений нажмите <b>«Подключить Telegram»</b> в личном кабинете на сайте Пространства ВИЗИУМ.');
        return new Response(JSON.stringify({ success: true }));
      }

      if (command === 'menu') {
        const { data: profile } = await supabase.from('profiles').select('id').eq('telegram_chat_id', chatId).single();

        if (profile) {
          await sendTelegramMessage(
            chatId,
            `Уведомления ВИЗИУМ подключены. Подробности доступны только в личном кабинете.`,
            undefined,
            { inline_keyboard: [[{ text: 'Открыть кабинет', url: SITE_URL }]] }
          );
        } else {
          await sendTelegramMessage(chatId, 'Профиль ещё не привязан. Откройте настройки на сайте Пространства ВИЗИУМ и подключите Telegram.');
        }
        return new Response(JSON.stringify({ success: true }));
      }

      await sendTelegramMessage(
        chatId,
        `Telegram используется только для обезличенных уведомлений. Поддержка работает в <a href="${SITE_URL}">личном кабинете</a>.`
      );
      return new Response(JSON.stringify({ success: true }));
    }

    return jsonResponse(corsHeaders, { success: true });
  } catch (err: any) {
    console.error('Webhook Error:', err instanceof Error ? err.message : 'unknown');
    return jsonResponse(corsHeaders, { error: 'webhook_failed' }, 500);
  }
});
