// Мультиклієнтна симуляція (spec v1 3.12 п. 3, v2 етап 2): 6 ботів по справжньому ws до справжнього сервера з тимчасовою БД.
// Запуск: node --test test/sim.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { z } from 'zod';
import { GameError, type GameDef } from '../src/games/types.ts';
import type { Avatar } from '../src/shared/avatar.ts';
import { CLOSE, type RoomView, type ServerMsg } from '../src/shared/protocol.ts';
import type { View as CnView } from '../src/games/codenames/types.ts';
import type { View as WhView } from '../src/games/whoami/types.ts';
import type { View as DcView } from '../src/games/detective/types.ts';
import type { State as DlState, View as DlView } from '../src/games/doodle/types.ts';
import { makeDetective } from '../src/games/detective/rules.ts';
import { listCards } from '../src/server/cards.ts';
import { start } from '../src/server/main.ts';
import { createHub } from '../src/server/rooms.ts';
import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS, openDb } from '../src/server/db.ts';
import { gains, streaks } from '../src/shared/evening.ts';
import { fakeGoogle, type FakeGoogle } from './fake-google.ts';
import type { Friends, IndexBoot } from '../src/shared/protocol.ts';

// Фейкова гра для крайніх випадків платформи (справжні правила в останньому тесті): у кожного за столом таємне число, 3 очки дають перемогу.
type St = { phase: 'setup' | 'play' | 'over'; seats: string[]; score: Record<string, number>; secret: Record<string, string>; log: { n: number; by: string }[] };
type Act = { type: 'start' | 'point' | 'rematch' | 'boom' };
type View = { phase: St['phase']; seats: string[]; score: Record<string, number>; mine: string | null; log: St['log'] };
const secret = (rng: () => number) => `s${Math.floor(rng() * 1e12)}`;
const fake: GameDef<St, Act, View> = {
  id: 'codenames',
  action: z.object({ type: z.enum(['start', 'point', 'rematch', 'boom']) }),
  init: (members, ctx) => ({ phase: 'setup', seats: members.slice(0, 6), score: {}, secret: Object.fromEntries(members.map((id) => [id, secret(ctx.rng)])), log: [] }),
  act(s, by, a, ctx) {
    if (a.type === 'boom') throw new Error('баг у правилах');
    if (a.type === 'start' || a.type === 'rematch') {
      if (by !== ctx.hostId) throw new GameError('NOT_HOST');
      if (s.phase !== (a.type === 'start' ? 'setup' : 'over')) throw new GameError('PHASE');
      s.phase = 'play';
      s.score = {};
      return;
    }
    if (s.phase !== 'play') throw new GameError('PHASE');
    if (!s.seats.includes(by)) throw new GameError('NOT_SEATED');
    s.score[by] = (s.score[by] ?? 0) + 1;
    s.log.push({ n: s.log.length + 1, by });
    if (s.score[by] >= 3) s.phase = 'over';
  },
  view: (s, viewer) => ({ phase: s.phase, seats: s.seats, score: s.score, mine: (viewer && s.secret[viewer]) || null, log: s.log }),
  join(s, p, ctx) {
    if (s.seats.includes(p) || s.seats.length >= 6) return;
    s.seats.push(p);
    s.secret[p] = secret(ctx.rng);
  },
  leave(s, p) { s.seats = s.seats.filter((x) => x !== p); },
  playing: (s) => s.phase === 'play',   // підготовка є в кімнаті завжди: «гра йде» лише від start
  result: (s) => (s.phase === 'over' ? { players: [...s.seats], winners: s.seats.filter((p) => (s.score[p] ?? 0) >= 3) } : null),
};

let port = 0, code = '', room = '', started = 0;   // code: 4 цифри для вводу, room: незмінний id (посилання й сокет); started: startedAt сесії з boot, до і після рестарту
const base = () => `http://127.0.0.1:${port}`;
const AV: Avatar = { c: 1, s: 'leaf', p: 'solid' };
type Ack = Extract<ServerMsg, { t: 'ack' }>;

test('збій запису перемоги або виходу відкочує і SQLite, і поточний стіл. Повтор рівно один раз', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kb-rollback-')), db = openDb(dir);
  const hub = createHub(db, { codenames: fake }, () => {}, 'test');
  const out: ServerMsg[] = [];
  const connect = (id: string, user: string) => {
    const socket = Object.assign(new EventEmitter(), {
      OPEN: 1, readyState: 1, send: (s: string) => out.push(JSON.parse(s)),
      close() { this.readyState = 3; socket.emit('close'); },
    });
    hub.connect(socket as unknown as WebSocket, user, id);
    return (type: string) => socket.emit('message', JSON.stringify({ t: 'game.action', id: '1', a: { type } }));
  };
  try {
    for (const id of ['one', 'two']) db.putUser({ id, name: id, avatar: AV }, Date.now());
    const { id } = hub.create('one', 'codenames')!;
    const act = connect(id, 'one');
    connect(id, 'two');
    act('start'); act('point'); act('point');
    const r = hub.live.get(id)!;
    const snapshot = () => JSON.stringify([r.rev, r.session, r.memory, r.evening, [...r.members], [...r.stats], [...r.kicked], r.ownerId,
      db.room(id), db.members(id), db.played(id, 0), db.stats(id)]);
    const before = snapshot(), add = db.addMatch;
    db.addMatch = (...args) => { add(...args); throw new Error('disk'); };
    out.length = 0;
    act('point');
    assert(!out.some(m => m.t === 'room.state' || (m.t === 'ack' && m.ok)));
    assert.equal(snapshot(), before);
    db.addMatch = add;
    const retry = connect(id, 'one');
    retry('point'); retry('point');
    assert.equal(db.played(id, 0).length, 1);
    assert.equal(db.stats(id).find(m => m.user === 'one')!.wins, 1);
    assert.equal(r.stats.get('one')!.wins, 1);
    const won = snapshot(), remove = db.removeMember;
    db.removeMember = (...args) => { remove(...args); throw new Error('disk'); };
    assert.throws(() => hub.manage(id, 'one', { t: 'room.kick', user: 'two' }));
    assert.equal(snapshot(), won);
    db.removeMember = remove;
    assert.equal(hub.manage(id, 'one', { t: 'room.kick', user: 'two' }), null);
    assert.deepEqual([...r.members.keys()], ['one']);
  } finally {
    hub.stop(); db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

class Bot {
  name: string;
  cookie = '';
  ws: WebSocket | null = null;
  room: RoomView | null = null;
  me = '';
  bye = false;
  /** welcome казав, що цей гість чекає злиття; merges: скільки разів сокет просив спитати HTTP (партія, що тримала, скінчилась). */
  pending = false;
  merges = 0;
  closed: number | null = null;
  acks = new Map<string, Ack>();
  /** Сирі повідомлення сервера: перевірка витоків на рівні payload. */
  raws: string[] = [];
  waiters = new Set<() => void>();
  n = 0;
  constructor(name: string) { this.name = name; }

  async http(method: string, path: string, body?: unknown, origin = base()) {
    // Боти перезапускають сервер на тому самому порту. Наступний запит не має брати з пулу сокет попереднього процесу.
    const res = await fetch(base() + path, { method, headers: { origin, cookie: this.cookie, connection: 'close', 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    return { status: res.status, body: await res.json().catch(() => null) };
  }
  profile(avatar: Avatar = AV, name = this.name) { return this.http('POST', '/api/profile', { name, avatar }); }

  /** Відкриває сокет; повертає сам бот, без очікування. */
  open(id = room, origin = base(), home = false) {
    this.room = null;
    this.closed = null;
    this.bye = false;
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?room=${id}${home ? '&home=1' : ''}`, { headers: { cookie: this.cookie }, origin });
    this.ws = ws;
    ws.on('message', (d) => {
      this.raws.push(String(d));
      const m = JSON.parse(String(d)) as ServerMsg;
      if (m.t === 'room.state') this.room = m.room;
      if (m.t === 'welcome') { this.me = m.me.id; this.pending = !!m.pending; }
      if (m.t === 'merge') this.merges++;
      if (m.t === 'ack') this.acks.set(m.id, m);
      if (m.t === 'bye') this.bye = true;
      if (m.t === 'hb') ws.send(JSON.stringify({ t: 'hb' }));
      this.notify();
    });
    ws.on('close', (c) => { if (this.ws === ws) { this.closed = c; this.notify(); } });
    ws.on('error', () => {});
    return this;
  }
  connect() { return this.open().until(() => true, 'перший room.state'); }
  notify() { for (const w of [...this.waiters]) w(); }

  waitFor<T>(check: () => T | undefined, what: string, ms = 5000): Promise<T> {
    const now = check();
    if (now !== undefined) return Promise.resolve(now);
    return new Promise((ok, fail) => {
      const t = setTimeout(() => { this.waiters.delete(w); fail(new Error(`${this.name}: не дочекався ${what}`)); }, ms);
      const w = () => { const v = check(); if (v !== undefined) { clearTimeout(t); this.waiters.delete(w); ok(v); } };
      this.waiters.add(w);
    });
  }
  until(pred: (r: RoomView) => boolean, what = 'room.state') { return this.waitFor(() => (this.room && pred(this.room) ? this.room : undefined), what); }
  closeCode() { return this.waitFor(() => this.closed ?? undefined, 'закриття'); }

  /** Повідомлення з id і очікування ack. */
  send(msg: Record<string, unknown>) {
    const id = `${this.name}-${++this.n}`;
    this.ws!.send(JSON.stringify({ ...msg, id }));
    return this.waitFor(() => this.acks.get(id), `ack ${String(msg.t)}`);
  }
  act(type: Act['type']) { return this.send({ t: 'game.action', a: { type } }); }
  view() { return this.room!.session!.view as unknown as View; }
  member(bot: Bot) { return this.room!.members.find((m) => m.id === bot.me)!; }
}

/** Керований годинник кімнат (start({ clock })): час рухає лише advance, таймери спрацьовують у свій час, рівні в порядку
 *  створення. Межі запасів тоді не залежать від пауз планувальника під навантаженням. Час лише вперед: advance з таймера
 *  (вкладений) може забігти далі за зовнішній, і зовнішній його вже не повертає. */
function fakeClock(t = Date.now()) {
  const timers: { at: number; seq: number; fn: () => void }[] = [];
  let seq = 0;
  return {
    now: () => t,
    after(ms: number, fn: () => void) { timers.push({ at: t + Math.max(1, ms), seq: seq++, fn }); },
    advance(ms: number) {
      const end = t + ms;
      for (let next; (next = timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at || a.seq - b.seq)[0]);) {
        timers.splice(timers.indexOf(next), 1);
        t = Math.max(t, next.at);
        next.fn();
      }
      t = Math.max(t, end);
    },
  };
}
test('керований годинник: вкладений advance не повертає час назад, таймери в порядку', () => {
  const c = fakeClock(0), log: [string, number][] = [];
  c.after(10, () => { log.push(['a', c.now()]); c.advance(100); log.push(['a2', c.now()]); });
  c.after(15, () => log.push(['b', c.now()]));
  c.after(15, () => log.push(['c', c.now()]));
  c.after(150, () => log.push(['d', c.now()]));
  c.advance(20);
  assert.deepEqual(log, [['a', 10], ['b', 15], ['c', 15], ['a2', 110]]);
  assert.equal(c.now(), 110);
  c.advance(40);
  assert.equal(c.now(), 150);
  assert.deepEqual(log.at(-1), ['d', 150]);
});
type Srv = Awaited<ReturnType<typeof start>>;
/** Сокети бота на сервері: close-подія прибирає сокет звідси, і лише тоді йде відлік grace. */
const sockets = (srv: Srv, b: Bot) => [...srv.hub.live.get(room)!.clients].filter((c) => c.user === b.me).map((c) => c.ws);
/** Чекає на стан сервера, якого клієнт не бачить: перевірка кожні 5 мс, до 5 с. */
async function poll(check: () => boolean, what: string) {
  for (const t0 = Date.now(); !check();) {
    if (Date.now() - t0 > 5000) throw new Error(`не дочекався ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

const ok = (a: Ack) => { assert.equal(a.ok, true, a.ok ? '' : a.code); return a as Extract<Ack, { ok: true }>; };
const fail = (a: Ack, code: string) => assert.deepEqual(a.ok ? 'ok' : a.code, code);

test('6 ботів: кімната, профілі, гра, обрив, рестарт, перемоги', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  let srv = await start({ port: 0, dataDir, games: { codenames: fake } });
  port = srv.port;
  const restart = async () => {
    await srv.close();
    srv = await start({ port, dataDir, games: { codenames: fake } });
  };
  const [A, B, C, D, E, F] = ['Іван', 'Оля', 'Іван', 'Макс', 'Таня', 'Петро'].map((n) => new Bot(n));
  const bots = [A, B, C, D, E, F];
  const seated = () => [A, B, C, D, E, F].filter((b) => A.view().seats.includes(b.me));

  try {
    await t.test('профіль і створення кімнати', async () => {
      for (const b of bots) assert.equal((await b.profile()).status, 200);
      assert.ok(A.cookie.startsWith('sid='));
      assert.equal((await A.profile(AV, '')).status, 400);
      assert.equal((await A.profile(AV, 'а'.repeat(17))).status, 400);
      assert.equal((await A.profile({ ...AV, c: 9 } as unknown as Avatar)).status, 400);
      assert.equal((await A.http('POST', '/api/profile', { name: 'Іван', avatar: AV }, 'http://evil.test')).status, 403);
      // шторка вигляду шле кожен тап, а компанія за однією IP: новачок і після сотні збережень заходить
      for (let i = 0; i < 100; i++) assert.equal((await A.profile()).status, 200);
      const made = await A.http('POST', '/api/rooms');
      assert.equal(made.status, 201);
      ({ id: room, code } = made.body);
      assert.match(code, /^\d{4}$/);
      assert.match(room, /^[A-Za-z0-9]{10}$/);
      assert.deepEqual((await A.http('GET', `/api/rooms/${code}`)).body, { id: room, count: 0, full: false });
      assert.equal((await A.http('GET', `/api/rooms/${code === '1000' ? '1001' : '1000'}`)).status, 404);
    });

    await t.test('вхід, однакові ніки, хто керує, відмови платформи', async () => {
      for (const b of [A, B, C]) await b.connect();
      const r = await A.until((x) => x.members.length === 3);
      assert.deepEqual(r.members.map((m) => m.name), ['Іван', 'Оля', 'Іван 2']);
      assert.equal(r.hostId, A.me);
      assert.equal(r.ownerId, A.me);
      fail(await B.send({ t: 'room.pick', game: 'detective' }), 'NOT_HOST');
      // кімната й підготовка це один екран: сесія в підготовці є з першого входу, мінімуму гравців для неї немає
      assert.ok(r.session);
      fail(await A.send({ t: 'room.pick', game: 'detective' }), 'BAD_ACTION');   // гри немає в серверному реєстрі
      for (const b of [D, E]) await b.connect();
      await A.until((x) => x.members.filter((m) => m.online).length === 5);
    });

    await t.test('зміна профілю видна всім наживо', async () => {
      assert.equal((await B.profile({ c: 5, s: 'drop', p: 'dots' })).status, 200);
      const r = await A.until((x) => A.member(B).avatar.c === 5);
      assert.deepEqual(r.members.find((m) => m.id === B.me)!.avatar, { c: 5, s: 'drop', p: 'dots' });
    });

    await t.test('запуск, проєкції без чужих секретів, дії', async () => {
      const boot = async () => (await new Bot('гість').http('GET', `/api/boot?room=${room}`)).body;
      assert.deepEqual(await boot().then((b) => [b.game, b.startedAt]), [null, null]);
      const t0 = Date.now();
      const launched = ok(await A.send({ t: 'game.launch' }));
      for (const b of [A, B, C, D, E]) await b.until((x) => x.rev >= launched.rev && x.session !== null);
      fail(await B.act('start'), 'NOT_HOST');
      ok(await A.send({ t: 'room.pick', game: 'codenames' }));   // у підготовці гру можна обрати знову
      ok(await A.act('start'));
      // boot кімнати для кроку профілю: гра і початок сесії, без стану гри; лише від старту партії
      const mid = await boot();
      assert.equal(mid.game, 'codenames');
      assert.ok(mid.startedAt >= t0 && mid.startedAt <= mid.now, `startedAt ${mid.startedAt}`);
      assert.deepEqual(Object.keys(mid).sort(), ['code', 'game', 'id', 'me', 'now', 'present', 'startedAt']);
      for (const b of [A, B, C, D, E]) assert.ok(!JSON.stringify(mid).includes(b.view().mine!));
      started = mid.startedAt;
      assert.deepEqual(A.view().seats, [A, B, C, D, E].map((b) => b.me));
      for (const b of [A, B, C, D, E]) {
        assert.ok(b.view().mine);
        for (const o of [A, B, C, D, E]) if (o !== b) assert.ok(!JSON.stringify(o.room).includes(b.view().mine!), `${o.name} бачить секрет ${b.name}`);
      }
      fail(await B.send({ t: 'game.action', a: { type: 'nope' } }), 'BAD_ACTION');
      fail(await B.send({ t: 'room.pick', game: 'codenames' }), 'NOT_HOST');
      fail(await A.send({ t: 'room.pick', game: 'codenames' }), 'IN_SESSION');
      fail(await A.send({ t: 'game.launch' }), 'IN_SESSION');
      const rev = A.room!.rev;
      fail(await A.act('boom'), 'INTERNAL');
      assert.equal(A.room!.rev, rev);
      await B.until((x) => (x.session?.view as unknown as View).phase === 'play');
    });

    await t.test('той, хто прийшов посеред сесії, сідає через def.join', async () => {
      await F.connect();
      for (const b of bots) await b.until((x) => (x.session?.view as unknown as View).seats.includes(F.me));
      assert.ok(F.view().mine);
      assert.equal(seated().length, 6);
      ok(await B.act('point'));
      ok(await B.act('point'));
      const last = ok(await C.act('point'));
      await A.until((x) => x.rev >= last.rev);
      assert.deepEqual(A.view().score, { [B.me]: 2, [C.me]: 1 });
    });

    await t.test('обрив і повернення за тим самим sid', async () => {
      const before = C.view();
      C.ws!.terminate();
      await C.connect();
      assert.equal(C.view().mine, before.mine);
      assert.deepEqual(C.view().score, before.score);
      assert.equal(C.room!.members.length, 6);
      assert.equal(C.member(C).online, true);
    });

    await t.test('рестарт посеред сесії: учасники і стан гри з SQLite', async () => {
      const { rev, session } = A.room!;
      const mine = C.view().mine;
      await restart();
      for (const b of bots) {
        assert.equal(await b.closeCode(), 1012);
        assert.equal(b.bye, true);
      }
      assert.equal((await A.http('GET', `/api/boot?room=${room}`)).body.startedAt, started);   // з SQLite, кімната ще не в пам’яті
      // власник ще не повернувся, але після рестарту має той самий запас 30 с: корона не стрибає до першого, хто прийшов
      await B.connect();
      assert.equal(B.room!.hostId, A.me);
      for (const b of bots) if (b !== B) await b.connect();
      const r = await A.until((x) => x.members.filter((m) => m.online).length === 6);
      assert.equal(r.rev, rev);
      assert.equal(r.session!.id, session!.id);
      assert.equal(r.hostId, A.me);
      assert.equal(C.view().mine, mine);
      assert.deepEqual(A.view().score, { [B.me]: 2, [C.me]: 1 });
      const win = ok(await B.act('point'));
      const end = await A.until((x) => x.rev >= win.rev);
      assert.equal((end.session!.view as unknown as View).phase, 'over');
      for (const b of seated()) assert.deepEqual([A.member(b).wins, A.member(b).plays], [b === B ? 1 : 0, 1], b.name);
      fail(await B.act('point'), 'PHASE');
      assert.equal(A.member(B).plays, 1);
    });

    await t.test('ще раз: друга партія пишеться окремо', async () => {
      fail(await B.act('rematch'), 'NOT_HOST');
      ok(await A.act('rematch'));
      ok(await D.act('point'));
      ok(await D.act('point'));
      const win = ok(await D.act('point'));
      await A.until((x) => x.rev >= win.rev);
      assert.deepEqual([A.member(D).wins, A.member(D).plays, A.member(B).wins, A.member(B).plays], [1, 2, 1, 2]);
    });

    await t.test('game.end повертає всіх у кімнату, перемоги переживають рестарт', async () => {
      fail(await E.send({ t: 'game.end' }), 'NOT_HOST');
      const end = ok(await A.send({ t: 'game.end' }));
      // game.end одразу дає нову підготовку: кімнати без сесії немає
      for (const b of bots) await b.until((x) => x.rev >= end.rev && (x.session?.view as unknown as View).phase === 'setup');
      await restart();
      for (const b of bots) await b.closeCode();
      for (const b of bots) await b.connect();
      const r = await A.until((x) => x.members.filter((m) => m.online).length === 6);
      assert.equal((r.session!.view as unknown as View).phase, 'setup');
      assert.deepEqual([A.member(D).wins, A.member(D).plays, A.member(B).wins, A.member(B).plays, A.member(A).plays], [1, 2, 1, 2, 2]);
    });

    await t.test('передати керування, прибрати, вийти', async () => {
      ok(await A.send({ t: 'room.crown', user: B.me }));
      await A.until((x) => x.ownerId === B.me && x.hostId === B.me);
      fail(await A.send({ t: 'room.kick', user: E.me }), 'NOT_HOST');
      ok(await B.send({ t: 'room.kick', user: E.me }));
      assert.equal(await E.closeCode(), 4003);
      ok(await F.send({ t: 'room.leave' }));
      assert.equal(await F.closeCode(), 4003);
      const r = await A.until((x) => x.members.length === 4);
      assert.deepEqual(r.members.map((m) => m.id), [A, B, C, D].map((b) => b.me));
      const boot = (await A.http('GET', '/api/boot')).body;
      assert.equal(boot.me.id, A.me);
      assert.equal(boot.room.code, code);
      assert.deepEqual(boot.room.members.filter((m: { me: boolean }) => m.me).map((m: { name: string }) => m.name), ['Іван']);
      assert.equal((await F.http('GET', '/api/boot')).body.room, null);
      const roomBoot = (await A.http('GET', `/api/boot?room=${room}`)).body;
      assert.deepEqual(roomBoot.present.map((p: { name: string }) => p.name), ['Іван', 'Оля', 'Іван 2', 'Макс']);
      assert.equal((await A.http('GET', '/api/me')).body.name, 'Іван');
      assert.equal((await new Bot('гість').http('GET', '/api/me')).status, 401);
    });

    await t.test('межі: Origin, без профілю, немає кімнати, кривий JSON, флуд, 16 KB, повна кімната', async () => {
      const x = new Bot('x');
      await x.profile();
      x.open(room, 'http://evil.test');
      assert.equal(await x.closeCode(), 1006);
      const guest = new Bot('гість');
      await guest.http('GET', '/api/boot');
      assert.equal(await guest.open().closeCode(), 4001);
      assert.equal(await x.open('Zz9Zz9Zz9Z').closeCode(), 4004);
      await x.connect();
      x.ws!.send('{');
      assert.equal(await x.closeCode(), 4400);
      await x.connect();
      for (let i = 0; i < 30; i++) x.ws!.send('{"t":"hb"}');
      assert.equal(await x.closeCode(), 4429);
      await x.connect();
      x.ws!.send(JSON.stringify({ t: 'hb', pad: 'я'.repeat(9000) }));
      assert.equal(await x.closeCode(), 1009);
      // 4 боти + x = 5 учасників, ще 19 до стелі 24, 25-й отримує 4409
      const extra = Array.from({ length: 20 }, (_, i) => new Bot(`b${i}`));
      for (const b of extra) await b.profile();
      for (const b of extra.slice(0, 19)) await b.connect();
      assert.equal(await extra[19].open().closeCode(), 4409);
      extra.forEach((b) => b.ws?.close());
      x.ws?.close();
    });
  } finally {
    bots.forEach((b) => b.ws?.close());
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('справжні Кодові імена через рушій: запуск, чорна картка, перемоги', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const clock = fakeClock();   // хвилини партії: старт і кінець рівно там, куди годинник посунули
  const srv = await start({ port: 0, dataDir, clock });   // реєстр GAME_DEFS сервера
  port = srv.port;
  const bots = ['Аня', 'Богдан', 'Віра', 'Гліб'].map((n) => new Bot(n));
  const cn = (b: Bot) => b.room!.session!.view as unknown as CnView;
  const all = (pred: (v: CnView) => boolean) => Promise.all(bots.map((b) => b.until((x) => x.session !== null && pred(x.session.view as unknown as CnView))));
  const caps: Bot[] = [];
  try {
    for (const b of bots) assert.equal((await b.profile()).status, 200);
    ({ id: room, code } = (await bots[0].http('POST', '/api/rooms')).body);
    for (const b of bots) await b.connect();
    await bots[0].until((x) => x.members.filter((m) => m.online).length === 4);
    ok(await bots[0].send({ t: 'game.launch' }));
    await all((v) => v.phase === 'setup' && v.startBlockers.length === 0);
    // хвилини партії (spec 4.1 matchStartedAt: start або rematch): лобі першої партії в них не входить
    const ses = () => bots[0].room!.session!;
    const launched = ses().matchStartedAt!;
    assert.deepEqual([ses().match, ses().matchEndedAt], [0, null]);
    clock.advance(5_000);
    ok(await bots[0].send({ t: 'game.action', a: { type: 'start' } }));
    await all((v) => v.phase === 'clue');
    assert.equal(ses().matchStartedAt, launched + 5_000, 'старт партії, а не запуск сесії');
    assert.deepEqual([ses().match, ses().matchEndedAt], [0, null], 'старт з лобі не нова партія');
    // хвилини гри на вході й у розгортці посилання теж від старту партії: очікування в кімнаті в них не входить
    assert.equal((await bots[0].http('GET', `/api/boot?room=${room}`)).body.startedAt, launched + 5_000);
    const team = cn(bots[0]).team;
    const seat = (b: Bot) => cn(b).me;
    const cap = bots.find((b) => seat(b)?.team === team && seat(b)?.role === 'captain')!;
    const guesser = bots.find((b) => seat(b)?.team === team && seat(b)?.role === 'guesser')!;
    caps.push(...bots.filter((b) => seat(b)?.role === 'captain'));
    for (const b of bots) assert.equal(cn(b).board.every((t) => t.key !== null), seat(b)?.role === 'captain', `${b.name}: ключ лише капітанам`);
    const black = cn(cap).board.findIndex((t) => t.key === 'x');
    clock.advance(7_000);
    ok(await cap.send({ t: 'game.action', a: { type: 'clue', word: 'тирлимбом', number: 1, targets: [] } }));
    await all((v) => v.phase === 'guess');
    ok(await guesser.send({ t: 'game.action', a: { type: 'reveal', card: black, turn: cn(guesser).turn } }));
    await all((v) => v.phase === 'over' && v.over?.reason === 'black');
    const winners = bots.filter((b) => seat(b)?.team !== team).map((b) => b.me);
    // історія вечора: партія в RoomView разом зі знімком over, з командою, причиною й рахунком
    const ev = bots[0].room!.evening;
    assert.equal(ev.length, 1);
    assert.deepEqual([ev[0].game, ev[0].team, ev[0].reason, ev[0].found, [...ev[0].winners].sort()],
      ['codenames', team === 'a' ? 'b' : 'a', 'black', cn(bots[0]).found, [...winners].sort()]);
    assert.deepEqual(ev[0].total, cn(bots[0]).total);
    assert.ok(!('log' in ev[0]), 'лог партії лишається в matches');
    // кінець партії стоїть у сесії (хвилини пігулки на підсумках не ростуть), партія вечора від старту, не від запуску
    const over = ses();
    assert.equal(over.matchEndedAt, over.matchStartedAt! + 7_000);
    assert.equal(ev[0].startedAt, over.matchStartedAt);
    // з підсумків у лобі (toSetup, як «Ще раз» без валідної розсадки): нова партія, номер +1, кінця ще немає. rematch тут не
    // беремо: він садить нових капітанів, а нижче перевіряється пам’ять тих, хто підказував
    clock.advance(2_000);
    ok(await bots[0].send({ t: 'game.action', a: { type: 'toSetup' } }));
    await all((v) => v.phase === 'setup');
    assert.deepEqual([ses().match, ses().matchEndedAt], [1, null]);
    assert.equal(ses().matchStartedAt, over.matchEndedAt! + 2_000);
    ok(await bots[0].send({ t: 'game.end' }));
    const r = await bots[0].until((x) => ((x.session?.view as { phase?: string } | undefined)?.phase === 'setup'));   // game.end одразу дає нову підготовку
    for (const m of r.members) assert.deepEqual([m.wins, m.plays], [winners.includes(m.id) ? 1 : 0, 1], m.name);
    // капітани вечора: той, хто вийшов з кімнати, з історії геть; той, хто лише від’єднався, лишається
    assert.equal(caps.length, 2);
    ok(await caps[0].send({ t: 'room.leave' }));
    caps[1].ws?.close();
    await bots.find((b) => !caps.includes(b))!.until((x) => x.members.length === 3);
  } finally {
    bots.forEach((b) => b.ws?.close());
    await srv.close();
  }
  try {
    const db = openDb(dataDir);
    const captained = JSON.parse(db.room(room)!.memory).captained;
    db.close();
    assert.deepEqual(captained, [caps[1].me]);
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('справжній «Хто я?» через рушій: свої картки сховані, голоси, вихід посеред партії, місця й перемоги', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const srv = await start({ port: 0, dataDir });
  port = srv.port;
  const bots = ['Аня', 'Богдан', 'Віра', 'Гліб'].map((n) => new Bot(n));
  const wv = (b: Bot) => b.room!.session!.view as unknown as WhView;
  const live = () => bots.filter((b) => b.ws);
  const all = (pred: (v: WhView) => boolean) => Promise.all(live().map((b) => b.until((x) => x.session !== null && pred(x.session.view as unknown as WhView))));
  // голос після того, як більшість уже закрила питання, сервер відкидає як STALE: це не помилка бота
  const vote = async (b: Bot, q: number, answer: string) => {
    const a = await b.send({ t: 'game.action', a: { type: 'vote', q, answer } });
    if (!a.ok) assert.equal(a.code, 'STALE', b.name);
  };
  try {
    for (const b of bots) assert.equal((await b.profile()).status, 200);
    ({ id: room, code } = (await bots[0].http('POST', '/api/rooms', { game: 'whoami' })).body);
    for (const b of bots) assert.equal((await b.connect()).pick, 'whoami');
    await bots[0].until((x) => x.members.filter((m) => m.online).length === 4);
    ok(await bots[0].send({ t: 'game.launch' }));
    await all((v) => v.phase === 'setup' && v.seats.length === 4);
    fail(await bots[1].send({ t: 'game.action', a: { type: 'start' } }), 'NOT_HOST');
    ok(await bots[0].send({ t: 'game.action', a: { type: 'start' } }));
    await all((v) => v.phase === 'play');
    // своє слово знають усі, крім власника: ні в картці, ні деінде в проєкції
    const words = Object.fromEntries(bots.map((b) => [b.me, wv(bots.find((o) => o !== b)!).cards[b.me].word!]));
    for (const b of bots) {
      assert.equal(wv(b).cards[b.me].word, null, `${b.name}: своя картка сорочкою`);
      const low = (w: string) => w.toLocaleLowerCase('uk');
      const others = bots.filter((o) => o !== b).map((o) => low(words[o.me])).sort((x, y) => y.length - x.length);
      // чужі картки прибрано, далі своє слово цілим словом без регістру: «Тор» не ловиться в «Термінатор»
      const rest = others.reduce((t, w) => t.split(w).join(' '), low(JSON.stringify(b.room)));
      assert.ok(!new RegExp(`(?<!\\p{L})${low(words[b.me]).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\p{L})`, 'u').test(rest), `${b.name}: своє слово не в RoomView`);
      for (const o of bots) if (o !== b) assert.equal(wv(b).cards[o.me].word, words[o.me]);
    }
    const byId = (id: string) => bots.find((b) => b.me === id)!;
    // перший питає, решта кажуть «так»: питає далі; потім «ні»: хід іде далі
    let v = wv(bots[0]);
    const first = v.asker!;
    fail(await byId(first).send({ t: 'game.action', a: { type: 'vote', q: v.q, answer: 'yes' } }), 'NOT_YOUR_TURN');
    for (const b of bots) if (b.me !== first) await vote(b, v.q, 'yes');
    await all((x) => x.q === v.q + 1 && x.asker === first);
    v = wv(bots[0]);
    for (const b of bots) if (b.me !== first) await vote(b, v.q, 'no');
    await all((x) => x.asker !== first);
    // той, хто питає тепер, виходить з кімнати: стіл без нього, хід далі
    const gone = byId(wv(bots[0]).asker!);
    ok(await gone.send({ t: 'room.leave' }));
    gone.ws?.close();
    gone.ws = null;
    await all((x) => x.seats.length === 3 && x.asker !== gone.me && !(gone.me in x.cards));
    // далі кожен, хто питає, вгадує з першого разу: кінець, коли вгадали всі
    for (let guard = 0; guard < 10 && wv(live()[0]).phase === 'play'; guard++) {
      v = wv(live()[0]);
      const asker = v.asker!, q = v.q;
      for (const b of live()) if (b.me !== asker) await vote(b, q, 'got');
      await all((x) => x.q > q || x.phase === 'over');
    }
    await all((x) => x.phase === 'over');
    const over = wv(live()[0]);
    for (const b of live()) assert.equal(wv(b).cards[b.me].word, words[b.me], `${b.name}: на підсумках своє слово відкрито`);
    // перший вгадав за 3 питання, решта за 1: вони ділять перше місце
    const winners = live().map((b) => b.me).filter((id) => id !== first);
    assert.deepEqual([...over.over!.places[0]].sort(), [...winners].sort());
    const ev = live()[0].room!.evening;
    assert.equal(ev.length, 1);
    assert.deepEqual([ev[0].game, [...ev[0].winners].sort()], ['whoami', [...winners].sort()]);
    ok(await live()[0].send({ t: 'game.end' }));
    const r = await live()[0].until((x) => (x.session?.view as { phase?: string } | undefined)?.phase === 'setup');
    for (const m of r.members) assert.equal(m.wins, winners.includes(m.id) ? 1 : 0, m.name);
  } finally {
    bots.forEach((b) => b.ws?.close());
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('«Хто я?» через рушій: той, хто закрив вкладку, не тримає питання; на межі grace поріг рахується наново без чиєїсь дії', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const clock = fakeClock();
  const srv = await start({ port: 0, dataDir, clock });
  port = srv.port;
  const bots = ['Аня', 'Богдан', 'Віра', 'Гліб', 'Дана'].map((n) => new Bot(n));
  const wv = (b: Bot) => b.room!.session!.view as unknown as WhView;
  try {
    for (const b of bots) assert.equal((await b.profile()).status, 200);
    ({ id: room, code } = (await bots[0].http('POST', '/api/rooms', { game: 'whoami' })).body);
    for (const b of bots) await b.connect();
    await bots[0].until((x) => x.members.filter((m) => m.online).length === 5);
    ok(await bots[0].send({ t: 'game.action', a: { type: 'start' } }));
    const v = await bots[0].until((x) => (x.session?.view as unknown as WhView).phase === 'play').then(() => wv(bots[0]));
    const byId = (id: string) => bots.find((b) => b.me === id)!;
    const [a, b, c] = v.seats.filter((p) => p !== v.asker).map(byId);
    ok(await a.send({ t: 'game.action', a: { type: 'vote', q: v.q, answer: 'no' } }));
    ok(await b.send({ t: 'game.action', a: { type: 'vote', q: v.q, answer: 'no' } }));
    assert.equal(wv(a).q, v.q, '2 з 4: ще не більшість');
    // c закриває вкладку: до кінця grace ще рахується, далі питання закривається само
    c.ws!.close();
    await poll(() => !sockets(srv, c).length, 'close-подія');
    clock.advance(4000);
    assert.equal(wv(a).q, v.q);
    clock.advance(1500);
    const after = await a.until((x) => (x.session!.view as unknown as WhView).q === v.q + 1);
    assert.notEqual((after.session!.view as unknown as WhView).asker, v.asker, '«ні»: хід далі');
  } finally {
    bots.forEach((x) => x.ws?.close());
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('стара сесія Кодових імен в over без captained: «До кімнати» після рестарту не губить, хто підказував', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  let srv = await start({ port: 0, dataDir });
  port = srv.port;
  const bots = ['Аня', 'Богдан', 'Віра', 'Гліб'].map((n) => new Bot(n));
  let caps: string[] = [];
  try {
    for (const b of bots) assert.equal((await b.profile()).status, 200);
    ({ id: room, code } = (await bots[0].http('POST', '/api/rooms')).body);
    for (const b of bots) await b.connect();
    await bots[0].until((x) => x.members.filter((m) => m.online).length === 4);
    ok(await bots[0].send({ t: 'game.launch' }));
    await bots[0].until((x) => (x.session?.view as unknown as CnView | undefined)?.startBlockers.length === 0);
    ok(await bots[0].send({ t: 'game.action', a: { type: 'start' } }));
    ok(await bots[0].send({ t: 'game.action', a: { type: 'endGame' } }));
    await bots[0].until((x) => (x.session?.view as unknown as CnView).phase === 'over');
    bots.forEach((b) => b.ws?.close());
    await srv.close();
    // так виглядає кімната, збережена до появи Memory.captained
    const db = openDb(dataDir);
    const row = db.room(room)!;
    caps = (JSON.parse(row.session!).state as { exCaptains: string[] }).exCaptains;
    assert.equal(caps.length, 2);
    db.saveRoom(row.owner, row.pick, row.session, JSON.stringify({ usedWords: [], seenCards: [] }), row.rev, row.updated_at, room);
    db.close();
    srv = await start({ port, dataDir });
    await bots[0].connect();
    ok(await bots[0].send({ t: 'game.end' }));
    await bots[0].until((x) => ((x.session?.view as { phase?: string } | undefined)?.phase === 'setup'));
  } finally {
    bots.forEach((b) => b.ws?.close());
    await srv.close();
  }
  try {
    const db = openDb(dataDir);
    const row = db.room(room)!;
    db.close();
    assert.deepEqual(JSON.parse(row.memory).captained, caps);
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});

// Рев’ю #25: сесія, записана до match і matchEndedAt, стояла посеред партії чи в підсумках під час деплою. Її matchStartedAt тоді
// був запуском лобі, тож старт невідомий (хвилин немає) до наступного старту; у підсумках кінець партії з matches, інакше остання
// дія кімнати, і все пишеться одразу (хвилини пігулки не ростуть і не беруть лобі після рестарту). Нова сесія старою не стає
test('стара сесія без match і matchEndedAt: посеред партії старт невідомий, у підсумках кінець з matches чи остання дія', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  let clock = fakeClock();
  let srv = await start({ port: 0, dataDir, clock });
  port = srv.port;
  const bots = ['Аня', 'Богдан', 'Віра', 'Гліб'].map((n) => new Bot(n));
  /** Сесія без нових полів, як її писала стара збірка, і остання дія кімнати через хвилину після кінця партії (тож кінець з
   *  matches і запасний варіант різні); started: matchStartedAt старої збірки (запуск лобі; в підсумках інший старт, рядка matches
   *  з ним немає). */
  const legacy = (started?: number) => {
    const db = openDb(dataDir);
    const row = db.room(room)!;
    const { match: _m, matchEndedAt: _e, startUnknown: _u, ...old } = JSON.parse(row.session!) as Record<string, unknown>;
    if (started !== undefined) old.matchStartedAt = started;
    const finished = db.played(room, 0).at(-1)?.finished_at, updated = (finished ?? row.updated_at) + 60_000;
    db.saveRoom(row.owner, row.pick, JSON.stringify(old), row.memory, row.rev, updated, room);
    db.close();
    return { finished, updated, rev: row.rev };
  };
  /** Рестарт годиною пізніше: «зараз» сервера далеко і від кінця партії, і від останньої дії кімнати. */
  const restart = async () => {
    bots[0].ws?.close();
    await srv.close();
    return async () => {
      clock = fakeClock(clock.now() + 3600_000);
      srv = await start({ port, dataDir, clock });
      await bots[0].connect();
      return bots[0].until((x) => x.session !== null);
    };
  };
  const saved = () => {
    const db = openDb(dataDir);
    const row = db.room(room)!;
    db.close();
    const s = JSON.parse(row.session!) as { match?: unknown; matchEndedAt?: unknown; startUnknown?: unknown };
    return { match: s.match, end: s.matchEndedAt, unknown: s.startUnknown ?? false, rev: row.rev };
  };
  const ses = () => bots[0].room!.session!;
  const phase = () => (ses().view as unknown as CnView).phase;
  try {
    for (const b of bots) assert.equal((await b.profile()).status, 200);
    ({ id: room, code } = (await bots[0].http('POST', '/api/rooms')).body);
    for (const b of bots) await b.connect();
    await bots[0].until((x) => x.members.filter((m) => m.online).length === 4);
    ok(await bots[0].send({ t: 'game.launch' }));
    await bots[0].until((x) => (x.session?.view as unknown as CnView | undefined)?.startBlockers.length === 0);
    const launched = ses().matchStartedAt!;
    clock.advance(50_000);   // лобі
    ok(await bots[0].send({ t: 'game.action', a: { type: 'start' } }));
    await bots[0].until(() => phase() === 'clue');
    const started = ses().matchStartedAt!;
    assert.equal(started, launched + 50_000);
    clock.advance(20_000);
    bots.slice(1).forEach((b) => b.ws?.close());

    // нова сесія посеред партії: match і matchEndedAt записані з запуску, тож після рестарту старт той самий
    const { rev: _rev, ...fresh } = saved();
    assert.deepEqual(fresh, { match: 0, end: null, unknown: false });
    let up = await restart();
    let r = await up();
    assert.deepEqual([r.session!.match, r.session!.matchStartedAt, r.session!.matchEndedAt], [0, started, null], 'нова сесія не стара');

    // стара посеред партії: її matchStartedAt був запуском лобі, тож хвилин немає (а не лобі + партія)
    up = await restart();
    const m = legacy(launched);
    r = await up();
    assert.deepEqual([r.session!.match, r.session!.matchStartedAt, r.session!.matchEndedAt], [0, null, null], 'старт невідомий');
    assert.deepEqual(saved(), { match: 0, end: null, unknown: true, rev: m.rev }, 'записано одразу, без rev++');
    clock.advance(30_000);
    ok(await bots[0].send({ t: 'game.action', a: { type: 'endGame' } }));
    await bots[0].until(() => phase() === 'over');
    assert.deepEqual([ses().matchStartedAt, ses().matchEndedAt], [null, clock.now()], 'кінець є, старт так само невідомий');

    // стара в підсумках
    up = await restart();
    const a = legacy();
    r = await up();
    assert.deepEqual([r.session!.match, r.session!.matchStartedAt, r.session!.matchEndedAt], [0, null, a.finished], 'кінець з рядка matches тієї самої партії');
    assert.deepEqual(saved(), { match: 0, end: a.finished, unknown: true, rev: a.rev }, 'записано одразу, без rev++');

    up = await restart();
    const b = legacy(1);
    r = await up();
    assert.equal(r.session!.matchEndedAt, b.updated, 'без рядка matches: остання дія кімнати, а не «зараз»');
    assert.deepEqual(saved(), { match: 0, end: b.updated, unknown: true, rev: b.rev });

    // наступна партія (з підсумків у лобі): номер +1 (підгляд скидається), старт знову відомий
    ok(await bots[0].send({ t: 'game.action', a: { type: 'toSetup' } }));
    await bots[0].until(() => phase() === 'setup');
    assert.deepEqual([ses().match, ses().matchStartedAt, ses().matchEndedAt], [1, clock.now(), null]);
    assert.equal(saved().unknown, false);
  } finally {
    bots.forEach((b) => b.ws?.close());
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('історія вечора: партії, +N, серії, рестарт, новий вечір після 6 год', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  let srv = await start({ port: 0, dataDir, games: { codenames: fake } });
  port = srv.port;
  const bots = ['Аня', 'Богдан', 'Віра', 'Гліб'].map((n) => new Bot(n));
  const [A, B, C, D] = bots;
  /** Партія фейкової гри: win набирає 3 очки; повертає знімок A після over. */
  const match = async (win: Bot) => {
    ok(await A.act(A.view().phase === 'setup' ? 'start' : 'rematch'));
    for (let i = 0; i < 2; i++) ok(await win.act('point'));
    const r = ok(await win.act('point'));
    return A.until((x) => x.rev >= r.rev);
  };
  try {
    for (const b of bots) await b.profile();
    ({ id: room, code } = (await A.http('POST', '/api/rooms')).body);
    for (const b of bots) await b.connect();
    await A.until((x) => x.members.filter((m) => m.online).length === 4);
    assert.equal(A.room!.evening.length, 0);
    ok(await A.send({ t: 'game.launch' }));
    await A.until((x) => x.session !== null);
    // секрети гри не йдуть ні в історію, ні до тих, кому не належать
    await match(B);
    const r1 = await match(B);
    assert.deepEqual(streaks(r1.evening)[B.me], 2);
    const r = await match(C);
    assert.deepEqual(r.evening.map((p) => p.winners), [[B.me], [B.me], [C.me]]);
    assert.ok(r.evening.every((p) => p.game === 'codenames' && p.players.length === 4 && p.finishedAt >= p.startedAt));
    assert.deepEqual([gains(r.evening)[B.me], gains(r.evening)[C.me], gains(r.evening)[D.me]], [2, 1, undefined]);
    assert.deepEqual([streaks(r.evening)[B.me], streaks(r.evening)[C.me]], [undefined, 1], 'програш рве серію');
    // плити головної: перемоги цього вечора в кожного, без id і без секретів гри
    const homeWins = async (b: Bot) => Object.fromEntries((await b.http('GET', '/api/boot')).body.room.members.map((m: { name: string; wins: number }) => [m.name, m.wins]));
    assert.deepEqual(await homeWins(D), { Аня: 0, Богдан: 2, Віра: 1, Гліб: 0 });
    for (const b of bots) assert.ok(!JSON.stringify(A.room!.evening).includes(b.view().mine!), 'секрет в історії');
    ok(await A.send({ t: 'game.end' }));
    await A.until((x) => ((x.session?.view as { phase?: string } | undefined)?.phase === 'setup'));

    // рестарт: вечір з matches від evening_at. Регресія рев’ю (Codex P2): люди на зв’язку, але 7 год без дій, тож updated_at
    // давній; close-обробник після stop() нічого не пише, і без запису в stop() рестарт почав би новий вечір
    const stale = openDb(dataDir);
    stale.touchRoom(Date.now() - 7 * 3600_000, room);
    stale.close();
    await srv.close();
    for (const b of bots) await b.closeCode();
    srv = await start({ port, dataDir, games: { codenames: fake } });
    assert.deepEqual(await homeWins(B), { Аня: 0, Богдан: 2, Віра: 1, Гліб: 0 });   // кімната ще не в пам’яті
    await A.connect();
    assert.deepEqual(A.room!.evening.map((p) => p.winners), [[B.me], [B.me], [C.me]]);

    // усі офлайн понад 6 год (В18): новий вечір без партій, перемоги лишаються
    A.ws!.close();
    await A.closeCode();
    await srv.close();
    const db = openDb(dataDir);
    db.touchRoom(Date.now() - 7 * 3600_000, room);
    db.close();
    srv = await start({ port, dataDir, games: { codenames: fake } });
    assert.deepEqual(await homeWins(B), { Аня: 0, Богдан: 0, Віра: 0, Гліб: 0 });   // новий вечір: на головній з нуля
    await A.connect();
    assert.equal(A.room!.evening.length, 0);
    assert.deepEqual([A.member(B).wins, A.member(C).wins], [2, 1]);
    // і вже з новим evening_at після ще одного рестарту
    A.ws!.close();
    await A.closeCode();
    await srv.close();
    srv = await start({ port, dataDir, games: { codenames: fake } });
    await A.connect();
    assert.equal(A.room!.evening.length, 0);
  } finally {
    bots.forEach((b) => b.ws?.close());
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

// Регресія рев’ю (раунд 2): stop() рятує лише чисту зупинку. Простій з людьми на зв’язку тримає updated_at періодичний запис
// (запас скорочено до 300 мс), тож і падіння процесу без stop() після 6 год без дій не починає новий вечір
test('простій з людьми на зв’язку: updated_at рухається без дій, падіння без stop() лишає вечір', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const crashDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const srv = await start({ port: 0, dataDir, games: { codenames: fake }, touchEvery: 300 });
  let after: Awaited<ReturnType<typeof start>> | null = null;
  port = srv.port;
  const bots = ['Аня', 'Богдан', 'Віра', 'Гліб'].map((n) => new Bot(n));
  const [A, B] = bots;
  const updated = () => { const db = openDb(dataDir); try { return db.room(room)!.updated_at; } finally { db.close(); } };
  try {
    for (const b of bots) await b.profile();
    ({ id: room, code } = (await A.http('POST', '/api/rooms')).body);
    for (const b of bots) await b.connect();
    await A.until((x) => x.members.filter((m) => m.online).length === 4);
    ok(await A.send({ t: 'game.launch' }));
    ok(await A.act('start'));
    for (let i = 0; i < 2; i++) ok(await B.act('point'));
    const win = ok(await B.act('point'));
    await A.until((x) => x.rev >= win.rev && x.evening.length === 1);
    // ніхто нічого не робить, лише heartbeat; у БД останній запис 7 год тому
    const db = openDb(dataDir);
    db.touchRoom(Date.now() - 7 * 3600_000, room);
    db.close();
    const t0 = Date.now();
    for (let i = 0; updated() < t0 - 1000; i++) {
      assert.ok(i < 30, 'updated_at не рухається без дій');
      await new Promise((r) => setTimeout(r, 100));
    }
    // падіння: знімок БД у цю мить, без stop(), і новий процес на ньому
    const snap = new DatabaseSync(join(dataDir, 'app.db'));
    snap.prepare('VACUUM INTO ?').run(join(crashDir, 'app.db'));
    snap.close();
    after = await start({ port: 0, dataDir: crashDir, games: { codenames: fake } });
    port = after.port;
    const X = new Bot('Аня');
    X.cookie = A.cookie;
    await X.connect();
    assert.equal(X.room!.evening.length, 1, 'вечір після падіння');
    X.ws?.close();
  } finally {
    bots.forEach((b) => b.ws?.close());
    await srv.close();
    await after?.close();
    rmSync(dataDir, { recursive: true, force: true });
    rmSync(crashDir, { recursive: true, force: true });
  }
});

// stop() пише в одній транзакції і присутність для тихого рестарту (online), і updated_at кімнати з людьми (вечір В18)
test('stop() зберігає і online, і updated_at кімнати з людьми', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const srv = await start({ port: 0, dataDir, games: { codenames: fake } });
  port = srv.port;
  const bots = ['Аня', 'Богдан'].map((n) => new Bot(n));
  let closed = false;
  try {
    for (const b of bots) await b.profile();
    ({ id: room, code } = (await bots[0].http('POST', '/api/rooms')).body);
    for (const b of bots) await b.connect();
    await bots[0].until((x) => x.members.filter((m) => m.online).length === 2);
    const db = openDb(dataDir);
    db.touchRoom(Date.now() - 7 * 3600_000, room);
    db.close();
    const t0 = Date.now();
    await srv.close();
    closed = true;
    const raw = new DatabaseSync(join(dataDir, 'app.db'));
    const row = raw.prepare('SELECT online, updated_at FROM rooms WHERE id = ?').get(room) as { online: string; updated_at: number };
    raw.close();
    assert.ok(row.updated_at >= t0, 'updated_at записано в stop()');
    assert.deepEqual((JSON.parse(row.online) as { ids: string[] }).ids, bots.map((b) => b.me));
  } finally {
    bots.forEach((b) => b.ws?.close());
    if (!closed) await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('ws: перебір кодів упирається в ліміт, учасники без ліміту, прибраний не повертається до нового вечора', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const srv = await start({ port: 0, dataDir, games: { codenames: fake } });
  port = srv.port;
  const [H, K, P] = ['Хост', 'Кік', 'Перебір'].map((n) => new Bot(n));
  try {
    for (const b of [H, K, P]) await b.profile();
    ({ id: room, code } = (await H.http('POST', '/api/rooms')).body);
    await H.connect();
    await K.connect();
    ok(await H.send({ t: 'room.kick', user: K.me }));
    assert.equal(await K.closeCode(), 4003);
    assert.equal(await K.open().closeCode(), 4003);
    assert.deepEqual((await H.until((x) => x.members.length === 1)).members.map((m) => m.id), [H.me]);
    // входи H і K в існуючу кімнату нічого не коштували: 30 промахів за хвилину, далі 4430 і на існуючу кімнату, без рядка members
    const missing = code === '1000' ? '1001' : '1000';
    for (let i = 0; i < 30; i++) assert.equal(await P.open(missing).closeCode(), 4004);
    assert.equal(await P.open().closeCode(), 4430);
    assert.equal(await P.open(missing).closeCode(), 4430);
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(H.room!.members.map((m) => m.id), [H.me]);
    // HTTP той самий кошик: 16 людей за одним NAT входять (по два запити на людину) вільно; 30 промахів, далі 429 і на влучання
    const get = (path: string) => fetch(base() + path, { headers: { 'x-real-ip': '10.9.0.1' }, redirect: 'manual' }).then((r) => r.status);
    for (let i = 0; i < 16; i++) assert.deepEqual([await get(`/api/rooms/${code}`), await get(`/r/${room}`)], [200, 200]);
    for (let i = 0; i < 30; i++) assert.equal(await get(`/api/rooms/${missing}`), 404);
    assert.deepEqual([await get(`/api/rooms/${code}`), await get(`/r/${room}`), await get(`/api/boot?room=${room}`)], [429, 429, 429]);
    // учасник перепідключається вільно
    H.ws!.terminate();
    await H.connect();
    assert.equal(H.member(H).online, true);
  } finally {
    [H, K, P].forEach((b) => b.ws?.close());
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('розгортка /r/:code: назва з грою, онлайн і ніки з екрануванням, хвилини гри; головна з абсолютною картинкою', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const srv = await start({ port: 0, dataDir, games: { codenames: fake } });
  port = srv.port;
  const [A, B, C, D] = [new Bot('"><b>Оля</b>'), new Bot('Ів&ан'), new Bot('В'), new Bot('Г')];
  const page = (path: string) => fetch(base() + path).then((r) => r.text());
  const meta = (html: string, prop: string) => html.match(new RegExp(`<meta property="${prop}" content="([^"]*)">`))?.[1];
  try {
    for (const b of [A, B, C, D]) assert.equal((await b.profile()).status, 200);
    ({ id: room, code } = (await A.http('POST', '/api/rooms')).body);
    let html = await page(`/r/${room}`);
    assert.equal(meta(html, 'og:title'), `Кімната ${code}`);
    assert.equal(meta(html, 'og:description'), undefined);
    assert.equal(meta(html, 'og:image'), `${base()}/og.v3.jpg`);
    await A.connect();
    await B.connect();
    html = await page(`/r/${room}`);
    assert.equal(meta(html, 'og:description'), '2 онлайн · &#34;&#62;&#60;b&#62;Оля&#60;/b&#62;, Ів&#38;ан');
    assert.ok(!html.includes('<b>Оля'));
    for (const b of [C, D]) await b.connect();
    ok(await A.send({ t: 'game.launch' }));
    ok(await A.act('start'));   // розгортка каже «Грають» лише від старту партії, підготовка є в кімнаті завжди
    html = await page(`/r/${room}`);
    assert.equal(meta(html, 'og:title'), `Кімната ${code} · Кодові імена`);
    assert.match(meta(html, 'og:description')!, /^Грають · 1 хв · 4 онлайн · .*, Ів&#38;ан, В, Г$/);
    const home = await page('/');
    assert.equal(meta(home, 'og:title'), 'коробка');
    assert.equal(meta(home, 'og:image'), `${base()}/og.v3.jpg`);
  } finally {
    [A, B, C, D].forEach((b) => b.ws?.close());
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

// Регресії r2: запас власника справжній, але годинник кімнат керований, тож тест не чекає 30 с і не залежить від пауз.
test('корона: після рестарту в того, хто керував, а не у власника, що пішов; заступник не забирає кімнату', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const clock = fakeClock(), grace = 30_000;
  const opts = { port: 0, dataDir, games: { codenames: fake }, hostGrace: grace, clock };
  let srv = await start(opts);
  port = srv.port;
  const [O, S, G] = ['Власник', 'Заступник', 'Гість'].map((n) => new Bot(n));
  try {
    for (const b of [O, S, G]) await b.profile();
    ({ id: room, code } = (await O.http('POST', '/api/rooms')).body);
    for (const b of [O, S, G]) await b.connect();
    await G.until((x) => x.members.filter((m) => m.online).length === 3 && x.hostId === O.me);
    // власника немає довше за запас: керує наступний за joinedAt
    O.ws!.close();
    await poll(() => !sockets(srv, O).length, 'close-подія O');
    clock.advance(grace + 50);
    await G.until((x) => x.hostId === S.me, 'корона в заступника');
    ok(await S.send({ t: 'room.pick', game: 'codenames' }));
    // заступник не передає керування і не прибирає власника (інакше власник отримував би 4003 до нового вечора)
    fail(await S.send({ t: 'room.crown', user: S.me }), 'NOT_HOST');
    fail(await S.send({ t: 'room.crown', user: G.me }), 'NOT_HOST');
    fail(await S.send({ t: 'room.kick', user: O.me }), 'BAD_ACTION');
    // жорсткий рестарт: перший, хто перепідключився, бачить корону в заступника, хоч той ще без сокета, а не у власника.
    // Годинник після рестарту стоїть, тож усе нижче в межах запасу буту
    await srv.close();
    srv = await start({ ...opts, port });
    // boot кімнати, ще не завантаженої в пам’ять (крок профілю): та сама корона, що побачить перший, хто зайде
    const pre = (await G.http('GET', `/api/boot?room=${room}`)).body as { present: { name: string; host: boolean }[] };
    assert.deepEqual(pre.present.filter((m) => m.host).map((m) => m.name), ['Заступник']);
    await G.connect();
    assert.equal(G.room!.hostId, S.me);
    await S.connect();
    ok(await S.send({ t: 'room.pick', game: 'codenames' }));
    // повернувся власник: корона його (spec 2.8)
    await O.connect();
    await G.until((x) => x.hostId === O.me && x.ownerId === O.me, 'корона у власника');
  } finally {
    [O, S, G].forEach((b) => b.ws?.close());
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

// Сокет головної (decisions-log 2026-12-06): присутній для всіх і в підготовці за столом; посеред партії не за столом, але корону
// не губить; без членства головна кімнату не відкриває.
test('сокет головної: присутність, стіл лише поза партією, корона за живим сокетом', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const clock = fakeClock(), grace = 30_000;
  const srv = await start({ port: 0, dataDir, games: { codenames: fake }, hostGrace: grace, clock });
  port = srv.port;
  const [O, S, G, X] = ['Власник', 'Заступник', 'Гість', 'Чужий'].map((n) => new Bot(n));
  try {
    for (const b of [O, S, G, X]) await b.profile();
    ({ id: room, code } = (await O.http('POST', '/api/rooms')).body);
    // чужий не стає учасником через головну
    X.open(room, base(), true);
    assert.equal(await X.closeCode(), CLOSE.NO_ROOM);
    for (const b of [O, S, G]) await b.connect();
    // заступник іде з кімнати на головну: для решти присутній і в підготовці за столом
    S.ws!.close();
    await poll(() => !sockets(srv, S).length, 'close-подія S');
    await S.open(room, base(), true).until(() => true);
    clock.advance(6000);   // довше за grace столу (5 с): присутність тримає саме сокет головної
    S.ws!.send(JSON.stringify({ t: 'hb' }));
    await G.until((x) => x.members.every((m) => m.online && m.live), 'усі присутні й за столом у підготовці');
    // партія: головна не за столом (live), але присутня (online)
    ok(await O.act('start'));
    await G.until((x) => !G.member(S).live && G.member(S).online, 'посеред партії головна присутня, але не за столом');
    // власник пішов довше за запас: корона в заступника на головній, а не в гостя за столом
    O.ws!.close();
    await poll(() => !sockets(srv, O).length, 'close-подія O');
    clock.advance(grace + 50);
    await G.until((x) => x.hostId === S.me, 'корона в заступника на головній');
  } finally {
    [O, S, G, X].forEach((b) => b.ws?.close());
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

// Тихий рестарт: запас resume 800 мс, запас власника 400 мс, годинник кімнат керований.
test('тихий рестарт: перший перепідключений бачить усіх онлайн, хто не повернувся, зникає після запасу', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const clock = fakeClock();
  const opts = { port: 0, dataDir, games: { codenames: fake }, hostGrace: 400, resume: 800, clock };
  let srv = await start(opts);
  port = srv.port;
  const [O, S, G, X] = ['Власник', 'Сестра', 'Гість', 'Четвертий'].map((n) => new Bot(n));
  try {
    for (const b of [O, S, G, X]) await b.profile();
    ({ id: room, code } = (await O.http('POST', '/api/rooms')).body);
    for (const b of [O, S, G, X]) await b.connect();
    await G.until((x) => x.members.filter((m) => m.online).length === 4);
    ok(await O.send({ t: 'game.launch' }));
    await srv.close();
    for (const b of [O, S, G, X]) assert.equal(await b.closeCode(), 1012);
    srv = await start({ ...opts, port });
    // головна сторінка і boot бачать їх онлайн ще до того, як кімната повернулась у пам’ять
    assert.deepEqual((await G.http('GET', `/api/rooms/${code}`)).body, { id: room, count: 4, full: false });
    await G.connect();
    const on = (r: RoomView) => r.members.filter((m) => m.online).map((m) => m.id).sort();
    assert.deepEqual(on(G.room!), [O.me, S.me, G.me, X.me].sort());
    assert.equal(G.room!.hostId, O.me);
    await S.connect();
    await X.connect();
    // O так і не повернувся: за мить до кінця запасу ще онлайн, після нього зникає без жодної нової події, корона в наступного за joinedAt
    clock.advance(799);
    assert.deepEqual((await G.http('GET', `/api/rooms/${code}`)).body, { id: room, count: 4, full: false });
    clock.advance(51);
    const r = await G.until((x) => !x.members.find((m) => m.id === O.me)!.online, 'O офлайн після запасу');
    assert.deepEqual(on(r), [S.me, G.me, X.me].sort());
    assert.equal(r.hostId, S.me);
  } finally {
    [O, S, G, X].forEach((b) => b.ws?.close());
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

// Межі тихого рестарту: запас 9 с, довший за grace 5 с; годинник кімнат керований.
test('тихий рестарт: ті, хто не повернувся, не сідають за стіл; повернений підлягає grace; список не переходить через бут', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const clock = fakeClock();
  const opts = { port: 0, dataDir, games: { codenames: fake }, resume: 9000, clock };
  let srv = await start(opts);
  port = srv.port;
  const [O, S, G, X] = ['Власник', 'Сестра', 'Гість', 'Четвертий'].map((n) => new Bot(n));
  const on = (b: Bot) => b.room!.members.filter((m) => m.online).map((m) => m.id).sort();
  try {
    for (const b of [O, S, G, X]) await b.profile();
    ({ id: room, code } = (await O.http('POST', '/api/rooms')).body);
    for (const b of [O, S, G, X]) await b.connect();
    await O.until((x) => x.members.filter((m) => m.online).length === 4);
    await srv.close();
    srv = await start({ ...opts, port });
    await O.connect();
    assert.deepEqual(on(O), [O.me, S.me, G.me, X.me].sort());
    // троє ще не повернулись: показані онлайн, але за стіл їх не садять, і ready це каже клієнту
    assert.equal(O.room!.ready, 1);
    // live для правил лобі: рахує лише тих, хто справді на зв’язку, як start на сервері (інакше «Почати» активна, а сервер відмовляє)
    assert.deepEqual(O.room!.members.filter((m) => m.live).map((m) => m.id), [O.me]);
    // G повернувся й знову пішов: звичайні 5 с grace, а не решта 9 с запасу
    await G.connect();
    G.ws!.close();
    await poll(() => !sockets(srv, G).length, 'close-подія G');
    clock.advance(4999);
    assert.deepEqual((await O.http('GET', `/api/rooms/${code}`)).body, { id: room, count: 4, full: false });
    clock.advance(51);
    await O.waitFor(() => (O.room && !O.member(G).online ? true : undefined), 'G офлайн після grace');
    // бут, що зупинився, не завантаживши кімнату, не передає старий список: наступний бачить лише тих, хто має сокет
    await srv.close();
    srv = await start({ ...opts, port });
    await srv.close();
    srv = await start({ ...opts, port });
    await O.connect();
    assert.deepEqual(on(O), [O.me]);
  } finally {
    [O, S, G, X].forEach((b) => b.ws?.close());
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('рестарт посеред партії: крок «Каляк» чекає тих, хто перепідключається, а після запасу йде без того, хто не повернувся', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const clock = fakeClock(), opts = { port: 0, dataDir, resume: 9000, clock };
  let srv = await start(opts);
  port = srv.port;
  const bots = ['Аня', 'Богдан', 'Віра', 'Гліб'].map((n) => new Bot(n)), [A, B, C, D] = bots;
  const dv = (b: Bot) => b.room!.session!.view as unknown as DlView;
  const say = async (b: Bot) => ok(await b.send({ t: 'game.action', a: { type: 'submit', turn: dv(b).turn, v: `фраза ${b.name}` } }));
  try {
    for (const b of bots) assert.equal((await b.profile()).status, 200);
    ({ id: room, code } = (await A.http('POST', '/api/rooms', { game: 'doodle' })).body);
    for (const b of bots) await b.connect();
    ok(await A.send({ t: 'game.action', a: { type: 'start' } }));
    await srv.close();
    srv = await start({ ...opts, port });
    await A.connect();
    await say(A);
    assert.equal(dv(A).step, 0, 'перший, хто повернувся, крок не закриває');
    for (const b of [B, C]) { await b.connect(); await say(b); }
    // D відкрив лише головну: за столом його немає, але й запас його не забуває
    D.open(room, base(), true);
    await D.until(() => true);
    clock.advance(8999);
    assert.equal(dv(A).step, 0);
    clock.advance(51);
    await A.until((r) => (r.session!.view as unknown as DlView).step === 1, 'крок без D');
    const { chains, order } = srv.hub.live.get(room)!.session!.state as DlState;
    for (const b of [A, B, C]) assert.equal(chains[order.indexOf(b.me)][0].v, `фраза ${b.name}`);
  } finally {
    bots.forEach((b) => b.ws?.close());
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('корона не йде тому, хто від’єднується чи щойно від’єднався; власник, що вийшов, лишає кімнату найдавнішому присутньому, а порожню першому, хто повернеться', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  // Запас власника справжній, а годинник кімнат керований: межі не залежать від пауз планувальника
  const clock = fakeClock(), grace = 30_000, pause = 10_000;
  const srv = await start({ port: 0, dataDir, games: { codenames: fake }, hostGrace: grace, clock });
  port = srv.port;
  const [O, S, G] = ['Власник', 'Наступник', 'Гість'].map((n) => new Bot(n));
  try {
    for (const b of [O, S, G]) await b.profile();
    ({ id: room, code } = (await O.http('POST', '/api/rooms')).body);
    for (const b of [O, S, G]) await b.connect();
    await G.until((x) => x.members.filter((m) => m.online).length === 3);
    // запас буту минув: далі корона лише за присутністю
    clock.advance(grace + 100);
    // S закриває вкладку, але не дочитує відповідь: сервер отримав close-кадр (CLOSING), а close-події ще немає
    S.ws!.pause();
    S.ws!.close();
    await poll(() => sockets(srv, S)[0]?.readyState === WebSocket.CLOSING, 'CLOSING у S');
    fail(await O.send({ t: 'room.crown', user: S.me }), 'BAD_ACTION');
    S.ws!.resume();
    await S.closeCode();
    await poll(() => !sockets(srv, S).length, 'close-подія S');
    const awayAt = clock.now();
    // у межах grace S ще «онлайн», але без живого сокета корону не бере
    fail(await O.send({ t: 'room.crown', user: S.me }), 'BAD_ACTION');
    // власник вийшов, S давніший, але не на зв’язку: кімната назавжди переходить найдавнішому присутньому, G (product-v3 розділ 1)
    clock.advance(pause);
    assert.ok(clock.now() - awayAt > 5_000);
    ok(await O.send({ t: 'room.leave' }));
    const r = await G.until((x) => x.ownerId === G.me);
    assert.equal(r.hostId, G.me);
    ok(await G.send({ t: 'room.pick', game: 'codenames' }));
    // S повертається: учасник, але не власник
    await S.connect();
    assert.equal((await G.until((x) => x.members.filter((m) => m.online).length === 2)).ownerId, G.me);
    // G теж виходить, S один: власник S. S виходить, кімната порожня: власника немає, ним стає перший, хто повернеться
    ok(await G.send({ t: 'room.leave' }));
    assert.equal((await S.until((x) => x.ownerId === S.me)).hostId, S.me);
    ok(await S.send({ t: 'room.leave' }));
    await O.connect();
    assert.deepEqual([(await O.until(() => true)).ownerId, O.room!.hostId], [O.me, O.me]);
  } finally {
    [O, S, G].forEach((b) => b.ws?.close());
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

// Кімната на один вечір (decisions-log 2026-12-03): 2 год після того, як пішов останній, кімната геть з пам’яті й БД, код
// вільний, партії лишаються, а новий власник того самого коду їх не бачить. Годинник кімнат керований, sweep викликається явно
test('кімната на один вечір: закрита рівно через 2 год після останнього й без sweep, з людьми лишається; той самий код наново це нова кімната, старе посилання її не відкриває', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const clock = fakeClock(), H2 = 2 * 3600_000;
  const srv = await start({ port: 0, dataDir, games: { codenames: fake }, clock, codes: () => '4821' });
  port = srv.port;
  const [A, B] = ['Аня', 'Богдан'].map((n) => new Bot(n));
  try {
    for (const b of [A, B]) await b.profile();
    ({ id: room, code } = (await A.http('POST', '/api/rooms')).body);
    for (const b of [A, B]) await b.connect();
    ok(await A.send({ t: 'game.launch' }));
    ok(await A.act('start'));
    for (let i = 0; i < 2; i++) ok(await B.act('point'));
    const win = ok(await B.act('point'));
    await A.until((x) => x.rev >= win.rev && x.evening.length === 1);
    // хтось на зв’язку: кімната лишається, хоч updated_at у БД давній
    const db = openDb(dataDir);
    db.touchRoom(clock.now() - 3 * H2, room);
    db.close();
    clock.advance(3 * H2);
    assert.deepEqual(srv.hub.sweep(), []);
    // B вийшов насовсім, A закрив вкладку: відлік від того, хто пішов останнім
    ok(await B.send({ t: 'room.leave' }));
    clock.advance(60_000);
    A.ws!.close();
    await poll(() => srv.hub.live.get(room)!.clients.size === 0, 'кімната без сокетів');
    // 1:59:59 кімната чинна: перевірка коду й boot строку не подовжують
    clock.advance(H2 - 1);
    assert.equal((await A.http('GET', `/api/rooms/${code}`)).status, 200);
    assert.equal((await A.http('GET', `/api/boot?room=${room}`)).status, 200);
    // 2:00:00 закрита одразу, ще до хвилинного sweep: код, посилання й сокет однаково
    clock.advance(1);
    assert.equal((await A.http('GET', `/api/rooms/${code}`)).status, 404);
    const link = await fetch(`${base()}/r/${room}`, { redirect: 'manual' });
    assert.deepEqual([link.status, link.headers.get('location')], [302, '/?gone=']);
    assert.equal(srv.hub.live.has(room), false);
    assert.deepEqual(srv.hub.sweep(), []);   // уже прибрана
    A.open();
    assert.equal(await A.closeCode(), CLOSE.NO_ROOM);
    // партія лишилась без кімнати; той самий код наново: нова кімната з новим id, без старих перемог і вечора
    const raw = new DatabaseSync(join(dataDir, 'app.db'));
    assert.deepEqual((raw.prepare('SELECT room FROM matches').all() as { room: string | null }[]).map((m) => m.room), [null]);
    raw.close();
    const old = room;
    ({ id: room, code } = (await A.http('POST', '/api/rooms')).body);
    assert.equal(code, '4821');
    assert.notEqual(room, old);
    assert.equal((await A.http('GET', `/api/rooms/${code}`)).body.id, room);
    // старе посилання не веде в нову кімнату з тим самим кодом: ні сторінка, ні сокет
    assert.equal((await fetch(`${base()}/r/${old}`, { redirect: 'manual' })).headers.get('location'), '/?gone=');
    A.open(old);
    assert.equal(await A.closeCode(), CLOSE.NO_ROOM);
    for (const b of [A, B]) await b.connect();
    const r = await A.until((x) => x.members.length === 2);
    assert.deepEqual([r.evening.length, ...r.members.map((m) => [m.wins, m.plays])], [0, [0, 0], [0, 0]]);
  } finally {
    [A, B].forEach((b) => b.ws?.close());
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('кімната на один вечір через рестарт: хто не повернувся, втрачає кімнату за 2 год; запас тихого рестарту нічого не видаляє', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const clock = fakeClock(), H2 = 2 * 3600_000, resume = 800;
  const opts = { port: 0, dataDir, games: { codenames: fake }, resume, clock };
  let srv = await start(opts);
  port = srv.port;
  const [A, B] = ['Аня', 'Богдан'].map((n) => new Bot(n));
  try {
    for (const b of [A, B]) await b.profile();
    const made = [(await A.http('POST', '/api/rooms')).body, (await B.http('POST', '/api/rooms')).body] as { id: string; code: string }[];
    const [one, two] = made.map((m) => m.id);
    A.open(one);
    B.open(two);
    await A.until(() => true);
    await B.until(() => true);
    await srv.close();
    for (const b of [A, B]) assert.equal(await b.closeCode(), 1012);
    // рестарт: A повертається, B ні. Кімната B не завантажена, відлік від зупинки (stop() записав updated_at)
    srv = await start({ ...opts, port });
    A.open(one);
    await A.until(() => true);
    clock.advance(H2 - 1);
    assert.deepEqual(srv.hub.sweep(), []);
    clock.advance(1);
    assert.deepEqual(srv.hub.sweep(), [two]);
    assert.deepEqual([(await A.http('GET', `/api/rooms/${made[0].code}`)).status, (await A.http('GET', `/api/rooms/${made[1].code}`)).status], [200, 404]);
    // A пішов, процес зупинився й піднявся через 3 год: у запасі тихого рестарту кімнату не чіпаємо, A встигає повернутись
    A.ws!.close();
    await poll(() => srv.hub.live.get(one)!.clients.size === 0, 'кімната без сокетів');
    await srv.close();
    clock.advance(3 * H2 / 2);
    srv = await start({ ...opts, port });
    assert.deepEqual(srv.hub.sweep(), []);
    A.open(one);
    await A.until(() => true);
    clock.advance(resume + 51);
    assert.deepEqual(srv.hub.sweep(), []);
    assert.equal(srv.hub.live.has(one), true);
  } finally {
    [A, B].forEach((b) => b.ws?.close());
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('порядок учасників з однаковим joined_at той самий після повторного відкриття БД', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  let db = openDb(dataDir);
  try {
    db.createRoom('1111', '1111', null, 'codenames', 0, 0);
    for (const [u, at] of [['z', 1000], ['m', 1001], ['a', 1001], ['b', 1002]] as const) db.addMember('1111', u, at);
    db.close();
    db = openDb(dataDir);
    assert.deepEqual(db.members('1111').map((m) => m.user), ['z', 'm', 'a', 'b']);
  } finally {
    db.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

// Регресія рев’ю (P2): компанія грає без перерви понад 6 год; початок вечора наявних кімнат іде ланцюжком партій, а не вікном 6 год
// Версія 3 це БД з тихим рестартом (стовпець online, PR #6): міграція вечора йде четвертою й не пропускається
for (const from of [2, 3]) test(`міграція 4 з версії ${from}: початок вечора наявних кімнат ланцюжком партій і відкритої сесії`, () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const H = 3600_000, now = Date.now();
  const old = new DatabaseSync(join(dataDir, 'app.db'));
  for (const m of MIGRATIONS.slice(0, from)) old.exec(m as string);
  old.exec(`PRAGMA user_version = ${from}`);
  const room = old.prepare(`INSERT INTO rooms(code, owner, pick, session, memory, rev, created_at, updated_at) VALUES (?, NULL, 'codenames', ?, '{}', 0, 0, ?)`);
  const match = old.prepare(`INSERT INTO matches(room, game, players, result, started_at, finished_at) VALUES (?, 'codenames', '[]', '{"players":[],"winners":[]}', ?, ?)`);
  room.run('1111', null, now);                  // довгий вечір: партії 8, 5 і 1 год тому
  for (const h of [8, 5, 1]) match.run('1111', now - h * H, now - h * H + H / 4);
  room.run('2222', null, now);                  // вчорашня партія за межею 6 год не входить
  for (const h of [20, 1]) match.run('2222', now - h * H, now - h * H + H / 4);
  room.run('3333', JSON.stringify({ startedAt: now - 9 * H }), now);   // сесія відкрита 9 год тому, перша партія 8.5 год тому
  match.run('3333', now - 17 * H, now - 16 * H);
  match.run('3333', now - 8.5 * H, now - 8 * H);
  room.run('4444', null, 5000);                 // без партій: остання активність
  // міграція 5 далі видаляє всі кімнати, тож четверта йде напряму на старій БД
  try {
    (MIGRATIONS[3] as (db: DatabaseSync) => void)(old);
    const at = (c: string) => (old.prepare('SELECT evening_at FROM rooms WHERE code = ?').get(c) as { evening_at: number }).evening_at;
    assert.deepEqual(['1111', '2222', '3333', '4444'].map(at), [now - 8 * H, now - H, now - 9 * H, 5000]);
    assert.equal((old.prepare('SELECT COUNT(*) AS n FROM matches WHERE room = ? AND finished_at >= ?').get('1111', at('1111')) as { n: number }).n, 3);
  } finally {
    old.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

// Кімнати на один вечір (decisions-log 2026-12-03): міграція 5 видаляє всі старі кімнати й учасників, а партії лишаються без кімнати
test('міграція 5: старі кімнати геть, партії лишаються; код, виданий наново, не бачить старих партій', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const file = join(dataDir, 'app.db');
  const old = new DatabaseSync(file);
  for (const m of MIGRATIONS.slice(0, 4)) if (typeof m === 'string') old.exec(m); else m(old);
  old.exec('PRAGMA user_version = 4');
  const room = old.prepare(`INSERT INTO rooms(code, owner, pick, session, memory, rev, created_at, updated_at) VALUES (?, 'u1', 'codenames', NULL, '{}', 0, 0, ?)`);
  const match = old.prepare(`INSERT INTO matches(room, game, players, result, started_at, finished_at) VALUES (?, 'codenames', ?, '{"players":[],"winners":[]}', 1, 2)`);
  room.run('1111', Date.now());   // свіжа постійна кімната теж іде геть
  room.run('2222', 0);
  for (const c of ['1111', '2222']) old.prepare('INSERT INTO members(room, user, joined_at) VALUES (?, ?, 0)').run(c, 'u1');
  const players = JSON.stringify([{ id: 'u1', won: 1 }, { id: 'u2', won: 0 }]);
  for (const c of ['1111', '1111', '2222']) match.run(c, players);
  old.close();
  const raw = () => {
    const d = new DatabaseSync(file);
    try {
      return {
        matches: (d.prepare('SELECT room, players FROM matches ORDER BY id').all() as { room: string | null; players: string }[]).map((m) => ({ ...m })),
        members: (d.prepare('SELECT COUNT(*) AS n FROM members').get() as { n: number }).n,
        fk: d.prepare('PRAGMA foreign_key_check').all().length,
      };
    } finally { d.close(); }
  };
  let db = openDb(dataDir);
  try {
    assert.deepEqual([db.room('1111'), db.room('2222')], [undefined, undefined]);
    db.close();
    assert.deepEqual(raw(), { matches: [0, 1, 2].map(() => ({ room: null, players })), members: 0, fk: 0 });
    db = openDb(dataDir);
    // той самий код наново: ні перемог, ні партій вечора від попередньої компанії
    db.createRoom('1111', '1111', 'u3', 'codenames', 10, 10);
    assert.deepEqual([db.stats('1111'), db.played('1111', 0)], [[], []]);
    // нова схема: видалення кімнати лишає її партію з room = NULL, а не стирає каскадом
    db.addMember('1111', 'u3', 10);
    db.addMatch('1111', 'codenames', (JSON.parse(players) as { id: string; won: number }[]).map((p) => ({ ...p, place: null })), '{"players":[],"winners":[]}', 11, 12);
    assert.equal(db.stats('1111').length, 2);
    assert.deepEqual(db.expire(9, []), [], 'межа: updated_at пізніше за before');
    assert.deepEqual(db.expire(10, ['1111']), [], 'keep');
    assert.deepEqual(db.expire(10, []), ['1111']);
    db.close();
    const after = raw();
    assert.deepEqual([after.matches.length, after.matches.every((m) => m.room === null), after.members, after.fk], [4, true, 0, 0]);
  } finally {
    try { db.close(); } catch { /* уже закрита */ }
    rmSync(dataDir, { recursive: true, force: true });
  }
});

// Регресія CI: браузер відкриває з’єднання наперед (preconnect) і може не надіслати жодного запиту. closeIdleConnections()
// таке з’єднання простоєм не вважає, тож close() чекав, поки браузер сам його закриє (на CI хвилинами, тест падав за таймаутом).
test('close() не чекає на з’єднання без жодного запиту', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const srv = await start({ port: 0, dataDir });
  const sock = connect(srv.port, '127.0.0.1');
  await once(sock, 'connect');
  const guard = setTimeout(() => sock.destroy(), 4000);   // без фіксу close() інакше висів би, поки клієнт сам не піде
  try {
    const t0 = Date.now();
    await srv.close();
    assert.ok(Date.now() - t0 < 3000, `close() тривав ${Date.now() - t0} мс`);
  } finally {
    clearTimeout(guard);
    sock.destroy();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('головна: створення з грою з маніфесту, «Повернутися» лише своєї кімнати, вихід з головної', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const srv = await start({ port: 0, dataDir, games: { codenames: fake } });
  port = srv.port;
  const [A, B, X] = ['Іван', 'Оля', 'Чужий'].map((n) => new Bot(n));
  try {
    for (const b of [A, B, X]) await b.profile();
    // гра «скоро» чи невідома не створює кімнату з собою: перша готова
    for (const game of ['detective', 'nope', 42]) {
      ({ id: room, code } = (await X.http('POST', '/api/rooms', { game })).body);
      assert.equal((await X.connect()).pick, 'codenames');
      X.ws!.close();
    }
    const raw = await fetch(base() + '/api/rooms', { method: 'POST', headers: { origin: base(), cookie: A.cookie }, body: '{' });
    assert.equal(raw.status, 400);
    ({ id: room, code } = (await A.http('POST', '/api/rooms', { game: 'codenames' })).body);
    // створена, але ще не зайдена кімната не стає «Повернутися»
    assert.equal((await A.http('GET', '/api/boot')).body.room, null);
    await A.connect();
    await B.connect();
    const boot = (await A.http('GET', '/api/boot')).body;
    assert.equal(boot.room.code, code);
    assert.deepEqual(boot.room.members.map((m: { name: string; me: boolean; online: boolean; wins: number }) => [m.name, m.me, m.online, m.wins]),
      [['Іван', true, true, 0], ['Оля', false, true, 0]]);
    // id людей і корона: меню гравця з головної в того, хто керує (ті самі id, що всі учасники бачать у RoomView)
    assert.deepEqual(boot.room.members.map((m: { id: string; host: boolean }) => [m.id, m.host]), [[A.me, true], [B.me, false]]);
    assert.deepEqual([boot.room.id, boot.room.host, boot.room.owner], [room, true, true]);
    // вихід: чужий Origin, не учасник, учасник
    assert.equal((await A.http('POST', `/api/rooms/${room}/leave`, undefined, 'http://evil.test')).status, 403);
    assert.equal((await X.http('POST', `/api/rooms/${room}/leave`)).status, 404);
    assert.equal((await A.http('POST', `/api/rooms/${room}/leave`)).status, 204);
    assert.equal(await A.closeCode(), 4003);
    assert.deepEqual((await B.until((x) => x.members.length === 1)).members.map((m) => m.id), [B.me]);
    assert.equal((await A.http('GET', '/api/boot')).body.room, null);
    assert.equal((await A.http('POST', `/api/rooms/${room}/leave`)).status, 404);
  } finally {
    [A, B, X].forEach((b) => b.ws?.close());
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

// ---------- Google, злиття гостя, друзі й рейтинг (home-final PR 2) ----------

/** Вхід Google ботом: /auth/google, підставний Google, callback; sid з відповіді callback стає cookie бота. */
async function login(b: Bot, fg: FakeGoogle, sub: string, next = '/') {
  fg.state.sub = sub;
  const r1 = await fetch(`${base()}/auth/google?next=${encodeURIComponent(next)}`, { headers: { cookie: b.cookie }, redirect: 'manual' });
  if (r1.status !== 302) return { status: r1.status, location: null as string | null, sid: false, replay: async () => false };
  const flow = r1.headers.get('set-cookie')!.split(';')[0];
  const r2 = await fetch(r1.headers.get('location')!, { redirect: 'manual' });
  const cb = r2.headers.get('location')!, jar = [b.cookie, flow].filter(Boolean).join('; ');
  const r3 = await fetch(cb, { headers: { cookie: jar }, redirect: 'manual' });
  const sid = r3.headers.getSetCookie().find((c) => c.startsWith('sid='));
  if (sid) b.cookie = sid.split(';')[0];
  // той самий callback з тією самою cookie вдруге: має не пройти
  const replay = async () => !!(await fetch(cb, { headers: { cookie: jar }, redirect: 'manual' })).headers.getSetCookie().find((c) => c.startsWith('sid='));
  return { status: r3.status, location: r3.headers.get('location'), sid: !!sid, auth: r1.headers.get('location')!, replay };
}
const bootOf = async (b: Bot) => (await b.http('GET', '/api/boot')).body as IndexBoot;
const meId = async (b: Bot) => (await b.http('GET', '/api/me')).body?.id as string | undefined;

test('Google без налаштування: маршрутів і кнопки немає, решта працює', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const srv = await start({ port: 0, dataDir, games: { codenames: fake }, google: null });
  port = srv.port;
  try {
    const A = new Bot('Іван');
    await A.profile();
    assert.equal((await fetch(`${base()}/auth/google`, { redirect: 'manual' })).status, 404);
    assert.equal((await fetch(`${base()}/auth/google/callback?code=x&state=y`, { redirect: 'manual' })).status, 404);
    assert.equal((await bootOf(A)).auth, 'off');
    assert.equal((await A.http('GET', '/api/friends')).status, 401);
    assert.equal((await A.http('POST', '/api/rooms')).status, 201);
  } finally {
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('Google: перший вхід лишає того самого гостя, state, nonce, iss, aud, exp, повтор і чужий next не проходять, вихід', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const fg = await fakeGoogle();
  const srv = await start({ port: 0, dataDir, games: { codenames: fake }, google: fg.conf });
  port = srv.port;
  try {
    const A = new Bot('Іван');
    await A.profile();
    const guest = await meId(A);
    assert.equal((await bootOf(A)).auth, 'guest');
    const r = await login(A, fg, 'sub-a', '/r/1234');
    assert.deepEqual([r.status, r.location, r.sid], [302, '/r/1234', true]);
    // PKCE S256, scope лише openid, redirect_uri з адреси сервера
    const q = new URL(r.auth!).searchParams;
    assert.deepEqual([q.get('code_challenge_method'), q.get('scope'), q.get('redirect_uri')], ['S256', 'openid', `${base()}/auth/google/callback`]);
    assert.equal(await meId(A), guest, 'перший вхід не міняє userId');
    assert.equal((await bootOf(A)).auth, 'account');
    assert.equal(await r.replay(), false, 'та сама cookie вдруге');

    // чужий next веде додому
    const B = new Bot('Оля');
    await B.profile();
    assert.equal((await login(B, fg, 'sub-b', 'https://evil.test/')).location, '/');
    // зіпсований id_token: входу немає, гість лишається гостем
    for (const t of ['iss', 'aud', 'nonce', 'exp'] as const) {
      const C = new Bot(`C${t}`);
      await C.profile();
      const before = C.cookie;
      fg.state.tamper = t;
      const x = await login(C, fg, `sub-${t}`);
      assert.equal(x.sid, false, t);
      assert.equal(C.cookie, before);
      assert.equal((await bootOf(C)).auth, 'guest', t);
    }
    // state не той: cookie потоку не підходить до відповіді
    const D = new Bot('Д');
    await D.profile();
    const r1 = await fetch(`${base()}/auth/google`, { headers: { cookie: D.cookie }, redirect: 'manual' });
    const flow = r1.headers.get('set-cookie')!.split(';')[0];
    const cb = (await fetch(r1.headers.get('location')!, { redirect: 'manual' })).headers.get('location')!.replace(/state=[^&]+/, 'state=forged');
    assert.equal((await fetch(cb, { headers: { cookie: `${D.cookie}; ${flow}` }, redirect: 'manual' })).headers.getSetCookie().some((c) => c.startsWith('sid=')), false);
    // без cookie потоку взагалі
    assert.equal((await fetch(`${base()}/auth/google/callback?code=c1&state=x`, { redirect: 'manual' })).headers.getSetCookie().some((c) => c.startsWith('sid=')), false);

    // вхід без профілю: акаунт є, профілю ще немає; нік дає POST /api/profile, userId той самий
    const E = new Bot('Без');
    await login(E, fg, 'sub-e');
    const eb = await bootOf(E);
    assert.deepEqual([eb.me, eb.auth], [null, 'account']);
    const id = (await E.profile()).body.me.id;
    assert.equal(await meId(E), id);
    assert.equal((await bootOf(E)).auth, 'account');
    // вихід: sid геть, далі новий гість
    const out = await fetch(`${base()}/auth/logout`, { method: 'POST', headers: { origin: base(), cookie: E.cookie } });
    assert.equal(out.status, 204);
    assert.match(out.headers.get('set-cookie') ?? '', /^sid=;.*Max-Age=0/);
    assert.equal((await fetch(`${base()}/auth/logout`, { method: 'POST', headers: { origin: 'http://evil.test', cookie: E.cookie } })).status, 403);
  } finally {
    await srv.close();
    await fg.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('новий Google у браузері, де вже акаунт: новий userId, старий акаунт лишає свій Google (рев’ю #35)', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const fg = await fakeGoogle();
  const srv = await start({ port: 0, dataDir, games: { codenames: fake }, google: fg.conf });
  port = srv.port;
  try {
    const A = new Bot('Іван');
    await A.profile();
    const id = await meId(A);
    await login(A, fg, 'sub-a');
    const B = new Bot('Оля');
    B.cookie = A.cookie;
    await login(B, fg, 'sub-b');
    assert.notEqual(B.cookie, A.cookie);
    const bb = await bootOf(B);
    assert.deepEqual([bb.me, bb.auth], [null, 'account']);
    await B.profile();
    assert.notEqual(await meId(B), id);
    assert.equal(await meId(A), id);
    const A2 = new Bot('Іван');
    await bootOf(A2);   // свіжий браузер: sid гостя без профілю
    await login(A2, fg, 'sub-a');
    assert.equal(await meId(A2), id, 'вхід старим Google відкриває старий акаунт з профілем');
  } finally {
    await srv.close();
    await fg.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('злиття гостя з акаунтом: посеред партії відкладено, ролі не змішуються, партія з обома рахується раз', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const fg = await fakeGoogle();
  const srv = await start({ port: 0, dataDir, games: { codenames: fake }, google: fg.conf });
  port = srv.port;
  const [U, G, X] = ['Акаунт', 'Гість', 'Друг'].map((n) => new Bot(n));
  try {
    for (const b of [U, G, X]) await b.profile();
    await login(U, fg, 'sub-u');
    ({ id: room, code } = (await U.http('POST', '/api/rooms')).body);
    for (const b of [U, G, X]) await b.connect();
    await U.until((x) => x.members.length === 3 && (x.session?.view as unknown as View | undefined)?.seats.length === 3);
    // партія 1: за столом і акаунт, і гість (одна людина з двох пристроїв), виграє гість
    ok(await U.act('start'));
    for (let i = 0; i < 3; i++) ok(await G.act('point'));
    await U.until((x) => (x.session?.view as unknown as View).phase === 'over');
    // партія 2 йде: вхід гостя тим самим Google відкладено, гість грає далі своїм місцем
    ok(await U.act('rematch'));
    await G.until((x) => (x.session?.view as unknown as View).phase === 'play');
    const gSecret = G.view().mine!, uSecret = U.view().mine!;
    assert.notEqual(gSecret, uSecret);
    const gid = G.me, gCookie = G.cookie;
    await login(G, fg, 'sub-u');
    assert.equal(G.cookie, gCookie, 'посеред партії браузер лишається гостем');
    assert.equal((await bootOf(G)).auth, 'pending');
    assert.equal(G.cookie, gCookie);
    ok(await G.act('point'));
    assert.equal(G.view().mine, gSecret);
    assert.equal(U.view().mine, uSecret);
    // партія 2 скінчилась (виграв акаунт): тепер злиття проходить на наступному запиті гостя, і браузер отримує sid акаунта
    for (let i = 0; i < 3; i++) ok(await U.act('point'));
    await G.until((x) => (x.session?.view as unknown as View).phase === 'over');
    assert.equal((await bootOf(G)).auth, 'account');
    assert.notEqual(G.cookie, gCookie);
    assert.equal(await meId(G), U.me);
    // сокет гостя тепер бачить проєкцію того самого місця, що й акаунт: таємниця акаунта, ніколи обидві
    const v = await G.until((x) => (x.session?.view as unknown as View).mine === uSecret);
    assert.ok(!JSON.stringify(v).includes(gSecret), 'таємниця гостя після злиття');
    assert.ok(!JSON.stringify(U.room).includes(gSecret), 'акаунт ніколи не бачив таємниці гостя');
    assert.deepEqual(v.members.map((m) => m.id), [U.me, X.me]);
    assert.deepEqual((v.session!.view as unknown as View).seats.filter((s) => s === U.me).length, 1);
    assert.ok(!JSON.stringify(v).includes(gid), 'старий id гостя ніде в кімнаті');
    // сокет гостя отримав новий welcome: клієнт кімнати знає себе як акаунт без перепідключення (рев’ю #35)
    assert.equal(G.me, U.me);
    // старий sid гостя більше нікого не відкриває
    assert.equal((await fetch(`${base()}/api/me`, { headers: { cookie: gCookie } })).status, 401);
    // рейтинг акаунта: дві партії (перша з обома рахується раз), дві перемоги (гостя й акаунта)
    const f = (await U.http('GET', '/api/friends')).body as Friends;
    assert.deepEqual(f.rating.codenames?.filter((r) => r.me).map((r) => [r.wins, r.plays]), [[2, 2]]);
    // перемоги вечора на плитах і в кімнаті теж без подвоєння
    assert.equal(U.member(U).wins, 2);
    assert.deepEqual((await bootOf(U)).room!.members.filter((m) => m.me).map((m) => m.wins), [2]);
  } finally {
    [U, G, X].forEach((b) => b.ws?.close());
    await srv.close();
    await fg.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('злиття в акаунт без ніка: нік і знак гостя переходять, сокет гостя отримує welcome акаунта (рев’ю #35)', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const fg = await fakeGoogle();
  const srv = await start({ port: 0, dataDir, games: { codenames: fake }, google: fg.conf });
  port = srv.port;
  const [A, G, X] = ['Без', 'Гість', 'Друг'].map((n) => new Bot(n));
  try {
    await login(A, fg, 'sub-a');   // пристрій 1: вхід без ніка
    assert.equal((await bootOf(A)).me, null);
    for (const b of [G, X]) await b.profile();
    ({ id: room, code } = (await G.http('POST', '/api/rooms')).body);
    for (const b of [G, X]) await b.connect();
    const gid = G.me;
    await login(G, fg, 'sub-a');   // пристрій 2: гість у кімнаті входить тим самим Google, партії немає
    const acc = await meId(G);
    assert.ok(acc && acc !== gid);
    assert.equal(await meId(A), acc);
    const v = await G.until((x) => x.members.some((m) => m.id === acc));
    assert.equal(G.me, acc);
    assert.equal(v.members.find((m) => m.id === acc)?.name, 'Гість');
    assert.equal(v.hostId, acc);
    assert.equal((await bootOf(A)).me?.name, 'Гість');
  } finally {
    [A, G, X].forEach((b) => b.ws?.close());
    await srv.close();
    await fg.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('злиття поза кімнатою: невантажені кімнати, власник і членство переходять до акаунта', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const fg = await fakeGoogle();
  const srv = await start({ port: 0, dataDir, games: { codenames: fake }, google: fg.conf });
  port = srv.port;
  const [U, G] = ['Акаунт', 'Гість'].map((n) => new Bot(n));
  try {
    for (const b of [U, G]) await b.profile();
    await login(U, fg, 'sub-u2');
    ({ id: room, code } = (await G.http('POST', '/api/rooms')).body);
    await G.connect();
    G.ws!.close();
    await G.closeCode();
    srv.hub.live.delete(room);   // кімната лише в БД
    await login(G, fg, 'sub-u2');
    assert.equal(await meId(G), await meId(U));
    const b = await bootOf(U);
    assert.equal(b.room?.code, code);
    assert.deepEqual(b.room!.members.map((m) => [m.name, m.me]), [['Акаунт', true]]);   // нік і знак акаунта, не гостя
    await U.connect();
    assert.equal(U.room!.ownerId, U.me);
  } finally {
    [U, G].forEach((b) => b.ws?.close());
    await srv.close();
    await fg.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('друзі: запит лише після спільної партії й лише між акаунтами; рейтинг зі спільними місцями; чемпіони на плитках', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const fg = await fakeGoogle();
  const srv = await start({ port: 0, dataDir, games: { codenames: fake }, google: fg.conf });
  port = srv.port;
  const [A, B, C, D] = ['Аня', 'Богдан', 'Віра', 'Гість'].map((n) => new Bot(n));
  try {
    for (const b of [A, B, C, D]) await b.profile();
    for (const [b, s] of [[A, 'a'], [B, 'b'], [C, 'c']] as const) await login(b, fg, `sub-${s}`);
    const ids = await Promise.all([A, B, C, D].map(meId));
    const ask = (from: Bot, to: string, what = 'ask') => from.http('POST', `/api/friends/${what}`, { id: to });
    assert.equal((await ask(A, ids[1]!)).status, 409, 'без спільної партії');
    ({ id: room, code } = (await A.http('POST', '/api/rooms')).body);
    for (const b of [A, B, C, D]) await b.connect();
    await A.until((x) => (x.session?.view as unknown as View | undefined)?.seats.length === 4);
    ok(await A.act('start'));
    for (let i = 0; i < 3; i++) ok(await B.act('point'));
    await A.until((x) => (x.session?.view as unknown as View).phase === 'over');

    assert.equal((await ask(A, ids[3]!)).status, 400, 'гість не друг');
    assert.equal((await ask(A, ids[0]!)).status, 400, 'сам собі');
    assert.equal((await D.http('GET', '/api/friends')).status, 401);
    assert.equal((await A.http('POST', '/api/friends/ask', { id: ids[1] }, 'http://evil.test')).status, 403);
    const fa = (await A.http('GET', '/api/friends')).body as Friends;
    assert.deepEqual(fa.played.map((p) => p.name).sort(), ['Богдан', 'Віра']);   // з ким грав, лише акаунти
    assert.deepEqual(((await ask(A, ids[1]!)).body as Friends).outgoing.map((p) => p.name), ['Богдан']);
    assert.equal((await ask(A, ids[1]!)).status, 409, 'вдруге');
    assert.deepEqual(((await B.http('GET', '/api/friends')).body as Friends).incoming.map((p) => p.name), ['Аня']);
    assert.deepEqual(((await ask(B, ids[0]!, 'accept')).body as Friends).friends.map((p) => p.name), ['Аня']);
    assert.equal((await ask(C, ids[0]!)).status, 200);
    // зустрічний запит означає згоду
    assert.deepEqual(((await ask(A, ids[2]!)).body as Friends).friends.map((p) => p.name).sort(), ['Богдан', 'Віра']);

    const rate = ((await A.http('GET', '/api/friends')).body as Friends).rating.codenames!;
    assert.deepEqual(rate.map((r) => [r.name, r.wins, r.plays, r.place]), [['Богдан', 1, 1, 1], ['Аня', 0, 1, 2], ['Віра', 0, 1, 2]]);
    assert.deepEqual((await bootOf(A)).champs.codenames?.map((c) => c.name), ['Богдан']);
    // гість бачить переможців цього вечора
    assert.deepEqual((await bootOf(D)).champs.codenames?.map((c) => [c.name, c.wins]), [['Богдан', 1]]);
    // прибрати друга
    assert.deepEqual(((await ask(A, ids[2]!, 'drop')).body as Friends).friends.map((p) => p.name), ['Богдан']);
  } finally {
    [A, B, C, D].forEach((b) => b.ws?.close());
    await srv.close();
    await fg.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('злиття на сторінці кімнати: кінець партії просить сокет гостя спитати HTTP, і sid акаунта приходить без перезавантаження', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const fg = await fakeGoogle();
  const srv = await start({ port: 0, dataDir, games: { codenames: fake }, google: fg.conf });
  port = srv.port;
  const [U, G, X] = ['Акаунт', 'Гість', 'Друг'].map((n) => new Bot(n));
  try {
    for (const b of [U, G, X]) await b.profile();
    await login(U, fg, 'sub-u');
    ({ id: room, code } = (await U.http('POST', '/api/rooms')).body);
    for (const b of [U, G, X]) await b.connect();
    await U.until((x) => (x.session?.view as unknown as View | undefined)?.seats.length === 3);
    ok(await U.act('start'));
    const gCookie = G.cookie, gid = G.me;
    await login(G, fg, 'sub-u');
    assert.equal(G.cookie, gCookie, 'посеред партії злиття відкладено');
    assert.equal(G.merges, 0);
    // сокет, відкритий посеред чекання, знає, що він гість, який чекає злиття
    G.ws!.close();
    await G.connect();
    assert.equal(G.pending, true);
    assert.equal(U.pending, false);
    // партія скінчилась: сокет гостя просить спитати HTTP, інші ні
    for (let i = 0; i < 3; i++) ok(await X.act('point'));
    await G.waitFor(() => (G.merges ? true : undefined), 'merge');
    assert.deepEqual([U.merges, X.merges], [0, 0]);
    // те, що робить клієнт кімнати: GET /api/boot?room=<id>; відповідь дає sid акаунта, а сокет отримує welcome акаунта
    const r = await G.http('GET', `/api/boot?room=${room}`);
    assert.equal(r.status, 200);
    assert.notEqual(G.cookie, gCookie);
    assert.equal(await meId(G), U.me);
    await G.waitFor(() => (G.me === U.me ? true : undefined), 'welcome акаунта');
    assert.ok(!JSON.stringify(G.room).includes(gid), 'старий id гостя ніде в кімнаті');
    // «До кімнати» (game.end) теж просить: новий гість чекає злиття, поки партія йде, і хост її закінчує
    const H = new Bot('Ще гість');
    await H.profile();
    await H.connect();
    ok(await U.act('rematch'));
    await login(H, fg, 'sub-u');
    assert.equal((await bootOf(H)).auth, 'pending');
    ok(await U.send({ t: 'game.end' }));
    await H.waitFor(() => (H.merges ? true : undefined), 'merge після game.end');
    H.ws?.close();
  } finally {
    [U, G, X].forEach((b) => b.ws?.close());
    await srv.close();
    await fg.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('гість чекав злиття з акаунтом A і увійшов іншим Google: новим він стає ним, наявний забирає гостя, чекання з A знято', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const fg = await fakeGoogle();
  const srv = await start({ port: 0, dataDir, games: { codenames: fake }, google: fg.conf });
  port = srv.port;
  const [A, B, G1, G2, X] = ['Акаунт А', 'Акаунт Б', 'Гість 1', 'Гість 2', 'Друг'].map((n) => new Bot(n));
  try {
    for (const b of [A, B, G1, G2, X]) await b.profile();
    await login(A, fg, 'sub-a');
    await login(B, fg, 'sub-b');
    ({ id: room, code } = (await A.http('POST', '/api/rooms')).body);
    for (const b of [A, G1, G2, X]) await b.connect();
    await A.until((x) => (x.session?.view as unknown as View | undefined)?.seats.length === 4);
    ok(await A.act('start'));
    // обидва гості за столом з акаунтом А посеред партії: злиття з А відкладено
    for (const g of [G1, G2]) {
      await login(g, fg, 'sub-a');
      assert.equal((await bootOf(g)).auth, 'pending');
    }
    // гість 1 обрав новий Google: стає ним сам, з тим самим id, і більше нічого не чекає
    const g1 = G1.me;
    await login(G1, fg, 'sub-new');
    assert.equal(await meId(G1), g1);
    assert.equal((await bootOf(G1)).auth, 'account');
    // гість 2 обрав наявний акаунт Б (Б не за столом): злиття з Б проходить одразу, чекання з А знято
    await login(G2, fg, 'sub-b');
    assert.equal(await meId(G2), B.me || (await meId(B)));
    assert.equal((await bootOf(G2)).auth, 'account');
    // кінець партії: ні А, ні гостю 1 нічого зливати не треба
    for (let i = 0; i < 3; i++) ok(await X.act('point'));
    await A.until((x) => (x.session?.view as unknown as View).phase === 'over');
    assert.equal(await meId(A), A.me);
    assert.equal(await meId(G1), g1);
    assert.equal(G1.merges, 0);
  } finally {
    [A, B, G1, G2, X].forEach((b) => b.ws?.close());
    await srv.close();
    await fg.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('профіль акаунта: друзі на зв’язку в кімнаті й на сайті, історія лише своєї участі; плівка вечора й цеглинки на головній', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const fg = await fakeGoogle();
  const srv = await start({ port: 0, dataDir, games: { codenames: fake }, google: fg.conf });
  port = srv.port;
  const [A, B, C, D] = ['Аня', 'Богдан', 'Віра', 'Гість'].map((n) => new Bot(n));
  try {
    for (const [b, c] of [[A, 1], [B, 2], [C, 3], [D, 4]] as const) await b.profile({ c, s: 'leaf', p: 'solid' });
    for (const [b, s] of [[A, 'a'], [B, 'b'], [C, 'c']] as const) await login(b, fg, `sub-${s}`);
    ({ id: room, code } = (await A.http('POST', '/api/rooms')).body);
    for (const b of [A, B, C, D]) await b.connect();
    await A.until((x) => (x.session?.view as unknown as View | undefined)?.seats.length === 4);
    ok(await A.act('start'));
    for (let i = 0; i < 3; i++) ok(await B.act('point'));
    await A.until((x) => (x.session?.view as unknown as View).phase === 'over');
    ok(await A.act('rematch'));
    for (let i = 0; i < 3; i++) ok(await A.act('point'));
    await A.until((x) => (x.session?.view as unknown as View).phase === 'over');
    for (const [b, id] of [[A, B.me], [A, C.me]] as const) await b.http('POST', '/api/friends/ask', { id });
    await B.http('POST', '/api/friends/accept', { id: A.me });
    await C.http('POST', '/api/friends/accept', { id: A.me });

    // плівка вечора: рядок кольорів переможців на партію; в акаунта ще й смуга рейтингу (Аня 1, Богдан 1)
    const ba = await bootOf(A);
    assert.deepEqual(ba.film.codenames?.rows, [[2], [1]]);
    assert.deepEqual(ba.film.codenames?.band?.map((x) => x.n), [1, 1]);
    assert.deepEqual((await bootOf(D)).film.codenames, { rows: [[2], [1]] }, 'гість бачить лише плівку вечора');
    // цеглинки: перемоги вечора по одній, з грою
    assert.deepEqual(ba.room!.members.map((m) => [m.name, m.won]), [['Аня', ['codenames']], ['Богдан', ['codenames']], ['Віра', []], ['Гість', []]]);

    // присутність: Богдан у кімнаті; Віра пішла з кімнати й дивиться головну, тож «на сайті»
    C.ws!.close();
    await C.closeCode();
    await bootOf(C);
    const f = (await A.http('GET', '/api/friends')).body as Friends;
    assert.deepEqual(f.friends.map((p) => [p.name, p.on ?? null]), [['Богдан', 'room'], ['Віра', 'site']]);
    // історія: лише своя участь, від найсвіжішої, без кімнати й логу
    assert.deepEqual(f.history.map((m) => [m.game, m.won, m.place, m.players]), [['codenames', true, 1, 4], ['codenames', false, 2, 4]]);
    assert.deepEqual(Object.keys(f.history[0]).sort(), ['at', 'game', 'place', 'players', 'won']);
  } finally {
    [A, B, C, D].forEach((b) => b.ws?.close());
    await srv.close();
    await fg.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('міграція 6: старі користувачі й партії лишаються, з’являються google, друзі й відкладені злиття', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const old = new DatabaseSync(join(dataDir, 'app.db'));
  for (const m of MIGRATIONS.slice(0, 5)) if (typeof m === 'string') old.exec(m); else m(old);
  old.exec('PRAGMA user_version = 5');
  old.prepare(`INSERT INTO users(id, name, avatar, created_at, last_seen_at) VALUES ('u1', 'Іван', '{"c":1,"s":"leaf","p":"solid"}', 0, 0)`).run();
  old.prepare(`INSERT INTO matches(room, game, players, result, started_at, finished_at) VALUES (NULL, 'codenames', '[{"id":"u1","won":1}]', '{"players":["u1"],"winners":["u1"]}', 1, 2)`).run();
  old.close();
  const db = openDb(dataDir);
  try {
    assert.equal(db.getUser('u1')?.name, 'Іван');
    assert.equal(db.isAccount('u1'), false);
    db.setGoogle('g1', 'u1');
    assert.deepEqual([db.byGoogle('g1'), db.isAccount('u1')], ['u1', true]);
    assert.deepEqual(db.rating(['u1']).map((r) => ({ ...r })), [{ game: 'codenames', id: 'u1', wins: 1, plays: 1 }]);
    db.putUser({ id: 'u2', name: 'Оля', avatar: { c: 2, s: 'ring', p: 'dots' } }, 1);
    assert.throws(() => db.setGoogle('g1', 'u2'), 'один Google на одного');
  } finally {
    db.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

// ---------- home-final PR 3: незмінний id кімнати, подвійні дії, керування з головної ----------

test('подвійні дії: два переможні ходи, два «Ще раз» і два «До кімнати» разом пишуть одну партію й одну перемогу', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const srv = await start({ port: 0, dataDir, games: { codenames: fake } });
  port = srv.port;
  const [A, B] = ['Аня', 'Богдан'].map((n) => new Bot(n));
  try {
    for (const b of [A, B]) await b.profile();
    ({ id: room, code } = (await A.http('POST', '/api/rooms')).body);
    for (const b of [A, B]) await b.connect();
    ok(await A.act('start'));
    for (let i = 0; i < 2; i++) ok(await B.act('point'));
    // подвійний тап по переможному ходу: друга дія вже в over і відмовляє, партія записана раз
    const [w1, w2] = await Promise.all([B.act('point'), B.act('point')]);
    assert.deepEqual([w1.ok, w2.ok ? 'ok' : w2.code], [true, 'PHASE']);
    // подвійний «Ще раз» і подвійне завершення: друга дія нічого не пише
    const [r1, r2] = await Promise.all([A.act('rematch'), A.act('rematch')]);
    assert.deepEqual([r1.ok, r2.ok ? 'ok' : r2.code], [true, 'PHASE']);
    const [e1, e2] = await Promise.all([A.send({ t: 'game.end' }), A.send({ t: 'game.end' })]);
    assert.deepEqual([e1.ok, e2.ok], [true, true]);   // друге завершення закриває вже нову підготовку: партій не додає
    const raw = new DatabaseSync(join(dataDir, 'app.db'));
    try {
      assert.equal((raw.prepare('SELECT COUNT(*) AS n FROM matches').get() as { n: number }).n, 1);
      assert.deepEqual(raw.prepare('SELECT user, won, place FROM match_players ORDER BY won').all().map((r) => ({ ...r })),
        [{ user: A.me, won: 0, place: 2 }, { user: B.me, won: 1, place: 1 }]);
    } finally { raw.close(); }
    const r = await B.until((x) => x.session !== null && (x.session.view as unknown as View).phase === 'setup');
    assert.deepEqual([A.member(B).wins, r.evening.length], [1, 1]);
    assert.deepEqual((await bootOf(B)).room!.members.filter((m) => m.me).map((m) => m.wins), [1]);
  } finally {
    [A, B].forEach((b) => b.ws?.close());
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('міграції 7 і 8: стара кімната з цифровим посиланням живе далі на id = код; партії в match_players', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const old = new DatabaseSync(join(dataDir, 'app.db'));
  for (const m of MIGRATIONS.slice(0, 6)) if (typeof m === 'string') old.exec(m); else m(old);
  old.exec('PRAGMA user_version = 6');
  const now = Date.now();
  old.prepare(`INSERT INTO rooms(code, owner, pick, session, memory, rev, created_at, updated_at, evening_at) VALUES ('4821', NULL, 'codenames', NULL, '{"usedWords":[],"seenCards":[]}', 0, ?, ?, ?)`).run(now, now, now);
  old.prepare(`INSERT INTO matches(room, game, players, result, started_at, finished_at) VALUES ('4821', 'codenames', '[{"id":"u1","won":1},{"id":"u2","won":0}]', '{"players":["u1","u2"],"winners":["u1"]}', ?, ?)`).run(now - 10, now - 5);
  old.close();
  const srv = await start({ port: 0, dataDir, games: { codenames: fake }, codes: () => '4821' });
  port = srv.port;
  const A = new Bot('Аня');
  try {
    await A.profile();
    // відкрита вкладка зі старою адресою перепідключається тим самим ?room=4821, посилання /r/4821 і код теж ведуть сюди
    room = '4821';
    const r = await A.connect();
    assert.deepEqual([r.id, r.code], ['4821', '4821']);
    assert.equal((await fetch(`${base()}/r/4821`, { redirect: 'manual' })).status, 200);
    assert.deepEqual((await A.http('GET', '/api/rooms/4821')).body, { id: '4821', count: 1, full: false });
    // код зайнятий: нова кімната не отримає 4821, генератор вичерпується
    assert.equal((await A.http('POST', '/api/rooms')).status, 503);
    const raw = new DatabaseSync(join(dataDir, 'app.db'));
    try {
      assert.deepEqual(raw.prepare('SELECT match, user, won, place FROM match_players ORDER BY user').all().map((x) => ({ ...x })),
        [{ match: 1, user: 'u1', won: 1, place: 1 }, { match: 1, user: 'u2', won: 0, place: 2 }]);
      assert.equal(raw.prepare('PRAGMA foreign_key_check').all().length, 0);
    } finally { raw.close(); }
  } finally {
    A.ws?.close();
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('керування з головної: передати й прибрати HTTP-запитом за правилами сокета; прибраний не повертається й після рестарту', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  let srv = await start({ port: 0, dataDir, games: { codenames: fake } });
  port = srv.port;
  const [O, B, C] = ['Власник', 'Богдан', 'Катя'].map((n) => new Bot(n));
  try {
    for (const b of [O, B, C]) await b.profile();
    ({ id: room, code } = (await O.http('POST', '/api/rooms')).body);
    for (const b of [O, B, C]) await b.connect();
    await O.until((x) => x.members.filter((m) => m.online).length === 3);
    const post = (b: Bot, what: string, user: string, origin?: string) => b.http('POST', `/api/rooms/${room}/${what}`, { user }, origin).then((r) => r.status);
    assert.equal(await post(O, 'kick', C.me, 'http://evil.test'), 403);
    assert.equal(await post(B, 'kick', C.me), 409);              // не керує
    assert.equal(await post(new Bot('чужий'), 'kick', C.me), 400); // без профілю й sid
    assert.equal(await post(O, 'kick', O.me), 409);              // себе не прибирають
    // «Грати» з головної: гру обирає лише той, хто керує, і лише гру, що вже готова
    const pick = (bot: Bot, game: string) => bot.http('POST', `/api/rooms/${room}/pick`, { game }).then((r) => r.status);
    assert.deepEqual([await pick(B, 'codenames'), await pick(O, 'detective'), await pick(O, 'nope'), await pick(O, 'codenames')], [409, 400, 400, 204]);
    assert.equal((await O.until((x) => x.pick === 'codenames' && x.session !== null)).pick, 'codenames');
    assert.equal(await post(O, 'kick', C.me), 204);
    assert.equal(await C.closeCode(), CLOSE.KICKED);
    await O.until((x) => !x.members.some((m) => m.id === C.me));
    assert.equal(await post(O, 'crown', B.me), 204);
    assert.equal((await B.until((x) => x.ownerId === B.me)).hostId, B.me);
    // рестарт: прибрана людина досі не заходить (kicked у пам’яті кімнати в SQLite)
    await srv.close();
    srv = await start({ port, dataDir, games: { codenames: fake } });
    C.open();
    assert.equal(await C.closeCode(), CLOSE.KICKED);
  } finally {
    [O, B, C].forEach((b) => b.ws?.close());
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('Змовник через рушій: колода з теки, слово змовникові лише з обговорення, таємні голоси переживають рестарт, картки віддає сервер', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const dir = join(dataDir, 'cards', 'v1');
  mkdirSync(dir, { recursive: true });
  for (let i = 1; i <= 121; i++) writeFileSync(join(dir, `${String(i).padStart(4, '0')}.webp`), `RIFF${i}`);
  writeFileSync(join(dir, 'notes.txt'), 'не картка');
  const games = { detective: makeDetective(() => listCards(dir)) };
  let srv = await start({ port: 0, dataDir, games });
  port = srv.port;
  const bots = ['Аня', 'Богдан', 'Віра', 'Гліб', 'Дана', 'Єва'].map((n) => new Bot(n));
  const dc = (b: Bot) => b.room!.session!.view as unknown as DcView;
  const all = (pred: (v: DcView) => boolean, who = bots) => Promise.all(who.map((b) => b.until((x) => x.session?.game === 'detective' && pred(x.session.view as unknown as DcView))));
  const by = (id: string) => bots.find((b) => b.me === id)!;
  const act = (b: Bot, a: Record<string, unknown>) => b.send({ t: 'game.action', a });
  try {
    for (const b of bots) assert.equal((await b.profile()).status, 200);
    ({ id: room, code } = (await bots[0].http('POST', '/api/rooms')).body);
    for (const b of bots) await b.connect();
    await bots[0].until((x) => x.members.filter((m) => m.online).length === 6);
    ok(await bots[0].send({ t: 'room.pick', game: 'detective' }));
    await all((v) => v.phase === 'setup' && v.seats.length === 6 && v.cards === 121);
    const watcher = bots[5];
    ok(await act(watcher, { type: 'seat', on: false }));
    ok(await act(bots[0], { type: 'start' }));
    const table = bots.slice(0, 5);
    await all((v) => v.phase === 'word');
    for (const b of table) assert.equal(dc(b).hand!.length, 6);
    assert.equal(dc(watcher).hand, null);
    const hands = new Set(table.flatMap((b) => dc(b).hand!));
    assert.equal(hands.size, 30, 'жодна картка у двох руках');
    for (const b of bots) for (const other of table) if (other !== b) for (const c of dc(other).hand!) assert.ok(!b.raws.at(-1)!.includes(c) || dc(b).plays.some((p) => p.card === c), `${b.name} бачить руку ${other.name}`);
    const ap = by(dc(bots[0]).ap!);
    for (const b of bots) b.raws = [];
    ok(await act(ap, { type: 'chooseWord', card: dc(ap).hand![0], word: 'МАЯК' }));
    await all((v) => v.phase === 'play');
    const x = bots.find((b) => dc(b).role === 'conspirator')!;
    assert.ok(x && x !== ap);
    assert.deepEqual(table.map((b) => dc(b).role).sort(), ['ap', 'conspirator', 'detective', 'detective', 'detective']);
    // play: кожен кладе першу картку з руки
    while (dc(bots[0]).phase === 'play') {
      const v = dc(bots[0]), p = by(v.queue[v.qi]);
      const turn = v.turn;
      ok(await act(p, { type: 'playCard', card: dc(p).hand![0], turn }));
      await all((w) => w.turn > turn);
    }
    // до обговорення: змовник і глядач не отримали жодного байта слова, ніхто не бачив, хто змовник
    const before = (b: Bot) => b.raws.filter((r) => !/"phase":"(discuss|vote)"/.test(r));
    for (const b of [x, watcher]) assert.ok(!before(b).some((r) => /МАЯК/i.test(r)), `${b.name}: слово до обговорення`);
    for (const b of bots) assert.ok(!b.raws.some((r) => r.includes('"conspirator":')), `${b.name}: змовник у payload`);
    for (const b of bots) if (b !== x) assert.ok(!b.raws.some((r) => r.includes('"role":"conspirator"')));
    await all((v) => v.phase === 'discuss' && v.word === 'МАЯК' && v.plays.every((p) => p.card !== null));
    ok(await act(ap, { type: 'toVote' }));
    await all((v) => v.phase === 'vote');
    const voters = dc(bots[0]).voters.map(by), turn = dc(bots[0]).turn;
    for (const b of bots) b.raws = [];
    ok(await act(voters[0], { type: 'vote', target: x === voters[0] ? voters[1].me : x.me, turn }));
    await all((v) => v.voted.length === 1);
    // рестарт у фазі vote: голос збережено, таємність теж
    bots.forEach((b) => b.ws?.close());
    await srv.close();
    srv = await start({ port, dataDir, games });
    for (const b of bots) await b.connect();
    await all((v) => v.phase === 'vote' && v.voted.length === 1);
    assert.ok(dc(voters[0]).myVote);
    for (const b of bots) if (b !== voters[0]) assert.equal(dc(b).myVote, null);
    for (const v of voters.slice(1)) ok(await act(v, { type: 'vote', target: v === x ? voters.find((w) => w !== x && w !== v)!.me : x.me, turn }));
    await all((v) => v.phase === 'word' && v.last?.conspirator === x.me);
    for (const b of bots) for (const r of b.raws) {
      const m = JSON.parse(r) as ServerMsg;
      if (m.t !== 'room.state' || !m.room.session) continue;
      const v = m.room.session.view as unknown as DcView;
      if (v.phase === 'vote') assert.ok(!r.includes('"conspirator":'), `${b.name}: голоси до вердикту`);
    }
    const last = dc(bots[0]).last!;
    assert.equal(last.caught, true);
    assert.equal(last.deltas[x.me], 0);
    // свій рахунок бачить кожен, чужі ні
    for (const b of table) assert.deepEqual(Object.keys(dc(b).scores), [b.me]);
    assert.deepEqual(dc(watcher).scores, {});
    // картки: статика з теки з довгим кешем; лише імена 0000.webp і dev-заглушки, без виходу за теку
    const card = await fetch(base() + `/cards/${last.plays[0].card}`);
    assert.equal(card.status, 200);
    assert.equal(card.headers.get('content-type'), 'image/webp');
    assert.match(card.headers.get('cache-control')!, /immutable/);
    for (const bad of ['/cards/v1/notes.txt', '/cards/v1/..%2F..%2Fdetective.db', '/cards/v1/9999.webp', '/cards/dev/999.svg', '/cards/x']) assert.equal((await fetch(base() + bad)).status, 404, bad);
    const dev = await fetch(base() + '/cards/dev/007.svg');
    assert.equal(dev.status, 200);
    assert.match(await dev.text(), /^<svg/);
  } finally {
    bots.forEach((b) => b.ws?.close());
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('Кодові імена вдвох через сервер: сирі кадри без ключа партнера, рестарт посеред партії, глядач, перемога обом, поразка нікому', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  let srv = await start({ port: 0, dataDir });
  port = srv.port;
  const bots = ['Аня', 'Богдан'].map((n) => new Bot(n)), w = new Bot('Віра');
  type Duo = { phase: string; team: 'a' | 'b'; turn: number; seats: Record<string, { team: 'a' | 'b' } | null>; board: { by: string | null; key: string }[]; duo: { keys: Record<'a' | 'b', string[]> } };
  const truth = () => srv.hub.live.get(room)!.session!.state as Duo;
  const at = (side: string) => bots.find((b) => truth().seats[b.me]?.team === side)!;
  const cn = (b: Bot) => b.room!.session!.view as unknown as CnView;
  const turnTo = (p: (v: CnView) => boolean, all = bots) => Promise.all(all.map((b) => b.until((x) => p(x.session!.view as unknown as CnView))));
  /** Підказка й відкриття всього, що дає pick, за ключем того, хто підказує. */
  const play = async (pick: (s: Duo) => number[]) => {
    const s = truth(), by = at(s.team), me = at(s.team === 'a' ? 'b' : 'a');
    ok(await by.send({ t: 'game.action', a: { type: 'clue', word: 'абвгд', number: 2, targets: [] } }));
    for (const card of pick(s)) ok(await me.send({ t: 'game.action', a: { type: 'reveal', card, turn: s.turn } }));
    if (truth().phase === 'guess') ok(await me.send({ t: 'game.action', a: { type: 'endTurn', turn: s.turn } }));
  };
  const agents = (s: Duo) => s.duo.keys[s.team].flatMap((k, i) => (k === 'b' && truth().board[i].by === null ? [i] : []));
  /** Кадри партії: дошка кожного це відкрите й лише його ключ, у глядача нічого; обидва ключі лише в over. */
  const clean = (keys: Duo['duo']['keys'], sides: Record<string, 'a' | 'b'>) => {
    for (const b of [...bots, w]) for (const raw of b.raws.splice(0)) {
      const m = JSON.parse(raw) as ServerMsg;
      if (m.t !== 'room.state' || !m.room.session) continue;
      const v = m.room.session.view as unknown as CnView;
      if (!v.duo || v.phase === 'over') continue;
      assert.equal(v.duo.keys, null);
      assert.deepEqual(v.board.map((t) => t.key), v.board.map((t, i) => (t.by !== null ? 'b' : sides[b.me] ? keys[sides[b.me]][i] : null)), b.name);
    }
  };
  try {
    for (const b of [...bots, w]) assert.equal((await b.profile()).status, 200);
    ({ id: room, code } = (await bots[0].http('POST', '/api/rooms')).body);
    for (const b of bots) await b.connect();
    await bots[0].until((x) => x.members.filter((m) => m.online).length === 2);
    ok(await bots[0].send({ t: 'game.action', a: { type: 'start' } }));
    await turnTo((v) => v.phase === 'clue' && v.duo?.turns === 9);
    await w.connect();
    const keys = structuredClone(truth().duo.keys), sides = Object.fromEntries(bots.map((b) => [b.me, truth().seats[b.me]!.team]));
    assert.equal(cn(w).me, null);
    await play((s) => agents(s).slice(0, 2));
    // рестарт посеред партії: той самий стіл, ключі не змінились і так само сховані
    const before = JSON.stringify(truth());
    await srv.close();
    srv = await start({ port, dataDir });
    for (const b of [...bots, w]) await b.connect();
    assert.equal(JSON.stringify(truth()), before);
    while (truth().phase !== 'over') await play(agents);
    await turnTo((v) => v.phase === 'over', [...bots, w]);
    clean(keys, sides);
    assert.deepEqual(cn(w).duo!.keys, keys);
    let r = await bots[0].until((x) => x.evening.length === 1);
    assert.deepEqual([r.evening[0].winners.length, r.evening[0].team, r.evening[0].reason], [2, undefined, 'all']);
    for (const b of bots) assert.deepEqual([r.members.find((m) => m.id === b.me)!.wins, r.members.find((m) => m.id === b.me)!.plays], [1, 1]);
    assert.equal(r.members.find((m) => m.id === w.me)!.plays, 0);
    // «Ще раз» і чорна картка: програли обоє, партія вечора без переможців, серії перемог урвались
    ok(await bots[0].send({ t: 'game.action', a: { type: 'rematch' } }));
    await turnTo((v) => v.phase === 'clue');
    const k2 = structuredClone(truth().duo.keys);
    await play((s) => [s.duo.keys[s.team].indexOf('x')]);
    await turnTo((v) => v.phase === 'over', [...bots, w]);
    clean(k2, sides);
    r = await bots[0].until((x) => x.evening.length === 2);
    assert.deepEqual([r.evening[1].winners, r.evening[1].reason], [[], 'black']);
    assert.deepEqual([gains(r.evening), streaks(r.evening)], [Object.fromEntries(bots.map((b) => [b.me, 1])), {}]);
    // один вийшов посеред партії: підсумки без переможця, а не вічне очікування
    ok(await bots[0].send({ t: 'game.action', a: { type: 'rematch' } }));
    await turnTo((v) => v.phase === 'clue');
    ok(await bots[1].send({ t: 'room.leave' }));
    await bots[0].until((x) => (x.session!.view as unknown as CnView).over?.reason === 'ended');
  } finally {
    [...bots, w].forEach((b) => b.ws?.close());
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
