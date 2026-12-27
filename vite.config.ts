import { defineConfig, type Plugin } from 'vitest/config';
import { flatModels } from './build/flat-models.mjs';
import { folderFiles, portalFiles } from './build/portal-files.mjs';

/**
 * The portal's SDK script, added first in <head> only for its build (`--mode crazygames`, `--mode playgama`,
 * `--mode y8`).
 * CrazyGames and Y8 serve their own; Playgama's Bridge ships inside the zip (everything must, by its rules), copied
 * from the npm package next to index.html with its config file.
 */
const PORTAL_SDK: Readonly<Record<string, string>> = {
  crazygames: 'https://sdk.crazygames.com/crazygames-sdk-v3.js',
  playgama: 'playgama-bridge.js',
  y8: 'https://cdn.y8.com/minimal-sdk/2-0/y8.min.js',
};
/**
 * Files a portal build ships beside index.html: name in the build → source path. Playgama's also has the
 * recorded sounds and songs (its rules want audio files; `npm run record:audio` makes them).
 */
const PORTAL_FILES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  playgama: {
    'playgama-bridge.js': 'node_modules/@playgama/bridge/dist/playgama-bridge.js',
    'playgama-bridge-config.json': 'portal/playgama/playgama-bridge-config.json',
    ...folderFiles('portal/playgama/audio'),
  },
};

function portalSdk(mode: string): Plugin {
  return {
    name: 'portal-sdk',
    transformIndexHtml() {
      const src = PORTAL_SDK[mode];
      if (!src) return;
      return [{ tag: 'script', attrs: { src, defer: mode === 'y8' }, injectTo: 'head-prepend' }];
    },
  };
}

/**
 * Ships the game as one plain deferred script instead of an ES module. Browsers fetch module scripts under
 * strict rules (a JavaScript MIME type, CORS headers, no sandboxed "null" origin) and drop them silently
 * when a host breaks one, which left the game stuck on its loading screen in the CrazyGames preview. A
 * plain script runs the same code without those rules; so does a stylesheet without `crossorigin`.
 */
function classicScript(): Plugin {
  return {
    name: 'classic-script',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (html) =>
        html
          .replace(/<script type="module" crossorigin src=/g, '<script defer src=')
          .replace(/<link rel="stylesheet" crossorigin href=/g, '<link rel="stylesheet" href='),
    },
  };
}

export default defineConfig(({ mode }) => ({
  // Portals require relative paths.
  base: './',
  plugins: [portalSdk(mode), portalFiles(PORTAL_FILES[mode] ?? {}), classicScript(), flatModels()],
  server: { port: 5173, strictPort: true },
  build: {
    target: 'es2022',
    outDir: PORTAL_SDK[mode] ? `dist-${mode}` : 'dist',
    chunkSizeWarningLimit: 2000,
    // Script, stylesheet and fonts sit next to index.html: the CrazyGames preview served index.html but
    // not files from an assets/ folder ("could not load index-….js"), whatever the zip tool.
    assetsDir: '',
    // One self-contained file (see classicScript): no module preloads, no chunks.
    modulePreload: false,
    cssCodeSplit: false,
    rollupOptions: { output: { format: 'iife', inlineDynamicImports: true } },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
}));
