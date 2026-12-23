import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameError, type Ctx, type Memory } from '../types.ts';
import { wordEm } from '../../shared/fit.ts';
import { blockers, codenames, OWN_SHARE, pickWords, twins, WORDS } from './rules.ts';
import { ALPHABET, MAX_EM, OWN_MAX, TWINS, ownWord } from './words.ts';
import { ownCheck } from './own.ts';
import { clueError, similarOnBoard } from './clue.ts';
import { guesses as duoGuesses } from './duo.ts';
import type { Key, State, Team, View } from './types.ts';

const { join, leave, result } = codenames as Required<typeof codenames>;

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// offline: учасники кімнати без сокета й поза grace (ctx.members[].online = false)
type G = { s: State; memory: Memory; members: string[]; host: string; rng: () => number; wins?: Record<string, number>; offline?: Set<string>; now?: number };

const ctxOf = (g: G): Ctx => ({
  now: g.now ?? 0, rng: g.rng, hostId: g.host, memory: g.memory,
  members: g.members.map((id) => ({ id, name: id, online: !g.offline?.has(id), wins: g.wins?.[id] ?? 0 })),
});

function launch(members: string[], seed = 1, memory: Memory = { usedWords: [], seenCards: [] }, wins?: Record<string, number>): G {
  const g = { members: [...members], host: members[0], rng: mulberry32(seed), memory, wins } as unknown as G;
  g.s = codenames.init(members, ctxOf(g));
  return g;
}

/** Як рушій (spec 3.3): zod, act на клоні стану й пам’яті, commit лише без відмови. Не GameError = баг. */
function run(g: G, by: string, raw: unknown): string | null {
  const parsed = codenames.action.safeParse(raw);
  if (!parsed.success) return 'BAD_ACTION';
  const draft = structuredClone({ s: g.s, memory: g.memory });
  try {
    codenames.act(draft.s, by, parsed.data, { ...ctxOf(g), memory: draft.memory });
  } catch (e) {
    if (e instanceof GameError) return e.message;
    throw e;
  }
  g.s = draft.s;
  g.memory = draft.memory;
  return null;
}
const ok = (g: G, by: string, a: unknown) => assert.equal(run(g, by, a), null);
function no(g: G, by: string, a: unknown, code: string) {
  const before = structuredClone(g.s);
  assert.equal(run(g, by, a), code);
  assert.deepEqual(g.s, before);
}

// p0 капітан помаранчевих, p1 відгадує; p2 капітан синіх, p3 відгадує.
const CAP: Record<Team, string> = { a: 'p0', b: 'p2' };
const GUESS: Record<Team, string> = { a: 'p1', b: 'p3' };
function started(seed = 1, extra: string[] = []): G {
  const g = launch(['p0', 'p1', 'p2', 'p3', ...extra], seed);
  for (const t of ['a', 'b'] as Team[]) {
    ok(g, 'p0', { type: 'setRole', player: CAP[t], team: t, role: 'captain' });
    ok(g, 'p0', { type: 'setRole', player: GUESS[t], team: t, role: 'guesser' });
  }
  for (const p of extra) ok(g, 'p0', { type: 'setRole', player: p, team: null });
  ok(g, 'p0', { type: 'start' });
  return g;
}
const other = (t: Team): Team => (t === 'a' ? 'b' : 'a');
const TEAMS4: Record<string, Team> = { p0: 'a', p1: 'a', p2: 'b', p3: 'b' };
const idx = (g: G, key: Key) => g.s.board.findIndex((t) => t.by === null && t.key === key);
function clue(g: G, number: number | 'inf' = 1) {
  ok(g, CAP[g.s.team], { type: 'clue', word: 'абв', number, targets: [] });
}
const hex = (w: string) => [...w].map((c) => c.codePointAt(0)!.toString(16)).join(' ');
const reveal = (g: G, key: Key, by = GUESS[g.s.team]) => run(g, by, { type: 'reveal', card: idx(g, key), turn: g.s.turn });

test('init: перші 12 порівну, по капітану в команді, решта дивляться', () => {
  const ids = Array.from({ length: 13 }, (_, i) => `p${i}`);
  const g = launch(ids);
  const seats = ids.map((p) => g.s.seats[p]);
  assert.equal(g.s.phase, 'setup');
  assert.equal(seats[12], null);
  for (const t of ['a', 'b'] as Team[]) {
    assert.equal(seats.filter((x) => x?.team === t).length, 6);
    assert.equal(seats.filter((x) => x?.team === t && x.role === 'captain').length, 1);
  }
  assert.deepEqual(codenames.view(g.s, 'p0').startBlockers, []);
  const three = launch(['p0', 'p1', 'p2']);
  no(three, 'p0', { type: 'start' }, 'NEED_PLAYERS');
});

const six = ['p0', 'p1', 'p2', 'p3', 'p4', 'p5'];
const capsOf = (s: State) => (['a', 'b'] as Team[]).map((t) => Object.keys(s.seats).find((p) => s.seats[p]?.team === t && s.seats[p]?.role === 'captain')!);
const winsOf = (s: State, w: Record<string, number>, t: Team) => Object.keys(s.seats).filter((p) => s.seats[p]?.team === t).reduce((n, p) => n + (w[p] ?? 0), 0);

test('перемішування: капітани спершу з тих, хто ще не підказував за вечір', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const g = launch(six, seed, { usedWords: [], seenCards: [], captained: ['p0', 'p1', 'p2', 'p3'] });
    assert.deepEqual(capsOf(g.s).sort(), ['p4', 'p5'], `seed ${seed}`);
    ok(g, 'p0', { type: 'shuffle' });
    assert.deepEqual(capsOf(g.s).sort(), ['p4', 'p5'], `seed ${seed}`);
  }
  // свіжий один: він і хтось із решти, коло ще не скидається
  const one = launch(six, 3, { usedWords: [], seenCards: [], captained: ['p0', 'p1', 'p2', 'p3', 'p4'] });
  assert.ok(capsOf(one.s).includes('p5'));
  assert.deepEqual(one.memory.captained, ['p0', 'p1', 'p2', 'p3', 'p4']);
  // усі вже підказували: коло починається спочатку; пам’ять вечора скидає старт партії, а не розсадка (розсадка буває й для одного)
  const all = launch(six, 3, { usedWords: [], seenCards: [], captained: [...six] });
  assert.deepEqual(all.memory.captained, [...six]);
  assert.equal(capsOf(all.s).length, 2);
  ok(all, 'p0', { type: 'start' });
  assert.deepEqual([...all.memory.captained!].sort(), capsOf(all.s).sort());
});

test('пам’ять вечора: капітан записується на старті, при заміні в грі й після реванша; старий запис без поля працює', () => {
  const g = launch(six, 5, { usedWords: [], seenCards: [] });
  ok(g, 'p0', { type: 'shuffle' });
  assert.deepEqual(g.memory.captained ?? [], []);   // перемішування саме по собі ще не робить капітаном
  ok(g, 'p0', { type: 'start' });
  const first = capsOf(g.s);
  assert.deepEqual([...g.memory.captained!].sort(), [...first].sort());
  const t = g.s.seats[first[0]]!.team;
  const sub = Object.keys(g.s.seats).find((p) => g.s.seats[p]?.team === t && g.s.seats[p]?.role === 'guesser')!;
  ok(g, 'p0', { type: 'setRole', player: sub, team: t, role: 'captain' });
  assert.ok(g.memory.captained!.includes(sub));
  ok(g, 'p0', { type: 'endGame' });
  ok(g, 'p0', { type: 'rematch' });
  for (const p of capsOf(g.s)) assert.ok(g.memory.captained!.includes(p));
  assert.equal(new Set(g.memory.captained).size, g.memory.captained!.length);
  // наступне перемішування бере капітанів з тих, кого ще не було
  ok(g, 'p0', { type: 'endGame' });
  ok(g, 'p0', { type: 'toSetup' });
  const was = new Set(g.memory.captained);
  if (six.filter((p) => !was.has(p)).length >= 2) {
    ok(g, 'p0', { type: 'shuffle' });
    for (const p of capsOf(g.s)) assert.ok(!was.has(p), p);
  }
});

test('перемішування: суми перемог команд якомога ближчі, капітанська умова важливіша', () => {
  const wins = { p0: 30, p1: 20, p2: 10, p3: 6, p4: 2, p5: 0 };
  let gap = 0;   // одна випадкова розсадка дає в середньому близько 27
  for (let seed = 1; seed <= 40; seed++) {
    const g = launch(six, seed, { usedWords: [], seenCards: [] }, wins);
    gap += Math.abs(winsOf(g.s, wins, 'a') - winsOf(g.s, wins, 'b'));
  }
  assert.ok(gap / 40 <= 8, `середня різниця ${gap / 40}`);
  // дві зірки вже підказували: капітани з решти, а зірки в різних командах
  const stars = { p0: 50, p1: 50, p2: 0, p3: 0, p4: 0, p5: 0 };
  for (let seed = 1; seed <= 20; seed++) {
    const g = launch(six, seed, { usedWords: [], seenCards: [], captained: ['p0', 'p1'] }, stars);
    assert.ok(capsOf(g.s).every((p) => p !== 'p0' && p !== 'p1'), `seed ${seed}`);
    assert.notEqual(g.s.seats.p0?.team, g.s.seats.p1?.team, `seed ${seed}`);
  }
});

test('перемішування: єдиний свіжий капітан може сісти й у меншу команду, якщо так рівніше', () => {
  // свіжий лише p0 зі 100 перемогами; найрівніше: p0 з p4 (100) проти трьох по 30 (90)
  const wins = { p0: 100, p1: 30, p2: 30, p3: 30, p4: 0 };
  const five = ['p0', 'p1', 'p2', 'p3', 'p4'];
  let even = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const g = launch(five, seed, { usedWords: [], seenCards: [], captained: ['p1', 'p2', 'p3', 'p4'] }, wins);
    assert.ok(capsOf(g.s).includes('p0'), `seed ${seed}`);
    if (Math.abs(winsOf(g.s, wins, 'a') - winsOf(g.s, wins, 'b')) === 10) even++;
  }
  assert.ok(even >= 80, `рівно лише в ${even} зі 100`);
});

test('перемішування: при рівних сумах єдиний свіжий капітан сідає в будь-яку команду', () => {
  const five = ['p0', 'p1', 'p2', 'p3', 'p4'];
  let small = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const g = launch(five, seed, { usedWords: [], seenCards: [], captained: ['p1', 'p2', 'p3', 'p4'] }, { p0: 5, p1: 5, p2: 5, p3: 5, p4: 5 });
    const t = g.s.seats.p0!.team;
    assert.equal(g.s.seats.p0!.role, 'captain');
    if (Object.values(g.s.seats).filter((x) => x?.team === t).length === 2) small++;
  }
  assert.ok(small >= 25 && small <= 75, `у меншій команді ${small} зі 100`);
});

test('перемішування, коли за столом один: жодних місць-привидів, троє нових без капітанів не починають', () => {
  const g = launch(['p0']);
  assert.deepEqual(Object.keys(g.s.seats), ['p0']);
  assert.equal(g.s.seats.p0?.role, 'captain');
  g.members.push('p1', 'p2', 'p3');
  ok(g, 'p0', { type: 'setRole', player: 'p0', team: null });
  for (const p of ['p1', 'p2', 'p3']) join(g.s, p, ctxOf(g));
  ok(g, 'p1', { type: 'seat', team: 'a', role: 'guesser' });
  ok(g, 'p2', { type: 'seat', team: 'b', role: 'guesser' });
  ok(g, 'p3', { type: 'seat', team: 'a', role: 'captain' });
  ok(g, 'p0', { type: 'seat', team: 'b', role: 'guesser' });
  assert.deepEqual(codenames.view(g.s, null).startBlockers, ['NEED_CAPTAIN_B']);
  no(g, 'p0', { type: 'start' }, 'NEED_CAPTAIN_B');
});

test('відновлена сесія без captained: ті, хто вже бачив ключ, після toSetup не «свіжі»', () => {
  const g = started(7, ['p4', 'p5']);
  const was = capsOf(g.s);
  delete g.memory.captained;                         // так виглядає сесія, збережена до появи поля
  codenames.restore!(g.s, g.memory);                 // рушій кличе це, коли піднімає кімнату з БД
  ok(g, 'p0', { type: 'endGame' });
  ok(g, 'p0', { type: 'toSetup' });
  assert.deepEqual([...g.memory.captained!].sort(), [...was].sort());
  for (let i = 0; i < 10; i++) {
    ok(g, 'p0', { type: 'shuffle' });
    for (const p of capsOf(g.s)) assert.ok(!was.includes(p), p);
  }
});

test('старт: причини в порядку лотка, сервер повторно валідує', () => {
  const g = launch(['p0', 'p1', 'p2', 'p3']);
  for (const p of g.members) ok(g, 'p0', { type: 'setRole', player: p, team: 'a', role: 'guesser' });
  ok(g, 'p0', { type: 'setRole', player: 'p0', team: 'a', role: 'captain' });
  assert.deepEqual(blockers(g.s.seats), ['NEED_CAPTAIN_B', 'NEED_GUESSER_B']);
  no(g, 'p0', { type: 'start' }, 'NEED_CAPTAIN_B');
  ok(g, 'p0', { type: 'setRole', player: 'p1', team: 'b', role: 'captain' });
  assert.deepEqual(codenames.view(g.s, null).startBlockers, ['NEED_GUESSER_B']);
  no(g, 'p0', { type: 'start' }, 'NEED_GUESSER_B');
  no(g, 'p3', { type: 'start' }, 'NOT_HOST');
  ok(g, 'p0', { type: 'setRole', player: 'p2', team: 'b', role: 'guesser' });
  no(g, 'p3', { type: 'seat', team: 'b', role: 'captain' }, 'SEAT_TAKEN');
  ok(g, 'p3', { type: 'seat', team: null });
  assert.deepEqual(blockers(g.s.seats), ['NEED_PLAYERS', 'NEED_GUESSER_A']);
  ok(g, 'p3', { type: 'seat', team: 'a', role: 'guesser' });
  ok(g, 'p0', { type: 'start' });
  assert.equal(g.s.phase, 'clue');
});

test('старт і реванш: за столом рахуються лише ті, хто на зв’язку; хто повернувся, грає далі', () => {
  const g = launch(['p0', 'p1', 'p2', 'p3', 'p4', 'p5']);
  const seat = (p: string, team: Team | null, role: 'captain' | 'guesser' = 'guesser') =>
    ok(g, 'p0', team === null ? { type: 'setRole', player: p, team: null } : { type: 'setRole', player: p, team, role });
  seat('p1', 'a', 'captain'); seat('p0', 'a'); seat('p4', 'a');
  seat('p2', 'b', 'captain'); seat('p3', 'b'); seat('p5', null);
  const on = (p: string) => !g.offline?.has(p);
  // місце того, хто відійшов, лишається за ним (no звіряє стан), але почати без нього не можна
  g.offline = new Set(['p1']);
  assert.deepEqual(blockers(g.s.seats, on), ['NEED_CAPTAIN_A']);
  no(g, 'p0', { type: 'start' }, 'NEED_CAPTAIN_A');
  g.offline = new Set(['p3']);
  assert.deepEqual(blockers(g.s.seats, on), ['NEED_GUESSER_B']);
  no(g, 'p0', { type: 'start' }, 'NEED_GUESSER_B');
  g.offline = new Set(['p3', 'p4']);
  assert.deepEqual(blockers(g.s.seats, on), ['NEED_PLAYERS', 'NEED_GUESSER_B']);
  no(g, 'p0', { type: 'start' }, 'NEED_PLAYERS');
  assert.deepEqual(blockers(g.s.seats), [], 'без присутності рахуються всі місця');
  // відгадує ще хтось на зв’язку: той, хто відійшов, сидить і чекає
  g.offline = new Set(['p4']);
  ok(g, 'p0', { type: 'start' });
  assert.equal(g.s.phase, 'clue');
  assert.deepEqual(g.s.seats.p4, { team: 'a', role: 'guesser' });
  // повернувся посеред партії: join нічого не міняє, місце те саме, дії приймаються
  g.offline = undefined;
  const before = structuredClone(g.s);
  join(g.s, 'p4', ctxOf(g));
  assert.deepEqual(g.s, before);
  if (g.s.team === 'b') {
    ok(g, 'p2', { type: 'clue', word: 'абв', number: 1, targets: [] });
    ok(g, 'p3', { type: 'reveal', card: idx(g, 'n'), turn: g.s.turn });
  }
  ok(g, 'p1', { type: 'clue', word: 'абв', number: 1, targets: [] });
  ok(g, 'p4', { type: 'mark', card: idx(g, 'a') });
  assert.equal(g.s.marks.p4, idx(g, 'a'));
  // реванш: капітан помаранчевих по колу p4 (order p0, p1, p4), а він не на зв’язку: лобі з місцями й причиною
  ok(g, 'p0', { type: 'endGame' });
  g.offline = new Set(['p4']);
  ok(g, 'p0', { type: 'rematch' });
  assert.equal(g.s.phase, 'setup');
  assert.deepEqual(g.s.seats.p4, { team: 'a', role: 'captain' });
  assert.deepEqual(blockers(g.s.seats, on), ['NEED_CAPTAIN_A']);
  g.offline = undefined;
  ok(g, 'p0', { type: 'start' });
  assert.equal(g.s.phase, 'clue');
});

test('поле: 25 слів, ключ 9/8/7/1, без спільних перших 4 літер, пам’ять вечора', () => {
  const g = started();
  const count = (k: Key) => g.s.board.filter((t) => t.key === k).length;
  assert.equal(g.s.board.length, 25);
  assert.equal(count(g.s.first), 9);
  assert.equal(count(other(g.s.first)), 8);
  assert.equal(count('n'), 7);
  assert.equal(count('x'), 1);
  assert.equal(g.s.team, g.s.first);
  assert.equal(new Set(g.s.board.map((t) => t.word.slice(0, 4))).size, 25);
  assert.deepEqual(g.memory.usedWords, g.s.board.map((t) => t.word));
  assert.ok(g.s.maxEm >= Math.max(...g.s.board.map((t) => wordEm(t.word))));
  // забракло невикористаних: пам’ять очищується
  const mem = { usedWords: WORDS.slice(0, WORDS.length - 10), seenCards: [] };
  assert.equal(pickWords(WORDS, mem, mulberry32(2)).length, 25);
  assert.equal(mem.usedWords.length, 25);
});

test('поле без двійників: сани й санки, куб і кубик, пари TWINS не лягають разом', () => {
  // 24 слова без спільних перших 3 літер між собою й з парою, плюс пара: 25 виходить лише без одного з двійників
  const pairs: (readonly [string, string])[] = [['сани', 'санки'], ['куб', 'кубик'], ['шах', 'шахи'], ['гума', 'гумка'], ['чай', 'чайник'], ...TWINS];
  for (const [a, b] of pairs) {
    assert.ok(WORDS.includes(a) && WORDS.includes(b), `${a}, ${b}`);
    assert.ok(twins(a, b) && twins(b, a), `${a}, ${b}`);
    const rest: string[] = [];
    for (const w of WORDS) {
      const heads = [...rest, a, b].map((x) => x.slice(0, 3));
      if (rest.length < 24 && !heads.includes(w.slice(0, 3)) && !TWINS.flat().includes(w)) rest.push(w);
    }
    for (let seed = 1; seed <= 10; seed++) {
      const words = pickWords([...rest, a, b], { usedWords: [], seenCards: [] }, mulberry32(seed));
      assert.equal(words.length, 25);
      assert.ok(!(words.includes(a) && words.includes(b)), `${a} і ${b}, seed ${seed}`);
    }
  }
  // довші слова зі спільними лише першими 3 літерами лягають разом
  for (const [a, b] of [['корінь', 'корова'], ['морква', 'мороз'], ['кіт', 'кит']]) assert.equal(twins(a, b), false, `${a}, ${b}`);
  // увесь словник: жодного поля з двійниками
  const mem: Memory = { usedWords: [], seenCards: [] };
  for (let seed = 1; seed <= 200; seed++) {
    const words = pickWords(WORDS, mem, mulberry32(seed));
    for (const [i, a] of words.entries()) for (const b of words.slice(i + 1)) assert.ok(!twins(a, b), `${a} і ${b}, seed ${seed}`);
  }
});

test('хід: своє, нейтральне, чуже, ліміт число + 1, 0 і ∞ без ліміту', () => {
  const g = started();
  const t = g.s.team;
  clue(g, 1);
  assert.equal(g.s.guessesLeft, 2);
  no(g, GUESS[t], { type: 'endTurn', turn: g.s.turn }, 'NEED_FIRST_GUESS');
  no(g, CAP[t], { type: 'reveal', card: 0, turn: g.s.turn }, 'NOT_YOUR_TURN');
  no(g, GUESS[other(t)], { type: 'reveal', card: 0, turn: g.s.turn }, 'NOT_YOUR_TURN');
  assert.equal(reveal(g, t), null);
  assert.equal(g.s.phase, 'guess');
  assert.equal(reveal(g, t), null);                       // бонусна спроба
  assert.equal(g.s.phase, 'clue');                        // спроби вичерпано
  assert.equal(g.s.team, other(t));
  clue(g, 0);
  assert.equal(g.s.guessesLeft, null);
  for (let i = 0; i < 3; i++) assert.equal(reveal(g, other(t)), null);
  assert.equal(g.s.phase, 'guess');
  ok(g, GUESS[other(t)], { type: 'endTurn', turn: g.s.turn });
  assert.equal(g.s.team, t);
  clue(g, 'inf');
  assert.equal(reveal(g, 'n'), null);                     // нейтральне передає хід
  assert.equal(g.s.team, other(t));
  clue(g, 3);
  const before = g.s.board.filter((x) => x.key === t && x.by !== null).length;
  assert.equal(reveal(g, t), null);                       // чуже зараховується суперникові й передає хід
  assert.equal(g.s.board.filter((x) => x.key === t && x.by !== null).length, before + 1);
  assert.equal(g.s.team, t);
  assert.equal(result(g.s), null);
});

test('кінець: чорна, усі свої на бонусній спробі, останнє слово суперника', () => {
  const black = started(3);
  const t = black.s.team;
  clue(black);
  assert.equal(reveal(black, 'x'), null);
  assert.deepEqual(black.s.over, {
    winner: other(t), reason: 'black', players: ['p0', 'p1', 'p2', 'p3'], teams: { p0: 'a', p1: 'a', p2: 'b', p3: 'b' },
  });
  const res = result(black.s);
  assert.deepEqual(res?.players.toSorted(), ['p0', 'p1', 'p2', 'p3']);
  assert.deepEqual(res?.winners.toSorted(), [CAP[other(t)], GUESS[other(t)]].toSorted());
  no(black, 'p0', { type: 'endGame' }, 'PHASE');
  no(black, GUESS[t], { type: 'reveal', card: 0, turn: black.s.turn }, 'PHASE');
  // той, хто прийшов на підсумки, сідає за стіл до «Ще раз», але в партії не грав
  join(black.s, 'late', ctxOf(black));
  assert.ok(black.s.seats.late);
  assert.deepEqual(result(black.s)?.players.toSorted(), ['p0', 'p1', 'p2', 'p3']);
  assert.deepEqual(codenames.view(black.s, 'late').over?.players.toSorted(), ['p0', 'p1', 'p2', 'p3']);
  // переможець вийшов з кімнати після кінця: підсумки ті самі
  leave(black.s, GUESS[other(t)], ctxOf(black));
  assert.deepEqual(result(black.s)?.winners.toSorted(), [CAP[other(t)], GUESS[other(t)]].toSorted());
  assert.equal(codenames.view(black.s, null).over?.teams[GUESS[other(t)]], other(t));

  const all = started(4);
  const a = all.s.team;
  for (const x of all.s.board) if (x.key === a) x.by = 'p9';
  all.s.board.find((x) => x.key === a)!.by = null;       // лишилось одне своє
  clue(all, 0);
  assert.equal(reveal(all, a), null);
  assert.deepEqual(all.s.over, { winner: a, reason: 'all', players: ['p0', 'p1', 'p2', 'p3'], teams: TEAMS4 });

  const bonus = started(5);
  const b = bonus.s.team;
  for (const x of bonus.s.board) if (x.key === b) x.by = 'p9';
  for (const x of bonus.s.board.filter((y) => y.key === b).slice(0, 2)) x.by = null;
  clue(bonus, 1);
  assert.equal(reveal(bonus, b), null);
  assert.equal(reveal(bonus, b), null);                   // друга, бонусна
  assert.deepEqual(bonus.s.over, { winner: b, reason: 'all', players: ['p0', 'p1', 'p2', 'p3'], teams: TEAMS4 });

  const gift = started(6);
  const c = gift.s.team;
  for (const x of gift.s.board) if (x.key === other(c)) x.by = 'p9';
  gift.s.board.find((x) => x.key === other(c))!.by = null;
  clue(gift);
  assert.equal(reveal(gift, other(c)), null);
  assert.deepEqual(gift.s.over, { winner: other(c), reason: 'gift', players: ['p0', 'p1', 'p2', 'p3'], teams: TEAMS4 });

  const ended = started(7);
  no(ended, 'p1', { type: 'endGame' }, 'NOT_HOST');
  ok(ended, 'p0', { type: 'endGame' });
  assert.deepEqual(ended.s.over, { winner: null, reason: 'ended', players: ['p0', 'p1', 'p2', 'p3'], teams: TEAMS4 });
  assert.deepEqual(result(ended.s)?.winners, []);
});

test('підказка: формат, збіг з невідкритим словом, м’яке попередження', () => {
  const board = ['міст', 'дуб'];
  for (const w of ['міст', 'Міст', 'MICT', 'мі\u{301}ст', 'МІСТ ', 'мi\u{301}cт']) assert.equal(clueError(w, board), 'CLUE_ON_BOARD', w);
  for (const w of ['два слова', '', ' ', '-міст', 'міст-', 'а'.repeat(25), 'ліс!']) assert.equal(clueError(w, board), 'CLUE_FORMAT', w);
  // знак, що комбінується, лише після літери чи цифри: сам по собі чи на початку частини це не слово
  for (const w of ['\u{308}', '\u{308}\u{308}', '\u{300}', '\u{308}а', 'а-\u{308}', 'нью-\u{308}йорк']) assert.equal(clueError(w, board), 'CLUE_FORMAT', hex(w));
  for (const w of ['ї', 'і\u{308}жак', 'а\u{308}']) assert.equal(clueError(w, board), null, hex(w));
  for (const w of ['річка', 'Нью-Йорк', 'НЛО', '7', 'сім’я', 'м\x27яч']) assert.equal(clueError(w, board), null, w);
  assert.equal(clueError('міст', ['дуб']), null);         // плитку МІСТ відкрито
  for (const w of ['сім\u{2032}я', 'СІМ\u{FF07}Я', 'сім\x27я']) assert.equal(clueError(w, ['сім’я']), 'CLUE_ON_BOARD', w);
  assert.equal(similarOnBoard('мостовий', board), 'міст');
  assert.equal(similarOnBoard('місто', board), 'міст');
  assert.equal(similarOnBoard('Дубовий', board), 'дуб');
  for (const w of ['річка', 'НЛО', '7', 'Нью-Йорк']) assert.equal(similarOnBoard(w, board), null, w);

  const g = started();
  const t = g.s.team;
  const i = idx(g, 'n');
  g.s.board[i].word = 'міст';
  no(g, CAP[t], { type: 'clue', word: 'MICT', number: 1, targets: [] }, 'CLUE_ON_BOARD');
  no(g, CAP[t], { type: 'clue', word: 'два слова', number: 1, targets: [] }, 'CLUE_FORMAT');
  no(g, CAP[t], { type: 'clue', word: 'абв', number: 1, targets: [1, 1] }, 'BAD_TARGETS');
  no(g, CAP[t], { type: 'clue', word: 'абв', number: 10, targets: [] }, 'BAD_ACTION');
  no(g, GUESS[t], { type: 'clue', word: 'абв', number: 1, targets: [] }, 'NOT_YOUR_TURN');
  g.s.board[i].by = 'p9';
  ok(g, CAP[t], { type: 'clue', word: 'Міст', number: 2, targets: [idx(g, t)] });
  assert.equal(g.s.clues[0].word, 'Міст');
});

test('спірна підказка: сервер пише схоже слово поля в підказку, view показує його всім', () => {
  const g = started();
  const t = g.s.team;
  const i = idx(g, 'n');
  g.s.board[i].word = 'міст';
  ok(g, CAP[t], { type: 'clue', word: 'Мостовий', number: 1, targets: [] });
  assert.equal(g.s.clues[0].similar, 'міст');
  for (const p of ['p0', 'p1', 'p2', 'p3', null]) assert.equal(codenames.view(g.s, p).clues[0].similar, 'міст');
  reveal(g, 'n');                                         // нейтральна: хід переходить
  ok(g, CAP[other(t)], { type: 'clue', word: 'абв', number: 1, targets: [] });
  assert.equal(g.s.clues[1].similar, null);
  // відкрите слово поля спірним не робить
  g.s.phase = 'clue';
  g.s.team = t;
  g.s.board[i].by = 'p1';
  ok(g, CAP[t], { type: 'clue', word: 'мостовий', number: 1, targets: [] });
  assert.equal(g.s.clues[2].similar, null);
  // підказка зі стану до появи поля
  delete (g.s.clues[0] as { similar?: string | null }).similar;
  assert.equal(codenames.view(g.s, 'p1').clues[0].similar, null);
});

test('слова компанії: перевірка як у lint-words, лише той, хто керує, лише в лобі, живуть у пам’яті кімнати', () => {
  assert.deepEqual(ownWord(' Борщик ', []), { word: 'борщик' });
  // будь-який апостроф (ASCII, ′ U+2032, ＇ U+FF07) той самий cleanText зводить до ’
  for (const w of ['сім\x27я', 'сім\u{2032}я', 'сім\u{FF07}я', 'сім’я']) assert.deepEqual(ownWord(w, []), { word: 'сім’я' }, w);
  // апостроф лише одиночний між літерами: інакше «ліс’» обходив би дубль зі словниковим «ліс»
  for (const w of ['два слова', 'нью-йорк', 'borsch', 'борщ1', '', 'мі\u{301}ст', '’', '’’', 'ліс’', '’ліс', 'лі’’с', 'сім’’я'])
    assert.deepEqual(ownWord(w, []), { code: 'WORD_FORMAT' }, w);
  assert.deepEqual(ownWord('вишиванка', []), { code: 'WORD_WIDE' });
  // запас на округлення гліфів (ownEm): 16 «і» і 18 «ї» за wordEm влазили, на плитці 320 px ні; словник міряється без запасу
  for (const w of ['і'.repeat(16), 'ї'.repeat(18), 'і'.repeat(15)]) {
    assert.ok(wordEm(w) <= MAX_EM, w);
    assert.deepEqual(ownWord(w, []), { code: 'WORD_WIDE' }, w);
  }
  assert.deepEqual(ownWord('і'.repeat(14), []), { word: 'і'.repeat(14) });
  assert.ok(WORDS.every((w) => ALPHABET.test(w)));
  // клієнт перевіряє тим самим own.ts, лише без словника: для слів поза словником відповідь та сама, що в сервера
  for (const w of ['ліс’', 'вишиванка', 'Борщик', 'і'.repeat(16), 'сім\u{2032}я', 'два слова'])
    assert.deepEqual(ownCheck(w, ['борщик']), ownWord(w, ['борщик']), w);
  assert.deepEqual(ownCheck('ліс', []), { word: 'ліс' });
  assert.deepEqual(ownWord('Ліс', []), { code: 'WORD_DUP' });           // є в словнику
  assert.deepEqual(ownWord('борщик', ['борщик']), { code: 'WORD_DUP' });
  assert.deepEqual(ownWord('дача', Array.from({ length: OWN_MAX }, (_, i) => `x${i}`)), { code: 'WORDS_FULL' });

  const g = launch(['p0', 'p1', 'p2', 'p3']);
  // пакет однією дією: годяться додаються, решта мовчки ні (клієнт бачить різницю в списку), дубль усередині пакета теж ловиться
  ok(g, 'p0', { type: 'addWords', words: ['Борщик', 'ліс', 'дача', 'вишиванка', 'борщик'] });
  assert.deepEqual(g.memory.words, ['борщик', 'дача']);
  for (const p of ['p0', 'p1', null]) assert.deepEqual(codenames.view(g.s, p).words, ['борщик', 'дача']);
  // відхилений текст того, хто керує, не лишається ні в стані, ні в чиємусь view
  const leak = 'невдалийсекрет ' + 'а'.repeat(30);
  ok(g, 'p0', { type: 'addWords', words: leak.split(' ') });
  assert.ok(!JSON.stringify(g.s).includes('невдалийсекрет'));
  for (const p of ['p0', 'p1', null]) assert.ok(!JSON.stringify(codenames.view(g.s, p)).includes('невдалийсекрет'), String(p));
  // 35 коротких слів однією дією (раніше 35 дій поспіль і FLOOD сокета)
  const many = Array.from({ length: 35 }, (_, i) => `кіт${'абвгдежзиклмнопрстуфхцчшщюяєїґійьо'[i]}`);
  ok(g, 'p0', { type: 'addWords', words: many });
  assert.equal(g.memory.words!.length, 2 + new Set(many.filter((w) => 'word' in ownWord(w, []))).size);
  ok(g, 'p0', { type: 'dropWord', word: 'дача' });
  for (const w of many) ok(g, 'p0', { type: 'dropWord', word: w });
  ok(g, 'p0', { type: 'addWords', words: ['дача'] });
  no(g, 'p1', { type: 'addWords', words: ['гамак'] }, 'NOT_HOST');
  no(g, 'p0', { type: 'addWords', words: [] }, 'BAD_ACTION');
  no(g, 'p0', { type: 'addWords', words: ['а'.repeat(33)] }, 'BAD_ACTION');
  no(g, 'p0', { type: 'addWords', words: Array(201).fill('д') }, 'BAD_ACTION');
  no(g, 'p0', { type: 'addWords', words: Array(13).fill('а'.repeat(32)) }, 'BAD_ACTION');   // разом понад 400 знаків
  // найбільший пакет, який бере zod, менший за 16 KB навіть зі знаками, що JSON пише як \uXXXX
  const worst = Array.from({ length: 200 }, (_, i) => '\u0001'.repeat(i < 200 ? 2 : 0));
  assert.equal(run(g, 'p0', { type: 'addWords', words: worst }), null);
  assert.ok(Buffer.byteLength(JSON.stringify({ t: 'game.action', id: 'x'.repeat(36), a: { type: 'addWords', words: worst } })) < 16_384);
  no(g, 'p1', { type: 'dropWord', word: 'дача' }, 'NOT_HOST');
  ok(g, 'p0', { type: 'dropWord', word: 'дача' });
  assert.deepEqual([g.memory.words, g.s.words], [['борщик'], ['борщик']]);
  // нова сесія бере слова з пам’яті; у грі правити не можна
  const h = launch(['p0', 'p1', 'p2', 'p3'], 2, g.memory);
  assert.deepEqual(h.s.words, ['борщик']);
  for (const t of ['a', 'b'] as Team[]) {
    ok(h, 'p0', { type: 'setRole', player: CAP[t], team: t, role: 'captain' });
    ok(h, 'p0', { type: 'setRole', player: GUESS[t], team: t, role: 'guesser' });
  }
  ok(h, 'p0', { type: 'start' });
  assert.ok(h.s.board.some((t) => t.word === 'борщик'), 'одне своє слово завжди на полі');
  no(h, 'p0', { type: 'addWords', words: ['гамак'] }, 'PHASE');
  // сесія зі SQLite до появи поля
  const old = structuredClone(h.s) as Partial<State>;
  delete old.words;
  codenames.restore!(old as State, { usedWords: [], seenCards: [], words: ['дача'] });
  assert.deepEqual(old.words, ['дача']);
});

test('поле зі словами компанії: до третини своїх, ті самі правила, решта словник', () => {
  const own = ['борщик', 'карпати', 'дача', 'гамак', 'шашлик', 'ліхтарик', 'мангал', 'намет', 'бабуся', 'кузя', 'сім’я', 'кобзар', 'борщиця'];
  for (let seed = 1; seed <= 20; seed++) {
    const mem: Memory = { usedWords: [], seenCards: [] };
    const words = pickWords(WORDS, mem, mulberry32(seed), own);
    const mine = words.filter((w) => own.includes(w));
    assert.equal(words.length, 25);
    assert.equal(mine.length, OWN_SHARE, `seed ${seed}`);
    assert.equal(new Set(words.map((w) => w.slice(0, 4))).size, 25, 'спільні перші 4 літери');
    assert.deepEqual(mem.usedWords.toSorted(), words.toSorted());
  }
  // за вечір без повторів: свої закінчуються, далі лише словник
  const mem: Memory = { usedWords: [], seenCards: [] };
  const seen = new Set<string>();
  for (let n = 0; n < 3; n++) {
    const words = pickWords(WORDS, mem, mulberry32(n + 1), own);
    for (const w of words) assert.ok(!seen.has(w), w);
    for (const w of words) seen.add(w);
  }
  assert.ok(own.every((w) => seen.has(w)), 'за три поля всі свої слова');
  // свої слова на різних місцях поля, не лише першими
  const firsts = new Set(Array.from({ length: 10 }, (_, s) => pickWords(WORDS, { usedWords: [], seenCards: [] }, mulberry32(s), own).findIndex((w) => own.includes(w))));
  assert.ok(firsts.size > 1);
  // без своїх слів поле те саме, що й раніше
  assert.deepEqual(pickWords(WORDS, { usedWords: [], seenCards: [] }, mulberry32(5), []), pickWords(WORDS, { usedWords: [], seenCards: [] }, mulberry32(5)));
});

function assertHidden(v: View, viewer: string | null) {
  for (const t of v.board) if (t.by === null) assert.equal(t.key, null, `${viewer}: ключ невідкритої плитки`);
  for (const c of v.clues) if (c.by !== viewer) assert.equal(c.targets, null, `${viewer}: чужі targets`);
}

test('проєкція: ключ лише капітанам, targets лише автору, після over усім', () => {
  const g = started(1, ['p4']);
  const t = g.s.team;
  ok(g, CAP[t], { type: 'clue', word: 'абв', number: 2, targets: [idx(g, t)] });
  for (const viewer of [GUESS[t], GUESS[other(t)], 'p4', null, 'stranger', '__proto__', 'constructor']) {
    const v = codenames.view(g.s, viewer);
    assertHidden(v, viewer);
    assert.equal(v.board.filter((x) => x.key !== null).length, 0);
  }
  for (const c of ['p0', 'p2']) assert.ok(codenames.view(g.s, c).board.every((x) => x.key !== null));
  assert.deepEqual(codenames.view(g.s, CAP[t]).clues[0].targets, g.s.clues[0].targets);
  assert.equal(codenames.view(g.s, CAP[other(t)]).clues[0].targets, null);
  assert.equal(reveal(g, 'n'), null);
  const v = codenames.view(g.s, null);
  assert.equal(v.board.filter((x) => x.key !== null).length, 1);
  assert.equal(v.found.a + v.found.b, 0);
  ok(g, 'p0', { type: 'endGame' });
  for (const viewer of ['p1', 'p4', null]) {
    const o = codenames.view(g.s, viewer);
    assert.ok(o.board.every((x) => x.key !== null));
    assert.deepEqual(o.clues[0].targets, g.s.clues[0].targets);
  }
});

test('гонка: два reveal в одному тіку, перший нейтральний', () => {
  const g = started();
  clue(g, 3);
  const turn = g.s.turn;
  const t = g.s.team;
  ok(g, GUESS[t], { type: 'reveal', card: idx(g, 'n'), turn });
  const second = g.s.board.findIndex((x) => x.by === null);
  no(g, GUESS[t], { type: 'reveal', card: second, turn }, 'STALE');
  no(g, GUESS[t], { type: 'endTurn', turn }, 'STALE');
  assert.equal(g.s.board.filter((x) => x.by !== null).length, 1);
  // подвійний тап по своєму: друга дія no-op
  const h = started(2);
  clue(h, 3);
  const card = idx(h, h.s.team);
  ok(h, GUESS[h.s.team], { type: 'reveal', card, turn: h.s.turn });
  const before = structuredClone(h.s);
  ok(h, GUESS[h.s.team], { type: 'reveal', card, turn: h.s.turn });
  assert.deepEqual(h.s, before);
});

test('чипи: лише той, хто відгадує в активній команді; знімаються на відкритті й зміні ходу', () => {
  const g = started();
  const t = g.s.team;
  clue(g, 3);
  const own = idx(g, t);
  ok(g, GUESS[t], { type: 'mark', card: own });
  no(g, CAP[t], { type: 'mark', card: own }, 'NOT_YOUR_TURN');
  assert.deepEqual(codenames.view(g.s, null).marks, { [GUESS[t]]: own });
  ok(g, GUESS[t], { type: 'reveal', card: own, turn: g.s.turn });
  assert.deepEqual(g.s.marks, {});
  no(g, GUESS[t], { type: 'mark', card: own }, 'REVEALED');
  ok(g, GUESS[t], { type: 'mark', card: idx(g, 'n') });
  ok(g, GUESS[t], { type: 'mark', card: null });
  ok(g, GUESS[t], { type: 'mark', card: idx(g, 'n') });
  ok(g, GUESS[t], { type: 'endTurn', turn: g.s.turn });
  assert.deepEqual(g.s.marks, {});
});

test('реванш: ті самі команди, капітан по колу, перша команда чергується, слова нові', () => {
  const g = started(1, ['p4', 'p5']);
  ok(g, 'p0', { type: 'setRole', player: 'p4', team: 'a', role: 'guesser' });
  ok(g, 'p0', { type: 'setRole', player: 'p5', team: 'b', role: 'guesser' });
  const words = new Set<string>();
  for (let round = 0; round < 4; round++) {
    for (const w of g.s.board) {
      assert.ok(!words.has(w.word), `повтор ${w.word}`);
      words.add(w.word);
    }
    const first = g.s.first;
    const caps = (['a', 'b'] as Team[]).map((t) => Object.keys(g.s.seats).find((p) => g.s.seats[p]?.team === t && g.s.seats[p]?.role === 'captain'));
    ok(g, 'p0', { type: 'endGame' });
    no(g, 'p1', { type: 'rematch' }, 'NOT_HOST');
    ok(g, 'p0', { type: 'rematch' });
    assert.equal(g.s.phase, 'clue');
    assert.equal(g.s.first, other(first));
    assert.equal(result(g.s), null);
    const next = (['a', 'b'] as Team[]).map((t) => Object.keys(g.s.seats).find((p) => g.s.seats[p]?.team === t && g.s.seats[p]?.role === 'captain'));
    assert.notDeepEqual(next, caps);
    assert.deepEqual(['p0', 'p1', 'p4'].map((p) => g.s.seats[p]?.team), ['a', 'a', 'a']);
  }
  // по колу за order: a = p0, p1, p4; після 3 реваншів знову p0... тут 4, тож p1
  assert.equal(g.s.seats.p1?.role, 'captain');
  // когось бракує: лобі зі збереженими місцями
  leave(g.s, 'p5', ctxOf(g));
  leave(g.s, 'p3', ctxOf(g));
  ok(g, 'p0', { type: 'endGame' });
  ok(g, 'p0', { type: 'rematch' });
  assert.equal(g.s.phase, 'setup');
  assert.deepEqual(codenames.view(g.s, null).startBlockers, ['NEED_GUESSER_B']);
  assert.equal(g.s.seats.p0?.team, 'a');
});

test('join і leave, заміна капітана посеред гри', () => {
  const g = started(1);
  const t = g.s.team;
  join(g.s, 'p4', ctxOf(g));
  assert.deepEqual(g.s.seats.p4, { team: 'b', role: 'guesser' });   // рівність: у сині
  join(g.s, 'p5', ctxOf(g));
  assert.deepEqual(g.s.seats.p5, { team: 'a', role: 'guesser' });
  join(g.s, 'p4', ctxOf(g));                               // повторний join нічого не міняє
  assert.deepEqual(g.s.seats.p4, { team: 'b', role: 'guesser' });
  // капітан пішов: команда чекає, хост призначає
  leave(g.s, CAP[t], ctxOf(g));
  assert.ok(codenames.view(g.s, null).startBlockers.includes(t === 'a' ? 'NEED_CAPTAIN_A' : 'NEED_CAPTAIN_B'));
  g.host = 'p1';
  const sub = t === 'a' ? 'p5' : 'p4';
  ok(g, 'p1', { type: 'setRole', player: sub, team: t, role: 'captain' });
  assert.ok(codenames.view(g.s, sub).board.every((x) => x.key !== null));
  assert.ok(g.s.exCaptains.includes(sub));
  // новий капітан замінює чинного: колишній дивиться, відгадувати йому не можна
  const subOther = CAP[other(t)];
  ok(g, 'p1', { type: 'setRole', player: GUESS[other(t)], team: other(t), role: 'captain' });
  assert.equal(g.s.seats[subOther], null);
  no(g, 'p1', { type: 'setRole', player: subOther, team: other(t), role: 'guesser' }, 'SAW_KEY');
  no(g, 'p1', { type: 'setRole', player: 'nobody', team: 'a', role: 'guesser' }, 'NO_PLAYER');
  no(g, 'p1', { type: 'setRole', player: '__proto__', team: 'a', role: 'guesser' }, 'NO_PLAYER');
  assertHidden(codenames.view(g.s, subOther), subOther);
  // той, хто бачив ключ, повернувся: дивиться
  leave(g.s, subOther, ctxOf(g));
  join(g.s, subOther, ctxOf(g));
  assert.equal(g.s.seats[subOther], null);
  // капітан пішов, у команді один, хто відгадує: підказувати сідає зайвий з тих, хто відгадує в суперників
  const h = started(2, ['p4']);
  const ht = h.s.team;
  ok(h, 'p0', { type: 'setRole', player: 'p4', team: other(ht), role: 'guesser' });
  leave(h.s, CAP[ht], ctxOf(h));
  h.host = GUESS[ht];
  ok(h, GUESS[ht], { type: 'setRole', player: 'p4', team: ht, role: 'captain' });
  assert.deepEqual(h.s.seats.p4, { team: ht, role: 'captain' });
  assert.deepEqual(codenames.view(h.s, null).startBlockers, []);
  ok(h, 'p4', { type: 'clue', word: 'абв', number: 1, targets: [] });
  // у підготовці (вона ж кімната) новенький одразу сідає в меншу команду: відгадує, а без того, хто підказує, підказує сам
  // підготовку ще ніхто не чіпав: кожен, хто заходить, розсаджує стіл наново, як колись запуск (двоє підказують, команди порівну,
  // свіжі за вечір у ролі тих, хто підказує), тож перша партія не залежить від порядку входу
  const solo = launch(['p0'], 3, { usedWords: [], seenCards: [], captained: ['p0', 'p1'] });
  for (const p of ['p1', 'p2', 'p3', 'p4', 'p5']) {
    solo.members.push(p);
    join(solo.s, p, ctxOf(solo));
  }
  const caps = Object.keys(solo.s.seats).filter((p) => solo.s.seats[p]?.role === 'captain');
  assert.equal(caps.length, 2);
  assert.ok(caps.every((p) => !['p0', 'p1'].includes(p)), `підказують свіжі: ${caps}`);
  assert.deepEqual(['a', 'b'].map((t) => Object.values(solo.s.seats).filter((x) => x?.team === t).length), [3, 3]);
  assert.deepEqual(codenames.view(solo.s, null).startBlockers, []);
  // розсадку чіпали руками (сів сам, пересадили, перемішали): новенький лише сідає в меншу команду відгадувати
  const s = launch(['p0', 'p1', 'p2', 'p3']);
  ok(s, 'p0', { type: 'shuffle' });
  const before = structuredClone(s.s.seats);
  s.members.push('p4');
  join(s.s, 'p4', ctxOf(s));
  assert.equal(s.s.seats.p4?.role, 'guesser');
  for (const p of ['p0', 'p1', 'p2', 'p3']) assert.deepEqual(s.s.seats[p], before[p]);
  // рестарт сервера посеред автопідготовки: повернувся лише p0, входить новачок, решта ще не на зв’язку. Їхні місця чекають
  // на них (стіл наново не розсаджується), новачок сідає поруч, і коли всі повернулись, почати можна
  const r = launch(['p0']);
  for (const p of ['p1', 'p2', 'p3']) { r.members.push(p); join(r.s, p, ctxOf(r)); }
  const kept = structuredClone(r.s.seats);
  r.offline = new Set(['p1', 'p2', 'p3']);
  r.members.push('p4');
  join(r.s, 'p4', ctxOf(r));
  for (const p of ['p0', 'p1', 'p2', 'p3']) assert.deepEqual(r.s.seats[p], kept[p], `місце ${p} лишилось за ним`);
  assert.equal(r.s.seats.p4?.role, 'guesser');
  r.offline = new Set();
  for (const p of ['p1', 'p2', 'p3']) join(r.s, p, ctxOf(r));   // повернення: для того, хто вже за столом, join нічого не робить
  ok(r, 'p0', { type: 'start' });
  // хто обрав «Дивитися», лишається глядачем і після чужого входу
  const w = launch(['p0', 'p1', 'p2', 'p3']);
  ok(w, 'p3', { type: 'seat', team: null });
  w.members.push('p4');
  join(w.s, 'p4', ctxOf(w));
  assert.equal(w.s.seats.p3, null);
});

test('замінений капітан дивиться лише до кінця партії: на «Ще раз» і в лобі сідає, без зв’язку сяде, коли повернеться', () => {
  for (const next of ['rematch', 'toSetup'] as const) for (const away of [false, true]) {
    const g = started(1, ['p4', 'p5', 'w']), cap = 'p2';
    for (const p of ['p4', 'p5']) ok(g, 'p0', { type: 'setRole', player: p, team: p === 'p4' ? 'a' : 'b', role: 'guesser' });
    ok(g, 'p0', { type: 'setRole', player: 'p3', team: 'b', role: 'captain' });
    assert.equal(g.s.seats[cap], null);
    if (away) g.offline = new Set([cap]);
    ok(g, 'p0', { type: 'endGame' });
    ok(g, 'p0', { type: next });
    assert.equal(g.s.phase, next === 'rematch' ? 'clue' : 'setup');
    g.offline = new Set();
    if (away) join(g.s, cap, ctxOf(g));
    assert.deepEqual(g.s.seats[cap], { team: 'b', role: 'guesser' }, `${next}, без зв’язку: ${away}`);
    assert.equal(g.s.seats.w, null);   // цей обрав дивитися сам
  }
});

test('таймер ходу: лише той, хто керує, і лише в підготовці; початок кожної фази дає кінець відліку, без таймера його немає', () => {
  const g = launch(['p0', 'p1', 'p2', 'p3']);
  const v = () => codenames.view(g.s, null);
  assert.deepEqual([v().timer, v().deadline], [0, null]);
  no(g, 'p1', { type: 'timer', sec: 90 }, 'NOT_HOST');
  assert.equal(run(g, 'p0', { type: 'timer', sec: 45 }), 'BAD_ACTION');
  ok(g, 'p0', { type: 'timer', sec: 90 });
  assert.deepEqual([v().timer, v().deadline], [90, null]);   // у підготовці відліку немає
  g.now = 1000;
  ok(g, 'p0', { type: 'start' });
  assert.equal(v().deadline, 91_000);
  no(g, 'p0', { type: 'timer', sec: 60 }, 'PHASE');
  const cap = Object.keys(g.s.seats).find((p) => g.s.seats[p]?.team === g.s.team && g.s.seats[p]?.role === 'captain')!;
  const guesser = Object.keys(g.s.seats).find((p) => g.s.seats[p]?.team === g.s.team && g.s.seats[p]?.role === 'guesser')!;
  g.now = 5000;
  ok(g, cap, { type: 'clue', word: 'абв', number: 1, targets: [] });
  assert.equal(v().deadline, 95_000);   // відгадування має свій відлік
  g.now = 6000;
  ok(g, guesser, { type: 'mark', card: 0 });
  assert.equal(v().deadline, 95_000);   // дії всередині фази відлік не зсувають
  g.now = 9000;
  ok(g, guesser, { type: 'reveal', card: g.s.board.findIndex((x) => x.key === 'n'), turn: g.s.turn });
  assert.deepEqual([v().phase, v().deadline], ['clue', 99_000]);   // хід перейшов: новий відлік
  ok(g, 'p0', { type: 'endGame' });
  assert.equal(v().deadline, null);
  // по нулю сервер нічого не робить сам: це пісковий годинник, а не правило
  g.now = 10_000_000;
  assert.equal(codenames.view(g.s, null).phase, 'over');
});

test('стара сесія без таймера й позначки розсадки: restore дає вимкнений таймер і не розсаджує наново', () => {
  const g = launch(['p0', 'p1', 'p2', 'p3']);
  const old = structuredClone(g.s) as Partial<State>;
  delete old.timer; delete old.turnAt; delete old.touched;
  codenames.restore!(old as State, g.memory);
  assert.deepEqual([old.timer, old.turnAt, old.touched], [0, 0, true]);
  assert.deepEqual([codenames.view(old as State, null).timer, codenames.view(old as State, null).deadline], [0, null]);
});

test('fuzz: 5 seeds, випадкові дії, інваріанти, ключ не витікає, партії закінчуються', () => {
  for (let seed = 1; seed <= 5; seed++) {
    const rng = mulberry32(seed * 7919);
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)];
    const ids = Array.from({ length: 4 + Math.floor(rng() * 9) }, (_, i) => `p${i}`);
    const g = launch(ids, seed);
    let nextId = ids.length, matches = 0, lastTurn = 0, matchTurn = -1;
    for (let step = 0; step < 2500; step++) {
      // учасники приходять і йдуть (хост p0 лишається)
      if (rng() < 0.02) {
        const p = `p${nextId++}`;
        g.members.push(p);
        join(g.s, p, ctxOf(g));
      } else if (rng() < 0.02 && g.members.length > 1) {
        const p = pick(g.members.slice(1));
        g.members = g.members.filter((x) => x !== p);
        leave(g.s, p, ctxOf(g));
      }
      const s = g.s;
      const capOf = (t: Team) => Object.keys(s.seats).find((p) => s.seats[p]?.team === t && s.seats[p]?.role === 'captain');
      const guessers = Object.keys(s.seats).filter((p) => s.duo ? duoGuesses(s, s.seats[p]?.team) : s.seats[p]?.team === s.team && s.seats[p]?.role === 'guesser');
      const hidden = s.board.flatMap((t, i) => (t.by === null ? [i] : []));
      const actor = rng() < 0.15 ? pick([...g.members, 'stranger']) : null;
      let by = 'p0';
      let a: unknown;
      if (actor !== null) {
        by = actor;
        a = pick<unknown>([
          { type: 'seat', team: pick(['a', 'b', null]), role: pick(['captain', 'guesser']) },
          { type: 'shuffle' }, { type: 'start' }, { type: 'endGame' }, { type: 'rematch' }, { type: 'toSetup' },
          { type: 'setRole', player: pick([...g.members, 'x']), team: pick(['a', 'b', null]), role: pick(['captain', 'guesser']) },
          { type: 'clue', word: pick(['абв', 'MICT', s.board[0]?.word ?? 'ліс', 'два слова', '']), number: pick([0, 3, 'inf', 12]), targets: [pick([0, 24, 30])] },
          { type: 'mark', card: pick([0, 12, 24, null, -1]) },
          { type: 'reveal', card: pick([0, 12, 24, 25]), turn: s.turn - pick([0, 1]) },
          { type: 'endTurn', turn: s.turn - pick([0, 1]) },
          { type: 'addWords', words: [pick(['борщик', 'ліс', 'два слова']), pick(['дача', 'ліс’'])] }, { type: 'dropWord', word: pick(['борщик', 'x']) },
          { type: 'junk' }, null, 'reveal',
        ]);
      } else if (s.phase === 'setup') {
        a = blockers(s.seats).length ? { type: 'shuffle' } : { type: 'start' };
      } else if (s.phase === 'clue') {
        const cap = capOf(s.team);
        if (cap === undefined) a = { type: 'setRole', player: pick(g.members), team: s.team, role: 'captain' };
        else {
          by = cap;
          a = { type: 'clue', word: pick(['абв', 'річка', 'Нью-Йорк']), number: pick([0, 1, 2, 3, 9, 'inf']), targets: hidden.slice(0, Math.floor(rng() * 4)) };
        }
      } else if (s.phase === 'guess') {
        if (!guessers.length) a = rng() < 0.5 ? { type: 'endGame' } : { type: 'setRole', player: pick(g.members), team: s.team, role: 'guesser' };
        else {
          by = pick(guessers);
          const r = rng();
          a = r < 0.6 ? { type: 'reveal', card: pick(hidden), turn: s.turn }
            : r < 0.8 ? { type: 'mark', card: pick([...hidden, null]) }
            : r < 0.95 ? { type: 'endTurn', turn: s.turn } : { type: 'endGame' };
        }
      } else a = pick([{ type: 'rematch' }, { type: 'rematch' }, { type: 'toSetup' }]);

      const before = g.s;
      const code = run(g, by, a);
      g.s = JSON.parse(JSON.stringify(g.s));   // стан живе в SQLite як JSON
      const t = (a as { type?: string } | null)?.type;
      if (before.phase === 'over' && t !== 'rematch' && t !== 'toSetup') {
        assert.ok(code !== null || JSON.stringify(g.s) === JSON.stringify(before), `після over змінилось: ${t}`);
      }
      if (before.phase !== 'over' && g.s.phase === 'over') {
        matches++;
        assert.ok(result(g.s));
      }
      if (g.s.phase === 'clue' && g.s.clues.length === 0) matchTurn = g.s.turn;   // щойно роздана партія
      invariants(g.s, [...g.members, 'stranger', null], matchTurn);
      assert.ok(g.s.turn >= lastTurn, 'turn монотонний');
      lastTurn = g.s.turn;
    }
    assert.ok(matches >= 20, `seed ${seed}: лише ${matches} партій`);
  }
});

function invariants(s: State, viewers: (string | null)[], matchTurn: number) {
  const seatedN = Object.values(s.seats).filter((x) => x !== null).length;
  assert.ok(seatedN <= 12);
  for (const team of ['a', 'b'] as Team[]) assert.ok(Object.values(s.seats).filter((x) => x?.team === team && x.role === 'captain').length <= 1);
  assert.equal(result(s) !== null, s.phase === 'over');
  // стіл прорідився до двох: партія двох має свої рахунки (duo.test.ts), тут лише те, що ключ партнера не йде нікому
  if (s.duo) {
    for (const p of viewers) {
      const v = codenames.view(s, p), side = p !== null && Object.hasOwn(s.seats, p) ? s.seats[p]?.team : undefined;
      if (s.phase !== 'over') assert.deepEqual([v.duo!.keys, v.board.map((t) => t.key)], [null, s.board.map((t, i) => (t.by !== null ? t.key : side ? s.duo!.keys[side][i] : null))]);
    }
    return;
  }
  if (s.board.length) {
    const count = (k: Key) => s.board.filter((t) => t.key === k).length;
    assert.deepEqual([count(s.first), count(s.first === 'a' ? 'b' : 'a'), count('n'), count('x')], [9, 8, 7, 1]);
    // кожна зміна ходу йде після щонайменше одного відкриття, тож ходів за партію ≤ 25 і партія скінченна
    assert.ok(s.turn - matchTurn <= s.board.filter((t) => t.by !== null).length, 'хід без відкриття');
  } else assert.equal(s.phase, 'setup');
  const last = s.clues.at(-1);
  if (s.phase === 'guess' && last && typeof last.number === 'number' && last.number > 0) {
    assert.ok(s.guessesMade <= last.number + 1);
    assert.equal(s.guessesLeft, last.number + 1 - s.guessesMade);
  }
  for (const [p, card] of Object.entries(s.marks)) {
    assert.equal(s.phase, 'guess');
    assert.deepEqual(s.seats[p], { team: s.team, role: 'guesser' });
    assert.equal(s.board[card].by, null);
  }
  for (const viewer of viewers) {
    const v = codenames.view(s, viewer);
    const seat = viewer === null ? null : Object.hasOwn(s.seats, viewer) ? s.seats[viewer] : null;
    if (s.phase === 'over') assert.ok(v.board.every((t) => t.key !== null));
    else if (seat?.role === 'captain') assert.deepEqual(v.board.map((t) => t.key), s.board.map((t) => t.key));
    else assertHidden(v, viewer);
    for (const team of ['a', 'b'] as Team[]) {
      assert.equal(v.found[team], s.board.filter((t) => t.by !== null && t.key === team).length);
      assert.ok(v.found[team] <= v.total[team]);
    }
  }
}
