// HTTP-сервер (spec v2 4.3, v1 3.8, 3.10): static з dist, boot і OG, кімнати, профіль, ліміти, WebSocket, SIGTERM.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { randomInt } from 'node:crypto';
import { pipeline } from 'node:stream';
import { createGzip, gzipSync } from 'node:zlib';
import { WebSocketServer } from 'ws';
import { GAMES, READY, isGame } from '../games/meta.ts';
import { codenames } from '../games/codenames/rules.ts';
import { CLOSE, type IndexBoot, type ProfileUpdate, type RoomBoot, type UserId } from '../shared/protocol.ts';
import { S } from '../shared/strings/index.ts';
import { ProfileBody, newUserId, readSid, sidCookie } from './auth.ts';
import { injectBoot, renderRoom } from './boot.ts';
import { openDb } from './db.ts';
import { VT_HUSH_CSP } from './vt-hush.ts';
import { createHub, type Clock, type Defs } from './rooms.ts';

const DIST = resolve(import.meta.dirname, '../../dist');
const MAX_ROOMS = 300;
// Серверний реєстр правил; тести передають власний через start({ games }).
const GAME_DEFS: Defs = { codenames };

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
};
const SECURITY = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self' " + VT_HUSH_CSP + "; img-src 'self' data: https://cdn.discordapp.com; " +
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
// 404: один рядок і локап додому, без пояснень, куди йти далі. Кольори й шрифти «Іскри» (agent/design/v2/tokens.css).
const NOT_FOUND = '<!doctype html><html lang="uk"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<meta name="robots" content="noindex"><meta name="theme-color" content="#0a0a0d"><title>коробка</title>' +
  '<style>@font-face{font-family:U;src:url(/fonts/unbounded.v1.woff2)}@font-face{font-family:O;src:url(/fonts/onest.v1.woff2)}' +
  'body{margin:0;min-height:100svh;display:grid;place-content:center;padding:16px;box-sizing:border-box;background:#0a0a0d;color:#f3f1ec;text-align:center}' +
  'main{display:grid;gap:16px;justify-items:center}a{font:600 32px/1 U,sans-serif;color:inherit;text-decoration:none;padding:6px 8px}h1{margin:0;font:500 18px/1.3 O,sans-serif;color:#a3a2ad}</style>' +
  `<main><a href="/" aria-label="${S.homeAria}">коробка</a><h1>${S.notFound}</h1></main>`;
const notFound = (res: ServerResponse) => send(res, 404, NOT_FOUND, TYPES['.html'], 'no-cache');

// X-Real-IP ставить NPM. Віримо йому лише від loopback чи docker bridge (172.16/12), інакше беремо адресу сокета.
const PROXY = /^(::ffff:)?(127\.|172\.(1[6-9]|2\d|3[01])\.)|^::1$/;
function clientIp(req: IncomingMessage) {
  const addr = req.socket.remoteAddress ?? '';
  const real = req.headers['x-real-ip'];
  return PROXY.test(addr) && typeof real === 'string' && real ? real : addr;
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
/** Абсолютна адреса для OG: Discord не розгортає відносні. Host без PUBLIC_URL беремо, лише якщо він схожий на хост. */
function absolute(req: IncomingMessage, path: string) {
  const host = String(req.headers.host ?? '');
  return (ORIGIN ?? (/^[\w.:-]+$/.test(host) ? `http://${host}` : '')) + path;
}

/** sid з cookie або новий (v1 р. 8): рядок users з’являється лише з першим POST /api/profile. */
function identify(req: IncomingMessage, res: ServerResponse): UserId {
  const id = readSid(req.headers.cookie);
  if (id) return id;
  const fresh = newUserId();
  res.setHeader('Set-Cookie', sidCookie(fresh));
  return fresh;
}

/** empty: порожнє тіло дає null, а не помилку. */
async function readJson(req: IncomingMessage, limit = 1024, empty = false): Promise<unknown> {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > limit) throw new Error('body too large');
  }
  return empty && !body.trim() ? null : JSON.parse(body);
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

/** Сервер на port (0 = будь-який вільний) з БД у dataDir. close() шле bye і 1012 сокетам і закриває БД (SIGTERM, тести).
 *  clock: час кімнат (тести рухають його явно), hub: кімнати для перевірок у тестах. */
export async function start({ port = Number(process.env.PORT ?? 3000), dataDir = process.env.DATA_DIR ?? 'data', games = GAME_DEFS, hostGrace = undefined as number | undefined, resume = undefined as number | undefined, touchEvery = undefined as number | undefined, clock = undefined as Clock | undefined } = {}) {
  const db = openDb(dataDir);
  const hub = createHub(db, games, log, BUILD, { hostGrace, resume, touchEvery, clock });

  // Ліміти: фіксоване вікно в хвилину на IP і маршрут (spec 3.10). Живуть у процесі сервера, тож рестарт їх скидає
  const hits = new Map<string, { n: number; reset: number }>();
  const over = (req: IncomingMessage, route: string, max: number) => {
    const h = hits.get(`${route} ${clientIp(req)}`);
    return !!h && h.reset > Date.now() && h.n >= max;
  };
  function charge(req: IncomingMessage, route: string) {
    const key = `${route} ${clientIp(req)}`, now = Date.now(), h = hits.get(key);
    if (!h || h.reset <= now) hits.set(key, { n: 1, reset: now + 60_000 });
    else h.n++;
  }
  const limited = (req: IncomingMessage, route: string, max: number) => over(req, route, max) || (charge(req, route), false);
  // Перебір кодів (v2 4.7): один кошик на HTTP і сокет, 30 промахів за хвилину (9000 кодів за 300 хв). Влучання нічого не коштує:
  // 16 людей за одним NAT заходять в існуючу кімнату вільно. Вичерпаний кошик дає 429 і на влучання, тож не каже, яка кімната є
  const CODES = 30;

  // Повернення того самого вечора (product-v3, розділ 3): лише остання чинна кімната, без списку старих
  const backRoom = (me: NonNullable<ReturnType<typeof hub.profile>>): IndexBoot['room'] => {
    for (const { code } of db.userRooms(me.id)) {
      const r = hub.peek(code);
      if (r) return { code, game: r.game, members: r.members.map(({ id, name, avatar, online, wins }) => ({ name, avatar, online, wins, me: id === me.id })) };
    }
    return null;
  };
  const indexBoot = (me: ReturnType<typeof hub.profile>, gone?: string): IndexBoot => ({
    me,
    room: me ? backRoom(me) : null,
    ...(gone && /^\d{4}$/.test(gone) ? { gone } : {}),
  });
  const roomBoot = (me: ReturnType<typeof hub.profile>, code: string): RoomBoot | null => {
    const r = hub.peek(code);
    return r && { me, code, game: r.game, startedAt: r.startedAt, now: Date.now(), present: r.members.filter((m) => m.online).map(({ name, avatar, host }) => ({ name, avatar, host })) };
  };

  async function createRoom(req: IncomingMessage, res: ServerResponse) {
    if (!sameOrigin(req)) return json(res, 403, { error: 'origin' });
    if (limited(req, 'rooms', 10)) return json(res, 429, { error: 'rate' });
    if (hub.live.size >= MAX_ROOMS) return json(res, 503, { error: 'full' });
    // Тіло необов’язкове: { game } з головної (тап по грі створює кімнату з нею, product-v3 розділ 3). Невідома чи не готова гра
    // дає першу готову: кімната однаково відкриється, а гру можна змінити в підготовці
    let want: unknown;
    try { want = ((await readJson(req, 256, true)) as { game?: unknown } | null)?.game; } catch { return json(res, 400, { error: 'bad_request' }); }
    const pick = isGame(want) && READY.includes(want) && games[want] ? want : READY.find((g) => games[g]) ?? Object.keys(GAMES)[0];
    const owner = identify(req, res), now = Date.now();
    // Колізію ловить PRIMARY KEY таблиці rooms; 50 промахів поспіль означає, що вільних кодів майже немає
    for (let i = 0; i < 50; i++) {
      const code = String(randomInt(1000, 10000));
      if (db.createRoom(code, owner, pick, now, now)) {
        log('room_created', { room: code });
        return json(res, 201, { code });
      }
    }
    json(res, 503, { error: 'full' });
  }

  async function postProfile(req: IncomingMessage, res: ServerResponse) {
    if (!sameOrigin(req)) return json(res, 403, { error: 'origin' });
    if (limited(req, 'profile', 60)) return json(res, 429, { error: 'rate' });
    let body: ProfileUpdate;
    try { body = ProfileBody.parse(await readJson(req)); } catch { return json(res, 400, { error: 'bad_request' }); }
    const me = { id: identify(req, res), name: body.name, avatar: body.avatar };
    db.putUser(me, Date.now());
    hub.profileChanged(me);
    json(res, 200, { me });
  }

  async function route(req: IncomingMessage, res: ServerResponse) {
    // URL.parse не кидає: ціль на кшталт //[/ дає 404, а не 500
    const u = URL.parse(req.url ?? '/', 'http://localhost');
    if (!u) return notFound(res);
    const p = u.pathname;
    const get = req.method === 'GET' || req.method === 'HEAD';
    let m: RegExpMatchArray | null;

    if (get && p === '/healthz') {
      return json(res, 200, { ok: true, rooms: hub.live.size, sockets: wss.clients.size, uptime: Math.round(process.uptime()), build: BUILD, rss: process.memoryUsage().rss });
    }
    if (get && (p === '/' || p === '/index.html')) {
      const page = read('index.html');
      const boot = indexBoot(hub.profile(identify(req, res)), u.searchParams.get('gone') ?? undefined);
      return html(req, res, page && injectBoot(page.replace(/(property="og:image" content=")\//, (_, a) => a + absolute(req, '/')), boot));
    }
    // Fallback boot для dev (HTML віддає Vite) і bfcache: той самий JSON, що й у сторінці; ?room=CODE дає boot кімнати
    if (get && p === '/api/boot') {
      const me = hub.profile(identify(req, res)), code = u.searchParams.get('room');
      if (code === null) return json(res, 200, indexBoot(me, u.searchParams.get('gone') ?? undefined));
      if (over(req, 'room', CODES)) return json(res, 429, { error: 'rate' });
      const boot = /^\d{4}$/.test(code) ? roomBoot(me, code) : null;
      if (!boot) charge(req, 'room');
      return boot ? json(res, 200, boot) : json(res, 404, { error: 'not_found' });
    }
    if (get && p === '/api/me') {
      const me = hub.profile(readSid(req.headers.cookie));
      return me ? json(res, 200, me) : json(res, 401, { error: 'no_profile' });
    }
    if (req.method === 'POST' && p === '/api/profile') return postProfile(req, res);
    if (req.method === 'POST' && p === '/api/rooms') return createRoom(req, res);
    // Вийти з кімнати з головної: як room.leave, лише для того, хто там учасник
    if (req.method === 'POST' && (m = p.match(/^\/api\/rooms\/(\d{4})\/leave$/))) {
      if (!sameOrigin(req)) return json(res, 403, { error: 'origin' });
      if (limited(req, 'leave', 30)) return json(res, 429, { error: 'rate' });
      const id = readSid(req.headers.cookie);
      return id && hub.leave(m[1], id) ? send(res, 204, '') : json(res, 404, { error: 'not_found' });
    }
    if (get && (m = p.match(/^\/api\/rooms\/(\d{4})$/))) {
      if (over(req, 'room', CODES)) return json(res, 429, { error: 'rate' });
      const r = hub.peek(m[1]);
      if (!r) charge(req, 'room');
      return r ? json(res, 200, { count: r.members.filter((x) => x.online).length }) : json(res, 404, { error: 'not_found' });
    }
    if (get && (m = p.match(/^\/r\/(\d{4})$/))) {
      // Той самий кошик, що й GET /api/rooms/:code: /r/ відповідає на те саме питання «чи є кімната»
      if (over(req, 'room', CODES)) return send(res, 429, S.codeTooMany);
      const boot = roomBoot(hub.profile(identify(req, res)), m[1]);
      if (!boot) {
        charge(req, 'room');
        return send(res, 302, '', TYPES['.txt'], 'no-store', { Location: `/?gone=${m[1]}` });
      }
      const page = read('room.html');
      // og:image та сама картинка зі знаком, що й на головній (v2 4.3)
      const image = read('index.html')?.match(/property="og:image" content="([^"]+)"/)?.[1];
      return html(req, res, page && renderRoom(page, boot, image ? absolute(req, image) : ''));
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

  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  server.on('upgrade', (req, socket, head) => {
    // URL.parse не кидає: кривий upgrade-запит без Origin інакше валив би весь процес
    const u = URL.parse(req.url ?? '/', 'http://localhost');
    if (u?.pathname !== '/ws' || !sameOrigin(req)) return socket.destroy();
    const code = u.searchParams.get('room') ?? '';
    wss.handleUpgrade(req, socket, head, (ws) => {
      // Кадр понад maxPayload чи кривий UTF-8: ws сам закриває сокет (1009/1007), а без слухача 'error' падав би весь процес
      ws.on('error', (e) => log('ws_error', { msg: e.message }));
      if (!/^\d{4}$/.test(code)) return ws.close(CLOSE.NO_ROOM);
      // Вхід того, хто ще не учасник, іде в той самий кошик кодів, що /r/:code (v2 4.7)
      try { hub.connect(ws, readSid(req.headers.cookie), code, { over: () => over(req, 'room', CODES), miss: () => charge(req, 'room') }); } catch (e) {
        log('error', { ev: 'connect', room: code, msg: (e as Error).message, stack: (e as Error).stack });
        ws.close(1011);
      }
    });
  });

  // Раз на хвилину: прострочені вікна лімітів; о 04:00 бекап VACUUM INTO. Кімнати видаляє сам hub (sweep, 2 год без людей)
  let lastDaily = '';
  const minute = setInterval(() => {
    const now = Date.now(), d = new Date(now), day = d.toDateString();
    for (const [k, h] of hits) if (h.reset <= now) hits.delete(k);
    if (d.getHours() !== 4 || day === lastDaily) return;
    lastDaily = day;
    try { db.daily(now); log('daily', {}); } catch (e) { log('error', { ev: 'daily', msg: (e as Error).message }); }
  }, 60_000);

  await new Promise<void>((ok) => server.listen(port, ok));
  const actual = (server.address() as AddressInfo).port;
  log('start', { port: actual, build: BUILD });
  return {
    port: actual,
    hub,
    async close() {
      clearInterval(minute);
      hub.stop();
      // Клієнтам, що не відповіли на close, даємо 1 с, далі рвемо. closeAllConnections рве й HTTP-з’єднання без жодного запиту
      // (preconnect браузера): closeIdleConnections їх не чіпає, і server.close() чекав би, поки браузер сам їх закриє
      const late = setTimeout(() => {
        wss.clients.forEach((ws) => ws.terminate());
        server.closeAllConnections();
      }, 1000);
      const closed = new Promise((ok) => server.close(ok));
      server.closeIdleConnections();
      await closed;
      clearTimeout(late);
      db.close();
      log('stop', {});
    },
  };
}

if (import.meta.main) {
  const srv = await start();
  // compose шле SIGTERM на деплої: bye і 1012 клієнтам, вони перепідключаються до нового контейнера
  for (const sig of ['SIGTERM', 'SIGINT'] as const) process.once(sig, () => srv.close().then(() => process.exit(0)));
}
