import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9229;
const BASE = 'http://localhost:5175/';
const OUT = dirname(fileURLToPath(import.meta.url));

function send(ws, id, method, params = {}) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.removeEventListener('message', onMessage);
      reject(new Error(`CDP timeout: ${method}`));
    }, 20000);
    const onMessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id === id) {
        clearTimeout(timer);
        ws.removeEventListener('message', onMessage);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    };
    ws.addEventListener('message', onMessage);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function waitFor(url, tries = 50) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return res;
    } catch {}
    await delay(200);
  }
  throw new Error(`Timeout waiting for ${url}`);
}

async function evalExpr(ws, id, expression) {
  const result = await send(ws, id, 'Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  return result.result?.value;
}

async function shot(ws, id, file) {
  const { data } = await send(ws, id, 'Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: true,
    fromSurface: true,
  });
  const path = join(OUT, file);
  await writeFile(path, Buffer.from(data, 'base64'));
  console.log('wrote', path, Buffer.from(data, 'base64').length);
}

const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  '--disable-gpu',
  '--no-first-run',
  '--no-default-browser-check',
  `--user-data-dir=${process.env.TEMP}\\vizium-cdp-profile`,
  'about:blank',
], { stdio: 'ignore', windowsHide: true });

try {
  await waitFor(`http://127.0.0.1:${PORT}/json/version`);
  const pages = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  let page = pages.find((p) => p.type === 'page');
  if (!page) {
    page = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${BASE}`)).json();
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });

  await send(ws, 1, 'Page.enable');
  await send(ws, 2, 'Runtime.enable');
  await mkdir(OUT, { recursive: true });

  // Desktop
  await send(ws, 11, 'Emulation.setDeviceMetricsOverride', {
    width: 1440, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  await send(ws, 12, 'Page.navigate', { url: BASE });
  await delay(800);
  await evalExpr(ws, 13, `document.fonts.ready.then(() => true)`);
  await delay(700);
  console.log('fonts', await evalExpr(ws, 14, `JSON.stringify({
    pt: document.fonts.check('400 32px "PT Serif"'),
    dm: document.fonts.check('400 16px "DM Sans"'),
    display: getComputedStyle(document.querySelector('.type-title')).fontFamily,
    size: getComputedStyle(document.documentElement).fontSize
  })`));
  await shot(ws, 15, 'auth-1440.png');

  await evalExpr(ws, 50, `(() => {
    const el = document.querySelector('input[name="email"]');
    const d = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
    d.set.call(el, 'test.vizium@mail.ru');
    el.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('button[type="submit"]').click();
    return true;
  })()`);
  await delay(2800);
  console.log('otp', await evalExpr(ws, 51, `JSON.stringify({
    otp: document.querySelectorAll('input[inputmode="numeric"]').length,
    alert: document.querySelector('[role="alert"]')?.textContent || null,
    h2: document.querySelector('h2')?.textContent
  })`));
  await shot(ws, 52, 'auth-1440-otp.png');
  await evalExpr(ws, 53, `[...document.querySelectorAll('button')].find(b => b.textContent.includes('Изменить почту'))?.click(); true`);
  await delay(400);

  await evalExpr(ws, 16, `document.querySelector('button[aria-pressed][class*=""]')`);
  await evalExpr(ws, 17, `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Регистрация')?.click(); true`);
  await delay(400);
  await shot(ws, 18, 'auth-1440-register.png');

  await evalExpr(ws, 19, `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Дизайнер')?.click(); true`);
  await evalExpr(ws, 20, `const name = document.querySelector('input[name="name"]'); if (name) { name.focus(); name.value = 'Иван Иванов'; name.dispatchEvent(new Event('input', { bubbles: true })); } true`);
  await evalExpr(ws, 21, `const email = document.querySelector('input[name="email"]'); if (email) { email.focus(); email.value = 'ivanov@mail.ru'; email.dispatchEvent(new Event('input', { bubbles: true })); } true`);
  await evalExpr(ws, 22, `const agree = document.querySelector('#agree'); if (agree && !agree.checked) agree.click(); true`);
  await delay(300);
  await shot(ws, 23, 'auth-1440-register-filled.png');

  await evalExpr(ws, 24, `[...document.querySelectorAll('button, a')].find(b => b.textContent.includes('Как устроен сервис'))?.click(); true`);
  await delay(500);
  await shot(ws, 25, 'auth-1440-features.png');
  await evalExpr(ws, 26, `document.querySelector('[aria-label="Закрыть"]')?.click(); true`);
  await delay(300);

  // Mobile
  await send(ws, 31, 'Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 2, mobile: true,
  });
  await send(ws, 32, 'Page.navigate', { url: BASE });
  await delay(800);
  await evalExpr(ws, 33, `document.fonts.ready.then(() => true)`);
  await delay(700);
  await shot(ws, 34, 'auth-390.png');

  await evalExpr(ws, 35, `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Регистрация')?.click(); true`);
  await delay(400);
  await shot(ws, 36, 'auth-390-register.png');

  await evalExpr(ws, 37, `[...document.querySelectorAll('button')].find(b => b.textContent.includes('О сервисе'))?.click(); true`);
  await delay(500);
  await shot(ws, 38, 'auth-390-features.png');

  // OTP UI via forcing the 6 inputs into DOM is hard; simulate by clicking login get-code only if we stay on client.
  await evalExpr(ws, 39, `document.querySelector('[aria-label="Закрыть"]')?.click(); true`);
  await evalExpr(ws, 40, `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Вход')?.click(); true`);

  await send(ws, 70, 'Emulation.setDeviceMetricsOverride', {
    width: 1440, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  await send(ws, 71, 'Page.navigate', { url: BASE + '#/privacy' });
  await delay(1200);
  await shot(ws, 72, 'privacy-1440.png');
  await send(ws, 73, 'Page.navigate', { url: BASE + '#/terms' });
  await delay(1200);
  await shot(ws, 74, 'terms-1440.png');

  ws.close();
} finally {
  chrome.kill();
}
