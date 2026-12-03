import { defineConfig, type Plugin } from 'vitest/config';

/** Each portal's SDK script, added to <head> only for that portal's build (`--mode crazygames` / `--mode poki`). */
const PORTAL_SDK: Readonly<Record<string, string>> = {
  crazygames: 'https://sdk.crazygames.com/crazygames-sdk-v3.js',
  poki: 'https://game-cdn.poki.com/scripts/v2/poki-sdk.js',
};

function portalSdk(mode: string): Plugin {
  return {
    name: 'portal-sdk',
    transformIndexHtml() {
      const src = PORTAL_SDK[mode];
      if (!src) return;
      return [{ tag: 'script', attrs: { src }, injectTo: 'head-prepend' }];
    },
  };
}

export default defineConfig(({ mode }) => ({
  // Portals require relative paths.
  base: './',
  plugins: [portalSdk(mode)],
  server: { port: 5173, strictPort: true },
  build: {
    target: 'es2022',
    outDir: PORTAL_SDK[mode] ? `dist-${mode}` : 'dist',
    chunkSizeWarningLimit: 2000,
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
}));
