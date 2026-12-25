// HTTP-сервер (spec v2 4.3, v1 3.8, 3.10): static з dist, boot і OG, кімнати, профіль, ліміти, WebSocket, SIGTERM.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createReadStream, readdirSync, readFileSync, statSync } from 'node:fs';
import { pipeline } from 'node:stream';
import { extname, join, resolve, sep } from 'node:path';
import { randomInt } from 'node:crypto';
import { brotliCompressSync, constants as zc, gzipSync } from 'node:zlib';
import { WebSocketServer } from 'ws';
import { GAMES, GAME_IDS, READY, isGame, type GameId } from '../games/meta.ts';
import { codenames } from '../games/codenames/rules.ts';
import { masks } from '../games/masks/rules.ts';
import { doodle } from '../games/doodle/rules.ts';
import { witness } from '../games/witness/rules.ts';
import { whoami } from '../games/whoami/rules.ts';
import { battleship } from '../games/battleship/rules.ts';
import { makeDetective } from '../games/detective/rules.ts';
import { CLOSE, type Champ, type Film, type Friends, type IndexBoot, type Person, type ProfileUpdate, type RateRow, type RoomBoot, type UserId } from '../shared/protocol.ts';
import { COLORS, PATTERNS, SHAPES, type Avatar } from '../shared/avatar.ts';
import { S } from '../shared/strings/index.ts';
import { isCode, isRoomId } from '../shared/text.ts';
import { ProfileBody, SESSION_KEY, checkSid, newUserId, readSid, sidClear, sidCookie } from './auth.ts';
import { createGoogle, googleFromEnv, safeNext, type GoogleConf } from './google.ts';
import { warmAttr, injectBoot, renderRoom, type Preload } from './boot.ts';
import { openDb } from './db.ts';
import { EARLY_CSP } from './early.ts';
import { listen } from './listen.ts';
import { createHub, type Clock, type Defs } from './rooms.ts';
import { PRIVACY } from './privacy.ts';
import { CARD_PATH, cardsDir, devCard, listCards } from './cards.ts';

const DIST = resolve(import.meta.dirname, '../../dist');
// Живих кімнат у пам’яті одного процесу; на більшому сервері власник піднімає змінною (council fable 5.1)
const MAX_ROOMS = Number(process.env.MAX_ROOMS) || 300;
// CSRF і CSP від однієї адреси: Origin має збігатися з PUBLIC_URL (слеш у кінці відкидаємо). Без PUBLIC_URL (локально) порівнюємо
// з Host цього ж запиту, але за NPM з TLS браузер шле https-origin, тож у проді без PUBLIC_URL кожен POST і /ws мовчки давав би 403
const ORIGIN = process.env.PUBLIC_URL?.replace(/\/+$/, '') || undefined;
if (process.env.NODE_ENV === 'production' && !ORIGIN) throw new Error('PUBLIC_URL обов’язковий у проді, див. .env.example');
// Сокет на тому самому хості, що й сторінка: connect-src з PUBLIC_URL, тож переїзд на інший домен не ламає /ws (council N F)
const WS_ORIGIN = ORIGIN ? ORIGIN.replace(/^http/, 'ws') : '';
// Серверний реєстр правил; тести передають власний через start({ games }). Колода Змовника з теки в dataDir.
// Лише ігри зі статусом ready: гра «скоро» з правилами в реєстрі однаково не обирається (room.pick відмовляє грі поза реєстром).
const defsFor = (dataDir: string): Defs => {
  const all: Defs = { codenames, masks, whoami, doodle, witness, battleship, detective: makeDetective(() => listCards(cardsDir(dataDir))) };
  return Object.fromEntries(Object.entries(all).filter(([id]) => READY.includes(id as GameId)));
};

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.m4a': 'audio/mp4',
};
const SECURITY = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self' " + EARLY_CSP + "; img-src 'self' data:; " +
    `connect-src 'self'${WS_ORIGIN && ` ${WS_ORIGIN}`}; style-src 'self' 'unsafe-inline'; font-src 'self'; ` +
    "frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
};
const IMMUTABLE = 'public, max-age=31536000, immutable';

const textCache = new Map<string, string | null>();
const read = (rel: string) => {
  if (!textCache.has(rel)) {
    try { textCache.set(rel, readFileSync(join(DIST, rel), 'utf8')); } catch { textCache.set(rel, null); }
  }
  return textCache.get(rel) ?? null;
};
const BUILD = read('build.txt')?.trim() ?? 'dev';
const PRELOAD: { entry?: Record<string, Preload>; games: Partial<Record<GameId, Preload>> } = (() => {
  try { return JSON.parse(read('preload.json') ?? '{}'); } catch { return { games: {} }; }
})();
const WARM = warmAttr(read('index.html') ?? '', read('room.html') ?? '', PRELOAD);
const OG_IMAGE = read('index.html')?.match(/property="og:image" content="([^"]+)"/)?.[1];
const log = (ev: string, data?: { rooms?: number; port?: number; build?: string }) => console.log(JSON.stringify({ ts: Date.now(), ev, ...data }));

function send(res: ServerResponse, status: number, body: string | Buffer, type = TYPES['.txt'], cache = 'no-store', extra: Record<string, string> = {}) {
  const buf = typeof body === 'string' ? Buffer.from(body) : body;
  res.writeHead(status, { ...SECURITY, 'Content-Type': type, 'Content-Length': buf.length, 'Cache-Control': cache, ...extra }).end(buf);
}
const json = (res: ServerResponse, status: number, data: unknown) => send(res, status, JSON.stringify(data), TYPES['.json']);

// Стиснення (br пріоритетний, далі gzip) робить сам Node: nginx лише проксує (docs/deploy.md).
// Статика з dist/ кешується в пам’яті лише за білим списком файлів на старті (404 ніколи не кешуються), HTML стискається динамічно.
const COMPRESS = /\.(html|js|css|svg|json|txt|webmanifest)$/;
const VARY = { Vary: 'Accept-Encoding' };
const BR_FAST = { params: { [zc.BROTLI_PARAM_QUALITY]: 4, [zc.BROTLI_PARAM_MODE]: zc.BROTLI_MODE_TEXT } };

/** Розбір Accept-Encoding (RFC 9110 §12.5.3): враховує q-значення, q=0 («заборонено»), identity і `*`.
 *  За рівного q пріоритет: br → gzip → identity (null). Повертає false, коли жоден доступний варіант не прийнятний (406). */
export function pickEncoding(header: string | string[] | undefined, avail: { br: boolean; gzip: boolean } = { br: true, gzip: true }): 'br' | 'gzip' | null | false {
  const raw = Array.isArray(header) ? header.join(',') : (header ?? '');
  if (!raw.trim()) return null;
  const q = new Map<string, number>();
  for (const part of raw.split(',')) {
    const [rawName, ...params] = part.split(';');
    const name = rawName.trim().toLowerCase();
    if (!name) continue;
    let val = 1, ok = true;
    for (const param of params) {
      if (!/^\s*q\s*=/i.test(param)) continue;
      const m = /^\s*q\s*=\s*(1(?:\.0{0,3})?|0(?:\.\d{0,3})?)\s*$/i.exec(param);
      if (!m) { ok = false; break; }
      val = Number(m[1]);
    }
    if (!ok) continue;
    const key = name === 'x-gzip' ? 'gzip' : name;
    q.set(key, val);
  }
  const star = q.get('*');
  const qOf = (name: 'br' | 'gzip' | 'identity') => {
    const v = q.get(name);
    if (v !== undefined) return v;
    if (star !== undefined) return star;
    return name === 'identity' ? 0.0001 : 0;
  };
  const candidates: Array<{ enc: 'br' | 'gzip' | null; q: number }> = [];
  if (avail.br) candidates.push({ enc: 'br', q: qOf('br') });
  if (avail.gzip) candidates.push({ enc: 'gzip', q: qOf('gzip') });
  candidates.push({ enc: null, q: qOf('identity') });
  let best: { enc: 'br' | 'gzip' | null; q: number } | null = null;
  for (const c of candidates) {
    if (c.q > 0 && (!best || c.q > best.q)) best = c;
  }
  return best ? best.enc : false;
}

// Сторінки несуть boot цього гостя (кімната, нік): no-store, щоб «назад» не показав збережену копію без кімнати (скрін власника 06.12)
function html(req: IncomingMessage, res: ServerResponse, body: string | null) {
  if (!body) return notFound(res);
  const enc = pickEncoding(req.headers['accept-encoding'], { br: true, gzip: true });
  if (enc === false) return send(res, 406, '', TYPES['.txt'], 'no-store', VARY);
  if (enc === 'br') return send(res, 200, brotliCompressSync(body, BR_FAST), TYPES['.html'], 'no-store', { ...VARY, 'Content-Encoding': 'br' });
  if (enc === 'gzip') return send(res, 200, gzipSync(body), TYPES['.html'], 'no-store', { ...VARY, 'Content-Encoding': 'gzip' });
  send(res, 200, body, TYPES['.html'], 'no-store', VARY);
}
// 404: один рядок і локап додому, без пояснень, куди йти далі. Кольори й шрифти «Іскри» (agent/design/v2/tokens.css).
const NOT_FOUND = '<!doctype html><html lang="uk"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<meta name="robots" content="noindex"><meta name="theme-color" content="#0a0a0d"><title>коробка</title>' +
  '<style>@font-face{font-family:U;src:url(/fonts/unbounded.v1.woff2);font-display:swap}@font-face{font-family:O;src:url(/fonts/onest.v1.woff2);font-display:swap}' +
  'body{margin:0;min-height:100svh;display:grid;place-content:center;padding:16px;box-sizing:border-box;background:#0a0a0d;color:#f3f1ec;text-align:center}' +
  'main{display:grid;gap:16px;justify-items:center}a{font:600 32px/1 U,sans-serif;color:inherit;text-decoration:none;padding:6px 8px}h1{margin:0;font:500 18px/1.3 O,sans-serif;color:#a3a2ad}</style>' +
  `<main><a href="/" aria-label="${S.homeAria}">коробка</a><h1>${S.notFound}</h1></main>`;
const notFound = (res: ServerResponse) => send(res, 404, NOT_FOUND, TYPES['.html'], 'no-cache');

// X-Real-IP ставить NPM. Віримо йому лише від адреси проксі: за замовчуванням loopback чи docker bridge (172.16/12), інший проксі
// на іншому хості задає TRUST_PROXY регуляркою адреси (council neon 5.1), інакше беремо адресу сокета.
const PROXY = process.env.TRUST_PROXY ? new RegExp(process.env.TRUST_PROXY) : /^(::ffff:)?(127\.|172\.(1[6-9]|2\d|3[01])\.)|^::1$/;
function clientIp(req: IncomingMessage) {
  const addr = req.socket.remoteAddress ?? '';
  const real = req.headers['x-real-ip'];
  return PROXY.test(addr) && typeof real === 'string' && real ? real : addr;
}

function sameOrigin(req: IncomingMessage) {
  const ok = req.headers.origin === (ORIGIN ?? `http://${req.headers.host}`);
  if (!ok) log('origin_rejected');
  return ok;
}
/** Абсолютна адреса для OG: Discord не розгортає відносні. Host без PUBLIC_URL беремо, лише якщо він схожий на хост. */
function absolute(req: IncomingMessage, path: string) {
  const host = String(req.headers.host ?? '');
  return (ORIGIN ?? (/^[\w.:-]+$/.test(host) ? `http://${host}` : '')) + path;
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

export type Asset = { raw: Buffer; br: Buffer | null; gz: Buffer | null; type: string; cache: string };
const BLOCKED_EXT = new Set(['.html', '.br', '.gz']);

/** Білий список статичних файлів у root на старті: HTML, .br/.gz і preload.json не віддаємо напряму, 404 не кешуються. */
export function scanDist(root: string): Set<string> {
  const files = new Set<string>();
  const walk = (dir: string) => {
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) {
        if (BLOCKED_EXT.has(extname(e.name)) || full === join(root, 'preload.json')) continue;
        files.add(full);
      }
    }
  };
  walk(root);
  return files;
}

/** Кеш статики обмежений білим списком файлів root: випадкові 404 не створюють записів у пам’яті. */
export function createStaticCache(root: string) {
  const allowed = scanDist(root);
  const cache = new Map<string, Asset>();
  const get = (pathname: string): Asset | null => {
    let p: string;
    try { p = decodeURIComponent(pathname); } catch { return null; }
    if (p.includes('\0')) return null;
    const file = resolve(root, '.' + p);
    if (!file.startsWith(root + sep) || !allowed.has(file)) return null;
    const hit = cache.get(file);
    if (hit) return hit;
    let raw: Buffer;
    try { raw = readFileSync(file); } catch { return null; }
    const readOpt = (ext: string) => { try { return readFileSync(file + ext); } catch { return null; } };
    let br: Buffer | null = null, gz: Buffer | null = null;
    if (COMPRESS.test(file)) {
      br = readOpt('.br') ?? (raw.length >= 256 ? brotliCompressSync(raw, BR_FAST) : null);
      gz = readOpt('.gz') ?? (raw.length >= 256 ? gzipSync(raw) : null);
      if (br && br.length >= raw.length) br = null;
      if (gz && gz.length >= raw.length) gz = null;
    }
    const immutable = /^\/(assets|fonts|img)\//.test(p) || /\.v\d+\.\w+$/.test(p);
    const a: Asset = { raw, br, gz, type: TYPES[extname(file)] ?? 'application/octet-stream', cache: immutable ? IMMUTABLE : 'no-cache' };
    cache.set(file, a);
    return a;
  };
  return { get, allowed, size: () => cache.size };
}

const staticCache = createStaticCache(DIST);
export const staticCacheSize = () => staticCache.size();

/** Картка колоди: /cards/v1/0001.webp з теки (cards.ts), /cards/dev/001.svg заглушка поза продом. Імена незмінні, тож кеш довгий. */
function serveCard(req: IncomingMessage, res: ServerResponse, p: string, dataDir: string) {
  const rel = p.slice('/cards/'.length);
  if (!CARD_PATH.test(rel)) return notFound(res);
  if (rel.startsWith('dev/')) {
    if (process.env.NODE_ENV === 'production') return notFound(res);
    const n = Number(rel.slice(4, 7));
    if (n < 1 || n > 120) return notFound(res);
    return send(res, 200, devCard(n), TYPES['.svg'], IMMUTABLE);
  }
  const file = join(cardsDir(dataDir), rel.slice(3));
  let size: number;
  try { const st = statSync(file); if (!st.isFile()) return notFound(res); size = st.size; } catch { return notFound(res); }
  res.writeHead(200, { ...SECURITY, 'Content-Type': TYPES['.webp'], 'Cache-Control': IMMUTABLE, 'Content-Length': size });
  if (req.method === 'HEAD') return res.end();
  pipeline(createReadStream(file), res, () => {});
}

function serveStatic(req: IncomingMessage, res: ServerResponse, pathname: string) {
  const a = staticCache.get(pathname);
  if (!a) return notFound(res);
  const enc = pickEncoding(req.headers['accept-encoding'], { br: !!a.br, gzip: !!a.gz });
  if (enc === false) return send(res, 406, '', TYPES['.txt'], 'no-store', VARY);
  const chosen = enc === 'br' ? { buf: a.br!, enc: 'br' } : enc === 'gzip' ? { buf: a.gz!, enc: 'gzip' } : { buf: a.raw, enc: null };
  res.writeHead(200, { ...SECURITY, ...VARY, 'Content-Type': a.type, 'Content-Length': chosen.buf.length, 'Cache-Control': a.cache,
    ...(chosen.enc ? { 'Content-Encoding': chosen.enc } : {}) });
  if (req.method === 'HEAD') return res.end();
  res.end(chosen.buf);
}

/** Сервер на port (0 = будь-який вільний) з БД у dataDir. close() шле bye і 1012 сокетам і закриває БД (SIGTERM, тести).
 *  clock: час кімнат (тести рухають його явно), hub: кімнати для перевірок у тестах. */
export async function start({ port = Number(process.env.PORT ?? 3000), dataDir = process.env.DATA_DIR ?? 'data', games = defsFor(dataDir), hostGrace = undefined as number | undefined, resume = undefined as number | undefined, touchEvery = undefined as number | undefined, clock = undefined as Clock | undefined,
  /** Генератор кодів кімнат: тести перевидають той самий код. */
  codes = undefined as (() => string) | undefined,
  /** Вхід Google: з env (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, PUBLIC_URL) або null без входу. Тести дають підставного провайдера;
   *  без publicUrl адреса повернення http://127.0.0.1:<порт> цього ж сервера. */
  google = googleFromEnv() as (Omit<GoogleConf, 'publicUrl'> & { publicUrl?: string }) | null } = {}) {
  const db = openDb(dataDir);
  const hub = createHub(db, games, log, BUILD, { hostGrace, resume, touchEvery, clock, codes });
  let oidc: ReturnType<typeof createGoogle> | null = null;   // після listen: тестовий сервер знає свій порт лише тоді

  /** sid з cookie або новий (v1 р. 8): рядок users з’являється лише з першим POST /api/profile. Гість, чиє злиття з акаунтом
   *  чекало кінця партії: тут воно повторюється, і вдале дає браузеру sid акаунта (сокети hub уже переписав). */
  function identify(req: IncomingMessage, res: ServerResponse): UserId {
    const sid = checkSid(req.headers.cookie), id = sid?.id;
    if (id) {
      const acc = db.pendingOf(id);
      if (acc && hub.merge(id, acc) === 'done') {
        res.setHeader('Set-Cookie', sidCookie(acc));
        log('google_merged');
        return acc;
      }
      // підписаний старим секретом (ротація): той самий userId, підпис новим
      if (sid.stale) res.setHeader('Set-Cookie', sidCookie(id));
      return id;
    }
    const fresh = newUserId();
    res.setHeader('Set-Cookie', sidCookie(fresh));
    return fresh;
  }
  const randomAvatar = (): Avatar => ({ c: COLORS[randomInt(COLORS.length)], s: SHAPES[randomInt(SHAPES.length)], p: PATTERNS[randomInt(PATTERNS.length)] });
  /** Успішний вхід Google (product-v3 розділ 2): перший вхід робить поточного гостя акаунтом з тим самим userId; наявний акаунт
   *  забирає гостя (злиття, або відкладене до кінця партії, тоді браузер лишається гостем). Інший акаунт у цьому браузері просто
   *  змінюється на цей: два акаунти не зливаємо. Новий Google у браузері, де вже інший акаунт, це новий userId: акаунт не
   *  віддає свою історію чужому Google (рев’ю #35). Гість, що чекав злиття з іншим акаунтом, обрав цей: чекання знято. */
  function signIn(sub: string, cur: UserId | null): UserId {
    const acc = db.byGoogle(sub), now = Date.now();
    const guest = cur && db.getUser(cur);
    if (!acc) {
      const own = guest && !db.isAccount(cur!) ? cur! : null;
      const id = own ?? newUserId();
      if (own) db.dropPending(own);
      else db.putUser({ id, name: '', avatar: randomAvatar() }, now);
      db.setGoogle(sub, id);
      hub.signedIn(id);
      log('google_linked');
      return id;
    }
    if (!guest || cur === acc || db.isAccount(cur!)) return acc;
    if (hub.merge(cur!, acc) === 'done') { log('google_merged', {}); return acc; }
    db.setPending(cur!, acc, now);
    log('google_pending', {});
    return cur!;
  }
  const authOf = (id: UserId | null): IndexBoot['auth'] =>
    !oidc ? 'off' : !id ? 'guest' : db.isAccount(id) ? 'account' : db.pendingOf(id) ? 'pending' : 'guest';
  const person = (id: UserId): Person | null => { const p = hub.profile(id); return p && { id, name: p.name, avatar: p.avatar }; };
  /** Рейтинг серед мене й друзів за кожною грою (model розділ 2): перемоги, партії, рівні перемоги дають спільне місце. */
  function rating(me: UserId, friends: UserId[]): Friends['rating'] {
    const out: Friends['rating'] = {};
    const rows = db.rating([me, ...friends]);
    for (const game of Object.keys(GAMES) as (keyof typeof GAMES)[]) {
      const list = rows.filter((r) => r.game === game).flatMap((r) => { const p = person(r.id); return p ? [{ ...p, wins: r.wins, plays: r.plays, me: r.id === me }] : []; });
      if (!list.length) continue;
      list.sort((a, b) => b.wins - a.wins || b.plays - a.plays || a.name.localeCompare(b.name, 'uk'));
      out[game] = list.map((r) => ({ ...r, place: 1 + list.filter((x) => x.wins > r.wins).length })) satisfies RateRow[];
    }
    return out;
  }
  function friendsOf(me: UserId): Friends {
    const rows = db.friendsOf(me), known = new Set(rows.map((r) => r.id));
    const pick = (f: (r: (typeof rows)[number]) => boolean) => rows.filter(f).flatMap((r) => person(r.id) ?? []);
    const ok = pick((r) => !!r.ok), on = hub.present(ok.map((f) => f.id));
    // хто на зв’язку, нагорі: у кімнаті, далі на головній, далі решта (у порядку дружби)
    const rank = (id: UserId) => { const o = on.get(id); return o === 'room' ? 0 : o === 'site' ? 1 : 2; };
    const friends = ok.map((f) => (on.has(f.id) ? { ...f, on: on.get(f.id) } : f)).sort((a, b) => rank(a.id) - rank(b.id));
    const played = db.coPlayers(me).filter((x) => !known.has(x.id) && db.isAccount(x.id)).flatMap((x) => person(x.id) ?? []);
    const history = db.history(me).flatMap((m) => (isGame(m.game) ? [{ game: m.game, at: m.at, won: !!m.won, place: m.place, players: m.players }] : []));
    return { friends, incoming: pick((r) => !r.ok && r.asker !== me), outgoing: pick((r) => !r.ok && r.asker === me), played, rating: rating(me, friends.map((f) => f.id)), history };
  }
  /** Чемпіони на плитках ігор: акаунт бачить перше місце серед себе й друзів, гість переможців цього вечора. */
  function champs(me: UserId | null, room: ReturnType<typeof hub.peek>, rate: Friends['rating'] | null): IndexBoot['champs'] {
    const out: IndexBoot['champs'] = {};
    if (rate) {
      for (const [game, rows] of Object.entries(rate) as [keyof typeof GAMES, RateRow[]][]) {
        const top = rows.filter((r) => r.place === 1 && r.wins > 0).slice(0, 3);
        if (top.length) out[game] = top.map(({ name, avatar, wins, me: mine }) => ({ name, avatar, wins, me: mine }));
      }
      return out;
    }
    if (!room) return out;
    const names = new Map(room.members.map((m) => [m.id, m]));
    for (const game of Object.keys(GAMES) as (keyof typeof GAMES)[]) {
      const wins = new Map<UserId, number>();
      for (const m of room.evening) if (m.game === game) for (const w of m.winners) wins.set(w, (wins.get(w) ?? 0) + 1);
      const best = Math.max(0, ...wins.values());
      const top: Champ[] = [...wins].filter(([id, n]) => n === best && best > 0 && names.has(id)).slice(0, 3)
        .map(([id, n]) => ({ name: names.get(id)!.name, avatar: names.get(id)!.avatar, wins: n, me: id === me }));
      if (top.length) out[game] = top;
    }
    return out;
  }
  /** Плівка вечора під плитою гри (прототип home-pitch/zrist-v2, stripesHtml): рядок кольорів переможців на кожну партію вечора
   *  цієї гри в чинній кімнаті; в акаунта зверху смуга рейтингу серед мене й друзів (колір, перемоги). Лише кольори фішок. */
  function film(room: ReturnType<typeof hub.peek>, rate: Friends['rating'] | null): IndexBoot['film'] {
    const out: IndexBoot['film'] = {};
    const colors = new Map(room?.members.map((m) => [m.id, m.avatar.c]));
    for (const game of GAME_IDS) {
      const rows = (room?.evening ?? []).filter((m) => m.game === game && m.winners.length)
        .map((m) => [...new Set(m.winners)].flatMap((w) => colors.get(w) ?? []));
      const band = (rate?.[game] ?? []).filter((r) => r.wins > 0).map((r) => ({ c: r.avatar.c, n: r.wins }));
      const f: Film = { rows: rows.filter((r) => r.length) };
      if (band.length > 1) f.band = band;   // смуга з одного кольору нічого не порівнює
      if (f.rows.length || f.band) out[game as GameId] = f;
    }
    return out;
  }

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
  const backRoom = (me: NonNullable<ReturnType<typeof hub.profile>>) => {
    for (const { id } of db.userRooms(me.id)) {
      const r = hub.peek(id);
      if (r) return r;
    }
    return null;
  };
  const indexBoot = (id: UserId | null, gone?: string | null): IndexBoot => {
    const me = hub.profile(id), r = me ? backRoom(me) : null;
    if (id) hub.visit(id);   // головна: «на сайті» для друзів (присутність без сокета)
    const rows = id && db.isAccount(id) ? db.friendsOf(id) : null, asks = rows?.filter((x) => !x.ok && x.asker !== id).length;
    const rate = rows && rating(id!, rows.filter((x) => x.ok).map((x) => x.id));
    return {
      me,
      room: r && {
        id: r.id, code: r.code, game: r.game, pick: r.pick, host: r.members.some((m) => m.host && m.id === me!.id), owner: r.owner === me!.id,
        members: r.members.map(({ id: m, name, avatar, online, wins, won, host }) => ({ id: m, name, avatar, online, wins, won, host, me: m === me!.id })),
      },
      // ?gone без цифр: закрита кімната з новим id; цифри лише в старого цифрового посилання
      ...(gone != null && !r ? { gone: isCode(gone) ? gone : '' } : {}),
      auth: authOf(id),
      ...(asks ? { asks } : {}),
      champs: champs(id, r, rate),
      film: film(r, rate),
    };
  };
  const roomBoot = (me: ReturnType<typeof hub.profile>, id: string): { boot: RoomBoot; pick: GameId } | null => {
    const r = hub.peek(id);
    return r && {
      boot: { me, id, code: r.code, game: r.game, startedAt: r.startedAt, now: Date.now(), present: r.members.filter((m) => m.online).map(({ name, avatar, host }) => ({ name, avatar, host })) },
      pick: r.pick,
    };
  };

  async function createRoom(req: IncomingMessage, res: ServerResponse) {
    if (!sameOrigin(req)) return json(res, 403, { error: 'origin' });
    if (limited(req, 'rooms', 10)) return json(res, 429, { error: 'rate' });
    if (hub.live.size >= MAX_ROOMS) return json(res, 503, { error: 'full' });
    // Тіло необов’язкове: { game } з головної (тап по грі створює кімнату з нею, product-v3 розділ 3). Невідома чи не готова гра
    // дає першу готову: кімната однаково відкриється, а гру можна змінити в підготовці
    let want: unknown;
    try { want = ((await readJson(req, 256, true)) as { game?: unknown } | null)?.game; } catch { return json(res, 400, { error: 'bad_request' }); }
    const pick = isGame(want) && READY.includes(want) && games[want] ? want : READY.find((g) => games[g]) ?? GAME_IDS[0];
    // Колізію коду ловить UNIQUE; 50 промахів поспіль означає, що вільних кодів майже немає
    const made = hub.create(identify(req, res), pick);
    if (!made) return json(res, 503, { error: 'full' });
    log('room_created');
    json(res, 201, made);
  }

  async function postProfile(req: IncomingMessage, res: ServerResponse) {
    if (!sameOrigin(req)) return json(res, 403, { error: 'origin' });
    // уся компанія за одним домашнім IP, а шторка вигляду шле кожен тап: 16 людей раз на 2 с це 480
    if (limited(req, 'profile', 600)) return json(res, 429, { error: 'rate' });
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
      const boot = indexBoot(identify(req, res), u.searchParams.get('gone'));
      return html(req, res, page && injectBoot(page.replace(/(property="og:image" content=")\//, (_, a) => a + absolute(req, '/')), boot, WARM));
    }
    // Fallback boot для dev (HTML віддає Vite) і bfcache: той самий JSON, що й у сторінці; ?room=<id> дає boot кімнати
    if (get && p === '/api/boot') {
      const id = identify(req, res), me = hub.profile(id), room = u.searchParams.get('room');
      if (room === null) return json(res, 200, indexBoot(id, u.searchParams.get('gone')));
      if (over(req, 'room', CODES)) return json(res, 429, { error: 'rate' });
      const found = isRoomId(room) ? roomBoot(me, room) : null;
      if (!found) charge(req, 'room');
      return found ? json(res, 200, found.boot) : json(res, 404, { error: 'not_found' });
    }
    if (get && p === '/api/me') {
      const me = hub.profile(readSid(req.headers.cookie));
      return me ? json(res, 200, me) : json(res, 401, { error: 'no_profile' });
    }
    if (req.method === 'POST' && p === '/api/profile') return postProfile(req, res);
    // ---------- Google (home-final PR 2): без налаштування маршрутів немає ----------
    if (get && p === '/auth/google') {
      if (!oidc) return notFound(res);
      if (limited(req, 'auth', 20)) return send(res, 429, '');
      const { location, cookie } = oidc.start(u.searchParams.get('next'), Date.now());
      return send(res, 302, '', TYPES['.txt'], 'no-store', { Location: location, 'Set-Cookie': cookie });
    }
    if (get && p === '/auth/google/callback') {
      if (!oidc) return notFound(res);
      if (limited(req, 'auth', 20)) return send(res, 429, '');
      const r = await oidc.finish(u.searchParams, req.headers.cookie, Date.now());
      const cookies = [oidc.clear];
      if ('sub' in r) {
        const cur = readSid(req.headers.cookie);
        const id = signIn(r.sub, cur);
        cookies.push(sidCookie(id));   // sid наново після входу, навіть той самий id
      } else log('google_failed');
      res.setHeader('Set-Cookie', cookies);
      return send(res, 302, '', TYPES['.txt'], 'no-store', { Location: safeNext(r.next) });
    }
    if (req.method === 'POST' && p === '/auth/logout') {
      if (!sameOrigin(req)) return json(res, 403, { error: 'origin' });
      return send(res, 204, '', TYPES['.txt'], 'no-store', { 'Set-Cookie': sidClear });
    }
    if (p === '/api/friends' || p.startsWith('/api/friends/')) {
      const me = readSid(req.headers.cookie);
      if (!oidc || !me || !db.isAccount(me)) return json(res, 401, { error: 'no_account' });
      if (get && p === '/api/friends') return json(res, 200, friendsOf(me));
      if (req.method !== 'POST') return json(res, 404, { error: 'not_found' });
      if (!sameOrigin(req)) return json(res, 403, { error: 'origin' });
      if (limited(req, 'friends', 60)) return json(res, 429, { error: 'rate' });
      let other: unknown;
      try { other = (await readJson(req, 256) as { id?: unknown }).id; } catch { return json(res, 400, { error: 'bad_request' }); }
      if (typeof other !== 'string' || other === me || !db.isAccount(other)) return json(res, 400, { error: 'bad_request' });
      const now = Date.now(), row = db.friend(me, other);
      let ok = false;
      if (p === '/api/friends/ask') {
        // запит лише після спільної завершеної партії; зустрічний запит означає згоду
        if (row && !row.ok && row.asker === other) ok = !!db.acceptFriend(me, other, now);
        else ok = !row && db.sharedMatch(me, other) && !!db.askFriend(me, other, now);
      } else if (p === '/api/friends/accept') ok = !!db.acceptFriend(me, other, now);
      else if (p === '/api/friends/drop') ok = !!db.dropFriend(me, other);
      else return json(res, 404, { error: 'not_found' });
      if (ok) hub.befriended(other);
      return ok ? json(res, 200, friendsOf(me)) : json(res, 409, { error: 'conflict' });
    }
    if (req.method === 'POST' && p === '/api/rooms') return createRoom(req, res);
    // Вийти з кімнати з головної: як room.leave, лише для того, хто там учасник
    if (req.method === 'POST' && (m = p.match(/^\/api\/rooms\/([A-Za-z0-9]{4,24})\/leave$/))) {
      if (!sameOrigin(req)) return json(res, 403, { error: 'origin' });
      if (limited(req, 'leave', 30)) return json(res, 429, { error: 'rate' });
      const id = readSid(req.headers.cookie);
      return id && hub.leave(m[1], id) ? send(res, 204, '') : json(res, 404, { error: 'not_found' });
    }
    // Меню гравця й «Грати» з головної (передати керування, прибрати, обрати гру): ті самі правила, що й room.* із сокета
    if (req.method === 'POST' && (m = p.match(/^\/api\/rooms\/([A-Za-z0-9]{4,24})\/(crown|kick|pick)$/))) {
      if (!sameOrigin(req)) return json(res, 403, { error: 'origin' });
      if (limited(req, 'manage', 30)) return json(res, 429, { error: 'rate' });
      const id = readSid(req.headers.cookie);
      let body: { user?: unknown; game?: unknown; go?: unknown };
      try { body = (await readJson(req, 256)) as typeof body; } catch { return json(res, 400, { error: 'bad_request' }); }
      const { user, game, go } = body ?? {};
      if (!id) return json(res, 400, { error: 'bad_request' });
      let err: string | null;
      if (m[2] === 'pick') {
        // гра поза маніфестом, не готова чи без правил у реєстрі цього сервера: запит хибний, а не відмова кімнати
        if (!isGame(game) || !READY.includes(game) || !games[game]) return json(res, 400, { error: 'bad_request' });
        err = hub.manage(m[1], id, { t: 'room.pick', game });
        if (err === null && go === true) hub.gather(m[1], id);
      } else {
        if (typeof user !== 'string' || user.length > 64) return json(res, 400, { error: 'bad_request' });
        err = hub.manage(m[1], id, { t: m[2] === 'crown' ? 'room.crown' : 'room.kick', user });
      }
      return err === null ? send(res, 204, '') : json(res, err === 'NO_ROOM' ? 404 : 409, { error: err });
    }
    // Код з головної: id чинної кімнати (посилання й сокет живуть на ньому), скільки на зв’язку і чи є місце
    if (get && (m = p.match(/^\/api\/rooms\/(\d+)$/)) && isCode(m[1])) {
      if (over(req, 'room', CODES)) return json(res, 429, { error: 'rate' });
      const found = hub.find(m[1]), r = found ? hub.peek(found) : null;
      if (!r) charge(req, 'room');
      return r ? json(res, 200, { id: r.id, count: r.members.filter((x) => x.online).length, full: r.full }) : json(res, 404, { error: 'not_found' });
    }
    if (get && (m = p.match(/^\/r\/([A-Za-z0-9]{4,24})$/))) {
      // Лише за id: код чужої нової кімнати старе посилання не відкриє. Той самий кошик, що й код: те саме питання «чи є кімната»
      if (over(req, 'room', CODES)) return send(res, 429, S.codeTooMany);
      const found = roomBoot(hub.profile(identify(req, res)), m[1]);
      if (!found) {
        charge(req, 'room');
        return send(res, 302, '', TYPES['.txt'], 'no-store', { Location: `/?gone=${isCode(m[1]) ? m[1] : ''}` });
      }
      const page = read('room.html'), game = found.boot.game ?? found.pick;
      const pre = PRELOAD.games?.[game];
      return html(req, res, page && renderRoom(page, found.boot, OG_IMAGE ? absolute(req, OG_IMAGE) : '', pre, game, PRELOAD.entry?.[found.boot.me ? 'main' : 'invite']));
    }
    if (get && (m = p.match(/^\/rules\/(\w+)$/)) && isGame(m[1])) {
      const page = read('index.html');
      const boot = indexBoot(identify(req, res));
      const title = `коробка · ${S.rules}: ${GAMES[m[1]].title}`;
      const rendered = page && injectBoot(
        page.replace(/<title>[^<]*<\/title>/, () => `<title>${title}</title>`)
          .replace(/(property="og:image" content=")\//, (_, a) => a + absolute(req, '/')),
        boot,
      );
      return html(req, res, rendered);
    }
    if (get && p === '/privacy') return html(req, res, PRIVACY);
    if (p.startsWith('/api/')) return json(res, 404, { error: 'not_found' });
    if (get && p.startsWith('/cards/')) return serveCard(req, res, p, dataDir);
    if (get) return serveStatic(req, res, p);
    send(res, 405, '', TYPES['.txt'], 'no-store', { Allow: 'GET, HEAD' });
  }

  const server = createServer((req, res) => {
    route(req, res).catch(() => {
      log('http_error');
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
    const home = u.searchParams.get('home') === '1' && (u.searchParams.get('signals') === '1' ? 'signals' : true);
    wss.handleUpgrade(req, socket, head, (ws) => {
      // Кадр понад maxPayload чи кривий UTF-8: ws сам закриває сокет (1009/1007), а без слухача 'error' падав би весь процес
      ws.on('error', () => log('ws_error'));
      if (!isRoomId(code)) return ws.close(CLOSE.NO_ROOM);
      // Вхід того, хто ще не учасник, іде в той самий кошик кодів, що /r/:code (v2 4.7)
      try { hub.connect(ws, readSid(req.headers.cookie), code, { over: () => over(req, 'room', CODES), miss: () => charge(req, 'room') }, home, u.searchParams.get('v') === '2'); } catch {
        log('connect_error');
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
    try { db.daily(now); log('daily'); } catch { log('daily_error'); }
  }, 60_000);

  await listen(server, port);
  const actual = (server.address() as AddressInfo).port;
  if (google) oidc = createGoogle({ ...google, publicUrl: google.publicUrl || `http://127.0.0.1:${actual}` }, SESSION_KEY);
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
