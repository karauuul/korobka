// Кодові імена вдвох (duo.ts через справжні правила codenames): ключі, судить партнер, напрямок нейтральної, дев’ять ходів,
// без права на помилку, підсумки, хто прийшов і пішов, і головне: ключ партнера не видно нікому, доки партія йде.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameError, type Ctx, type Memory } from '../types.ts';
import { AGENTS, PAIRS, TURNS } from './duo.ts';
import { guide } from './guide.ts';
import { tableMin } from './ready.ts';
import { blockers, codenames } from './rules.ts';
import { turn } from './signal.ts';
import { status } from './status.ts';
import type { Key, State, Team, View } from './types.ts';

const { join, leave, result, restore } = codenames as Required<typeof codenames>;
const other = (t: Team): Team => (t === 'a' ? 'b' : 'a');
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type G = { s: State; memory: Memory; members: string[]; offline: Set<string>; rng: () => number };
const ctxOf = (g: G): Ctx => ({ now: 5, rng: g.rng, hostId: g.members[0], memory: g.memory, members: g.members.map((id) => ({ id, name: id, online: !g.offline.has(id), wins: 0 })) });
function lobby(members = ['p', 'q'], seed = 1): G {
  const g = { members, memory: { usedWords: [], seenCards: [] }, offline: new Set<string>(), rng: seeded(seed) } as unknown as G;
  g.s = codenames.init(members, ctxOf(g));
  return g;
}
/** Як рушій: zod, клон, відмова стан не міняє, стан живе в SQLite як JSON. */
function run(g: G, by: string, raw: unknown): string | null {
  const a = codenames.action.parse(raw), d = structuredClone({ s: g.s, memory: g.memory });
  try { codenames.act(d.s, by, a, { ...ctxOf(g), memory: d.memory }); } catch (e) {
    if (e instanceof GameError) return e.message;
    throw e;
  }
  g.s = JSON.parse(JSON.stringify(d.s));
  g.memory = d.memory;
  return null;
}
const ok = (g: G, by: string, a: unknown) => assert.equal(run(g, by, a), null, JSON.stringify(a));
const no = (g: G, by: string, a: unknown, code: string) => assert.equal(run(g, by, a), code, JSON.stringify(a));
const at = (g: G, side: Team) => Object.keys(g.s.seats).find((p) => g.s.seats[p]?.team === side)!;
const giver = (g: G) => at(g, g.s.team), guesser = (g: G) => at(g, other(g.s.team));
/** Плитка, яка на ключі a має перше, а на ключі b друге (жодна сторона ще не чіпала). */
const cell = (g: G, a: Key, b: Key, skip: number[] = []) => g.s.board.findIndex((t, i) => t.by === null && !skip.includes(i) && g.s.duo!.keys.a[i] === a && g.s.duo!.keys.b[i] === b);
/** Те саме відносно того, хто підказує (його ключ судить), і того, хто відгадує. */
const judged = (g: G, by: Key, mine: Key, skip: number[] = []) => (g.s.team === 'a' ? cell(g, by, mine, skip) : cell(g, mine, by, skip));
const start = (seed = 1) => { const g = lobby(['p', 'q'], seed); ok(g, 'p', { type: 'start' }); return g; };
const clue = (g: G, targets: number[] = []) => ok(g, giver(g), { type: 'clue', word: 'абвгд', number: 1, targets });
const reveal = (g: G, card: number, by = guesser(g)) => ok(g, by, { type: 'reveal', card, turn: g.s.turn });
/** Хід, що нічого не знаходить: нейтральна за ключем того, хто підказує. */
const waste = (g: G) => { clue(g); reveal(g, g.s.board.findIndex((t, i) => t.by === null && g.s.duo!.keys[g.s.team][i] === 'n' && !g.s.duo!.tried[other(g.s.team)].includes(i))); };
const spent = () => { const g = start(); while (!g.s.duo!.sudden) waste(g); return g; };

/** Ключ партнера переставлено на всьому, чого viewer ще не знає: його знімок (і глядача) від цього не міняється ні на байт. */
function blind(s: State, viewer: string | null) {
  const side = viewer === null ? null : s.seats[viewer]?.team ?? null;
  const was = JSON.stringify(codenames.view(s, viewer));
  for (const secret of ['a', 'b'] as Team[]) {
    if (secret === side) continue;
    const x = structuredClone(s), key = x.duo!.keys[secret];
    // відоме всім: знайдене й нейтральне для того, хто відкривав за цим ключем
    const free = key.flatMap((_, i) => (x.board[i].by === null && !x.duo!.tried[other(secret)].includes(i) ? [i] : []));
    const vals = free.map((i) => key[i]).reverse();
    free.forEach((i, k) => { key[i] = vals[k]; });
    // і знайдене за моїм ключем: чи було воно агентом і в партнера, теж таємниця
    for (const [i, t] of x.board.entries()) if (t.by !== null && s.seats[t.by]?.team === secret) key[i] = key[i] === 'b' ? 'n' : 'b';
    const now = codenames.view(x, viewer);
    // єдине, що ключ каже сам: чиїх агентів знайдено всіх (за правилами це знають усі) і хто через це ще відкриває
    const hide = (v: View) => { const c = structuredClone(v); c.duo!.done = []; c.duo!.guess = []; return c; };
    assert.deepEqual(hide(now), hide(JSON.parse(was)), `${viewer} бачить ключ ${secret}`);
  }
}
function hidden(s: State, viewers: (string | null)[]) {
  for (const p of viewers) {
    const v = codenames.view(s, p), side = p === null ? null : s.seats[p]?.team ?? null;
    assert.equal(v.duo!.keys, null);
    for (const [i, t] of v.board.entries()) assert.equal(t.key, t.by !== null ? s.board[i].key : side && s.duo!.keys[side][i]);
    for (const c of v.clues) if (c.by !== p) assert.equal(c.targets, null);
    blind(s, p);
  }
}

test('ключі: 9 агентів, 3 чорні, 13 нейтральних у кожного, перетини за правилами, 15 різних агентів', () => {
  assert.equal(PAIRS.length, 25);
  for (let seed = 1; seed <= 20; seed++) {
    const { a, b } = start(seed).s.duo!.keys;
    for (const k of [a, b]) assert.deepEqual((['b', 'x', 'n'] as Key[]).map((x) => k.filter((y) => y === x).length), [9, 3, 13]);
    const n = (x: Key, y: Key) => a.filter((k, i) => k === x && b[i] === y).length;
    assert.deepEqual([n('b', 'b'), n('b', 'n'), n('n', 'b'), n('b', 'x'), n('x', 'b'), n('x', 'x'), n('x', 'n'), n('n', 'x'), n('n', 'n')], [3, 5, 5, 1, 1, 1, 1, 1, 7]);
    assert.equal(a.filter((k, i) => k === 'b' || b[i] === 'b').length, AGENTS);
  }
  assert.notDeepEqual(start(1).s.duo!.keys, start(2).s.duo!.keys);
});

test('старт: рівно двоє за столом у будь-якій розсадці; один чи троє ні; четверо грають звичайну', () => {
  no(lobby(['p']), 'p', { type: 'start' }, 'NEED_PLAYERS');
  no(lobby(['p', 'q', 'r']), 'p', { type: 'start' }, 'NEED_PLAYERS');
  assert.deepEqual([1, 2, 3, 4].map((n) => tableMin(lobby(['p', 'q', 'r', 't'].slice(0, n)).s.seats)), [2, 2, 4, 4]);
  const four = lobby(['p', 'q', 'r', 't']);
  ok(four, 'p', { type: 'start' });
  assert.equal(four.s.duo, null);
  assert.equal(codenames.view(four.s, 'p').duo, null);
  // обоє в одній команді, третій дивиться
  const g = lobby(['p', 'q', 'r']);
  ok(g, 'p', { type: 'setRole', player: 'r', team: null });
  for (const p of ['p', 'q']) ok(g, 'p', { type: 'setRole', player: p, team: 'b', role: 'guesser' });
  assert.deepEqual(blockers(g.s.seats), []);
  ok(g, 'p', { type: 'start' });
  assert.deepEqual([g.s.seats.p?.team, g.s.seats.q?.team].sort(), ['a', 'b']);
  assert.equal(g.s.seats.r, null);
  assert.equal(g.s.duo!.turns, TURNS);
  // другий не на зв’язку: чекаємо його. Троє за столом, один відійшов: стіл великий, гра вдвох сама не починається
  const off = lobby();
  off.offline.add('q');
  no(off, 'p', { type: 'start' }, 'NEED_PLAYERS');
  const big = lobby(['p', 'q', 'r']);
  big.offline.add('r');
  no(big, 'p', { type: 'start' }, 'NEED_PLAYERS');
});

test('хід: підказує один, відгадує інший за ключем того, хто підказав; агентів можна відкривати без ліміту', () => {
  const g = start(), by = giver(g), me = guesser(g);
  no(g, me, { type: 'clue', word: 'абв', number: 1, targets: [] }, 'NOT_YOUR_TURN');
  ok(g, by, { type: 'clue', word: 'абв', number: 1, targets: [judged(g, 'b', 'n')] });
  no(g, by, { type: 'reveal', card: 0, turn: g.s.turn }, 'NOT_YOUR_TURN');
  no(g, by, { type: 'mark', card: 0 }, 'NOT_YOUR_TURN');
  no(g, me, { type: 'endTurn', turn: g.s.turn }, 'NEED_FIRST_GUESS');
  // дев’ять агентів ключа того, хто підказав, підряд під число 1: серед них нейтральні й чорна в ключі того, хто відгадує
  const all = g.s.duo!.keys[g.s.team].flatMap((k, i) => (k === 'b' ? [i] : []));
  assert.ok(all.some((i) => g.s.duo!.keys[other(g.s.team)][i] === 'x'));
  for (const i of all) {
    reveal(g, i);
    assert.deepEqual([g.s.phase, g.s.board[i].by, g.s.board[i].key, g.s.duo!.turns], ['guess', me, 'b', TURNS]);
  }
  assert.equal(codenames.view(g.s, null).found.b, 9);
  // ключ вичерпано: далі підказує інший, і лише він
  assert.deepEqual(codenames.view(g.s, null).duo!.done, [g.s.team]);
  ok(g, me, { type: 'endTurn', turn: g.s.turn });
  assert.deepEqual([g.s.phase, giver(g), g.s.duo!.turns], ['clue', me, TURNS - 1]);
  waste(g);
  assert.deepEqual([g.s.phase, giver(g), g.s.duo!.turns], ['clue', me, TURNS - 2]);
});

test('нейтральна закінчує хід і закрита лише для того, хто її відкрив', () => {
  const g = start(), me = guesser(g), partner = giver(g), side = other(g.s.team);
  clue(g);
  const card = judged(g, 'n', 'b'), was = g.s.turn;
  ok(g, me, { type: 'mark', card });
  reveal(g, card);
  assert.deepEqual([g.s.phase, giver(g), g.s.duo!.turns, g.s.turn, g.s.marks], ['clue', me, TURNS - 1, was + 1, {}]);
  assert.deepEqual([g.s.duo!.tried[side], g.s.duo!.tried[other(side)], g.s.board[card].by], [[card], [], null]);
  no(g, me, { type: 'reveal', card, turn: was }, 'STALE');
  // партнер відкриває ту саму плитку за моїм ключем: агент
  clue(g);
  reveal(g, card, partner);
  assert.deepEqual([g.s.board[card].by, g.s.board[card].key, g.s.phase], [partner, 'b', 'guess']);
  ok(g, partner, { type: 'endTurn', turn: g.s.turn });
  // нейтральну для себе вдруге не відкрити й не запропонувати
  waste(g);
  waste(g);
  const mine = g.s.duo!.tried[side].find((i) => g.s.board[i].by === null)!;
  while (g.s.team === side) waste(g);
  clue(g);
  no(g, me, { type: 'mark', card: mine }, 'REVEALED');
  no(g, me, { type: 'reveal', card: mine, turn: g.s.turn }, 'REVEALED');
});

test('чорна за ключем того, хто підказав: програють обоє; чорна на своєму ключі це може бути агент партнера', () => {
  const g = start();
  clue(g);
  reveal(g, judged(g, 'b', 'x'));
  assert.equal(g.s.phase, 'guess');
  const card = judged(g, 'x', 'b');
  reveal(g, card);
  assert.deepEqual([g.s.phase, g.s.over!.winner, g.s.over!.reason, g.s.board[card].key, g.s.duo!.turns], ['over', null, 'black', 'x', TURNS - 1]);
  assert.deepEqual(result(g.s), { players: ['p', 'q'], winners: [], reason: 'black' });
  // після кінця обидва ключі відкриті всім
  assert.deepEqual(codenames.view(g.s, null).duo!.keys, g.s.duo!.keys);
  assert.ok(codenames.view(g.s, null).board.every((t) => t.key !== null));
});

test('дев’ять ходів, далі без права на помилку: відкривають обоє, підказок і «Завершити хід» немає', () => {
  const g = start();
  for (let i = 0; i < TURNS; i++) { assert.equal(g.s.duo!.sudden, false); waste(g); }
  assert.deepEqual([g.s.phase, g.s.duo!.sudden, g.s.duo!.turns, g.s.guessesLeft], ['guess', true, 0, null]);
  for (const p of ['p', 'q']) {
    no(g, p, { type: 'clue', word: 'абв', number: 1, targets: [] }, 'PHASE');
    no(g, p, { type: 'endTurn', turn: g.s.turn }, 'PHASE');
    assert.equal(turn(codenames.view(g.s, p)).mine, true);
  }
  // кожен за ключем партнера, хід не міняється, агент партії не закінчує
  const t = g.s.turn;
  reveal(g, cell(g, 'n', 'b'), at(g, 'a'));
  reveal(g, cell(g, 'b', 'n'), at(g, 'b'));
  assert.deepEqual([g.s.phase, g.s.turn], ['guess', t]);
  // нейтральна тепер поразка
  const miss = structuredClone(g.s.board).findIndex((x, i) => x.by === null && g.s.duo!.keys.b[i] === 'n' && !g.s.duo!.tried.a.includes(i));
  reveal(g, miss, at(g, 'a'));
  assert.deepEqual([g.s.phase, g.s.over!.winner, g.s.over!.reason, g.s.board[miss].key], ['over', null, 'miss', 'n']);
  // чорна теж
  const h = spent();
  reveal(h, cell(h, 'x', 'n'), at(h, 'b'));
  assert.equal(h.s.over!.reason, 'black');
});

test('без права на помилку: усе знайдено, отже виграли обоє; кому шукати вже нічого, той не відкриває', () => {
  const g = spent();
  for (const [side, judge] of [['a', 'b'], ['b', 'a']] as [Team, Team][]) {
    for (const [i, k] of g.s.duo!.keys[judge].entries()) {
      if (k !== 'b' || g.s.board[i].by !== null) continue;
      assert.equal(g.s.phase, 'guess');
      reveal(g, i, at(g, side));
    }
    if (side === 'a') {
      no(g, at(g, 'a'), { type: 'reveal', card: g.s.board.findIndex((t) => t.by === null), turn: g.s.turn }, 'NOT_YOUR_TURN');
      assert.deepEqual(['a', 'b'].map((x) => turn(codenames.view(g.s, at(g, x as Team))).mine), [false, true]);
    }
  }
  assert.deepEqual([g.s.over!.winner, g.s.over!.reason], ['b', 'all']);
  assert.deepEqual(result(g.s), { players: ['p', 'q'], winners: ['p', 'q'], reason: 'all' });
  assert.equal(codenames.view(g.s, 'p').found.b, AGENTS);
});

test('знайшли всіх п’ятнадцятьох за підказками: перемога посеред ходу', () => {
  const g = start();
  for (let half = 0; half < 2; half++) {
    clue(g);
    for (const [i, k] of g.s.duo!.keys[g.s.team].entries()) if (k === 'b' && g.s.board[i].by === null) reveal(g, i);
    if (g.s.phase === 'guess') ok(g, guesser(g), { type: 'endTurn', turn: g.s.turn });
  }
  assert.deepEqual([g.s.phase, g.s.over!.winner, g.s.duo!.turns], ['over', 'b', TURNS - 2], 'хід, що закінчив партію, теж витрачено: дві підказки, два ходи');
});

test('таємниця: знімок гравця й глядача не залежить від ключа партнера', () => {
  const g = start(3);
  g.members.push('w');
  join(g.s, 'w', ctxOf(g));
  const all = ['p', 'q', 'w', 'stranger', null];
  hidden(g.s, all);
  clue(g, [judged(g, 'b', 'n'), judged(g, 'b', 'b')]);
  hidden(g.s, all);
  reveal(g, judged(g, 'b', 'b'));
  reveal(g, judged(g, 'b', 'x'));
  hidden(g.s, all);
  reveal(g, judged(g, 'n', 'x'));
  hidden(g.s, all);
  // нейтральна не каже, чому хід скінчився для кожного: лише плитка й хто відкривав
  assert.deepEqual(Object.keys(codenames.view(g.s, null).log.findLast((e) => e.kind === 'reveal')!).sort(), ['by', 'card', 'kind', 'n']);
  const v = codenames.view(g.s, 'w');
  assert.equal(v.me, null);
  assert.ok(v.board.every((t) => t.key === null || t.by !== null));
});

test('хто прийшов посеред партії, дивиться; хто пішов, закінчує її без переможця; відсутність чекає', () => {
  const g = start();
  g.members.push('w');
  join(g.s, 'w', ctxOf(g));
  assert.ok(!g.s.seats.w);
  no(g, 'p', { type: 'setRole', player: 'w', team: 'a', role: 'captain' }, 'PHASE');
  no(g, 'w', { type: 'seat', team: 'a', role: 'guesser' }, 'PHASE');
  leave(g.s, 'w', ctxOf(g));
  assert.equal(g.s.phase, 'clue');
  join(g.s, 'q', ctxOf(g));            // повернувся після обриву: те саме місце
  assert.ok(g.s.seats.q);
  leave(g.s, 'q', ctxOf(g));
  assert.deepEqual([g.s.phase, g.s.over!.reason, result(g.s)], ['over', 'ended', { players: ['p', 'q'], winners: [], reason: 'ended' }]);
  assert.equal(g.s.seats.q, undefined);
  g.members = ['p', 'w'];
  join(g.s, 'w', ctxOf(g));            // на підсумки теж лише дивитись
  assert.ok(!g.s.seats.w);
  ok(g, 'p', { type: 'rematch' });     // сам за столом: лобі, і новий сідає
  assert.deepEqual([g.s.phase, g.s.duo], ['setup', null]);
  assert.ok(g.s.seats.w);
  ok(g, 'p', { type: 'start' });
  assert.equal(g.s.duo!.turns, TURNS);
});

test('«До кімнати»: хто зайшов посеред партії двох, сідає за стіл; хто сам обрав дивитися, лишається глядачем', () => {
  const g = lobby(['p', 'q', 'z']);
  ok(g, 'z', { type: 'seat', team: null });
  ok(g, 'p', { type: 'start' });
  for (const id of ['w', 'v', 'off']) { g.members.push(id); join(g.s, id, ctxOf(g)); }
  join(g.s, 'w', ctxOf(g));            // перепідключення
  g.offline.add('off');
  ok(g, 'p', { type: 'endGame' });
  ok(g, 'p', { type: 'rematch' });     // двоє грають далі, решта дивиться
  assert.ok(g.s.duo && !g.s.seats.w);
  ok(g, 'p', { type: 'endGame' });
  ok(g, 'p', { type: 'toSetup' });
  assert.deepEqual([g.s.seats.z, g.s.seats.off], [null, undefined]);
  assert.deepEqual(blockers(g.s.seats), [], 'четверо за столом: звичайна партія');
  ok(g, 'p', { type: 'start' });
  assert.equal(g.s.duo, null);
  assert.equal(new Set(g.s.order).size, g.s.order.length);
  g.offline.clear();
  join(g.s, 'off', ctxOf(g));
  assert.equal(g.s.seats.off?.role, 'guesser');
});

test('без права на помилку відкриває один: пігулка й «Зараз» називають його, підказка до цих спроб не стосується', () => {
  const g = spent(), a = at(g, 'a'), b = at(g, 'b'), name = (id: string) => id;
  for (const [i, k] of g.s.duo!.keys.b.entries()) if (k === 'b' && g.s.board[i].by === null) reveal(g, i, a);
  const text = (p: string | null) => guide.now!(codenames.view(g.s, p), p ?? 'w')!.text;
  assert.deepEqual(status(codenames.view(g.s, null), name), { text: `Відгадує ${b}`, tone: 'b' });
  assert.equal(new Set([text(a), text(b), text(null)]).size, 3);
  assert.ok(g.s.board.every((t) => t.clue === null));
});

test('«Ще раз»: нові слова й ключі, першим підказує інший; від великого столу двоє повертаються в лобі', () => {
  const g = start(), first = giver(g), words = g.s.board.map((t) => t.word), n = g.s.turn;
  ok(g, 'p', { type: 'endGame' });
  assert.deepEqual([g.s.over!.winner, g.s.over!.reason], [null, 'ended']);
  ok(g, 'p', { type: 'rematch' });
  assert.deepEqual([g.s.phase, g.s.duo!.turns, g.s.duo!.tried], ['clue', TURNS, { a: [], b: [] }]);
  assert.notEqual(giver(g), first);
  assert.ok(g.s.turn > n && g.s.board.every((t) => !words.includes(t.word)));
  assert.deepEqual(g.memory.captained ?? [], [], 'підказують обоє: коло вечора не рухається');
  ok(g, 'p', { type: 'endGame' });
  ok(g, 'p', { type: 'toSetup' });
  assert.deepEqual([g.s.phase, g.s.duo], ['setup', null]);
  const four = lobby(['p', 'q', 'r', 't']);
  ok(four, 'p', { type: 'start' });
  for (const p of ['r', 't']) { leave(four.s, p, ctxOf(four)); four.members = four.members.filter((x) => x !== p); }
  ok(four, 'p', { type: 'endGame' });
  ok(four, 'p', { type: 'rematch' });
  assert.equal(four.s.phase, 'setup');
  ok(four, 'p', { type: 'start' });
  assert.ok(four.s.duo);
});

test('стара сесія без поля duo піднімається як звичайна партія', () => {
  const g = lobby(['p', 'q', 'r', 't']);
  ok(g, 'p', { type: 'start' });
  delete g.s.duo;
  assert.equal(codenames.view(g.s, null).duo, null);
  restore(g.s, g.memory);
  assert.equal(g.s.duo, null);
  ok(g, 'p', { type: 'endGame' });
  ok(g, 'p', { type: 'rematch' });
  assert.equal(g.s.phase, 'clue');
});

test('пігулка, «твій хід» і «Зараз» у правилах знають гру вдвох', () => {
  const g = start(), name = (id: string) => ({ p: 'Іван', q: 'Оля' })[id];
  const by = giver(g), me = guesser(g), mine = (p: string) => turn(codenames.view(g.s, p)).mine;
  const now = (p: string) => guide.now!(codenames.view(g.s, p), p)!;
  assert.deepEqual(status(codenames.view(g.s, null), name), { text: `Підказує ${name(by)}`, tone: 'b' });
  assert.deepEqual([mine(by), mine(me)], [true, false]);
  const heads = [now(by).head, now(me).head, now('w').head];
  clue(g);
  assert.deepEqual(status(codenames.view(g.s, null), name), { text: `Відгадує ${name(me)}`, tone: 'b' });
  assert.deepEqual([mine(by), mine(me)], [false, true]);
  assert.ok(new Set([...heads, now(by).head, now(me).head]).size >= 4);
  const s = spent();
  assert.deepEqual(status(codenames.view(s.s, null), name), { text: 'Без помилок', tone: 'b' });
  for (const p of ['p', 'q', 'w']) for (const id of now(p).faq) assert.ok(guide.faq.some((f) => f.id === id));
  assert.ok(guide.now!(codenames.view(s.s, 'p'), 'p')!.head);
});

test('300 випадкових партій удвох: таємниця на кожному кроці, кожна доходить до кінця', () => {
  const ends: Record<string, number> = {};
  let sudden = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const g = start(seed), rng = seeded(seed * 31), pick = <T>(xs: readonly T[]) => xs[Math.floor(rng() * xs.length)];
    const skill = rng();   // як часто відгадують правильно
    let steps = 0;
    while (g.s.phase !== 'over') {
      assert.ok(++steps < 200, `seed ${seed}: партія не закінчується`);
      if (steps % 4 === 1) hidden(g.s, ['p', 'q', null]);
      const d = g.s.duo!, n = d.turns;
      if (g.s.phase === 'clue') {
        assert.ok(d.keys[g.s.team].some((k, i) => k === 'b' && g.s.board[i].by === null), 'підказує той, кому є що');
        clue(g);
        continue;
      }
      const side = d.sudden ? pick(codenames.view(g.s, null).duo!.guess) : other(g.s.team), key = d.keys[other(side)];
      if (!d.sudden && g.s.guessesMade > 0 && rng() < 0.4) {
        ok(g, at(g, side), { type: 'endTurn', turn: g.s.turn });
        assert.equal(g.s.duo!.turns, n - 1);
        continue;
      }
      const free = g.s.board.flatMap((t, i) => (t.by === null && !d.tried[side].includes(i) ? [i] : []));
      const good = free.filter((i) => key[i] === 'b'), card = good.length && rng() < skill ? pick(good) : pick(free);
      reveal(g, card, at(g, side));
      if (!g.s.over) assert.equal(g.s.duo!.turns, n - Number(key[card] === 'n'));
    }
    const o = g.s.over!, r = result(g.s)!, found = g.s.board.filter((t) => t.by !== null && t.key === 'b').length;
    ends[o.reason] = (ends[o.reason] ?? 0) + 1;
    sudden += Number(g.s.duo!.sudden);
    assert.deepEqual(r.winners, o.reason === 'all' ? ['p', 'q'] : []);
    assert.equal(o.reason === 'all', found === AGENTS);
    assert.ok(g.s.duo!.turns >= 0 && (o.reason !== 'miss' || g.s.duo!.sudden));
  }
  assert.deepEqual(Object.keys(ends).sort(), ['all', 'black', 'miss']);
  assert.ok(sudden > 10 && ends.all > 10, JSON.stringify({ ends, sudden }));
});
