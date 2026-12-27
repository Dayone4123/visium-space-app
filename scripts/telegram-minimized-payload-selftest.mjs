import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(join(root, 'supabase/functions/telegram-webhook/index.ts'), 'utf8');
let failed = 0;
const fail = (message) => {
  failed += 1;
  console.error(`FAIL ${message}`);
};
const section = (start, end) => {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  if (from < 0 || to < 0) {
    fail(`missing section ${start}`);
    return '';
  }
  return source.slice(from, to);
};

const formatter = section('const formatAppNotification', 'const FETCH_MS');
for (const forbidden of ['opts.message', 'opts.projectId', 'projectCabinetUrl']) {
  if (formatter.includes(forbidden)) fail(`notification formatter uses ${forbidden}`);
}
for (const category of ['FILE', 'COMMENT', 'CHAT', 'SUPPORT', 'DELETION', 'CONTACT', 'PROJECT']) {
  if (!formatter.includes(`${category}:`)) fail(`notification formatter has no default ${category} title`);
}
if (!formatter.includes('${SITE_URL}')) fail('notification formatter has no generic cabinet link');
if (!formatter.includes('safeMetadataLabel(opts.title') || !formatter.includes('safeMetadataLabel(projectName)')) {
  fail('event and project labels do not pass through the metadata sanitizer');
}
if (!formatter.includes("safeMetadataLabel(name)")) fail('file names do not pass through the metadata sanitizer');

const sanitizer = section('const safeMetadataLabel', 'const TAB_LABELS');
for (const marker of ['[контакт скрыт]', 't\\.me', '@[A-Za-z0-9_]']) {
  if (!sanitizer.includes(marker)) fail(`metadata sanitizer lacks ${marker}`);
}

const callbacks = section('if (update.callback_query)', '// 1. INCOMING TELEGRAM MESSAGES');
if (callbacks.includes("startsWith('reply:')") || callbacks.includes('targetChatId')) {
  fail('callback handler still exposes Telegram reply routing');
}

const binding = section("if (command === 'start')", "if (command === 'menu')");
for (const forbidden of ['message.from', "select('email, role, name')", 'patch.name', 'Новая привязка Telegram']) {
  if (binding.includes(forbidden)) fail(`binding still collects or broadcasts ${forbidden}`);
}
if (!binding.includes('telegram_username: null') || !binding.includes('telegram_id: null')) {
  fail('binding does not clear optional Telegram identity fields');
}

const menu = section("if (command === 'menu')", 'Telegram используется только для обезличенных уведомлений');
for (const forbidden of ["from('projects')", "select('id, name')", 'projectCabinetUrl', 'callback_data']) {
  if (menu.includes(forbidden)) fail(`menu still exposes ${forbidden}`);
}

const inboundTail = source.slice(source.indexOf("if (command === 'menu')"));
for (const forbidden of ['copyTelegramMessage', 'ID:[', 'reply:${chatId}', 'bodyLines.join']) {
  if (inboundTail.includes(forbidden)) fail(`incoming Telegram content can still be forwarded via ${forbidden}`);
}
if (!inboundTail.includes('Поддержка работает в <a href="${SITE_URL}">личном кабинете</a>')) {
  fail('incoming Telegram messages are not redirected to the cabinet');
}

if (failed) process.exit(1);
console.log('telegram-minimized-payload-selftest OK');
