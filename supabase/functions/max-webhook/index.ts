import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import { MAX_WEBHOOK_JSON_BYTES, rejectUnwantedRequest } from "../_shared/cors.ts";
import { fetchMaxApi } from "../_shared/maxHttpClient.ts";
import { ADMIN_FANOUT_RECIPIENT, createInAppNotification } from "../_shared/notifyCommon.ts";
import {
  filtersForRole,
  normalizeDisabledMaxFilters,
  type MaxNotificationFilterKey,
} from "../_shared/maxNotificationFilters.ts";

declare const Deno: any;

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const BOT_TOKEN = String(Deno.env.get("MAX_BOT_TOKEN") || "").trim();
const WEBHOOK_SECRET = String(Deno.env.get("MAX_WEBHOOK_SECRET") || "").trim();
const SITE_URL = (Deno.env.get("MAX_SITE_URL") || "https://vizium-space.ru").replace(/\/+$/, "");
const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const sha256Bytes = async (value: string) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));

const sha256Hex = async (value: string) =>
  Array.from(await sha256Bytes(value), (byte) => byte.toString(16).padStart(2, "0")).join("");

const secretsEqual = async (incoming: string, expected: string) => {
  if (!incoming || !expected) return false;
  const [left, right] = await Promise.all([sha256Bytes(incoming), sha256Bytes(expected)]);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left[i] ^ right[i];
  return diff === 0;
};

const numericId = (value: unknown) => {
  const result = String(value ?? "").trim();
  return /^\d{1,20}$/.test(result) ? result : "";
};

type MaxAttachment = Record<string, unknown>;

const spaceButton = (): MaxAttachment => ({
  type: "inline_keyboard",
  payload: { buttons: [[{ type: "link", text: "Открыть пространство", url: SITE_URL }]] },
});

const botNavigation = (role?: unknown): MaxAttachment[] => {
  const normalizedRole = String(role || "").toUpperCase();
  const buttons: Record<string, unknown>[][] = [
    [{ type: "callback", text: "📖 Инструкция", payload: "help:open" }],
    [{ type: "callback", text: "⚙️ Настроить уведомления", payload: "help:settings" }],
  ];
  if (normalizedRole === "ADMIN") {
    buttons.push([{ type: "callback", text: "📊 Статистика сайта", payload: "stats:open" }]);
  }
  buttons.push([{ type: "link", text: "Открыть пространство", url: SITE_URL }]);
  return [{ type: "inline_keyboard", payload: { buttons } }];
};

const sendMessage = async (chatId: string, text: string, attachments: MaxAttachment[] = [spaceButton()]) => {
  if (!BOT_TOKEN || !chatId) return;
  try {
    const response = await fetchMaxApi(
      `https://platform-api2.max.ru/messages?chat_id=${encodeURIComponent(chatId)}&disable_link_preview=true`,
      {
        method: "POST",
        headers: { Authorization: BOT_TOKEN, "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          attachments,
        }),
      },
    );
    if (!response.ok) console.error(`MAX acknowledgement failed ${response.status}`);
  } catch {
    console.error("MAX acknowledgement network error");
  }
};

const loadDisabledFilters = async (userId: string) => {
  const { data, error } = await db.from("max_notification_preferences")
    .select("disabled_categories")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return normalizeDisabledMaxFilters(data?.disabled_categories);
};

const moscowDay = (date: Date) => new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Moscow",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(date);

const daysAgo = (days: number) => moscowDay(new Date(Date.now() - days * 86_400_000));
const moscowStartIso = (day: string) => new Date(`${day}T00:00:00+03:00`).toISOString();
const formatCount = (value: number) => new Intl.NumberFormat("ru-RU").format(value);

const loadPublicSiteStats = async () => {
  const today = daysAgo(0);
  const sevenStart = daysAgo(6);
  const thirtyStart = daysAgo(29);
  const dailyResult = await db.from("public_site_daily_stats")
    .select("visit_date, landing_views, start_clicks")
    .order("visit_date", { ascending: true });
  if (dailyResult.error) throw dailyResult.error;

  const rows = (dailyResult.data || []) as Array<{ visit_date: string; landing_views: number | string; start_clicks: number | string }>;
  const collectionStart = rows[0]?.visit_date || today;
  const [todayRegistrations, sevenRegistrations, thirtyRegistrations, totalRegistrations, collectionRegistrations] = await Promise.all([
    db.from("profiles").select("id", { count: "exact", head: true }).gte("created_at", moscowStartIso(today)),
    db.from("profiles").select("id", { count: "exact", head: true }).gte("created_at", moscowStartIso(sevenStart)),
    db.from("profiles").select("id", { count: "exact", head: true }).gte("created_at", moscowStartIso(thirtyStart)),
    db.from("profiles").select("id", { count: "exact", head: true }),
    db.from("profiles").select("id", { count: "exact", head: true }).gte("created_at", moscowStartIso(collectionStart)),
  ]);
  for (const result of [todayRegistrations, sevenRegistrations, thirtyRegistrations, totalRegistrations, collectionRegistrations]) {
    if (result.error) throw result.error;
  }

  const sum = (from: string, key: "landing_views" | "start_clicks") => rows
    .filter((row) => row.visit_date >= from)
    .reduce((total, row) => total + Number(row[key] || 0), 0);
  const total = (key: "landing_views" | "start_clicks") => rows
    .reduce((value, row) => value + Number(row[key] || 0), 0);
  const todayRow = rows.find((row) => row.visit_date === today);
  const allViews = total("landing_views");
  const conversion = allViews > 0
    ? Math.min(100, Math.round(((collectionRegistrations.count || 0) / allViews) * 100))
    : 0;

  return [
    "Статистика сайта ВИЗИУМ",
    "",
    "Открытия стартовой страницы:",
    `Сегодня — ${formatCount(Number(todayRow?.landing_views || 0))}`,
    `За 7 дней — ${formatCount(sum(sevenStart, "landing_views"))}`,
    `За 30 дней — ${formatCount(sum(thirtyStart, "landing_views"))}`,
    `Всего — ${formatCount(allViews)}`,
    "",
    "Нажатия «Начать работу»:",
    `Сегодня — ${formatCount(Number(todayRow?.start_clicks || 0))}`,
    `За 7 дней — ${formatCount(sum(sevenStart, "start_clicks"))}`,
    `За 30 дней — ${formatCount(sum(thirtyStart, "start_clicks"))}`,
    "",
    "Регистрации:",
    `Сегодня — ${formatCount(todayRegistrations.count || 0)}`,
    `За 7 дней — ${formatCount(sevenRegistrations.count || 0)}`,
    `За 30 дней — ${formatCount(thirtyRegistrations.count || 0)}`,
    `Всего — ${formatCount(totalRegistrations.count || 0)}`,
    "",
    `Ориентировочная конверсия за период сбора — ${conversion}%`,
    `Сбор агрегатов начат: ${collectionStart}`,
    "",
    "Открытия не являются уникальными посетителями: повторная загрузка страницы и автоматический трафик могут увеличить показатель. Идентификаторы посетителей не сохраняются.",
  ].join("\n");
};

const statsKeyboard = (): MaxAttachment[] => [{
  type: "inline_keyboard",
  payload: { buttons: [
    [{ type: "callback", text: "🔄 Обновить статистику", payload: "stats:open" }],
    [{ type: "link", text: "Открыть пространство", url: SITE_URL }],
  ] },
}];

const notificationMenu = (role: unknown, disabledValue: unknown) => {
  const disabled = new Set(normalizeDisabledMaxFilters(disabledValue));
  const filters = filtersForRole(role);
  const lines = [
    "Настройка уведомлений MAX",
    "",
    "Нажмите категорию, чтобы включить или отключить новые уведомления. Уведомления в кабинете сохраняются полностью.",
    "",
    ...filters.map(({ key, label }) => `${disabled.has(key) ? "🔕" : "✅"} ${label}`),
  ];
  const buttons: Record<string, unknown>[][] = filters.map(({ key, label }) => [{
    type: "callback",
    text: `${disabled.has(key) ? "🔕" : "✅"} ${label}`,
    payload: `nf:set:${key}:${disabled.has(key) ? "1" : "0"}`,
  }]);
  buttons.push([
    { type: "callback", text: "✅ Включить все", payload: "nf:all:1" },
    { type: "callback", text: "🔕 Отключить все", payload: "nf:all:0" },
  ]);
  buttons.push([{ type: "callback", text: "📖 Как работает бот", payload: "help:open" }]);
  buttons.push([{ type: "link", text: "Открыть пространство", url: SITE_URL }]);
  return {
    text: lines.join("\n"),
    attachments: [{ type: "inline_keyboard", payload: { buttons } }],
  };
};

const instructionForRole = (role: unknown) => {
  const normalizedRole = String(role || "CLIENT").toUpperCase();
  const common = [
    "",
    "Как пользоваться ботом:",
    "1. Кнопка «Открыть пространство» ведёт в кабинет ВИЗИУМ, где доступны все подробности события.",
    "2. В разделе «Настроить уведомления» можно отключить ненужные категории. Настройка влияет только на новые сообщения MAX — уведомления в кабинете сохраняются.",
    "3. Чтобы написать в поддержку, отправьте боту обычное текстовое сообщение. Ответ придёт сюда и появится в центре поддержки кабинета.",
    "4. Вернуть все сообщения можно кнопкой «Включить все» в настройках уведомлений.",
  ];

  if (normalizedRole === "DESIGNER") {
    return [
      "Инструкция для дизайнера",
      "",
      "Бот сообщает о новых файлах и анкетах, комментариях клиента, утверждениях и запросах правок, сообщениях проектного чата, этапах проекта, регистрации привязанного клиента, событиях студии и заявках на удаление.",
      ...common,
    ].join("\n");
  }
  if (normalizedRole === "ADMIN") {
    return [
      "Инструкция для администратора",
      "",
      "Бот сообщает об обращениях в поддержку, новых регистрациях, заявках на удаление, событиях безопасности, студий и проектов. Кнопка «Статистика сайта» и команда /stats показывают агрегированные открытия стартовой страницы, нажатия «Начать работу» и регистрации. Обращения поддержки содержат данные, необходимые для ответа пользователю.",
      ...common,
    ].join("\n");
  }
  return [
    "Инструкция для клиента",
    "",
    "Бот сообщает о новых материалах от дизайнера, комментариях, решениях по файлам, сообщениях проектного чата, анкете и изменениях этапов проекта.",
    ...common,
  ].join("\n");
};

const instructionKeyboard = (role?: unknown): MaxAttachment[] => {
  const normalizedRole = String(role || "").toUpperCase();
  const buttons: Record<string, unknown>[][] = [
    [{ type: "callback", text: "⚙️ Настроить уведомления", payload: "help:settings" }],
  ];
  if (normalizedRole === "ADMIN") {
    buttons.push([{ type: "callback", text: "📊 Статистика сайта", payload: "stats:open" }]);
  }
  buttons.push([{ type: "link", text: "Открыть пространство", url: SITE_URL }]);
  return [{ type: "inline_keyboard", payload: { buttons } }];
};

const saveDisabledFilters = async (userId: string, disabled: MaxNotificationFilterKey[]) => {
  const { error } = await db.from("max_notification_preferences").upsert({
    user_id: userId,
    disabled_categories: disabled,
    updated_at: new Date().toISOString(),
  }, { onConflict: "user_id" });
  if (error) throw error;
};

const answerCallback = async (callbackId: string, text: string, attachments: MaxAttachment[]) => {
  const response = await fetchMaxApi(
    `https://platform-api2.max.ru/answers?callback_id=${encodeURIComponent(callbackId)}`,
    {
      method: "POST",
      headers: { Authorization: BOT_TOKEN, "Content-Type": "application/json" },
      body: JSON.stringify({ message: { text, attachments } }),
    },
  );
  if (!response.ok) throw new Error(`MAX callback answer failed ${response.status}`);
};

Deno.serve(async (req: Request) => {
  const blocked = rejectUnwantedRequest(req, MAX_WEBHOOK_JSON_BYTES);
  if (blocked) return blocked;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

  if (!WEBHOOK_SECRET) return json({ error: "webhook_unconfigured" }, 503);
  const incoming = String(req.headers.get("X-Max-Bot-Api-Secret") || "");
  if (!await secretsEqual(incoming, WEBHOOK_SECRET)) return json({ error: "unauthorized" }, 401);

  try {
    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).length > MAX_WEBHOOK_JSON_BYTES) {
      return json({ error: "payload_too_large" }, 413);
    }
    const update = JSON.parse(rawBody);
    const type = String(update?.update_type || "");
    const chatId = numericId(update?.chat_id);
    const maxUserId = numericId(update?.user?.user_id);

    if (type === "message_callback") {
      const callbackId = String(update?.callback?.callback_id || "").trim().slice(0, 240);
      const callbackPayload = String(update?.callback?.payload || "").trim();
      const senderId = numericId(update?.callback?.user?.user_id);
      if (!callbackId || !senderId || !/^(?:nf:|help:|stats:)/.test(callbackPayload)) return json({ ok: true });

      const { data: profile, error: profileError } = await db.from("profiles")
        .select("id, role")
        .eq("max_user_id", senderId)
        .maybeSingle();
      if (profileError) throw profileError;
      if (!profile) {
        await answerCallback(callbackId, "Сначала подключите MAX в профиле пространства ВИЗИУМ.", [spaceButton()]);
        return json({ ok: true });
      }

      if (callbackPayload === "stats:open") {
        if (String(profile.role || "").toUpperCase() !== "ADMIN") {
          await answerCallback(callbackId, "Статистика сайта доступна только администратору ВИЗИУМ.", [spaceButton()]);
          return json({ ok: true });
        }
        await answerCallback(callbackId, await loadPublicSiteStats(), statsKeyboard());
        return json({ ok: true });
      }

      if (callbackPayload === "help:open") {
        await answerCallback(callbackId, instructionForRole(profile.role), instructionKeyboard(profile.role));
        return json({ ok: true });
      }
      if (callbackPayload === "help:settings") {
        const menu = notificationMenu(profile.role, await loadDisabledFilters(profile.id));
        await answerCallback(callbackId, menu.text, menu.attachments);
        return json({ ok: true });
      }

      const visibleFilters = filtersForRole(profile.role);
      const visibleKeys = new Set(visibleFilters.map(({ key }) => key));
      const disabled = new Set(await loadDisabledFilters(profile.id));
      const setMatch = /^nf:set:([a-z]+):([01])$/.exec(callbackPayload);
      const allMatch = /^nf:all:([01])$/.exec(callbackPayload);
      if (setMatch && visibleKeys.has(setMatch[1] as MaxNotificationFilterKey)) {
        const key = setMatch[1] as MaxNotificationFilterKey;
        if (setMatch[2] === "1") disabled.delete(key);
        else disabled.add(key);
      } else if (allMatch) {
        for (const { key } of visibleFilters) {
          if (allMatch[1] === "1") disabled.delete(key);
          else disabled.add(key);
        }
      } else {
        return json({ ok: true });
      }

      await saveDisabledFilters(profile.id, [...disabled]);
      const menu = notificationMenu(profile.role, [...disabled]);
      await answerCallback(callbackId, menu.text, menu.attachments);
      return json({ ok: true });
    }

    if (type === "bot_started") {
      const rawToken = typeof update?.payload === "string" ? update.payload.trim() : "";
      if (!chatId || !maxUserId || !rawToken || rawToken.length > 128) {
        if (chatId) await sendMessage(chatId, "Подключите MAX из раздела «Профиль» в пространстве ВИЗИУМ.");
        return json({ ok: true });
      }

      const tokenHash = await sha256Hex(rawToken);
      const { data: userId, error: consumeError } = await db.rpc("consume_max_link_token", {
        p_token_hash: tokenHash,
      });
      if (consumeError) throw consumeError;

      if (!userId) {
        const { data: usedToken } = await db.from("max_link_tokens")
          .select("user_id, used_at, expires_at")
          .eq("token_hash", tokenHash)
          .maybeSingle();
        if (usedToken?.used_at) {
          const { data: linked } = await db.from("profiles")
            .select("id")
            .eq("id", usedToken.user_id)
            .eq("max_user_id", maxUserId)
            .eq("max_chat_id", chatId)
            .maybeSingle();
          if (linked) return json({ ok: true, duplicate: true });
        }
        await sendMessage(chatId, "Ссылка подключения устарела. Создайте новую в разделе «Профиль» пространства ВИЗИУМ.");
        return json({ ok: true });
      }

      await db.from("profiles").update({
        max_user_id: null, max_chat_id: null, max_linked_at: null,
      }).eq("max_user_id", maxUserId).neq("id", userId);
      const { data: linkedProfile, error: updateError } = await db.from("profiles").update({
        max_user_id: maxUserId,
        max_chat_id: chatId,
        max_linked_at: new Date().toISOString(),
      }).eq("id", userId).select("role").maybeSingle();
      if (updateError) throw updateError;

      await sendMessage(chatId, "MAX подключён к пространству ВИЗИУМ. Сюда будут приходить уведомления о проектах. Откройте инструкцию, чтобы посмотреть возможности бота. Любое обычное сообщение боту будет передано в поддержку.", botNavigation(linkedProfile?.role));
      return json({ ok: true });
    }

    if (type === "message_created") {
      const message = update?.message;
      const senderId = numericId(message?.sender?.user_id);
      const eventChatId = numericId(message?.recipient?.chat_id) || chatId;
      const messageId = String(message?.body?.mid || "").trim().slice(0, 240);
      const body = String(message?.body?.text || "").replace(/\r\n?/g, "\n").trim().slice(0, 4000);

      if (message?.sender?.is_bot || !senderId) return json({ ok: true });

      const { data: profile, error: profileError } = await db.from("profiles")
        .select("id, name, email, phone, role, max_chat_id")
        .eq("max_user_id", senderId)
        .maybeSingle();
      if (profileError) throw profileError;
      const replyChatId = numericId(profile?.max_chat_id) || eventChatId;
      if (!replyChatId) return json({ ok: true });
      if (/^\/(?:stats|stat|analytics)(?:\s|$)/i.test(body)) {
        if (!profile || String(profile.role || "").toUpperCase() !== "ADMIN") {
          await sendMessage(replyChatId, "Статистика сайта доступна только администратору ВИЗИУМ.");
          return json({ ok: true });
        }
        await sendMessage(replyChatId, await loadPublicSiteStats(), statsKeyboard());
        return json({ ok: true });
      }
      if (/^\/(?:notifications|notify|filters)(?:\s|$)/i.test(body)) {
        if (!profile) {
          await sendMessage(replyChatId, "Сначала подключите MAX в разделе «Профиль» пространства ВИЗИУМ.");
          return json({ ok: true });
        }
        const menu = notificationMenu(profile.role, await loadDisabledFilters(profile.id));
        await sendMessage(replyChatId, menu.text, menu.attachments);
        return json({ ok: true });
      }
      if (/^\/(?:instruction|instructions|guide)(?:\s|$)/i.test(body)) {
        if (!profile) {
          await sendMessage(replyChatId, "Сначала подключите MAX в разделе «Профиль» пространства ВИЗИУМ.");
          return json({ ok: true });
        }
        await sendMessage(replyChatId, instructionForRole(profile.role), instructionKeyboard(profile.role));
        return json({ ok: true });
      }
      if (/^\/(?:start|help|support)(?:\s|$)/i.test(body)) {
        await sendMessage(replyChatId, "Выберите инструкцию, статистику или настройку уведомлений. Чтобы обратиться в поддержку, отправьте боту обычное текстовое сообщение.", botNavigation(profile?.role));
        return json({ ok: true });
      }
      if (!body) {
        await sendMessage(replyChatId, "Сейчас поддержка принимает через MAX текстовые сообщения. Напишите вопрос текстом.");
        return json({ ok: true });
      }

      if (!profile) {
        await sendMessage(replyChatId, "Сначала подключите MAX в разделе «Профиль» пространства ВИЗИУМ, затем отправьте вопрос ещё раз.");
        return json({ ok: true });
      }

      const eventId = messageId || `${senderId}:${String(message?.timestamp || update?.timestamp || "")}:${await sha256Hex(body)}`;
      const { error: claimError } = await db.from("max_inbound_support_events").insert({ message_id: eventId, user_id: profile.id });
      if (claimError?.code === "23505") return json({ ok: true, duplicate: true });
      if (claimError) throw claimError;

      try {
        const { data: supportMessage, error: insertError } = await db.from("support_messages").insert({
          user_id: profile.id,
          guest_id: null,
          payload: body,
          attachment_url: null,
          sender_type: "user",
        }).select("id").single();
        if (insertError) throw insertError;
        await db.from("max_inbound_support_events").update({ support_message_id: supportMessage.id }).eq("message_id", eventId);

        const contactInfo = [profile.email && `Email: ${profile.email}`, profile.phone && `Телефон: ${profile.phone}`, `MAX ID: ${senderId}`]
          .filter(Boolean).join("; ");
        await createInAppNotification(db as any, "MAX_SUPPORT_MESSAGE", `max:${eventId}`, ADMIN_FANOUT_RECIPIENT, {
          category: "SUPPORT",
          title: "Новое обращение из MAX",
          message: "Пользователь написал в поддержку через MAX.",
          actorName: profile.name || "Пользователь",
          actorRole: profile.role || "CLIENT",
          supportBody: body,
          contactInfo,
        });
        await sendMessage(replyChatId, "Сообщение передано в поддержку пространства ВИЗИУМ. Ответ появится здесь и в центре поддержки кабинета.");
      } catch (error) {
        await db.from("max_inbound_support_events").delete().eq("message_id", eventId);
        throw error;
      }
      return json({ ok: true });
    }

    if (type === "bot_stopped" && maxUserId) {
      const { error } = await db.from("profiles").update({
        max_user_id: null, max_chat_id: null, max_linked_at: null,
      }).eq("max_user_id", maxUserId);
      if (error) throw error;
    }
    return json({ ok: true });
  } catch (error) {
    console.error("max-webhook failed", error instanceof Error ? error.message : "unknown");
    return json({ error: "webhook_failed" }, 500);
  }
});
