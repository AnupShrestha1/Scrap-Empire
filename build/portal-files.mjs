// Build step for vite.config.ts, in plain JavaScript so the type check needs no Node type definitions.
import { readFileSync, readdirSync } from 'node:fs';

const TYPES = { json: 'application/json', js: 'text/javascript', mp3: 'audio/mpeg' };

/** Every file in `dir`, under its own name: for portalFiles. */
export function folderFiles(dir) {
  return Object.fromEntries(readdirSync(dir).map((name) => [name, `${dir}/${name}`]));
}

/**
 * A Vite plugin. Ships `files` (name in the build → source path) beside index.html, and serves them from
 * the dev server too. Playgama's Bridge SDK and its config must be inside the zip, next to index.html.
 */
export function portalFiles(files) {
  return {
    name: 'portal-files',
    generateBundle() {
      for (const [fileName, from] of Object.entries(files)) {
        this.emitFile({ type: 'asset', fileName, source: readFileSync(from) });
      }
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = (req.url ?? '').split('?')[0].replace(/^\//, '');
        const from = files[name];
        if (!from) return next();
        res.setHeader('Content-Type', TYPES[name.split('.').pop()] ?? 'application/octet-stream');
        res.end(readFileSync(from));
      });
    },
  };
}
