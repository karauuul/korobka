// Мультиклієнтна симуляція (spec v1 3.12 п. 3, v2 етап 2): 6 ботів по справжньому ws до справжнього сервера з тимчасовою БД.
// Запуск: node --test test/sim.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { z } from 'zod';
import { GameError, type GameDef } from '../src/games/types.ts';
import type { Avatar } from '../src/shared/avatar.ts';
import type { RoomView, ServerMsg } from '../src/shared/protocol.ts';
import type { View as CnView } from '../src/games/codenames/types.ts';
import { start } from '../src/server/main.ts';
import { openDb } from '../src/server/db.ts';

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
  result: (s) => (s.phase === 'over' ? { players: [...s.seats], winners: s.seats.filter((p) => (s.score[p] ?? 0) >= 3) } : null),
};

let port = 0, code = '', started = 0;   // started: startedAt сесії з boot, до і після рестарту
const base = () => `http://127.0.0.1:${port}`;
const AV: Avatar = { c: 1, s: 'leaf', p: 'solid' };
type Ack = Extract<ServerMsg, { t: 'ack' }>;

class Bot {
  name: string;
  cookie = '';
  ws: WebSocket | null = null;
  room: RoomView | null = null;
  me = '';
  bye = false;
  closed: number | null = null;
  acks = new Map<string, Ack>();
  waiters = new Set<() => void>();
  n = 0;
  constructor(name: string) { this.name = name; }

  async http(method: string, path: string, body?: unknown, origin = base()) {
    const res = await fetch(base() + path, { method, headers: { origin, cookie: this.cookie, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    return { status: res.status, body: await res.json().catch(() => null) };
  }
  profile(avatar: Avatar = AV, name = this.name) { return this.http('POST', '/api/profile', { name, avatar }); }

  /** Відкриває сокет; повертає сам бот, без очікування. */
  open(room = code, origin = base()) {
    this.room = null;
    this.closed = null;
    this.bye = false;
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?room=${room}`, { headers: { cookie: this.cookie }, origin });
    this.ws = ws;
    ws.on('message', (d) => {
      const m = JSON.parse(String(d)) as ServerMsg;
      if (m.t === 'room.state') this.room = m.room;
      if (m.t === 'welcome') this.me = m.me.id;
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
      const made = await A.http('POST', '/api/rooms');
      assert.equal(made.status, 201);
      code = made.body.code;
      assert.match(code, /^\d{4}$/);
      assert.deepEqual((await A.http('GET', `/api/rooms/${code}`)).body, { count: 0 });
      assert.equal((await A.http('GET', `/api/rooms/${code === '1000' ? '1001' : '1000'}`)).status, 404);
    });

    await t.test('вхід, однакові ніки, хто керує, відмови платформи', async () => {
      for (const b of [A, B, C]) await b.connect();
      const r = await A.until((x) => x.members.length === 3);
      assert.deepEqual(r.members.map((m) => m.name), ['Іван', 'Оля', 'Іван 2']);
      assert.equal(r.hostId, A.me);
      assert.equal(r.ownerId, A.me);
      fail(await B.send({ t: 'room.pick', game: 'detective' }), 'NOT_HOST');
      fail(await A.send({ t: 'game.launch' }), 'NEED_PLAYERS');
      fail(await A.send({ t: 'room.pick', game: 'detective' }), 'BAD_ACTION');   // гри немає в серверному реєстрі
      fail(await A.send({ t: 'game.end' }), 'NO_SESSION');
      fail(await A.act('point'), 'NO_SESSION');
      for (const b of [D, E]) await b.connect();
      await A.until((x) => x.members.filter((m) => m.online).length === 5);
    });

    await t.test('зміна профілю видна всім наживо', async () => {
      assert.equal((await B.profile({ c: 5, s: 'drop', p: 'dots' })).status, 200);
      const r = await A.until((x) => A.member(B).avatar.c === 5);
      assert.deepEqual(r.members.find((m) => m.id === B.me)!.avatar, { c: 5, s: 'drop', p: 'dots' });
    });

    await t.test('запуск, проєкції без чужих секретів, дії', async () => {
      const boot = async () => (await new Bot('гість').http('GET', `/api/boot?room=${code}`)).body;
      assert.deepEqual(await boot().then((b) => [b.game, b.startedAt]), [null, null]);
      const t0 = Date.now();
      const launched = ok(await A.send({ t: 'game.launch' }));
      for (const b of [A, B, C, D, E]) await b.until((x) => x.rev >= launched.rev && x.session !== null);
      // boot кімнати для кроку профілю: гра і початок сесії, без стану гри
      const mid = await boot();
      assert.equal(mid.game, 'codenames');
      assert.ok(mid.startedAt >= t0 && mid.startedAt <= mid.now, `startedAt ${mid.startedAt}`);
      assert.deepEqual(Object.keys(mid).sort(), ['code', 'game', 'me', 'now', 'present', 'startedAt']);
      for (const b of [A, B, C, D, E]) assert.ok(!JSON.stringify(mid).includes(b.view().mine!));
      started = mid.startedAt;
      assert.deepEqual(A.view().seats, [A, B, C, D, E].map((b) => b.me));
      for (const b of [A, B, C, D, E]) {
        assert.ok(b.view().mine);
        for (const o of [A, B, C, D, E]) if (o !== b) assert.ok(!JSON.stringify(o.room).includes(b.view().mine!), `${o.name} бачить секрет ${b.name}`);
      }
      fail(await B.act('start'), 'NOT_HOST');
      fail(await B.send({ t: 'game.action', a: { type: 'nope' } }), 'BAD_ACTION');
      fail(await B.send({ t: 'room.pick', game: 'codenames' }), 'NOT_HOST');
      fail(await A.send({ t: 'room.pick', game: 'codenames' }), 'IN_SESSION');
      fail(await A.send({ t: 'game.launch' }), 'IN_SESSION');
      const rev = A.room!.rev;
      fail(await A.act('boom'), 'INTERNAL');
      assert.equal(A.room!.rev, rev);
      ok(await A.act('start'));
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
      assert.equal((await A.http('GET', `/api/boot?room=${code}`)).body.startedAt, started);   // з SQLite, кімната ще не в пам’яті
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
      for (const b of bots) await b.until((x) => x.rev >= end.rev && x.session === null);
      await restart();
      for (const b of bots) await b.closeCode();
      for (const b of bots) await b.connect();
      const r = await A.until((x) => x.members.filter((m) => m.online).length === 6);
      assert.equal(r.session, null);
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
      assert.deepEqual(boot.rooms.map((x: { code: string }) => x.code), [code]);
      assert.equal((await F.http('GET', '/api/boot')).body.rooms.length, 0);
      const roomBoot = (await A.http('GET', `/api/boot?room=${code}`)).body;
      assert.deepEqual(roomBoot.present.map((p: { name: string }) => p.name), ['Іван', 'Оля', 'Іван 2', 'Макс']);
      assert.equal((await A.http('GET', '/api/me')).body.name, 'Іван');
      assert.equal((await new Bot('гість').http('GET', '/api/me')).status, 401);
    });

    await t.test('межі: Origin, без профілю, немає кімнати, кривий JSON, флуд, 16 KB, повна кімната', async () => {
      const x = new Bot('x');
      await x.profile();
      x.open(code, 'http://evil.test');
      assert.equal(await x.closeCode(), 1006);
      const guest = new Bot('гість');
      await guest.http('GET', '/api/boot');
      assert.equal(await guest.open().closeCode(), 4001);
      assert.equal(await x.open(code === '1000' ? '1001' : '1000').closeCode(), 4004);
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
  const srv = await start({ port: 0, dataDir });   // реєстр GAME_DEFS сервера
  port = srv.port;
  const bots = ['Аня', 'Богдан', 'Віра', 'Гліб'].map((n) => new Bot(n));
  const cn = (b: Bot) => b.room!.session!.view as unknown as CnView;
  const all = (pred: (v: CnView) => boolean) => Promise.all(bots.map((b) => b.until((x) => x.session !== null && pred(x.session.view as unknown as CnView))));
  const caps: Bot[] = [];
  try {
    for (const b of bots) assert.equal((await b.profile()).status, 200);
    code = (await bots[0].http('POST', '/api/rooms')).body.code;
    for (const b of bots) await b.connect();
    await bots[0].until((x) => x.members.filter((m) => m.online).length === 4);
    ok(await bots[0].send({ t: 'game.launch' }));
    await all((v) => v.phase === 'setup' && v.startBlockers.length === 0);
    ok(await bots[0].send({ t: 'game.action', a: { type: 'start' } }));
    await all((v) => v.phase === 'clue');
    const team = cn(bots[0]).team;
    const seat = (b: Bot) => cn(b).me;
    const cap = bots.find((b) => seat(b)?.team === team && seat(b)?.role === 'captain')!;
    const guesser = bots.find((b) => seat(b)?.team === team && seat(b)?.role === 'guesser')!;
    caps.push(...bots.filter((b) => seat(b)?.role === 'captain'));
    for (const b of bots) assert.equal(cn(b).board.every((t) => t.key !== null), seat(b)?.role === 'captain', `${b.name}: ключ лише капітанам`);
    const black = cn(cap).board.findIndex((t) => t.key === 'x');
    ok(await cap.send({ t: 'game.action', a: { type: 'clue', word: 'тирлимбом', number: 1, targets: [] } }));
    await all((v) => v.phase === 'guess');
    ok(await guesser.send({ t: 'game.action', a: { type: 'reveal', card: black, turn: cn(guesser).turn } }));
    await all((v) => v.phase === 'over' && v.over?.reason === 'black');
    const winners = bots.filter((b) => seat(b)?.team !== team).map((b) => b.me);
    ok(await bots[0].send({ t: 'game.end' }));
    const r = await bots[0].until((x) => x.session === null);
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
    const captained = JSON.parse(db.room(code)!.memory).captained;
    db.close();
    assert.deepEqual(captained, [caps[1].me]);
  } finally {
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
    code = (await bots[0].http('POST', '/api/rooms')).body.code;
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
    const row = db.room(code)!;
    caps = (JSON.parse(row.session!).state as { exCaptains: string[] }).exCaptains;
    assert.equal(caps.length, 2);
    db.saveRoom(row.owner, row.pick, row.session, JSON.stringify({ usedWords: [], seenCards: [] }), row.rev, row.updated_at, code);
    db.close();
    srv = await start({ port, dataDir });
    await bots[0].connect();
    ok(await bots[0].send({ t: 'game.end' }));
    await bots[0].until((x) => x.session === null);
  } finally {
    bots.forEach((b) => b.ws?.close());
    await srv.close();
  }
  try {
    const db = openDb(dataDir);
    const row = db.room(code)!;
    db.close();
    assert.deepEqual(JSON.parse(row.memory).captained, caps);
  } finally {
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
    code = (await H.http('POST', '/api/rooms')).body.code;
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
    for (let i = 0; i < 16; i++) assert.deepEqual([await get(`/api/rooms/${code}`), await get(`/r/${code}`)], [200, 200]);
    for (let i = 0; i < 30; i++) assert.equal(await get(`/api/rooms/${missing}`), 404);
    assert.deepEqual([await get(`/api/rooms/${code}`), await get(`/r/${code}`), await get(`/api/boot?room=${code}`)], [429, 429, 429]);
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

// Регресії r2: запас власника скорочено до 400 мс, щоб не чекати 30 с.
test('корона: після рестарту в того, хто керував, а не у власника, що пішов; заступник не забирає кімнату', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const opts = { port: 0, dataDir, games: { codenames: fake }, hostGrace: 400 };
  let srv = await start(opts);
  port = srv.port;
  const [O, S, G] = ['Власник', 'Заступник', 'Гість'].map((n) => new Bot(n));
  try {
    for (const b of [O, S, G]) await b.profile();
    code = (await O.http('POST', '/api/rooms')).body.code;
    for (const b of [O, S, G]) await b.connect();
    await G.until((x) => x.members.filter((m) => m.online).length === 3 && x.hostId === O.me);
    // власника немає довше за запас: керує наступний за joinedAt
    O.ws!.close();
    await G.until((x) => x.hostId === S.me, 'корона в заступника');
    ok(await S.send({ t: 'room.pick', game: 'codenames' }));
    // заступник не передає керування і не прибирає власника (інакше власник отримував би 4003 до нового вечора)
    fail(await S.send({ t: 'room.crown', user: S.me }), 'NOT_HOST');
    fail(await S.send({ t: 'room.crown', user: G.me }), 'NOT_HOST');
    fail(await S.send({ t: 'room.kick', user: O.me }), 'BAD_ACTION');
    // жорсткий рестарт: перший, хто перепідключився, бачить корону в заступника, хоч той ще без сокета, а не у власника
    await srv.close();
    srv = await start({ ...opts, port });
    // boot кімнати, ще не завантаженої в пам’ять (крок профілю): та сама корона, що побачить перший, хто зайде
    const pre = (await G.http('GET', `/api/boot?room=${code}`)).body as { present: { name: string; host: boolean }[] };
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

// Тихий рестарт: запас resume скорочено до 800 мс, запас власника до 400 мс.
test('тихий рестарт: перший перепідключений бачить усіх онлайн, хто не повернувся, зникає після запасу', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const opts = { port: 0, dataDir, games: { codenames: fake }, hostGrace: 400, resume: 800 };
  let srv = await start(opts);
  port = srv.port;
  const [O, S, G, X] = ['Власник', 'Сестра', 'Гість', 'Четвертий'].map((n) => new Bot(n));
  try {
    for (const b of [O, S, G, X]) await b.profile();
    code = (await O.http('POST', '/api/rooms')).body.code;
    for (const b of [O, S, G, X]) await b.connect();
    await G.until((x) => x.members.filter((m) => m.online).length === 4);
    ok(await O.send({ t: 'game.launch' }));
    await srv.close();
    for (const b of [O, S, G, X]) assert.equal(await b.closeCode(), 1012);
    srv = await start({ ...opts, port });
    const t0 = Date.now();
    // головна сторінка і boot бачать їх онлайн ще до того, як кімната повернулась у пам’ять
    assert.deepEqual((await G.http('GET', `/api/rooms/${code}`)).body, { count: 4 });
    await G.connect();
    const on = (r: RoomView) => r.members.filter((m) => m.online).map((m) => m.id).sort();
    assert.deepEqual(on(G.room!), [O.me, S.me, G.me, X.me].sort());
    assert.equal(G.room!.hostId, O.me);
    await S.connect();
    await X.connect();
    // O так і не повернувся: після запасу зникає без жодної нової події, корона в наступного за joinedAt
    const r = await G.until((x) => !x.members.find((m) => m.id === O.me)!.online, 'O офлайн після запасу');
    assert.ok(Date.now() - t0 >= 600, `O зник через ${Date.now() - t0} мс`);
    assert.deepEqual(on(r), [S.me, G.me, X.me].sort());
    assert.equal(r.hostId, S.me);
  } finally {
    [O, S, G, X].forEach((b) => b.ws?.close());
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

// Межі тихого рестарту: запас 9 с, довший за grace 5 с.
test('тихий рестарт: ті, хто не повернувся, не сідають за стіл; повернений підлягає grace; список не переходить через бут', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const opts = { port: 0, dataDir, games: { codenames: fake }, resume: 9000 };
  let srv = await start(opts);
  port = srv.port;
  const [O, S, G, X] = ['Власник', 'Сестра', 'Гість', 'Четвертий'].map((n) => new Bot(n));
  const on = (b: Bot) => b.room!.members.filter((m) => m.online).map((m) => m.id).sort();
  try {
    for (const b of [O, S, G, X]) await b.profile();
    code = (await O.http('POST', '/api/rooms')).body.code;
    for (const b of [O, S, G, X]) await b.connect();
    await O.until((x) => x.members.filter((m) => m.online).length === 4);
    await srv.close();
    srv = await start({ ...opts, port });
    await O.connect();
    assert.deepEqual(on(O), [O.me, S.me, G.me, X.me].sort());
    // троє ще не повернулись: показані онлайн, але за стіл їх не садять, і ready це каже клієнту
    assert.equal(O.room!.ready, 1);
    fail(await O.send({ t: 'game.launch' }), 'NEED_PLAYERS');
    // G повернувся й знову пішов: звичайні 5 с grace, а не решта 9 с запасу
    await G.connect();
    G.ws!.close();
    const t0 = Date.now();
    await O.waitFor(() => (O.room && !O.member(G).online ? true : undefined), 'G офлайн після grace', 7000);
    assert.ok(Date.now() - t0 < 6500, `G зник через ${Date.now() - t0} мс`);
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

test('корона не йде тому, хто щойно від’єднався; новий власник без сокета передає керування заступнику за запасом', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const srv = await start({ port: 0, dataDir, games: { codenames: fake }, hostGrace: 1000 });
  port = srv.port;
  const [O, S, G] = ['Власник', 'Наступник', 'Гість'].map((n) => new Bot(n));
  try {
    for (const b of [O, S, G]) await b.profile();
    code = (await O.http('POST', '/api/rooms')).body.code;
    for (const b of [O, S, G]) await b.connect();
    await G.until((x) => x.members.filter((m) => m.online).length === 3);
    // S закрив вкладку: у межах grace ще «онлайн», але живого сокета немає
    S.ws!.close();
    await S.closeCode();
    const awayAt = Date.now();
    fail(await O.send({ t: 'room.crown', user: S.me }), 'BAD_ACTION');
    // власник вийшов посеред запасу S: власником стає найдавніший, тобто S без сокета. Корону бере G, коли мине запас
    // від від’єднання S, а не від зміни власника, і без жодної нової події
    await new Promise((done) => setTimeout(done, 600));
    ok(await O.send({ t: 'room.leave' }));
    const r = await G.until((x) => x.ownerId === S.me);
    assert.equal(r.hostId, S.me);
    await G.until((x) => x.hostId === G.me, 'корона в заступника');
    assert.ok(Date.now() - awayAt < 1500, `перехід через ${Date.now() - awayAt} мс від від’єднання`);
  } finally {
    [O, S, G].forEach((b) => b.ws?.close());
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('порядок учасників з однаковим joined_at той самий після повторного відкриття БД', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  let db = openDb(dataDir);
  try {
    db.createRoom('1111', null, 'codenames', 0, 0);
    for (const [u, at] of [['z', 1000], ['m', 1001], ['a', 1001], ['b', 1002]] as const) db.addMember('1111', u, at);
    db.close();
    db = openDb(dataDir);
    assert.deepEqual(db.members('1111').map((m) => m.user), ['z', 'm', 'a', 'b']);
  } finally {
    db.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('кімнати, куди ніхто не зайшов, прибирає хвилинне завдання; permanent і живі лишаються', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-sim-'));
  const db = openDb(dataDir);
  try {
    for (const c of ['1111', '2222', '3333', '4444']) db.createRoom(c, null, 'codenames', 0, 0);
    db.addMember('1111', 'u', 0);
    assert.equal(db.orphans(1, ['3333', '4444']), 1);
    assert.deepEqual(['1111', '2222', '3333', '4444'].map((c) => !!db.room(c)), [true, false, true, true]);
  } finally {
    db.close();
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
