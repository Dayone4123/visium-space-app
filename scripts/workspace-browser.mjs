// Run from the repository root after a build, with Playwright and its Chromium
// installed in a disposable test environment. No backend, credentials or live network.
import { chromium, webkit } from 'playwright';

import * as esbuild from 'esbuild';
import { readFileSync, readdirSync } from 'node:fs';

export async function testApp(source, tests, width = 390, browserName = 'chromium') {
  const bundle = await esbuild.build({
    stdin: { contents: source, resolveDir: process.cwd(), loader: 'tsx' },
    write: false,
    bundle: true,
    jsx: 'automatic',
    format: 'iife',
    // CSS is supplied by the actual Vite build below, including component CSS.
    loader: { '.css': 'empty', '.ttf': 'dataurl', '.mjs': 'js', '.woff2': 'dataurl' },
    define: {
      'import.meta.env':
        '{"VITE_SUPABASE_URL":"https://demo.invalid","VITE_SUPABASE_ANON_KEY":"offline-test","DEV":false}',
      'process.env.NODE_ENV': '"production"',
    },
    plugins: [
      {
        name: 'mock-url',
        setup(build) {
          build.onResolve({ filter: /\?url$/ }, () => ({
            path: 'test',
            namespace: 'test',
          }));
          build.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
            contents: 'export default "about:blank";',
          }));
        },
      },
    ],
  });
  const browserType = browserName === 'webkit' ? webkit : chromium;
  const b = await browserType.launch({
    ...(browserName === 'chromium' ? { executablePath: process.env.CHROMIUM_PATH || undefined } : {}),
    headless: true,
  });
  let p = await b.newPage({ viewport: { width, height: 844 } });
  p.setDefaultTimeout(3000);
  let errors = [];
  p.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.message.slice(0, 200));
  });
  await p.route('**/*', (r) =>
    r.request().url() === 'https://demo.invalid/'
      ? r.fulfill({
          contentType: 'text/html',
          body: '<html lang="ru"><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="root"></div></body></html>',
        })
      : r.abort(),
  );
  await p.routeWebSocket('**/*', (w) => {});
  await p.goto('https://demo.invalid/');
  await p.addStyleTag({
    content: readdirSync('dist/assets').filter(f => f.endsWith('.css'))
      .map(f => readFileSync('dist/assets/' + f, 'utf8')).join('\n'),
  });
  await p.evaluate(() => {
    window.fetch = (...args) => window._fetch(...args);
  });
  try {
    await p.addScriptTag({ content: bundle.outputFiles[0].text });
    await tests(p);
    if (errors.length) throw Error(errors.join(','));
  } catch (e) {
    console.error((await p.locator('body').innerText()).slice(0, 450));
    throw e;
  } finally {
    await b.close();
  }
}
