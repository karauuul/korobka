import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { renderIndex } from './src/server/boot.ts';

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
      if (/^\/r\/\d{4}$/.test(path)) req.url = '/room.html';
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

// Той самий BUILD для клієнта (__BUILD__) і сервера (dist/build.txt).
const buildId = (): Plugin => ({
  name: 'korobka-build-id',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'build.txt', source: BUILD });
  },
});

export default defineConfig({
  plugins: [react(), devPages(), buildId()],
  define: { __BUILD__: JSON.stringify(BUILD) },
  server: {
    // Об’єктна форма зберігає Host (рядкова вмикає changeOrigin), тож перевірка Origin бачить той самий origin, що й браузер.
    proxy: { '/api': { target: API }, '/auth': { target: API }, '/healthz': { target: API }, '/cards': { target: API }, '/ws': { target: API, ws: true } },
  },
  build: {
    rolldownOptions: {
      input: ['index.html', 'room.html', 'rules/codenames.html', 'rules/detective.html'],
    },
  },
});
