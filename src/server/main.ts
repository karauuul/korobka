// HTTP-сервер (spec 3.8, 3.10): static з dist, boot-ін’єкція, кімнати, ліміти, ехо на /ws.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { randomInt } from 'node:crypto';
import { pipeline } from 'node:stream';
import { createGzip, gzipSync } from 'node:zlib';
import { WebSocketServer } from 'ws';
import { z } from 'zod';
import { GAMES, type GameId } from '../games/meta.ts';
import { boot, renderIndex, renderRoom } from './boot.ts';
import { S } from '../shared/strings/index.ts';

const PORT = Number(process.env.PORT ?? 3000);
const DIST = resolve(import.meta.dirname, '../../dist');
const MAX_ROOMS = 300;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
};
const SECURITY = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; img-src 'self' data: https://cdn.discordapp.com; " +
    "connect-src 'self' wss://korobka.katr.net; style-src 'self' 'unsafe-inline'; font-src 'self'; " +
    "frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
};
const IMMUTABLE = 'public, max-age=31536000, immutable';

const read = (rel: string) => { try { return readFileSync(join(DIST, rel), 'utf8'); } catch { return null; } };
const BUILD = read('build.txt')?.trim() ?? 'dev';
const log = (ev: string, data: object = {}) => console.log(JSON.stringify({ ts: Date.now(), ev, ...data }));

function send(res: ServerResponse, status: number, body: string | Buffer, type = TYPES['.txt'], cache = 'no-store', extra: Record<string, string> = {}) {
  res.writeHead(status, { ...SECURITY, 'Content-Type': type, 'Cache-Control': cache, ...extra }).end(body);
}
const json = (res: ServerResponse, status: number, data: unknown) => send(res, status, JSON.stringify(data), TYPES['.json']);

// Бюджети spec 2.10 рахуються стиснутими, а NPM за замовчуванням CSS і JS не стискає, тож gzip робить застосунок.
// ponytail: стискаємо на кожен запит; assets immutable і кешуються браузером, brotli на збірці, якщо колись знадобиться.
const GZIP = /\.(html|js|css|svg|json|txt|webmanifest)$/;
const gzip = (req: IncomingMessage) => /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
const VARY = { Vary: 'Accept-Encoding' };
function html(req: IncomingMessage, res: ServerResponse, body: string | null) {
  if (!body) return notFound(res);
  if (!gzip(req)) return send(res, 200, body, TYPES['.html'], 'no-cache', VARY);
  send(res, 200, gzipSync(body), TYPES['.html'], 'no-cache', { ...VARY, 'Content-Encoding': 'gzip' });
}
// 404: один рядок і локап додому (spec 1.8), без пояснень, куди йти далі
const NOT_FOUND = '<!doctype html><html lang="uk"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<meta name="robots" content="noindex"><meta name="theme-color" content="#0F0D0B"><title>коробка</title>' +
  '<style>@font-face{font-family:D;src:url(/fonts/dela.v1.woff2)}@font-face{font-family:Y;src:url(/fonts/yanone.v1.woff2);font-weight:600 700}' +
  'body{margin:0;min-height:100svh;display:grid;place-content:center;gap:16px;justify-items:center;padding:16px;box-sizing:border-box;' +
  'background:radial-gradient(closest-side,#3B3026,#241D17 58%,#0F0D0B) 50%/max(100vw,100vh) max(100vw,100vh) #0F0D0B;color:#F2EBDD;text-align:center}' +
  'main{display:grid;gap:16px;justify-items:center}a{font:400 40px/1 D,sans-serif;letter-spacing:-.02em;color:inherit;text-decoration:none;padding:4px 8px}h1{margin:0;font:600 18px/1.2 Y,sans-serif}</style>' +
  `<main><a href="/" aria-label="${S.homeAria}">коробка</a><h1>${S.notFound}</h1></main>`;
const notFound = (res: ServerResponse) => send(res, 404, NOT_FOUND, TYPES['.html'], 'no-cache');

// X-Real-IP ставить NPM. Віримо йому лише від loopback чи docker bridge (172.16/12), інакше беремо адресу сокета.
const PROXY = /^(::ffff:)?(127\.|172\.(1[6-9]|2\d|3[01])\.)|^::1$/;
function clientIp(req: IncomingMessage) {
  const addr = req.socket.remoteAddress ?? '';
  const real = req.headers['x-real-ip'];
  return PROXY.test(addr) && typeof real === 'string' && real ? real : addr;
}

// Ліміти: фіксоване вікно в хвилину на IP і маршрут (spec 3.10)
const hits = new Map<string, { n: number; reset: number }>();
function limited(req: IncomingMessage, route: string, max: number) {
  const key = `${route} ${clientIp(req)}`, now = Date.now(), h = hits.get(key);
  if (!h || h.reset <= now) { hits.set(key, { n: 1, reset: now + 60_000 }); return false; }
  return ++h.n > max;
}

// CSRF: Origin має збігатися з PUBLIC_URL (слеш у кінці відкидаємо). Без PUBLIC_URL (локально) порівнюємо з Host цього ж запиту,
// але за NPM з TLS браузер шле https-origin, тож у проді без PUBLIC_URL кожен POST і /ws мовчки давав би 403: краще не стартувати.
const ORIGIN = process.env.PUBLIC_URL?.replace(/\/+$/, '') || undefined;
if (process.env.NODE_ENV === 'production' && !ORIGIN) throw new Error('PUBLIC_URL обов’язковий у проді, див. .env.example');
function sameOrigin(req: IncomingMessage) {
  const ok = req.headers.origin === (ORIGIN ?? `http://${req.headers.host}`);
  if (!ok) log('origin_rejected', { origin: req.headers.origin ?? null, url: req.url });
  return ok;
}

// ponytail: кімнати лише в пам’яті процесу й зникають з рестартом; SQLite, учасники, хост і сокети приходять на етапі 4.
const rooms = new Map<string, { game: GameId; createdAt: number }>();
const ROOM_TTL = 6 * 3600_000;

// Раз на хвилину: прострочені вікна лімітів і кімнати, старші за 6 год від створення
// (ponytail: заглушка до етапу 4, там вечір скидається після 6 год без нікого онлайн, spec 0 №38)
setInterval(() => {
  const now = Date.now();
  for (const [k, h] of hits) if (h.reset <= now) hits.delete(k);
  for (const [c, r] of rooms) if (now - r.createdAt > ROOM_TTL) rooms.delete(c);
}, 60_000).unref();
const CreateRoom = z.object({ game: z.enum(Object.keys(GAMES) as [GameId, ...GameId[]]) });

async function readJson(req: IncomingMessage, limit = 1024): Promise<unknown> {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > limit) throw new Error('body too large');
  }
  return JSON.parse(body);
}

async function createRoom(req: IncomingMessage, res: ServerResponse) {
  if (!sameOrigin(req)) return json(res, 403, { error: 'origin' });
  if (limited(req, 'rooms', 10)) return json(res, 429, { error: 'rate' });
  let game: GameId;
  try { game = CreateRoom.parse(await readJson(req)).game; } catch { return json(res, 400, { error: 'bad_request' }); }
  if (rooms.size >= MAX_ROOMS) return json(res, 503, { error: 'full' });
  let code: string;
  do code = String(randomInt(1000, 10000)); while (rooms.has(code));
  rooms.set(code, { game, createdAt: Date.now() });
  log('room_created', { room: code, game });
  json(res, 201, { code });
}

function serveStatic(req: IncomingMessage, res: ServerResponse, pathname: string) {
  let p: string;
  try { p = decodeURIComponent(pathname); } catch { return notFound(res); }
  const file = resolve(DIST, '.' + p);
  // HTML віддають лише маршрути з boot-ін’єкцією
  if (p.includes('\0') || !file.startsWith(DIST + sep) || extname(file) === '.html') return notFound(res);
  let size: number;
  try { const st = statSync(file); if (!st.isFile()) return notFound(res); size = st.size; } catch { return notFound(res); }
  const immutable = /^\/(assets|fonts|img)\//.test(p) || /\.v\d+\.\w+$/.test(p);
  const gz = GZIP.test(file) && gzip(req);
  res.writeHead(200, { ...SECURITY, ...VARY, 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
    'Cache-Control': immutable ? IMMUTABLE : 'no-cache', ...(gz ? { 'Content-Encoding': 'gzip' } : { 'Content-Length': size }) });
  if (req.method === 'HEAD') return res.end();
  // pipeline, а не pipe: помилка читання (файл зник між stat і open) закриває відповідь, а не валить процес
  if (gz) pipeline(createReadStream(file), createGzip(), res, () => {});
  else pipeline(createReadStream(file), res, () => {});
}

async function route(req: IncomingMessage, res: ServerResponse) {
  // URL.parse не кидає: ціль на кшталт //[/ дає 404, а не 500
  const u = URL.parse(req.url ?? '/', 'http://localhost');
  if (!u) return notFound(res);
  const p = u.pathname;
  const get = req.method === 'GET' || req.method === 'HEAD';
  let m: RegExpMatchArray | null;

  if (get && p === '/healthz') {
    return json(res, 200, { ok: true, rooms: rooms.size, sockets: wss.clients.size, uptime: Math.round(process.uptime()), build: BUILD, rss: process.memoryUsage().rss });
  }
  if (get && (p === '/' || p === '/index.html')) {
    const page = read('index.html');
    // og:image для розгортки в Discord має бути абсолютним; Host без PUBLIC_URL беремо, лише якщо він схожий на хост
    const host = String(req.headers.host ?? '');
    const origin = ORIGIN ?? (/^[\w.:-]+$/.test(host) ? `http://${host}` : '');
    return html(req, res, page && renderIndex(page, req.headers.cookie).replace('content="/og.v2.jpg"', `content="${origin}/og.v2.jpg"`));
  }
  if (get && p === '/api/boot') return json(res, 200, boot());
  if (req.method === 'POST' && p === '/api/rooms') return createRoom(req, res);
  if (get && (m = p.match(/^\/api\/rooms\/(\d{4})$/))) {
    if (limited(req, 'room', 30)) return json(res, 429, { error: 'rate' });
    const room = rooms.get(m[1]);
    return room ? json(res, 200, { game: room.game, count: 0 }) : json(res, 404, { error: 'not_found' });
  }
  if (get && (m = p.match(/^\/r\/(\d{4})$/))) {
    // Той самий кошик, що й GET /api/rooms/:code: /r/ відповідає на те саме питання «чи є кімната»
    if (limited(req, 'room', 30)) return send(res, 429, S.codeTooMany);
    const room = rooms.get(m[1]);
    if (!room) return send(res, 302, '', TYPES['.txt'], 'no-store', { Location: `/?gone=${m[1]}` });
    const page = read('room.html');
    return html(req, res, page && renderRoom(page, m[1], room.game));
  }
  if (get && (m = p.match(/^\/rules\/(\w+)$/)) && Object.hasOwn(GAMES, m[1])) return html(req, res, read(`rules/${m[1]}.html`));
  if (p.startsWith('/api/')) return json(res, 404, { error: 'not_found' });
  if (get) return serveStatic(req, res, p);
  send(res, 405, '', TYPES['.txt'], 'no-store', { Allow: 'GET, HEAD' });
}

const server = createServer((req, res) => {
  route(req, res).catch((err: Error) => {
    log('error', { url: req.url, msg: err.message, stack: err.stack });
    if (!res.headersSent) send(res, 500, '');
    else res.destroy();
  });
});

// ponytail: /ws поки лише ехо для перевірки проксі; протокол і кімнати приходять на етапі 4.
const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
server.on('upgrade', (req, socket, head) => {
  // URL.parse не кидає: кривий upgrade-запит без Origin інакше валив би весь процес
  if (URL.parse(req.url ?? '/', 'http://localhost')?.pathname !== '/ws' || !sameOrigin(req)) return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => {
    // Кадр понад maxPayload чи кривий UTF-8: ws сам закриває сокет (1009/1007), а без слухача 'error' падав би весь процес
    ws.on('error', (e) => log('ws_error', { msg: e.message }));
    ws.on('message', (data, binary) => ws.send(data, { binary }));
  });
});

server.listen(PORT, () => log('start', { port: PORT, build: BUILD }));
