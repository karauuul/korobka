// HTTP-сервер (spec 3.8, 3.10): static з dist, boot-ін’єкція, кімнати, ліміти, ехо на /ws.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { randomInt } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { z } from 'zod';
import { GAMES, type GameId } from '../games/meta.ts';
import { boot, injectBoot, renderIndex } from './boot.ts';
import { S } from '../shared/strings.uk.ts';

const PORT = Number(process.env.PORT ?? 3000);
const DIST = resolve(import.meta.dirname, '../../dist');
const MAX_ROOMS = 300;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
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

function send(res: ServerResponse, status: number, body: string, type = TYPES['.txt'], cache = 'no-store', extra: Record<string, string> = {}) {
  res.writeHead(status, { ...SECURITY, 'Content-Type': type, 'Cache-Control': cache, ...extra }).end(body);
}
const json = (res: ServerResponse, status: number, data: unknown) => send(res, status, JSON.stringify(data), TYPES['.json']);
const html = (res: ServerResponse, body: string | null) => (body ? send(res, 200, body, TYPES['.html'], 'no-cache') : notFound(res));
const notFound = (res: ServerResponse) => send(res, 404, S.notFound, TYPES['.txt'], 'no-cache');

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
setInterval(() => { const now = Date.now(); for (const [k, h] of hits) if (h.reset <= now) hits.delete(k); }, 60_000).unref();

// CSRF: Origin має збігатися з PUBLIC_URL. Без PUBLIC_URL (локально) порівнюємо з Host цього ж запиту.
const sameOrigin = (req: IncomingMessage) => req.headers.origin === (process.env.PUBLIC_URL ?? `http://${req.headers.host}`);

// ponytail: кімнати лише в пам’яті процесу й зникають з рестартом; SQLite, учасники, хост і сокети приходять на етапі 4.
const rooms = new Map<string, { game: GameId; createdAt: number }>();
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
  res.writeHead(200, { ...SECURITY, 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
    'Content-Length': size, 'Cache-Control': immutable ? IMMUTABLE : 'no-cache' });
  if (req.method === 'HEAD') return res.end();
  createReadStream(file).pipe(res);
}

async function route(req: IncomingMessage, res: ServerResponse) {
  const { pathname: p } = new URL(req.url ?? '/', 'http://localhost');
  const get = req.method === 'GET' || req.method === 'HEAD';
  let m: RegExpMatchArray | null;

  if (get && p === '/healthz') {
    return json(res, 200, { ok: true, rooms: rooms.size, sockets: wss.clients.size, uptime: Math.round(process.uptime()), build: BUILD, rss: process.memoryUsage().rss });
  }
  if (get && (p === '/' || p === '/index.html')) {
    const page = read('index.html');
    return html(res, page && renderIndex(page, req.headers.cookie));
  }
  if (get && p === '/api/boot') return json(res, 200, boot());
  if (req.method === 'POST' && p === '/api/rooms') return createRoom(req, res);
  if (get && (m = p.match(/^\/api\/rooms\/(\d{4})$/))) {
    if (limited(req, 'room', 30)) return json(res, 429, { error: 'rate' });
    const room = rooms.get(m[1]);
    return room ? json(res, 200, { game: room.game, count: 0 }) : json(res, 404, { error: 'not_found' });
  }
  if (get && (m = p.match(/^\/r\/(\d{4})$/))) {
    const room = rooms.get(m[1]);
    if (!room) return send(res, 302, '', TYPES['.txt'], 'no-store', { Location: `/?gone=${m[1]}` });
    const page = read('room.html');
    return html(res, page && injectBoot(page, { me: null, code: m[1], game: room.game, phase: 'setup', members: [] }));
  }
  if (get && (m = p.match(/^\/rules\/(\w+)$/)) && Object.hasOwn(GAMES, m[1])) return html(res, read(`rules/${m[1]}.html`));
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
  if (new URL(req.url ?? '/', 'http://localhost').pathname !== '/ws' || !sameOrigin(req)) return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => ws.on('message', (data, binary) => ws.send(data, { binary })));
});

server.listen(PORT, () => log('start', { port: PORT, build: BUILD }));
