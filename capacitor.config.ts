import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'ru.viziumspace.app',
  appName: 'VIZIUM',
  webDir: 'dist',
  plugins: {
    // Backend (Caddy) allows CORS only for https://vizium-space.ru, while the
    // WebView runs on https://localhost. Native HTTP avoids the CORS block.
    CapacitorHttp: {
      enabled: true
    }
  }
};

export default config;
