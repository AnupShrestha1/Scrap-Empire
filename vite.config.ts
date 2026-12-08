import { defineConfig, type Plugin } from 'vitest/config';

/** The portal's SDK script, added to <head> only for its build (`--mode crazygames`). */
const PORTAL_SDK: Readonly<Record<string, string>> = {
  crazygames: 'https://sdk.crazygames.com/crazygames-sdk-v3.js',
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
