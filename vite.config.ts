import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Door } from './src/room/Door.tsx';
import { renderIndex } from './src/server/boot.ts';
import { VT_HUSH, VT_OPT_IN } from './src/server/vt-hush.ts';
import { S } from './src/shared/strings/index.ts';
import { nb } from './src/shared/text.ts';

const BUILD = process.env.BUILD_ID ?? 'dev';
const API = `http://localhost:${process.env.PORT ?? 3000}`;

// У dev Vite сам віддає HTML, тож GET / і /rules/<slug> проходять через ту саму renderIndex, що й у проді.
// /r/1234 переписуємо на room.html (boot кімнати клієнт бере з /api/boot?room=...).
const devPages = (): Plugin => ({
  name: 'korobka-dev-pages',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      const path = req.url?.split('?')[0] ?? '';
      if (/^\/r\/[A-Za-z0-9]{4,24}$/.test(path)) req.url = '/room.html';   // код (4 цифри) або id кімнати (isRoomId), як на сервері
      const isHome = path === '/' || path === '/index.html' || /^\/rules\/\w+$/.test(path);
      if (req.method !== 'GET' || !isHome) return next();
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

// Той самий BUILD для клієнта (__BUILD__) і сервера (dist/build.txt), маніфест прогріву чанків ігор (dist/preload.json),
// і попередньо стиснуті .br/.gz для всіх текстових ассетів, щоб сервер віддавав їх з пам’яті без стиснення на льоту.
const COMPRESS = /\.(js|css|svg|json|txt|webmanifest)$/;
const buildArtifacts = (): Plugin => ({
  name: 'korobka-build-artifacts',
  apply: 'build',
  enforce: 'post',
  // 1) Спільний base.css має йти ПЕРШИМ у каскаді перед page-specific index.css / room.css
  // 2) Preload шрифтів переносимо після CSS і JS, щоб критичні стилі не стояли в черзі за шрифтами
  transformIndexHtml: {
    order: 'post',
    handler(html) {
      let out = html;
      const base = out.match(/[ \t]*<link rel="stylesheet"[^>]*href="\/assets\/base-[^"]+\.css"[^>]*>\n?/);
      if (base) {
        const first = out.indexOf('<link rel="stylesheet"');
        if (first >= 0 && out.indexOf(base[0]) > first) {
          out = out.replace(base[0], '');
          const at = out.indexOf('<link rel="stylesheet"');
          out = out.slice(0, at) + base[0] + out.slice(at);
        }
      }
      const fonts = out.match(/[ \t]*<link rel="preload"[^>]*as="font"[^>]*>\n?/g);
      if (fonts) {
        for (const f of fonts) out = out.replace(f, '');
        out = out.replace('</head>', () => fonts.join('') + '</head>');
      }
      return out;
    },
  },
  generateBundle(_, bundle) {
    this.emitFile({ type: 'asset', fileName: 'build.txt', source: BUILD });
    // Карта чанків кожної гри (JS + CSS): сервер додає modulepreload/preload у HTML /r/:id до сокета
    const games: Record<string, { js: string[]; css: string[] }> = {};
    const collect = (file: string, js: Set<string>, css: Set<string>, seen: Set<string>) => {
      if (seen.has(file)) return;
      seen.add(file);
      const item = bundle[file];
      if (!item || item.type !== 'chunk') return;
      js.add('/' + item.fileName);
      const meta = (item as { viteMetadata?: { importedCss?: Set<string> } }).viteMetadata;
      if (meta?.importedCss) for (const c of meta.importedCss) css.add('/' + c);
      for (const imp of item.imports) collect(imp, js, css, seen);
    };
    const entry: typeof games = {};
    for (const item of Object.values(bundle)) {
      if (item.type !== 'chunk' || !item.facadeModuleId) continue;
      const path = item.facadeModuleId.replaceAll('\\', '/');
      const part = path.match(/\/src\/room\/(main|invite)\.tsx?$/);
      const key = part?.[1] ?? path.match(/\/src\/games\/(\w+)\/Game\.tsx$/)?.[1];
      if (!key) continue;
      const js = new Set<string>(), css = new Set<string>();
      collect(item.fileName, js, css, new Set());
      (part ? entry : games)[key] = { js: [...js], css: [...css] };
    }
    this.emitFile({ type: 'asset', fileName: 'preload.json', source: JSON.stringify({ games, entry }) });
  },
  // writeBundle: після всіх post-плагінів Vite (зокрема підстановки __VITE_PRELOAD__), стискаємо фінальні файли на диску
  writeBundle(options, bundle) {
    const dir = options.dir ?? 'dist';
    for (const item of Object.values(bundle)) {
      if (!COMPRESS.test(item.fileName) || item.fileName === 'preload.json') continue;
      const full = join(dir, item.fileName);
      const raw = readFileSync(full);
      if (raw.length < 256) continue;
      const br = brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT } });
      if (br.length < raw.length) writeFileSync(`${full}.br`, br);
      const gz = gzipSync(raw, { level: 9 });
      if (gz.length < raw.length) writeFileSync(`${full}.gz`, gz);
    }
  },
});

export default defineConfig({
  plugins: [react(), strings(), vtHush(), devPages(), buildArtifacts()],
  define: { __DOOR__: JSON.stringify(renderToStaticMarkup(createElement(Door))), __BUILD__: JSON.stringify(BUILD) },
  server: {
    // Об’єктна форма зберігає Host (рядкова вмикає changeOrigin), тож перевірка Origin бачить той самий origin, що й браузер.
    proxy: { '/api': { target: API }, '/auth': { target: API }, '/healthz': { target: API }, '/cards': { target: API }, '/ws': { target: API, ws: true } },
  },
  build: {
    // лого йде в CSS data-URI: шапка малюється з першим кадром, без окремого запиту й миготіння
    // обкладинки ні: вони окремими файлами, щоб не важчали стилі кімнати
    assetsInlineLimit: (file) => (/src\/assets\/logo(-mark)?\.svg$/.test(file) ? true : /src\/assets\/cover-/.test(file) ? false : undefined),
    rolldownOptions: {
      input: ['index.html', 'room.html'],
      output: {
        assetFileNames: ({ names }) => names.some(n => n.endsWith('.woff2')) ? 'fonts/[name]-[hash][extname]' : 'assets/[name]-[hash][extname]',
        // Дрібні спільні модулі й Vite helpers в один кешований чанк shared, щоб не створювати зайвих HTTP-запитів на 300–1100 байт
        codeSplitting: {
          groups: [
            {
              name: 'shared',
              test: /(\/src\/(shared\/(avatar|audio|glyph|hidden|keys|me|motion|press|fly|text|rules\.ts|strings\/)|games\/meta\.ts)|vite\/(preload-helper|modulepreload-polyfill))/,
              priority: 10,
            },
          ],
        },
      },
    },
  },
});
