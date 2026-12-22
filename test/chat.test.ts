// Чат і реакції столу через справжній сервер і сокети: чистка, тротлінг, історія при (пере)підключенні, прибраний, ліміт кадру.
// Запуск: node --test test/chat.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { CHAT_KEEP, CHAT_MAX, REACTIONS, cleanChat, clipChat } from '../src/shared/chat.ts';
import type { ChatLine, ServerMsg } from '../src/shared/protocol.ts';
import { start } from '../src/server/main.ts';

type Ack = Extract<ServerMsg, { t: 'ack' }>;

function fakeClock(t = Date.now()) {
  const timers: { at: number; fn: () => void }[] = [];
  return {
    now: () => t,
    after(ms: number, fn: () => void) { timers.push({ at: t + Math.max(1, ms), fn }); },
    advance(ms: number) {
      t += ms;
      for (const x of timers.filter((x) => x.at <= t)) { timers.splice(timers.indexOf(x), 1); x.fn(); }
    },
  };
}

class Bot {
  cookie = ''; me = ''; n = 0;
  ws: WebSocket | null = null;
  msgs: ServerMsg[] = [];
  closed: number | null = null;
  waiters = new Set<() => void>();
  name: string; port: number;
  constructor(name: string, port: number) { this.name = name; this.port = port; }
  async http(method: string, path: string, body?: unknown) {
    const base = `http://127.0.0.1:${this.port}`;
    const res = await fetch(base + path, { method, headers: { origin: base, cookie: this.cookie, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    return res.json().catch(() => null);
  }
  profile() { return this.http('POST', '/api/profile', { name: this.name, avatar: { c: 2, s: 'leaf', p: 'solid' } }); }
  open(room: string) {
    this.msgs = [];
    this.closed = null;
    const ws = new WebSocket(`ws://127.0.0.1:${this.port}/ws?room=${room}`, { headers: { cookie: this.cookie }, origin: `http://127.0.0.1:${this.port}` });
    this.ws = ws;
    ws.on('message', (d) => {
      const m = JSON.parse(String(d)) as ServerMsg;
      if (m.t === 'welcome') this.me = m.me.id;
      this.msgs.push(m);
      this.notify();
    });
    ws.on('close', (c) => { if (this.ws === ws) { this.closed = c; this.notify(); } });
    ws.on('error', () => {});
    return this;
  }
  notify() { for (const w of [...this.waiters]) w(); }
  waitFor<T>(check: () => T | undefined, what: string): Promise<T> {
    const now = check();
    if (now !== undefined) return Promise.resolve(now);
    return new Promise((ok, fail) => {
      const t = setTimeout(() => { this.waiters.delete(w); fail(new Error(`${this.name}: не дочекався ${what}`)); }, 5000);
      const w = () => { const v = check(); if (v !== undefined) { clearTimeout(t); this.waiters.delete(w); ok(v); } };
      this.waiters.add(w);
    });
  }
  of<K extends ServerMsg['t']>(t: K) { return this.msgs.filter((m): m is Extract<ServerMsg, { t: K }> => m.t === t); }
  async connect(room: string) { this.open(room); await this.waitFor(() => this.of('room.state')[0], 'room.state'); return this; }
  send(msg: Record<string, unknown>) {
    const id = `${this.name}-${++this.n}`;
    this.ws!.send(JSON.stringify({ ...msg, id }));
    return this.waitFor(() => this.of('ack').find((a) => a.id === id) as Ack | undefined, `ack ${String(msg.t)}`);
  }
  say(text: string) { return this.send({ t: 'chat.say', text }); }
  lines() { return this.of('chat').map((m) => m.line); }
  closeCode() { return this.waitFor(() => this.closed ?? undefined, 'закриття'); }
}

const code = (a: Ack) => (a.ok ? 'ok' : a.code);

async function setup(t: { after: (fn: () => Promise<void>) => void }, names: string[]) {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-chat-'));
  const clock = fakeClock();
  const srv = await start({ port: 0, dataDir, clock });
  const bots = names.map((n) => new Bot(n, srv.port));
  for (const b of bots) await b.profile();
  const { id: room } = await bots[0].http('POST', '/api/rooms') as { id: string };
  for (const b of bots) await b.connect(room);
  for (const b of bots) await b.waitFor(() => (b.of('room.state').at(-1)!.room.members.filter((m) => m.online).length === bots.length ? true : undefined), 'усі в кімнаті');
  t.after(async () => {
    for (const b of bots) b.ws?.close();
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  });
  return { srv, clock, bots, room };
}

test('чистка: control, bidi, zero-width, рядки, пробіли; межа CHAT_MAX графем', () => {
  assert.equal(cleanChat('  при\u0007віт\n\nдрузі \u{202E}абв\u{200B}  '), 'привіт друзі абв');
  assert.equal(cleanChat('\u0000\u{200B} \n'), '');
  const long = 'я'.repeat(CHAT_MAX + 50);
  assert.equal([...cleanChat(long)].length, CHAT_MAX);
  assert.equal(cleanChat('👍'.repeat(CHAT_MAX + 1)), '👍'.repeat(CHAT_MAX));   // графеми, а не UTF-16
});

test('повідомлення від будь-якого учасника доходить усім; лише текст, без rev++ і без знімка; порожнє відмова без розриву', async (t) => {
  const { bots: [A, B] } = await setup(t, ['Іван', 'Оля']);
  const states = A.of('room.state').length, rev = A.of('room.state').at(-1)!.room.rev;
  const ack = await B.say('  <b>привіт</b>\u{202E}\n  як ви?  ');
  assert.equal(code(ack), 'ok');
  assert.equal(ack.ok && ack.rev, rev);
  const line = await A.waitFor(() => A.lines()[0], 'chat');
  assert.deepEqual({ ...line, n: 0, at: 0 }, { n: 0, at: 0, by: B.me, name: 'Оля', avatar: { c: 2, s: 'leaf', p: 'solid' }, text: '<b>привіт</b> як ви?' } satisfies ChatLine);
  await B.waitFor(() => B.lines()[0], 'своє відлуння');
  assert.equal(code(await A.say(' \n\u{200B} ')), 'BAD_ACTION');
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(A.of('room.state').length, states, 'чат не шле знімок кімнати');
  assert.equal(A.closed, null);
});

test('тротлінг чату й реакцій на людину (усі її вкладки), відмова SLOW без розриву, вікно ковзне', async (t) => {
  const { srv, clock, bots: [A, B], room } = await setup(t, ['Іван', 'Оля']);
  const A2 = new Bot('Іван', srv.port);
  A2.cookie = A.cookie;
  await A2.connect(room);
  for (let i = 0; i < 3; i++) assert.equal(code(await A.say(`a${i}`)), 'ok');
  for (let i = 0; i < 2; i++) assert.equal(code(await A2.say(`b${i}`)), 'ok');
  assert.equal(code(await A.say('зайве')), 'SLOW');
  assert.equal(code(await A2.say('зайве')), 'SLOW');
  assert.equal(code(await B.say('інша людина')), 'ok');
  clock.advance(5000);
  assert.equal(code(await A.say('знову можна')), 'ok');
  await B.waitFor(() => (B.lines().some((l) => l.text === 'знову можна') ? true : undefined), 'рядок');
  assert.deepEqual(B.lines().map((l) => l.text).filter((x) => x !== 'інша людина'), ['a0', 'a1', 'a2', 'b0', 'b1', 'знову можна']);

  for (let i = 0; i < 5; i++) assert.equal(code(await B.send({ t: 'chat.react', e: i })), 'ok');
  assert.equal(code(await B.send({ t: 'chat.react', e: 0 })), 'SLOW');
  const got = await A.waitFor(() => (A.of('react').length === 5 ? A.of('react') : undefined), '5 реакцій');
  assert.deepEqual(got.map((r) => [r.by, r.e]), [0, 1, 2, 3, 4].map((e) => [B.me, e]));
  clock.advance(3000);
  assert.equal(code(await B.send({ t: 'chat.react', e: 7 })), 'ok');
  assert.equal(A.closed, null);
  assert.equal(B.closed, null);
});

test('реакція поза набором: кривий клієнт, сокет закрито BAD_MSG; кадр понад 16 КБ закрито', async (t) => {
  const { bots: [A, B] } = await setup(t, ['Іван', 'Оля']);
  A.ws!.send(JSON.stringify({ t: 'chat.react', id: 'x', e: REACTIONS.length }));
  assert.equal(await A.closeCode(), 4400);
  B.ws!.send(JSON.stringify({ t: 'chat.say', id: 'y', text: 'я'.repeat(20_000) }));
  assert.equal(await B.closeCode(), 1009);
});

test('історія: останні CHAT_KEEP рядків тому, хто зайшов чи перепідключився; прибраний не бачить і не пише', async (t) => {
  const { srv, clock, bots: [A, B, K], room } = await setup(t, ['Іван', 'Оля', 'Кік']);
  for (let i = 0; i < CHAT_KEEP + 5; i++) {
    assert.equal(code(await A.say(`№${i}`)), 'ok');
    clock.advance(1000);
  }
  // перепідключення: history одразу після welcome, повна заміна, від найдавнішого, n росте
  B.ws!.terminate();
  await B.connect(room);
  const [h] = B.of('chat.history');
  assert.equal(B.msgs[0].t, 'welcome');
  assert.equal(B.msgs[1].t, 'chat.history');
  assert.equal(h.lines.length, CHAT_KEEP);
  assert.deepEqual([h.lines[0].text, h.lines.at(-1)!.text], ['№5', `№${CHAT_KEEP + 4}`]);
  assert.ok(h.lines.every((l, i) => i === 0 || l.n > h.lines[i - 1].n));
  // новенький теж отримує історію
  const N = new Bot('Новий', srv.port);
  await N.profile();
  await N.connect(room);
  assert.equal(N.of('chat.history')[0].lines.length, CHAT_KEEP);
  N.ws!.close();

  assert.equal(code(await A.send({ t: 'room.kick', user: K.me })), 'ok');
  assert.equal(await K.closeCode(), 4003);
  K.open(room);
  assert.equal(await K.closeCode(), 4003);
  assert.deepEqual(K.of('chat.history'), [], 'прибраний не отримує історії');
  const seen = A.lines().length;
  clock.advance(5000);
  assert.equal(code(await A.say('після')), 'ok');
  await A.waitFor(() => (A.lines().length === seen + 1 ? true : undefined), 'своє');
  assert.ok(!K.lines().some((l) => l.text === 'після'));
});

test('чернетка в полі: межа в графемах, 👍 рахується одним (maxLength рахував би двома)', () => {
  const thumbs = '👍'.repeat(CHAT_MAX);
  assert.equal(clipChat(thumbs), thumbs);
  assert.equal(clipChat(thumbs + '👍'), thumbs);
  assert.equal(clipChat('а'.repeat(CHAT_MAX + 5)), 'а'.repeat(CHAT_MAX));
  assert.equal(clipChat('привіт'), 'привіт');
});

test('статус «читає правила» чи «пише»: доходить іншим, знімає та вкладка, що поставила, або її закриття; новенький отримує знімок', async (t) => {
  const { srv, bots: [A, B], room } = await setup(t, ['Іван', 'Оля']);
  const seen = (s: string | null, n: number) => B.waitFor(() => {
    const xs = B.of('status').filter((m) => m.by === A.me);
    return xs.length === n && xs.at(-1)!.s === s ? true : undefined;
  }, `статус ${s} №${n}`);
  assert.equal(code(await A.send({ t: 'chat.status', s: 'rules' })), 'ok');
  await seen('rules', 1);
  assert.equal(code(await A.send({ t: 'chat.status', s: 'rules' })), 'ok');   // той самий: без повторного розсилання
  assert.equal(code(await A.send({ t: 'chat.status', s: 'typing' })), 'ok');
  await seen('typing', 2);

  // друга вкладка тієї ж людини не знімає чужий статус
  const A2 = new Bot('Іван', srv.port);
  A2.cookie = A.cookie;
  await A2.connect(room);
  assert.equal(code(await A2.send({ t: 'chat.status', s: null })), 'ok');
  // новенький бачить статус зі знімка
  const C = new Bot('Марко', srv.port);
  await C.profile();
  await C.connect(room);
  const all = await C.waitFor(() => C.of('status.all')[0], 'status.all');
  assert.deepEqual(all.all, [[A.me, 'typing']]);
  assert.equal(B.of('status').filter((m) => m.by === A.me).length, 2);

  // закриття сокета, що поставив, знімає статус
  A.ws!.close();
  await seen(null, 3);
});

test('статус: тротлінг ставлення, зняти можна завжди', async (t) => {
  const { bots: [A, B] } = await setup(t, ['Іван', 'Оля']);
  let slow = false;
  for (let i = 0; i < 20 && !slow; i++) slow = code(await A.send({ t: 'chat.status', s: i % 2 ? 'rules' : 'typing' })) === 'SLOW';
  assert.ok(slow, 'безкінечне перемикання впирається в ліміт');
  assert.equal(code(await A.send({ t: 'chat.status', s: null })), 'ok');
  await B.waitFor(() => (B.of('status').at(-1)?.s === null ? true : undefined), 'зняття');
  assert.equal(A.closed, null);
});

test('«Хочу ще» в підсумках: лише гість і лише в підсумках, список бачать усі столи й новенький, нова партія скидає', async (t) => {
  const { srv, bots: [A, B, C], room } = await setup(t, ['Іван', 'Оля', 'Марко']);
  assert.equal(code(await A.send({ t: 'room.pick', game: 'whoami' })), 'ok');
  assert.equal(code(await B.send({ t: 'room.want', on: true })), 'BAD_ACTION');   // підсумків ще немає
  assert.equal(code(await A.send({ t: 'game.action', a: { type: 'start' } })), 'ok');
  assert.equal(code(await A.send({ t: 'game.action', a: { type: 'endGame' } })), 'ok');
  await B.waitFor(() => (B.of('room.state').at(-1)!.room.session?.matchEndedAt ? true : undefined), 'підсумки');
  assert.equal(code(await B.send({ t: 'room.want', on: true })), 'ok');
  assert.equal(code(await B.send({ t: 'room.want', on: true })), 'ok');   // повтор: без нового розсилання
  const got = await C.waitFor(() => C.of('want').find((m) => m.all.includes(B.me)), 'голос Олі в Марка');
  const s = C.of('room.state').at(-1)!.room.session!;
  assert.equal(got.key, `${s.id}:${s.match}`);
  assert.equal(C.of('want').length, 1);
  assert.equal(code(await A.send({ t: 'room.want', on: true })), 'BAD_ACTION');   // той, хто керує, запускає сам
  // голос рахується разом з реакціями: після п’яти реакцій SLOW і без розсилання (клієнт тоді повертає свій голос, chat.ts sendWant)
  for (let i = 0; i < 4; i++) assert.equal(code(await C.send({ t: 'chat.react', e: i })), 'ok');
  assert.equal(code(await C.send({ t: 'room.want', on: true })), 'ok');
  for (let i = 0; i < 4; i++) assert.equal(code(await B.send({ t: 'chat.react', e: i })), 'ok');   // п’ятий у вікні: перший голос
  assert.equal(code(await B.send({ t: 'room.want', on: false })), 'SLOW');
  await C.waitFor(() => C.of('want').find((m) => m.all.includes(C.me)), 'голос Марка');
  assert.ok(C.of('want').every((m) => m.all.includes(B.me)), 'відмова не зняла голос Олі');
  // новенький отримує список одразу після входу
  const D = new Bot('Ліна', srv.port);
  await D.profile();
  await D.connect(room);
  assert.deepEqual((await D.waitFor(() => D.of('want')[0], 'want новенькому')).all.toSorted(), [B.me, C.me].toSorted());
  // «Ще раз»: нова партія скидає голоси в усіх
  assert.equal(code(await A.send({ t: 'game.action', a: { type: 'rematch' } })), 'ok');
  await C.waitFor(() => (C.of('want').at(-1)?.all.length === 0 ? true : undefined), 'скинуто');
  assert.equal(code(await B.send({ t: 'room.want', on: true })), 'BAD_ACTION');
});

test('інша гра в підсумках: голос один на людину, той, хто керує, одразу веде всіх у її лобі', async (t) => {
  const { bots: [A, B, C] } = await setup(t, ['Іван', 'Оля', 'Марко']);
  assert.equal(code(await A.send({ t: 'room.pick', game: 'whoami' })), 'ok');
  assert.equal(code(await A.send({ t: 'game.action', a: { type: 'start' } })), 'ok');
  assert.equal(code(await A.send({ t: 'game.action', a: { type: 'endGame' } })), 'ok');
  await B.waitFor(() => (B.of('room.state').at(-1)!.room.session?.matchEndedAt ? true : undefined), 'підсумки');
  const last = () => { const m = C.of('want').at(-1); return m && { all: m.all, games: m.games }; };
  const seen = (want: unknown, what: string) => C.waitFor(() => (JSON.stringify(last()) === JSON.stringify(want) ? true : undefined), what);
  assert.equal(code(await B.send({ t: 'room.want', on: true })), 'ok');
  await seen({ all: [B.me], games: [] }, '«Хочу ще» Олі');
  assert.equal(code(await B.send({ t: 'room.want', on: true, game: 'masks' })), 'ok');
  await seen({ all: [], games: [[B.me, 'masks']] }, 'Оля передумала: Бал масок');
  assert.equal(code(await B.send({ t: 'room.want', on: true, game: 'whoami' })), 'ok');   // та сама гра це «Ще раз»
  await seen({ all: [B.me], games: [] }, 'та сама гра');
  assert.equal(code(await B.send({ t: 'game.end', game: 'masks' })), 'NOT_HOST');
  assert.equal(code(await A.send({ t: 'room.pick', game: 'masks' })), 'IN_SESSION');   // головна в підсумках гру не міняє, як і раніше
  assert.equal(code(await A.send({ t: 'game.end', game: 'masks' })), 'ok');
  const s = await C.waitFor(() => { const r = C.of('room.state').at(-1)!.room; return r.session?.game === 'masks' ? r : undefined; }, 'лобі Балу масок');
  assert.equal(s.pick, 'masks');
  assert.equal(s.session!.matchEndedAt, null);
  assert.equal((s.session!.view as unknown as { phase: string }).phase, 'setup');
  await seen({ all: [], games: [] }, 'голоси скинуто');
});

test('наліпка в людину: to доходить усім, чужий кімнаті й сам собі прибрано, старий клієнт без to, той самий ліміт', async (t) => {
  const { bots: [A, B] } = await setup(t, ['Іван', 'Оля']);
  assert.equal(code(await B.send({ t: 'chat.react', e: 1, to: A.me })), 'ok');
  assert.equal(code(await B.send({ t: 'chat.react', e: 2, to: 'u-нема' })), 'ok');
  assert.equal(code(await B.send({ t: 'chat.react', e: 3, to: B.me })), 'ok');
  assert.equal(code(await B.send({ t: 'chat.react', e: 4 })), 'ok');
  assert.equal(code(await B.send({ t: 'chat.react', e: 5, to: A.me })), 'ok');
  assert.equal(code(await B.send({ t: 'chat.react', e: 6, to: A.me })), 'SLOW');
  const got = await A.waitFor(() => (A.of('react').length === 5 ? A.of('react') : undefined), '5 реакцій');
  const by = B.me;
  assert.deepEqual(got, [{ t: 'react', by, e: 1, to: A.me }, { t: 'react', by, e: 2 }, { t: 'react', by, e: 3 }, { t: 'react', by, e: 4 }, { t: 'react', by, e: 5, to: A.me }]);
});
