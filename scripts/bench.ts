// Лише loopback. Окремий процес для сервера: у CPU і пам’яті немає ботів, перевірок та Playwright.
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as wait } from 'node:timers/promises';
import WebSocket from 'ws';
import type { RoomView, ServerMsg } from '../src/shared/protocol.ts';
import { reader } from '../src/shared/delta.ts';
import type { Action, View } from '../src/games/codenames/types.ts';

export const round = (x: number) => Math.round(x * 1000) / 1000;
export function pct(a: number[], p = 0.95) {
  assert(a.length);
  return round([...a].sort((x, y) => x - y)[Math.ceil(a.length * p) - 1]);
}

if (process.send && process.argv[2] === 'server') {
  const { start } = await import('../src/server/main.ts');
  const srv = await start({ port: Number(process.argv[4]), dataDir: process.argv[3] });
  process.on('message', async (what) => {
    if (what === 'stop') { await srv.close(); process.exit(0); }
    if (what === 'gc') global.gc!();
    const { user, system } = process.cpuUsage();
    process.send!({ cpu: (user + system) / 1000, ...process.memoryUsage(), peak: process.resourceUsage().maxRSS * 1024 });
  });
  process.on('disconnect', () => process.exit(1));
  process.send(srv.port);
}
type Sample = NodeJS.MemoryUsage & { cpu: number; peak: number };

export async function launch(dir: string, port = 0) {
  const env = { ...process.env };
  for (const k of ['PUBLIC_URL', 'SESSION_SECRET', 'SESSION_SECRET_OLD', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'NODE_ENV', 'CARDS_DIR']) delete env[k];
  const child = fork(import.meta.filename, ['server', dir, String(port)], { env, execArgv: ['--expose-gc'], silent: true });
  child.stdout!.resume();
  child.stderr!.pipe(process.stderr);
  const ready = () => once(child, 'message', { signal: AbortSignal.timeout(10000) });
  const [actual] = await ready();
  return {
    port: actual as number, url: 'http://127.0.0.1:' + actual,
    sample: async (gc = false): Promise<Sample> => { child.send(gc ? 'gc' : 'sample'); return (await ready())[0]; },
    async stop() { child.send('stop'); const [code] = await once(child, 'exit'); assert.equal(code, 0); },
  };
}

// Як у test/sim.test.ts, справжня cookie, upgrade, ack і очікування rev. Сирі кадри не накопичуємо.
export async function table(url: string, size: number) {
  const players: Player[] = [];
  let room = '';
  for (let i = 0; i < size; i++) {
    const res = await fetch(url + '/api/profile', { method: 'POST', headers: { origin: url, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Друг ' + (i + 1), avatar: { c: i % 8 + 1, s: 'leaf', p: 'solid' } }) });
    assert.equal(res.status, 200);
    const cookie = res.headers.get('set-cookie')!.split(';')[0];
    if (!i) {
      const made = await fetch(url + '/api/rooms', { method: 'POST', headers: { origin: url, cookie } });
      assert.equal(made.status, 201);
      room = (await made.json()).id;
    }
    players.push(new Player(url, room, cookie));
  }
  return { room, players, link: url + '/r/' + room };
}

export class Player {
  url: string;
  room: string;
  cookie: string;
  ws!: WebSocket;
  me = '';
  state!: RoomView;
  bytes = 0;
  up = 0;
  frames = 0;
  n = 0;
  sent: number[] = [];
  acks = new Map<string, Extract<ServerMsg, { t: 'ack' }>>();
  wake?: () => void;
  constructor(url: string, room: string, cookie: string) { this.url = url; this.room = room; this.cookie = cookie; }
  get view() { return this.state.session!.view as unknown as View; }
  async connect() {
    const read = reader();
    const ws = this.ws = new WebSocket(this.url.replace('http', 'ws') + '/ws?room=' + this.room + (process.env.LEGACY ? '' : '&v=2'), { headers: { cookie: this.cookie }, origin: this.url });
    let ready = false;
    ws.on('message', (raw) => {
      this.bytes += Buffer.byteLength(String(raw));
      this.frames++;
      const m = read(JSON.parse(String(raw)) as ServerMsg);
      assert(m);
      if (m.t === 'welcome') this.me = m.me.id;
      if (m.t === 'room.state') { this.state = m.room; ready = true; }
      if (m.t === 'ack') this.acks.set(m.id, m);
      if (m.t === 'hb') this.write({ t: 'hb' });
      this.wake?.();
    });
    await this.until(() => ready);
  }
  until(ok: () => boolean): Promise<void> {
    if (ok()) return Promise.resolve();
    return new Promise((done, fail) => {
      const timer = setTimeout(() => fail(new Error('state timeout ' + this.ws.readyState)), 5000);
      this.wake = () => { if (ok()) { clearTimeout(timer); this.wake = undefined; done(); } };
    });
  }
  write(msg: object) {
    const s = JSON.stringify(msg);
    this.up += Buffer.byteLength(s);
    this.ws.send(s);
  }
  async send(msg: object) {
    const id = String(++this.n);
    this.write({ ...msg, id });
    await this.until(() => this.acks.has(id));
    const ack = this.acks.get(id)!;
    this.acks.delete(id);
    assert(ack.ok, ack.ok ? '' : ack.code);
    return ack.rev;
  }
  async pace() {
    if (this.sent.length >= 16) {
      const pause = this.sent.shift()! + 1010 - Date.now();
      if (pause > 0) await wait(pause);
    }
    this.sent.push(Date.now());
  }
}

// Рік тієї самої компанії, 4 гри на тиждень. Реплікуємо справжні підсумки через той самий запис,
// з датами до початку вечора. Не міняємо TTL. Сторінки БД окремо від журналу WAL.
async function history(dir: string, db: DatabaseSync, games: number) {
  const { openDb } = await import('../src/server/db.ts');
  const store = openDb(dir);
  try {
    const rows = db.prepare('SELECT room, game, players, result, started_at, finished_at FROM matches').all() as
      { room: string; game: string; players: string; result: string; started_at: number; finished_at: number }[];
    assert.equal(rows.length, games);
    const bytes = () => Number(db.prepare('SELECT page_count * page_size n FROM pragma_page_count, pragma_page_size').get()!.n);
    const base = bytes();
    store.tx(() => {
      for (let i = 0; i < 52 * 4; i++) {
        const row = rows[i % games], dt = (1 + Math.floor(i / 4)) * 7 * 86400000;
        const players = JSON.parse(row.players).map((p: { id: string; won: number }) => ({ ...p, place: 2 - p.won }));
        store.addMatch(row.room, row.game, players, row.result, row.started_at - dt, row.finished_at - dt);
      }
    });
    const n = bytes(), start = performance.now();
    const times = Array.from({ length: 100 }, () => {
      const t = performance.now();
      assert(store.stats(rows[0].room).every(p => p.plays === games + 208));
      return performance.now() - t;
    });
    return { weekBytes: Math.round((n - base) / 52), historyP95: pct(times), historyMs: round(performance.now() - start) };
  } finally { store.close(); }
}

const pace = Number(process.env.PACE_MS || 0);
async function evening(size: number, games: number) {
  const dir = mkdtempSync(join(tmpdir(), 'kb-bench-'));
  const srv = await launch(dir);
  const path = join(dir, 'app.db');
  const mem = await srv.sample(true);
  const idle = Number(process.env.IDLE_MS ?? 0);
  if (idle) await wait(idle);
  const idleCpuMs = (await srv.sample()).cpu - mem.cpu;
  try {
    const { players } = await table(srv.url, size);
    for (const p of players) await p.connect();
    const host = players[0];
    // Додаткова вкладка на головній лишається відкритою через увесь вечір.
    let homeDown = 0, homeFrames = 0;
    const home = process.env.HOME_TAB ? new WebSocket(srv.url.replace('http', 'ws') + '/ws?room=' + host.room + '&home=1&signals=1',
      { headers: { cookie: host.cookie }, origin: srv.url }) : null;
    home?.on('message', (raw) => {
      homeDown += Buffer.byteLength(String(raw));
      homeFrames++;
      if (JSON.parse(String(raw)).t === 'hb') home.send('{"t":"hb"}');
    });
    if (home) await once(home, 'message');
    await Promise.all(players.map(p => p.until(() => p.state.members.length === size)));
    const sum = (key: 'bytes' | 'up' | 'frames') => players.reduce((n, p) => n + p[key], 0);
    const down = sum('bytes'), up = sum('up'), frames = sum('frames');
    const lag: number[] = [], ack: number[] = [], marks: number[] = [];
    async function act(b: Player, a: Action) {
      if (pace) await wait(pace);
      await b.pace();
      const t = performance.now();
      const rev = await b.send({ t: 'game.action', a });
      ack.push(performance.now() - t);
      await Promise.all(players.map(p => p.until(() => p.state.rev >= rev)));
      const ms = performance.now() - t;
      lag.push(ms);
      if (a.type === 'mark') marks.push(ms);
      for (const p of players) {
        const v = p.view;
        if (v.phase === 'over') continue;
        if (v.me?.role !== 'captain') assert(v.board.every(c => c.by !== null || c.key === null));
        assert(v.clues.every(c => c.by === p.me || c.targets === null));
      }
    }
    const before = await srv.sample(true);
    const t0 = performance.now();
    for (let i = 0; i < games; i++) {
      await act(host, { type: i ? 'rematch' : 'start' });
      while (host.view.phase !== 'over') {
        assert.equal(host.view.phase, 'clue');
        const { team, turn } = host.view;
        const side = players.filter(p => p.view.me?.team === team);
        const cap = side.find(p => p.view.me!.role === 'captain')!;
        const gs = side.filter(p => p !== cap);
        const targets = cap.view.board.flatMap((c, j) => c.by === null && c.key === team ? [j] : []).slice(0, 2);
        await act(cap, { type: 'clue', word: 'тирлимбом', number: targets.length, targets });
        for (const card of targets) {
          const other = host.view.board.findIndex((c, j) => c.by === null && card !== j);
          await act(gs[0], { type: 'mark', card: other });
          await act(gs[0], { type: 'mark', card });
          if (gs.length > 1) await act(gs[1], { type: 'mark', card });
          await act(gs[0], { type: 'reveal', card, turn });
        }
        if ((host.view as View).phase === 'guess') await act(gs[0], { type: 'endTurn', turn });
      }
      assert.equal(host.state.evening.length, i + 1);
    }
    const after = await srv.sample(), retained = await srv.sample(true);
    const wallMs = performance.now() - t0;
    home?.close();
    for (const b of players) b.ws.close();
    const db = new DatabaseSync(path, { readOnly: true });
    const total = (q: string) => Number(db.prepare('SELECT ' + q).get()!.n);
    const rowBytes = total('sum(length(cast(players as blob)) + length(cast(result as blob))) n FROM matches');
    assert.equal(total('count(*) n FROM matches'), games);
    assert.equal(total('count(*) n FROM match_players'), games * size);
    const wal = statSync(path + '-wal').size;
    const past = await history(dir, db, games);
    db.close();
    const avg = (n: number) => Math.round(n / games / size);
    return { size, games, wallMs: Math.round(wallMs), idle, idleCpuMs, actions: lag.length, frames: sum('frames') - frames,
      ackP95: pct(ack), allP50: pct(lag, 0.5), allP95: pct(lag), allP99: pct(lag, 0.99), markP95: pct(marks),
      cpuGameMs: round((after.cpu - before.cpu) / games), rss: mem.rss, roomHeap: retained.heapUsed - mem.heapUsed, peak: after.peak,
      joinDown: Math.round(down / size), gameDown: avg(sum('bytes') - down), gameUp: avg(sum('up') - up),
      wal, ...past, ...(home && { homeDown, homeFrames }), rowBytes: Math.round(rowBytes / games) };
  } finally {
    await srv.stop();
    rmSync(dir, { recursive: true, force: true });
  }
}

// Окремий повільний прогін з реальними 30 с запасу корони і порожнім сервером понад хвилину.
async function recovery() {
  const dir = mkdtempSync(join(tmpdir(), 'kb-recovery-'));
  let srv = await launch(dir);
  try {
    const mem = await srv.sample(true);
    await wait(65000);
    const idleCpuMs = (await srv.sample()).cpu - mem.cpu;
    const { players } = await table(srv.url, 13);
    const [host, peer] = players;
    for (const p of players.slice(0, 11)) await p.connect();
    await host.send({ t: 'game.action', a: { type: 'start' } });
    await host.until(() => host.view.phase === 'clue');
    const t = performance.now();
    await players[11].connect();
    const lateMs = round(performance.now() - t);
    const spectator = players[12];
    await spectator.connect();
    assert(!spectator.view.me && spectator.view.board.every(c => c.key === null));
    const left = performance.now();
    host.ws.terminate();
    while (peer.state.hostId === host.me) { assert(performance.now() - left < 40000); await wait(100); }
    const crownMs = Math.round(performance.now() - left);
    const wake = performance.now();
    await host.connect();
    const wakeMs = round(performance.now() - wake);
    assert.equal(host.state.hostId, host.me);
    const before = players.map(p => p.view);
    const restart = performance.now();
    await srv.stop();
    srv = await launch(dir, srv.port);
    await Promise.all(players.map(p => p.connect()));
    const restartMs = Math.round(performance.now() - restart);
    assert.deepEqual(players.map(p => p.view), before);
    return { idleCpuMs, rss: mem.rss, crownMs, lateMs, wakeMs, restartMs };
  } finally {
    await srv.stop();
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.main && !process.send && process.argv[2] === 'recovery') console.log(JSON.stringify(await recovery()));
else if (import.meta.main && !process.send) {
  for (const size of (process.env.PLAYERS || '4,8,12').split(',').map(Number)) {
    console.log(JSON.stringify(await evening(size, Number(process.env.GAMES || 4))));
  }
}
