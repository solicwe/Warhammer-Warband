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

// Content Security Policy of the built site: our own files, Google Fonts and the GitHub API (photo publishing).
// Build only: the dev server's hot reload injects inline scripts. An absolute VITE_IMAGE_BASE host is allowed too.
function csp(): string {
  const imageHost = /^https?:\/\//.test(process.env.VITE_IMAGE_BASE ?? '') ? new URL(process.env.VITE_IMAGE_BASE!).origin : '';
  return [
    "default-src 'self'",
    "script-src 'self'",
    // the bot thinks in a Web Worker built inline (a blob: URL); without this the browser silently refuses it and every
    // bot step falls back to the screen's own thread
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    `img-src 'self' data: blob: ${imageHost}`.trim(),
    // api.github.com: the owner's "Publish photos to the site" (src/ui/portraits.ts) calls it with the owner's own token; without it the browser blocks the request ("Failed to fetch")
    `connect-src 'self' data: blob: https://api.github.com ${imageHost}`.trim(),
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

export default defineConfig({
  base: './',
  plugins: [react(), {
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
