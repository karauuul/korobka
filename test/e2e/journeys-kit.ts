// Кіт подорожей (бриф t3/journeys): кілька людей у кімнаті, кожна це контекст браузера з власною адресою й кукою, а ще той самий
// акаунт сирим сокетом (друга «вкладка»): ним зручно робити ходи, поки сторінки перевіряють, що бачать усі. Сервер у процесі тесту,
// тож стан гри видно напряму (srv.hub). Кожна сторінка збирає помилки (pageerror, console.error) і сирі кадри сокета кімнати:
// прихованого в них не має бути на жодному кроці, і на переходах (перепідключення, вхід посеред партії, «Ще раз») теж.
import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { start } from '../../src/server/main.ts';
import type { GameId } from '../../src/games/meta.ts';
import { reader } from '../../src/shared/delta.ts';
import type { RoomView, ServerMsg } from '../../src/shared/protocol.ts';
import type { View as BsView } from '../../src/games/battleship/types.ts';
import type { View as CnView } from '../../src/games/codenames/types.ts';
import type { View as DcView } from '../../src/games/detective/types.ts';
import type { View as DlView } from '../../src/games/doodle/types.ts';
import type { View as MkView } from '../../src/games/masks/types.ts';
import type { View as WhView } from '../../src/games/whoami/types.ts';
import type { View as WtView } from '../../src/games/witness/types.ts';
import { offlineable } from './support.ts';

export type Srv = Awaited<ReturnType<typeof start>>;
export type World = { srv: Srv; base: string; dataDir: string; close: () => Promise<void> };

/** Свій сервер і тимчасова БД; hostGrace короткий, щоб корона переходила без 30 с чекання. */
export async function world(opts: Pick<NonNullable<Parameters<typeof start>[0]>, 'hostGrace' | 'google'> = {}): Promise<World> {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-jr-'));
  const srv = await start({ port: 0, dataDir, ...opts });
  return { srv, base: `http://localhost:${srv.port}`, dataDir, close: async () => { await srv.close(); rmSync(dataDir, { recursive: true, force: true }); } };
}

// Помилки, яких сторінка не винна: обрив мережі в тесті, сокет, що рветься під час перезавантаження
const BENIGN = /ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|WebSocket connection to .* failed|net::ERR_ABORTED|Failed to load resource: net::ERR_FAILED/;

export type Person = {
  name: string; ctx: BrowserContext; page: Page; id: string;
  errors: string[]; frames: { at: string; m: ServerMsg }[];
  remote: Remote | null;
};
let ip = 1;
/** Людина з профілем (POST /api/profile), ще без кімнати. Свій X-Real-IP: ліміти сервера рахують кожного окремо. */
export async function person(browser: Browser, w: World, name: string, phone = false): Promise<Person> {
  const ctx = await browser.newContext({
    ...(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } }),
    extraHTTPHeaders: { 'x-real-ip': `10.9.${ip >> 8}.${ip++ & 255}` },
  });
  await offlineable(ctx);
  const res = await ctx.request.post(`${w.base}/api/profile`, { data: { name, avatar: { c: (ip % 8) + 1, s: 'leaf', p: 'solid' } }, headers: { origin: w.base } });
  expect(res.status()).toBe(200);
  const id = ((await res.json()) as { me: { id: string } }).me.id;
  const p: Person = { name, ctx, page: await ctx.newPage(), id, errors: [], frames: [], remote: null };
  watchPage(p, p.page);
  return p;
}
/** Помилки й кадри сторінки (і другої вкладки того самого контексту). */
export function watchPage(p: Person, page: Page) {
  page.on('pageerror', (e) => p.errors.push(`${p.name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !BENIGN.test(m.text())) p.errors.push(`${p.name}: ${m.text()}`); });
  page.on('websocket', (ws) => {
    if (!ws.url().includes('/ws?room=')) return;
    const read = reader();
    ws.on('framereceived', (f) => {
      if (typeof f.payload !== 'string') return;
      const m = JSON.parse(f.payload) as ServerMsg;
      p.frames.push({ at: p.name, m });
      const full = read(m);
      if (!full) p.errors.push('пропущений знімок');
      else if (m.t === 'd') p.frames.push({ at: p.name, m: full });
    });
  });
}

export async function makeRoom(w: World, host: Person, game: GameId): Promise<string> {
  const res = await host.ctx.request.post(`${w.base}/api/rooms`, { data: { game }, headers: { origin: w.base } });
  expect(res.status()).toBe(201);
  return ((await res.json()) as { id: string }).id;
}
/** Сторінка кімнати: перший знімок з екраном гри. */
export async function enter(w: World, p: Person, id: string, page = p.page) {
  await page.goto(`${w.base}/r/${id}`);
  await expect(page.locator('.app[data-game] main[data-phase]')).toBeVisible();
}

// ---------- сирий сокет того самого акаунта ----------
type Ack = Extract<ServerMsg, { t: 'ack' }>;
export class Remote {
  room: RoomView | null = null;
  closed: number | null = null;
  frames: ServerMsg[] = [];
  private acks = new Map<string, Ack>();
  private waiters = new Set<() => void>();
  private n = 0;
  ws: WebSocket;
  name: string;
  constructor(name: string, base: string, cookie: string, id: string) {
    this.name = name;
    this.ws = new WebSocket(`${base.replace('http', 'ws')}/ws?room=${id}`, { headers: { cookie, 'x-real-ip': '10.8.0.1' }, origin: base });
    this.ws.on('message', (d) => {
      const m = JSON.parse(String(d)) as ServerMsg;
      this.frames.push(m);
      if (m.t === 'room.state') this.room = m.room;
      if (m.t === 'ack') this.acks.set(m.id, m);
      if (m.t === 'hb') this.ws.send(JSON.stringify({ t: 'hb' }));
      for (const f of [...this.waiters]) f();
    });
    this.ws.on('close', (c) => { this.closed = c; for (const f of [...this.waiters]) f(); });
    this.ws.on('error', () => {});
  }
  wait<T>(check: () => T | undefined, what: string, ms = 10_000): Promise<T> {
    const v = check();
    if (v !== undefined) return Promise.resolve(v);
    return new Promise((ok, fail) => {
      const t = setTimeout(() => { this.waiters.delete(f); fail(new Error(`${this.name}: не дочекався ${what} (сокет ${this.closed === null ? 'відкритий' : `закрито ${this.closed}`}, кадрів ${this.frames.length}, останній ${JSON.stringify(this.frames.at(-1))?.slice(0, 200)})`)); }, ms);
      const f = () => { const x = check(); if (x !== undefined) { clearTimeout(t); this.waiters.delete(f); ok(x); } };
      this.waiters.add(f);
    });
  }
  until(pred: (r: RoomView) => boolean, what = 'room.state') { return this.wait(() => (this.room && pred(this.room) ? this.room : undefined), what); }
  /** Повідомлення й ack; вдала дія ще й чекає знімка з її rev (ack приходить раніше за room.state), як кнопка клієнта. */
  async send(msg: Record<string, unknown>): Promise<Ack> {
    const id = `${this.name}-${++this.n}`;
    this.ws.send(JSON.stringify({ ...msg, id }));
    const a = await this.wait(() => this.acks.get(id), `ack ${String(msg.t)}`);
    if (a.ok && msg.t !== 'chat.say' && msg.t !== 'chat.react' && msg.t !== 'room.leave') await this.until((r) => r.rev >= a.rev, `знімок rev ${a.rev}`);
    return a;
  }
  /** Дія гри; ok: чекати успіху, інакше повертає код відмови. */
  async act(a: Record<string, unknown>) {
    const r = await this.send({ t: 'game.action', a });
    return r.ok ? null : r.code;
  }
  async must(a: Record<string, unknown>) {
    const code = await this.act(a);
    expect(code, `${this.name} ${JSON.stringify(a)}`).toBeNull();
  }
  view<V>() { return this.room!.session!.view as V; }
  close() { this.ws.close(); }
}
/** Друга «вкладка» людини сирим сокетом з її кукою; чекає першого знімка. */
export async function remote(w: World, p: Person, id: string) {
  const cookie = (await p.ctx.cookies(w.base)).map((c) => `${c.name}=${c.value}`).join('; ');
  const r = new Remote(p.name, w.base, cookie, id);
  await r.until(() => true, 'перший знімок');
  p.remote = r;
  return r;
}
/** Бот без браузера (наповнити стіл до максимуму): профіль HTTP і сокет. */
export async function bot(w: World, name: string, id: string, avatar = { c: 3, s: 'ring', p: 'dots' }) {
  const res = await fetch(`${w.base}/api/profile`, { method: 'POST', headers: { origin: w.base, 'content-type': 'application/json', 'x-real-ip': `10.7.0.${ip++ & 255}` }, body: JSON.stringify({ name, avatar }) });
  const cookie = res.headers.get('set-cookie')!.split(';')[0];
  const me = ((await res.json()) as { me: { id: string } }).me.id;
  const r = new Remote(name, w.base, cookie, id);
  await r.until(() => true, 'перший знімок');
  return Object.assign(r, { id: me });
}

// ---------- стан і сторінки ----------
export const live = (w: World, id: string) => w.srv.hub.live.get(id)!;
export const truth = <S,>(w: World, id: string) => live(w, id).session!.state as S;
/** Фаза, яку показує сторінка (main[data-phase]): Кодові імена пишуть play замість clue і guess. */
export const uiPhase = (game: GameId, phase: string) => (game === 'codenames' && (phase === 'clue' || phase === 'guess') ? 'play' : phase);
/** Екран гри на сторінці: оболонка кімнати пише гру в .app, кожна гра пише фазу в свій main. */
export const screenOf = (page: Page, game: GameId) => page.locator(`.app[data-game="${game}"] main[data-phase]`);
/** Кожна сторінка на екрані гри сервера й у тій самій фазі. */
export async function synced(w: World, id: string, ps: (Person | Page)[]) {
  const s = live(w, id).session!, phase = uiPhase(s.game, (s.state as { phase: string }).phase);
  for (const p of ps) {
    const page = 'page' in p ? p.page : p;
    await expect(screenOf(page, s.game), `${'name' in p ? p.name : 'вкладка'}: ${s.game} ${phase}`).toHaveAttribute('data-phase', phase, { timeout: 15_000 });
  }
}
/** Жодної помилки на сторінках і жодного екрана «Повторити» (Guard гри впав). */
export async function clean(ps: Person[]) {
  for (const p of ps) {
    if (p.page.isClosed()) continue;
    await expect(p.page.locator('.wait--retry'), `${p.name}: екран повтору`).toHaveCount(0);
  }
  expect(ps.flatMap((p) => p.errors)).toEqual([]);
}

// ---------- приховане в сирих кадрах ----------
/** Що з view не мало дійти до глядача me: перевірка структурна, з самого кадру, без правди сервера. */
export function leak(game: GameId, view: unknown, me: string): string | null {
  if (game === 'codenames') {
    const v = view as CnView;
    if (v.phase === 'over') return null;
    // удвох ключ у кожного свій: глядач не бачить жодного, у гравця обох одразу немає (що це саме його ключ, звіряє codenames-duo.spec.ts)
    if (v.duo?.keys) return 'обидва ключі посеред партії';
    if (v.duo && v.clues.some((c) => c.targets !== null && c.by !== me)) return 'задумані плитки партнера';
    if (v.me?.role === 'captain') return null;
    if (v.board.some((t) => t.by === null && t.key !== null)) return 'ключ невідкритої плитки';
    if (v.clues.some((c) => c.targets !== null && c.by !== me)) return 'задумані плитки чужої підказки';
  }
  if (game === 'whoami') {
    const v = view as WhView;
    const mine = v.cards[me];
    if (v.phase !== 'over' && v.seats.includes(me) && mine && mine.status === 'in' && mine.word !== null) return 'своя картка';
    if (v.write && v.write.to === null && v.write.word !== null) return 'чуже написане слово';
  }
  if (game === 'detective') {
    const v = view as DcView;
    if (v.role === 'conspirator' && (v.phase === 'word' || v.phase === 'play') && v.word !== null) return 'слово змовникові';
    if (v.role === 'spectator' && (v.phase === 'word' || v.phase === 'play') && v.word !== null) return 'слово глядачеві';
    if (v.phase !== 'over' && Object.keys(v.scores).some((k) => k !== me)) return 'чужий рахунок';
    if (v.phase === 'play' && v.plays.some((x) => x.card !== null && x.by !== me && x.by !== v.ap)) return 'чужа картка до обговорення';
  }
  if (game === 'masks') {
    const v = view as MkView;
    if (v.phase !== 'show' && v.phase !== 'over' && v.faces !== null) return 'лиця масок посеред балу';
    if (v.peek && v.you !== me) return 'чуже підглядання';
    if (v.mine && !v.me) return 'маска глядачеві';
  }
  if (game === 'doodle') {
    const v = view as DlView;
    if (v.phase === 'play' && (v.show || v.over)) return 'ланцюжки до показу';
    if (v.phase !== 'over' && v.over) return 'книжка до кінця';
    if (v.task && v.you !== me) return 'аркуш глядачеві';
  }
  if (game === 'witness') {
    const v = view as WtView;
    if (v.phase === 'play' && v.over) return 'картки до кінця';
    if (v.phase === 'play' && !v.out.includes(me) && v.racks[me]) return 'свої картки';
    if (v.alibi.length && !v.seats.includes(me)) return 'підказки глядачеві';
    if (v.log.some((e) => 'selfs' in e)) return 'чужі висновки';
  }
  if (game === 'battleship') {
    const v = view as BsView;
    if (v.phase !== 'over' && (['a', 'b'] as const).some((t) => t !== v.me && v.boards[t].ships !== null)) return 'чужий флот до кінця';
    if (v.me !== (v.teams[me] ?? null)) return 'поле не своєї команди';
  }
  return null;
}
/** Усі кадри room.state кожної людини (сторінка й сирий сокет) без прихованого для неї. */
export function noLeaks(ps: Person[]) {
  const bad: string[] = [];
  for (const p of ps) {
    const all = [...p.frames.map((f) => f.m), ...(p.remote?.frames ?? [])];
    all.forEach((m, i) => {
      if (m.t !== 'room.state' || !m.room.session) return;
      const why = leak(m.room.session.game, m.room.session.view, p.id);
      if (why) bad.push(`${p.name} кадр ${i}: ${why}`);
    });
  }
  expect(bad).toEqual([]);
}
/** Сирий текст кадрів людини не містить жодного з рядків (таємне слово, чужа картка). */
export function neverSaw(p: Person, secrets: string[], from = 0, till = Infinity) {
  const text = p.frames.slice(from, till).map((f) => JSON.stringify(f.m)).join('\n').toLocaleLowerCase('uk');
  for (const s of secrets) expect(text.includes(s.toLocaleLowerCase('uk')), `${p.name} отримав «${s}»`).toBe(false);
}

/** Вкладка схована чи видна, як при перемиканні вкладок. */
export const hide = (page: Page, hidden: boolean) => page.evaluate((h) => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
  document.dispatchEvent(new Event('visibilitychange'));
}, hidden);
