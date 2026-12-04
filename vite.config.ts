import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { renderIndex } from './src/server/boot.ts';
import { VT_HUSH, VT_OPT_IN } from './src/server/vt-hush.ts';
import { S } from './src/shared/strings/index.ts';
import { nb } from './src/shared/text.ts';

const BUILD = process.env.BUILD_ID ?? 'dev';
const API = `http://localhost:${process.env.PORT ?? 3000}`;

// У dev Vite сам віддає HTML, тож GET / проходить через ту саму renderIndex, що й у проді.
// /r/1234 і /rules/<slug> переписуємо на відповідні входи (boot кімнати клієнт бере з /api/rooms).
const devPages = (): Plugin => ({
  name: 'korobka-dev-pages',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      const path = req.url?.split('?')[0] ?? '';
      if (/^\/r\/[A-Za-z0-9]{4,24}$/.test(path)) req.url = '/room.html';   // код (4 цифри) або id кімнати (isRoomId), як на сервері
      else if (/^\/rules\/\w+$/.test(path)) req.url = `${path}.html`;
      if (req.method !== 'GET' || (path !== '/' && path !== '/index.html')) return next();
      try {
        const html = await server.transformIndexHtml(req.url ?? '/', readFileSync('index.html', 'utf8'), req.originalUrl);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.end(renderIndex(html, req.headers.cookie));
      } catch (e) {
        next(e);
      }
    });
  },
});

// Тексти статичної розмітки беремо з src/shared/strings: %key% або %key:arg% (функція чи об’єкт з аргументом).
const strings = (): Plugin => ({
  name: 'korobka-strings',
  transformIndexHtml: (html) => html.replace(/%(\w+)(?::(\w+))?%/g, (m, key: string, arg = '') => {
    const v: unknown = (S as Record<string, unknown>)[key];
    const out = typeof v === 'function' ? v(arg) : typeof v === 'object' && v ? (v as Record<string, unknown>)[arg] : v;
    if (typeof out !== 'string') throw new Error(`strings: немає ${m}`);
    return nb(out);
  }),
});

// <!--vt--> у <head> до CSS: згода на перехід між сторінками і скрипт, що глушить проміси пропущеного переходу (src/server/vt-hush.ts)
const vtHush = (): Plugin => ({ name: 'korobka-vt-hush', transformIndexHtml: (html) => html.replace('<!--vt-->', `<style>${VT_OPT_IN}</style><script>${VT_HUSH}</script>`) });

// Той самий BUILD для клієнта (__BUILD__) і сервера (dist/build.txt).
const buildId = (): Plugin => ({
  name: 'korobka-build-id',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'build.txt', source: BUILD });
  },
});

export default defineConfig({
  plugins: [react(), strings(), vtHush(), devPages(), buildId()],
  define: { __BUILD__: JSON.stringify(BUILD) },
  server: {
    // Об’єктна форма зберігає Host (рядкова вмикає changeOrigin), тож перевірка Origin бачить той самий origin, що й браузер.
    proxy: { '/api': { target: API }, '/auth': { target: API }, '/healthz': { target: API }, '/cards': { target: API }, '/ws': { target: API, ws: true } },
  },
  build: {
    // лого йде в CSS data-URI: шапка малюється з першим кадром, без окремого запиту й миготіння
    assetsInlineLimit: (file) => (/src\/assets\/logo(-mark)?\.svg$/.test(file) ? true : undefined),
    rolldownOptions: {
      input: ['index.html', 'room.html', 'rules/codenames.html', 'rules/detective.html'],
    },
  },
});
