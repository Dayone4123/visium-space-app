import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const PRODUCTION_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://api.vizium-space.ru",
  "font-src 'self'",
  "connect-src 'self' https://api.vizium-space.ru wss://api.vizium-space.ru",
  "media-src 'self' blob: https://api.vizium-space.ru",
  "worker-src 'self' blob:",
  "frame-src 'self' blob: https://api.vizium-space.ru",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  'upgrade-insecure-requests',
].join('; ');

// frame-ancestors is enforced by the HTTP header; meta delivery is unsupported.
const PRODUCTION_META_CSP = PRODUCTION_CSP.split('; ').filter(directive => !directive.startsWith('frame-ancestors ')).join('; ');

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const supabaseUrl = env.VITE_SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = env.VITE_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error('Supabase configuration is missing');
  }

  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'prod-csp',
        transformIndexHtml(html, ctx) {
          if (ctx.server) return html;
          return html.replace(
            '<meta name="theme-color"',
            `<meta http-equiv="Content-Security-Policy" content="${PRODUCTION_META_CSP}">\n  <meta name="theme-color"`
          );
        },
      },
    ],
    build: {
      target: 'esnext',
      sourcemap: false,
    },
    optimizeDeps: {
      esbuildOptions: {
        target: 'esnext'
      }
    }
  };
});
