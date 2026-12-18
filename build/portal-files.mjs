// Build step for vite.config.ts, in plain JavaScript so the type check needs no Node type definitions.
import { readFileSync } from 'node:fs';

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
        res.setHeader('Content-Type', name.endsWith('.json') ? 'application/json' : 'text/javascript');
        res.end(readFileSync(from));
      });
    },
  };
}
