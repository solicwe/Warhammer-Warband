/// <reference types="vitest/config" />
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// a fingerprint of the rules data: the page asks for ./data/…?v=<it>, so a browser never keeps last version's files
function dataVersion() {
  const h = crypto.createHash('sha1');
  const dir = path.resolve(__dirname, 'public/data');
  const walk = (d: string) => {
    for (const f of fs.readdirSync(d).sort()) {
      const p = path.join(d, f);
      if (fs.statSync(p).isDirectory()) walk(p); else if (f.endsWith('.json')) h.update(fs.readFileSync(p));
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return h.digest('hex').slice(0, 10);
}

// Content Security Policy of the built site: our own files, the GitHub API (photo publishing) and the count of people online.
// Build only: the dev server's hot reload injects inline scripts. An absolute VITE_IMAGE_BASE host is allowed too.
function csp(): string {
  const imageHost = /^https?:\/\//.test(process.env.VITE_IMAGE_BASE ?? '') ? new URL(process.env.VITE_IMAGE_BASE!).origin : '';
  return [
    "default-src 'self'",
    "script-src 'self'",
    // the bot thinks in a Web Worker built inline (a blob: URL); without this the browser silently refuses it and every
    // bot step falls back to the screen's own thread
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${imageHost}`.trim(),
    "media-src 'self' blob:", // the music stored on the device (src/ui/sound/player.ts)
    // api.github.com: the owner's "Publish photos to the site" (src/ui/portraits.ts) calls it with the owner's own token; without it the browser blocks the request ("Failed to fetch")
    // the Supabase address: "12 online" on the home page (src/ui/online.ts)
    `connect-src 'self' data: blob: https://api.github.com https://tthxzblsfxzdnfzpcurv.supabase.co ${imageHost}`.trim(),
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

// Offline: writes dist/sw.js (src/serviceWorker.js with the list of files to store on install; src/main.tsx registers it): the built
// page, scripts and sounds, the rules data (with the ?v= the page asks for), the icons, terrain and faction emblems. And
// dist/offline.json, the pictures of every unit (10 MB) and the music (7 MB) with a fingerprint each: src/ui/offline.ts stores those after it.
function offline() {
  return {
    name: 'offline',
    apply: 'build' as const,
    generateBundle(_: unknown, bundle: Record<string, unknown>) {
      const pub = path.resolve(__dirname, 'public');
      const files = (d: string): string[] => fs.readdirSync(path.join(pub, d)).flatMap((f) => {
        const rel = d ? `${d}/${f}` : f;
        return fs.statSync(path.join(pub, rel)).isDirectory() ? files(rel) : [rel];
      });
      const print = (...parts: (string | Buffer)[]) => parts.reduce((h, p) => h.update(p), crypto.createHash('sha1')).digest('hex').slice(0, 10);
      const at = (f: string) => fs.readFileSync(path.join(pub, f));
      const v = dataVersion(), pictures = files('images/units'), emblem = (f: string) => /\/emblem[^/]*$/.test(f);
      const plain = [ // names without a fingerprint
        'viewport.js', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'images/manifest.json',
        ...files('images/terrain'),
        ...pictures.filter(emblem), // faction emblems (0.9 MB), seen on the first screens
      ];
      const list = ['./', ...Object.keys(bundle).filter((f) => !f.endsWith('.map')), ...plain, ...files('data').filter((f) => f.endsWith('.json')).map((f) => `${f}?v=${v}`)];
      const source = fs.readFileSync(path.resolve(__dirname, 'src/serviceWorker.js'), 'utf8');
      const version = print(list.join('\n'), source, csp(), fs.readFileSync(path.resolve(__dirname, 'index.html')), ...plain.map(at));
      const emit = (fileName: string, text: string) => (this as unknown as { emitFile(f: object): void }).emitFile({ type: 'asset', fileName, source: text });
      emit('sw.js', `const VERSION = ${JSON.stringify(version)};\nconst PRECACHE = ${JSON.stringify(list)};\n${source}`);
      emit('offline.json', JSON.stringify(Object.fromEntries([...pictures.filter((f) => !emblem(f)), ...files('music')].map((f) => [f, print(at(f))]))));
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), offline(), {
    name: 'csp',
    apply: 'build',
    transformIndexHtml: (html) => html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp()}" />`),
  }],
  define: {
    __DATA_VERSION__: JSON.stringify(dataVersion()),
    __APP_VERSION__: JSON.stringify(JSON.parse(fs.readFileSync('package.json', 'utf8')).version),
  },
  // Fast CI test suite: exclude 15,000-step stress simulation games (thousandSonsGames, sim, autoPlay)
  test: {
    testTimeout: 120000, // whole bot-vs-bot games take about 60 s alone and more when four workers share the machine
    setupFiles: ['src/engine/testSetup.ts'],
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/*Games*.test.ts',
      '**/*thousandSonsGames*.test.ts',
      '**/sim.test.ts',
      '**/autoPlay.test.ts',
      '**/botLook.test.ts',
      '**/tune.test.ts',
      '**/arena.test.ts',
    ],
  },
});
