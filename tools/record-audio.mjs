// npm run record:audio — records the game's synthesised sounds and songs to MP3 for the Playgama build.
// Serves tools/record-audio.html on http://127.0.0.1:5178/tools/record-audio.html: open it in a browser
// and it renders everything offline, posts each WAV here, then this converts them with Windows' own MP3
// encoder (tools/wav-to-mp3.ps1) into portal/playgama/audio/ and exits.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const KBPS = 64;
const OUT = 'portal/playgama/audio';
const work = mkdtempSync(join(tmpdir(), 'scrap-audio-'));

function body(req) {
  return new Promise((resolve, reject) => {
    const parts = [];
    req.on('data', (c) => parts.push(c));
    req.on('end', () => resolve(Buffer.concat(parts)));
    req.on('error', reject);
  });
}

const recorder = {
  name: 'record-audio',
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      const url = new URL(req.url ?? '/', 'http://x');
      if (req.method !== 'POST' || !url.pathname.startsWith('/__record')) return next();
      try {
        if (url.pathname === '/__record/done') {
          const report = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'tools/wav-to-mp3.ps1', work, String(KBPS)], { encoding: 'utf8' });
          mkdirSync(OUT, { recursive: true });
          for (const f of readdirSync(work).filter((f) => f.endsWith('.mp3'))) copyFileSync(join(work, f), join(OUT, f));
          console.log(report);
          res.end(report);
          setTimeout(() => {
            rmSync(work, { recursive: true, force: true });
            void server.close().then(() => process.exit(0));
          }, 500);
          return;
        }
        const name = url.searchParams.get('name') ?? '';
        if (!/^[a-z0-9-]+\.wav$/.test(name)) throw new Error(`bad name ${name}`);
        writeFileSync(join(work, name), await body(req));
        res.end('ok');
      } catch (e) {
        res.statusCode = 500;
        res.end(String(e));
      }
    });
  },
};

const server = await createServer({
  configFile: false,
  plugins: [recorder],
  server: { host: '127.0.0.1', port: 5178, strictPort: true },
});
await server.listen();
console.log('Open http://127.0.0.1:5178/tools/record-audio.html to record.');
