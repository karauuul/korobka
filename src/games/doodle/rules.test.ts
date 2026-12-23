// Правила «Каляк» (docs/spec-doodle.md 2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameError, type Ctx, type Memory } from '../types.ts';
import { doodle, IDEAS } from './rules.ts';
import { ERASER, FIELD, INK_MAX, isInk, pack, thin, unpack } from './ink.ts';
import { GRACE_MS, MAX_STEPS, TEXT_MAX, TEXT_MS, type Action, type State } from './types.ts';

const INK = '01AAAABBBB';
function table(n: number, memory: Memory = { usedWords: [], seenCards: [] }) {
  const ids = Array.from({ length: n }, (_, i) => `p${i}`), off = new Set<string>();
  const w = { now: 1000, ids, off, s: null as unknown as State };
  const cx = (): Ctx => ({ now: w.now, rng: () => 0.42, hostId: 'p0', memory, members: w.ids.map((id) => ({ id, name: id, online: !off.has(id), wins: 0 })) });
  w.s = doodle.init(ids, cx());
  const act = (by: string, a: Action) => {
    const next = structuredClone(w.s);
    try { doodle.act(next, by, a, cx()); } catch (e) { if (e instanceof GameError) return e.message; throw e; }
    w.s = next;
    return null;
  };
  const view = (p: string | null) => doodle.view(w.s, p);
  /** p здає своє завдання. */
  const send = (p: string, v?: string) => act(p, { type: 'submit', turn: w.s.turn, v: v ?? (view(p).task!.kind === 'ink' ? INK : `${p} крок ${w.s.step}`) });
  const all = () => { for (const p of [...w.s.seats]) if (!off.has(p)) assert.equal(send(p), null); };
  const leave = (p: string) => { w.ids = w.ids.filter((x) => x !== p); doodle.leave!(w.s, p, cx()); };
  const away = (p: string) => { off.add(p); doodle.away!(w.s, p, cx()); };
  return { w, act, view, send, all, leave, away, cx };
}

test('коло: кожен ланцюжок проходить через різних людей, фрази й малюнки чергуються', () => {
  for (const n of [3, 4, 7, 10]) {
    const t = table(n);
    assert.equal(t.act('p0', { type: 'start' }), null);
    assert.equal(t.w.s.steps, Math.min(n, MAX_STEPS));
    while (t.w.s.phase === 'play') t.all();
    assert.equal(t.w.s.phase, 'show');
    t.w.s.chains.forEach((chain, i) => {
      assert.equal(chain.length, t.w.s.steps);
      assert.equal(chain[0].by, t.w.s.order[i]);
      assert.equal(new Set(chain.map((x) => x.by)).size, chain.length);
      chain.forEach((x, k) => assert.equal(x.kind, k % 2 ? 'ink' : 'text'));
    });
  }
});

test('таємне: на кроці видно лише останній аркуш свого ланцюжка, глядачеві нічого', () => {
  const t = table(4);
  t.act('p0', { type: 'start' });
  t.all();
  for (const p of t.w.s.seats) {
    const text = JSON.stringify(t.view(p)), mine = t.view(p).task!.from!;
    assert.match(mine, /крок 0/);
    assert.ok(!mine.startsWith(p));
    for (const c of t.w.s.chains) if (c[0].v !== mine) assert.ok(!text.includes(c[0].v), `${p} бачить чужу фразу`);
  }
  assert.equal(t.view(null).task, null);
  assert.ok(!JSON.stringify(t.view(null)).includes('крок 0'));
  // хто здав, видно; що здав, ні
  const [a, b] = t.w.s.seats;
  t.send(a);
  assert.deepEqual(t.view(b).ready, [a]);
  assert.ok(!JSON.stringify(t.view(b)).includes(INK));
});

test('час: крок закривається лише після відліку й запасу, пропущене не лишає порожнього аркуша', () => {
  const t = table(3);
  t.act('p0', { type: 'start' });
  assert.equal(t.w.s.until, t.w.now + TEXT_MS);
  const [a, b, c] = t.w.s.order, turn = t.w.s.turn;
  t.send(a);
  t.w.now = t.w.s.until + GRACE_MS - 1;
  assert.equal(t.act(b, { type: 'time', turn }), 'TOO_EARLY');
  t.w.now++;
  assert.equal(t.act(b, { type: 'time', turn }), null);
  assert.equal(t.act(b, { type: 'time', turn }), 'STALE');
  // перша фраза того, хто не встиг, із запасу
  assert.ok(IDEAS.includes(t.w.s.chains[1][0].v) && t.w.s.chains[1][0].by === b);
  assert.equal(t.w.s.until, t.w.now + t.w.s.time * 1000);
  // малюнок не здано: наступний малює ту саму фразу, а не дивиться на порожній аркуш
  const phrase = t.view(b).task!.from;
  t.send(a); t.send(c);
  t.w.now = t.w.s.until + GRACE_MS;
  t.act(a, { type: 'time', turn: t.w.s.turn });
  assert.deepEqual({ kind: t.view(c).task!.kind, from: t.view(c).task!.from }, { kind: 'ink', from: phrase });
});

test('здане можна забрати й виправити; чернетка однаково йде далі, коли час скінчився', () => {
  const t = table(3);
  t.act('p0', { type: 'start' });
  const [a, b, c] = t.w.s.order;
  t.send(a, 'перше');
  t.act(a, { type: 'edit', turn: t.w.s.turn });
  t.send(b); t.send(c);
  assert.equal(t.w.s.step, 0, 'чекаємо того, хто править');
  t.act('p0', { type: 'go', turn: t.w.s.turn });
  assert.equal(t.w.s.chains[0][0].v, 'перше');
});

test('чернетка схованої сторінки: не здана, нікому не видна, справжнє її замінює, а без людини йде в ланцюжок', () => {
  const t = table(3);
  t.act('p0', { type: 'start' });
  const [a, b, c] = t.w.s.order, draft = (p: string, v: string) => t.act(p, { type: 'submit', turn: t.w.s.turn, v, open: true });
  assert.equal(draft(a, 'чернетка а'), null);
  assert.equal(draft(c, 'чернетка в'), null);
  assert.deepEqual(t.view(b).ready, []);
  for (const p of [b, c, null]) assert.ok(!JSON.stringify(t.view(p)).includes('чернетка а'));
  // a повернувся: стіл чекає на справжнє, а чернетка, що спізнилась, зданого не відкриває
  t.send(b);
  assert.equal(t.w.s.step, 0);
  t.send(a, 'справжнє');
  assert.equal(draft(a, 'запізніла'), null);
  assert.deepEqual(t.view(b).ready, [a, b]);
  t.away(c);
  assert.deepEqual(t.w.s.chains.map((x) => x[0].v), ['справжнє', `${b} крок 0`, 'чернетка в']);
});

test('перевірка: фраза чиста й до 60 знаків, малюнок лише у своєму форматі', () => {
  const t = table(3);
  t.act('p0', { type: 'start' });
  const p = t.w.s.order[0];
  for (const v of ['', '   ', '!!!', 'я'.repeat(TEXT_MAX + 1)]) assert.equal(t.send(p, v), 'BAD_TEXT');
  t.send(p, '  м\u0027яч\u202E  ');
  assert.equal(t.w.s.made[p].v, 'м’яч');
  t.all();
  for (const v of ['', 'кіт', '01AAA', '91AAAA', '01AAAA.', '04AAAA', '<svg>']) assert.equal(t.send(p, v), 'BAD_INK');
  assert.equal(doodle.action.safeParse({ type: 'submit', turn: 0, v: 'A'.repeat(INK_MAX + 1) }).success, false);
});

test('вихід: на першій фразі коло стискається, далі ланцюжок іде повз того, хто пішов', () => {
  const t = table(5);
  t.act('p0', { type: 'start' });
  t.leave(t.w.s.order[4]);
  assert.deepEqual([t.w.s.order.length, t.w.s.chains.length, t.w.s.steps], [4, 4, 4]);
  t.all();
  const gone = t.w.s.order[2];
  t.leave(gone);
  while (t.w.s.phase === 'play') t.all();
  assert.equal(t.w.s.chains.length, 4);
  assert.deepEqual(t.w.s.chains.map((c) => c.length).sort(), [3, 3, 3, 4]);
  assert.equal(t.w.s.chains[2][0].by, gone, 'його фраза лишилась');
});
test('вихід і обрив: крок не чекає того, кого немає; один за столом: кінець без переможця', () => {
  const t = table(3);
  t.act('p0', { type: 'start' });
  const [a, b, c] = t.w.s.order;
  t.send(a); t.send(b);
  t.away(c);
  assert.equal(t.w.s.step, 1);
  t.leave(c);
  t.leave(b);
  assert.equal(t.w.s.phase, 'over');
  assert.deepEqual(doodle.result!(t.w.s)!.winners, []);
});

test('показ: відкриває автор ланцюжка або той, хто керує; сердечко одне на ланцюжок і не собі', () => {
  const t = table(3);
  t.act('p0', { type: 'start' });
  while (t.w.s.phase === 'play') t.all();
  const [a, b, c] = t.w.s.order, turn = t.w.s.turn, other = [b, c].find((p) => p !== 'p0')!;
  assert.equal(t.view(null).show!.items.length, 1);
  assert.equal(t.act(other, { type: 'next', turn }), 'NOT_YOUR_TURN');
  assert.equal(t.act(a, { type: 'next', turn }), null);
  assert.equal(t.act(a, { type: 'next', turn }), 'STALE');
  assert.equal(t.act(b, { type: 'heart', c: 0, n: 2 }), 'BAD_ITEM');
  assert.equal(t.act(b, { type: 'heart', c: 0, n: 1 }), 'OWN_ITEM');
  assert.equal(t.act(b, { type: 'heart', c: 0, n: 0 }), null);
  assert.equal(t.act(a, { type: 'heart', c: 0, n: 1 }), null);
  assert.equal(t.act(c, { type: 'heart', c: 0, n: 0 }), null);
  assert.equal(t.act(c, { type: 'heart', c: 0, n: 1 }), null, 'передумати можна');
  while (t.w.s.phase === 'show') t.act('p0', { type: 'next', turn: t.w.s.turn });
  assert.deepEqual(t.w.s.over!.hearts, { [a]: 1, [b]: 2, [c]: 0 });
  assert.deepEqual(doodle.result!(t.w.s), { players: [a, b, c], winners: [b], placements: [[b], [a], [c]] });
  assert.equal(t.view(null).over!.book.length, 3);
  assert.equal((t.view(null) as { log?: unknown }).log, undefined, 'фрази й малюнки не лишаються в історії партій');
  // «Ще раз» починає з чистого
  assert.equal(t.act('p0', { type: 'rematch' }), null);
  assert.deepEqual([t.w.s.phase, t.w.s.step, t.w.s.over], ['play', 0, null]);
});

test('ідеї: фрази чисті, без повторів і не довші за межу; за вечір не повторюються, поки є нові', () => {
  assert.ok(IDEAS.length >= 200, String(IDEAS.length));
  assert.equal(new Set(IDEAS).size, IDEAS.length);
  for (const x of IDEAS) assert.ok(x.length <= TEXT_MAX && /^[А-ЯЄІЇҐ][А-ЯЄІЇҐа-яєіїґ’, -]+$/.test(x), x);
  const t = table(10);
  t.act('p0', { type: 'start' });
  assert.equal(new Set(Object.values(t.w.s.ideas).flat()).size, 30);
  // нова сесія тієї ж кімнати (лобі, інша гра) пам’ятає роздане, а вичерпаний запас починається знову
  const memory: Memory = { usedWords: [], seenCards: [] }, dealt: string[] = [];
  const game = () => { const g = table(10, memory); assert.equal(g.act('p0', { type: 'start' }), null); return Object.values(g.w.s.ideas).flat(); };
  for (let i = 0; i < Math.floor(IDEAS.length / 30); i++) dealt.push(...game());
  assert.equal(new Set(dealt).size, dealt.length);
  assert.equal(new Set(game()).size, 30);
});
test('ідеї: сесія старої збірки віддає роздане пам’яті кімнати', () => {
  const t = table(3), memory: Memory = { usedWords: [], seenCards: [] }, old = { ...t.w.s, used: ['Кит у ванні'] };
  doodle.restore!(old, memory);
  assert.deepEqual(memory.usedIdeas, ['Кит у ванні']);
  old.used = ['інше'];
  doodle.restore!(old, memory);
  assert.deepEqual(memory.usedIdeas, ['Кит у ванні'], 'пам’ять новіша за стан');
});

test('ink: рядок туди й назад, межі поля, проріджування тримає форму', () => {
  const s = [{ c: 0, s: 1, p: [0, 0, 999, 500, 256, 7] }, { c: ERASER, s: 2, p: [-100, 1080] }];
  assert.ok(isInk(pack(s)));
  unpack(pack(s)).forEach((x, i) => { assert.deepEqual([x.c, x.s], [s[i].c, s[i].s]); x.p.forEach((n, k) => assert.ok(Math.abs(n - s[i].p[k]) < 0.2, `${n}`)); });
  assert.ok(unpack(pack([{ c: 1, s: 0, p: [-4000, 9999] }]))[0].p.every((n) => n < 0 || n > FIELD), 'далеко за краєм лишається за краєм');
  assert.deepEqual(unpack(''), []);
  const line = Array.from({ length: 100 }, (_, i) => [i * 4, i * 4]).flat();
  assert.deepEqual(thin(line), [0, 0, 396, 396]);
  assert.deepEqual(thin([100, 500, 900, 500, 110, 500]), [100, 500, 900, 500, 110, 500]);   // туди й назад
  const arc = Array.from({ length: 200 }, (_, i) => [500 + 400 * Math.cos(i / 32), 500 + 400 * Math.sin(i / 32)]).flat(), t = thin(arc);
  assert.ok(t.length < arc.length / 3 && t.length > 16, String(t.length));
});
