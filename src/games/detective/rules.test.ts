import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameError, type Ctx, type Memory } from '../types.ts';
import { blockers, makeDetective, roundsFor, winners } from './rules.ts';
import { cleanWord } from './word.ts';
import { HAND, MIN_DECK, type Action, type CardId, type State, type View } from './types.ts';

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const deckOf = (n: number) => Array.from({ length: n }, (_, i) => `v1/${String(i + 1).padStart(4, '0')}.webp`);
let CARDS = deckOf(MIN_DECK);
const dc = makeDetective(() => CARDS);
const { join, leave, result } = dc as Required<typeof dc>;

type G = { s: State; memory: Memory; members: string[]; host: string; rng: () => number; offline?: Set<string> };
const ctxOf = (g: G): Ctx => ({
  now: 0, rng: g.rng, hostId: g.host, memory: g.memory,
  members: g.members.map((id) => ({ id, name: id, online: !g.offline?.has(id), wins: 0 })),
});
const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);

function launch(members: string[], seed = 1, memory: Memory = { usedWords: [], seenCards: [] }): G {
  const g = { members: [...members], host: members[0], rng: mulberry32(seed), memory } as G;
  g.s = dc.init(members, ctxOf(g));
  return g;
}
function run(g: G, by: string, raw: unknown): string | null {
  const parsed = dc.action.safeParse(raw);
  if (!parsed.success) return 'BAD_ACTION';
  const draft = copy({ s: g.s, memory: g.memory });
  try {
    dc.act(draft.s, by, parsed.data, { ...ctxOf(g), memory: draft.memory });
  } catch (e) {
    if (e instanceof GameError) return e.message;
    throw e;
  }
  g.s = draft.s;
  g.memory = draft.memory;
  return null;
}
const ok = (g: G, by: string, a: Action) => assert.equal(run(g, by, a), null);
function no(g: G, by: string, a: unknown, code: string) {
  const before = copy(g.s);
  assert.equal(run(g, by, a), code);
  assert.deepEqual(g.s, before);
}
function started(n: number, seed = 1, length: 'standard' | 'short' = 'standard'): G {
  const g = launch(ids(n), seed);
  if (length === 'short') ok(g, 'p0', { type: 'length', value: 'short' });
  ok(g, 'p0', { type: 'start' });
  return g;
}
const ap = (g: G) => g.s.r!.ap;
const word = (g: G, w = 'маяк') => ok(g, ap(g), { type: 'chooseWord', card: g.s.hands[ap(g)][0], word: w });
/** Хід за того, на кого чекає play: перша картка з руки. */
const playNext = (g: G) => {
  const p = g.s.r!.queue[g.s.r!.qi];
  ok(g, p, { type: 'playCard', card: g.s.hands[p][0], turn: g.s.turn });
};
function toVote(g: G, w = 'маяк') {
  word(g, w);
  while (g.s.phase === 'play') playNext(g);
  assert.equal(g.s.phase, 'discuss');
  ok(g, ap(g), { type: 'toVote' });
}
/** Голоси: target(voter) або той, хто не він, не ведучий і не змовник. */
function voteAll(g: G, target: (v: string, x: string) => string) {
  const r = g.s.r!, x = r.conspirator!;
  for (const v of [...r.voters]) ok(g, v, { type: 'vote', target: target(v, x), turn: g.s.turn });
}
/** Невинний: не голосує сам, не ведучий, не змовник. */
const innocent = (g: G, v: string) => g.s.seats.find((p) => p !== v && p !== g.s.r!.ap && p !== g.s.r!.conspirator)!;

/** Кожна картка рівно в одному місці: колода, скид, руки, стіл поточного раунду, стіл минулого раунду. */
function cardsOnce(s: State) {
  const all = [...s.deck, ...s.discard, ...Object.values(s.hands).flat(), ...(s.r?.plays.map((p) => p.card) ?? []), ...(s.last?.plays.map((p) => p.card) ?? [])];
  assert.equal(new Set(all).size, all.length, 'картка двічі');
  return all.length;
}

test('init і старт: місця за joinedAt, понад 8 дивляться, причини, рука по 6', () => {
  const g = launch(ids(10));
  assert.deepEqual(g.s.seats, ids(8));
  assert.equal(dc.view(g.s, 'p9').role, 'spectator');
  const three = launch(ids(3));
  no(three, 'p0', { type: 'start' }, 'NEED_PLAYERS');
  no(launch(ids(4)), 'p1', { type: 'start' }, 'NOT_HOST');
  CARDS = deckOf(64);
  const small = launch(ids(4));
  assert.deepEqual(dc.view(small.s, 'p0').startBlockers, ['DECK_SMALL']);
  no(small, 'p0', { type: 'start' }, 'DECK_SMALL');
  CARDS = deckOf(MIN_DECK);
  assert.deepEqual(blockers(ids(9), 120), ['TOO_MANY']);
  const s = started(5);
  assert.equal(s.s.phase, 'word');
  for (const p of s.s.seats) assert.equal(s.s.hands[p].length, HAND);
  assert.equal(cardsOnce(s.s), MIN_DECK);
  assert.equal(s.memory.seenCards.length, 5 * HAND);
});

test('старт: хто не на зв’язку, стіл не наповнює і на старті дивиться', () => {
  const g = launch(ids(5));
  g.offline = new Set(['p3', 'p4']);
  no(g, 'p0', { type: 'start' }, 'NEED_PLAYERS');
  g.offline = new Set(['p4']);
  ok(g, 'p0', { type: 'start' });
  assert.deepEqual(g.s.seats, ids(4));
});

test('лобі: сісти, дивитися, перемішати, тривалість; лише той, хто керує', () => {
  const g = launch(ids(9));
  no(g, 'p8', { type: 'seat', on: true }, 'TABLE_FULL');
  ok(g, 'p2', { type: 'seat', on: false });
  ok(g, 'p8', { type: 'seat', on: true });
  assert.equal(g.s.seats.at(-1), 'p8');
  no(g, 'p1', { type: 'shuffleSeats' }, 'NOT_HOST');
  no(g, 'p1', { type: 'length', value: 'short' }, 'NOT_HOST');
  ok(g, 'p0', { type: 'length', value: 'short' });
  assert.equal(g.s.length, 'short');
  const before = [...g.s.seats];
  ok(g, 'p0', { type: 'shuffleSeats' });
  assert.deepEqual([...g.s.seats].sort(), [...before].sort());
  join(g.s, 'new', ctxOf(g));
  assert.ok(!g.s.seats.includes('new'), 'стіл повний: новенький дивиться');
});

test('кількість раундів: 4 гравці 8, 5 10, 6 6, 7 7, 8 8, «Коротка» на 4 гравцях 4; ведучий по колу', () => {
  for (const [n, want] of [[4, 8], [5, 10], [6, 6], [7, 7], [8, 8]]) {
    assert.equal(roundsFor(n, 'standard'), want);
    const g = started(n, n);
    assert.equal(g.s.schedule.length, want);
    for (let i = 1; i < want; i++) assert.equal(g.s.seats.indexOf(g.s.schedule[i]), (g.s.seats.indexOf(g.s.schedule[i - 1]) + 1) % n);
  }
  assert.equal(started(4, 1, 'short').s.schedule.length, 4);
});

test('порядок: картка слова, p1..pk, ведучий, p1..pk; хід поза чергою і картка не з руки відхиляються; рука завжди 6', () => {
  const g = started(5, 3);
  const a = ap(g), i = g.s.seats.indexOf(a);
  const others = [1, 2, 3, 4].map((k) => g.s.seats[(i + k) % 5]);
  no(g, others[0], { type: 'chooseWord', card: g.s.hands[others[0]][0], word: 'маяк' }, 'NOT_YOUR_TURN');
  no(g, a, { type: 'chooseWord', card: g.s.hands[others[0]][0], word: 'маяк' }, 'NOT_IN_HAND');
  no(g, a, { type: 'chooseWord', card: g.s.hands[a][0], word: 'два\nрядки' }, 'WORD_FORMAT');
  no(g, a, { type: 'chooseWord', card: g.s.hands[a][0], word: '   ' }, 'WORD_FORMAT');
  word(g);
  assert.deepEqual(g.s.r!.queue, [...others, a, ...others]);
  assert.ok(others.includes(g.s.r!.conspirator!));
  no(g, others[1], { type: 'playCard', card: g.s.hands[others[1]][0], turn: g.s.turn }, 'NOT_YOUR_TURN');
  no(g, others[0], { type: 'playCard', card: g.s.hands[others[1]][0], turn: g.s.turn }, 'NOT_IN_HAND');
  no(g, others[0], { type: 'playCard', card: g.s.hands[others[0]][0], turn: g.s.turn - 1 }, 'STALE');
  while (g.s.phase === 'play') {
    playNext(g);
    for (const p of g.s.seats) assert.equal(g.s.hands[p].length, HAND);
  }
  assert.deepEqual(g.s.r!.plays.map((p) => [p.by, p.pass]), [[a, 1], ...others.map((p) => [p, 1]), [a, 2], ...others.map((p) => [p, 2])]);
  assert.equal(g.s.phase, 'discuss');
  cardsOnce(g.s);
});

const MOD = String.fromCodePoint(0x2bc);   // модифікатор-апостроф ʼ
test('слово: краї, пробіли, апостроф, межа 32 графеми', () => {
  assert.equal(cleanWord(`  п${MOD}ять   хвилин `), 'п’ять хвилин');
  assert.equal(cleanWord(`п${MOD}ять`), cleanWord('п’ять'));
  assert.equal(cleanWord('НЕДОВИКОРИСТАНИЙ'), 'НЕДОВИКОРИСТАНИЙ');
  assert.equal(cleanWord('а'.repeat(32)), 'а'.repeat(32));
  assert.equal(cleanWord('а'.repeat(33)), null);
  assert.equal(cleanWord(String.fromCodePoint(0x200b)), null);
});

test('обговорення: мовця ставить ведучий, поточний мовець чи той, хто керує; до голосування ведучий чи той, хто керує', () => {
  const g = started(5, 4);
  word(g);
  while (g.s.phase === 'play') playNext(g);
  const speakers = [ap(g), ...g.s.r!.queue.slice(0, 4)];
  const host = 'p0', outsider = speakers.find((p) => p !== ap(g) && p !== host && p !== speakers[0])!;
  no(g, outsider, { type: 'speak', index: 1 }, 'NOT_YOUR_TURN');
  ok(g, ap(g), { type: 'speak', index: 1 });
  ok(g, speakers[1], { type: 'speak', index: 2 });
  ok(g, speakers[1] === host ? ap(g) : host, { type: 'speak', index: 3 });
  no(g, ap(g), { type: 'speak', index: 5 }, 'BAD_SPEAKER');
  assert.equal(g.s.r!.speaker, 3);
  no(g, speakers[3] === host ? speakers[2] : speakers[3], { type: 'toVote' }, 'NOT_YOUR_TURN');
  ok(g, ap(g), { type: 'toVote' });
  assert.equal(g.s.phase, 'vote');
  assert.deepEqual(g.s.r!.voters, speakers.slice(1));
});

test('голосування: ведучий не голосує, не за себе й не за ведучого, голос можна змінити, вердикт лише після останнього', () => {
  const g = started(5, 6);
  toVote(g);
  const r = g.s.r!, [v0, v1] = r.voters;
  no(g, r.ap, { type: 'vote', target: v0, turn: g.s.turn }, 'NOT_YOUR_TURN');
  no(g, v0, { type: 'vote', target: v0, turn: g.s.turn }, 'BAD_TARGET');
  no(g, v0, { type: 'vote', target: r.ap, turn: g.s.turn }, 'BAD_TARGET');
  no(g, v0, { type: 'vote', target: 'nobody', turn: g.s.turn }, 'BAD_TARGET');
  no(g, v0, { type: 'vote', target: v1, turn: g.s.turn - 1 }, 'STALE');
  const turn = g.s.turn;
  ok(g, v0, { type: 'vote', target: v1, turn });
  ok(g, v0, { type: 'vote', target: r.voters[2], turn });
  assert.equal(g.s.turn, turn, 'голоси одночасні: turn не росте');
  assert.equal(g.s.log.filter((e) => e.kind === 'voted').length, 1, 'зміна голосу не пише лог удруге');
  assert.equal(g.s.phase, 'vote');
});

test('очки: 0, 1, 2 голоси за змовника; 8 гравців усі праві; голос змовника нічого не дає', () => {
  const round = (n: number, seed: number, right: number) => {
    const g = started(n, seed);
    toVote(g);
    const r = g.s.r!, x = r.conspirator!, a = r.ap;
    const detectives = r.voters.filter((v) => v !== x);
    const correct = new Set(detectives.slice(0, right));
    voteAll(g, (v) => (correct.has(v) ? x : innocent(g, v)));
    const d = g.s.last!.deltas;
    return { g, x, a, correct, d, detectives };
  };
  {
    const { x, a, d, detectives } = round(5, 1, 0);
    assert.equal(d[x], 5);
    assert.equal(d[a], 4);
    for (const p of detectives) assert.equal(d[p], 0);
  }
  {
    const { g, x, a, d, correct, detectives } = round(5, 2, 1);
    assert.equal(d[x], 5);
    assert.equal(d[a], 4);
    for (const p of detectives) assert.equal(d[p], correct.has(p) ? 3 : 0);
    assert.equal(g.s.last!.caught, false);
    assert.equal(g.s.scores[x], 5);
    assert.equal(g.s.scoringRounds[x], 1);
  }
  {
    const { g, x, a, d, correct, detectives } = round(5, 3, 2);
    assert.equal(d[x], 0);
    assert.equal(d[a], 0);
    for (const p of detectives) assert.equal(d[p], correct.has(p) ? 3 : 0);
    assert.equal(g.s.last!.caught, true);
  }
  {
    const { x, a, d, detectives } = round(8, 4, 6);
    assert.equal(detectives.length, 6);
    for (const p of detectives) assert.equal(d[p], 3);
    assert.equal(d[x], 0);
    assert.equal(d[a], 0);
  }
});

test('новий раунд: минулий лежить на столі до нової картки слова, потім іде в скид', () => {
  const g = started(4, 8);
  toVote(g);
  voteAll(g, (v) => innocent(g, v));
  assert.equal(g.s.phase, 'word');
  assert.equal(g.s.ri, 1);
  assert.ok(g.s.last);
  const table = g.s.last!.plays.map((p) => p.card);
  word(g);
  assert.equal(g.s.last, null);
  for (const c of table) assert.ok(g.s.discard.includes(c));
  assert.equal(g.s.history.length, 1);
  cardsOnce(g.s);
});

test('skip: ведучий пропускає, випадкова картка, обговорення до голосування, утримання', () => {
  const g = started(5, 9);
  const first = ap(g);
  no(g, 'p1', { type: 'skip' }, 'NOT_HOST');
  ok(g, 'p0', { type: 'skip' });
  assert.notEqual(ap(g), first);
  assert.equal(g.s.ri, 1);
  word(g);
  const p = g.s.r!.queue[0];
  ok(g, 'p0', { type: 'skip' });
  assert.equal(g.s.r!.plays.at(-1)!.by, p);
  assert.equal(g.s.hands[p].length, HAND);
  while (g.s.phase === 'play') ok(g, 'p0', { type: 'skip' });
  ok(g, 'p0', { type: 'skip' });
  assert.equal(g.s.phase, 'vote');
  const r = g.s.r!;
  ok(g, r.voters[0], { type: 'vote', target: r.conspirator === r.voters[0] ? r.voters[1] : r.conspirator!, turn: g.s.turn });
  ok(g, 'p0', { type: 'skip' });
  assert.equal(g.s.phase, 'word');
  assert.equal(g.s.last!.votes[r.voters[1]], null);
  assert.equal(g.s.last!.deltas[r.conspirator!], 5, 'утримання не змінює поріг');
});

test('skip і анулювання з turn: дія гравця, що встигла раніше, робить їх застарілими, а не пропуском наступного', () => {
  const g = started(5, 9);
  word(g);
  const seen = g.s.turn, next = g.s.r!.queue[1];
  playNext(g);   // гравець встиг покласти картку, поки той, хто керує, тиснув «Пропустити»
  no(g, 'p0', { type: 'skip', turn: seen }, 'STALE');
  no(g, 'p0', { type: 'voidRound', turn: seen }, 'STALE');
  assert.equal(g.s.r!.queue[g.s.r!.qi], next);
  ok(g, 'p0', { type: 'skip', turn: g.s.turn });
  assert.equal(g.s.r!.plays.at(-1)!.by, next);
  while (g.s.phase === 'play') ok(g, 'p0', { type: 'skip', turn: g.s.turn });
  ok(g, 'p0', { type: 'skip', turn: g.s.turn });
  // останній голос розв’язує раунд раніше за пропуск: новий ведучий не втрачає свою чергу
  const r = g.s.r!, t = g.s.turn;
  for (const v of r.voters) ok(g, v, { type: 'vote', target: r.voters.find((x) => x !== v)!, turn: g.s.turn });
  assert.equal(g.s.phase, 'word');
  const ri = g.s.ri;
  no(g, 'p0', { type: 'skip', turn: t }, 'STALE');
  assert.equal(g.s.ri, ri);
});

test('голос за того, хто пішов посеред голосування, знімається: той, хто так голосував, голосує знову, вердикт його чекає', () => {
  const g = started(6, 4);
  word(g);
  while (g.s.phase === 'play') playNext(g);
  ok(g, ap(g), { type: 'toVote' });
  const r = g.s.r!, x = r.conspirator!;
  const [a, b, ...rest] = r.voters.filter((v) => v !== x);
  // a голосує за b, решта (і змовник) голосує, b ще ні; b іде
  ok(g, a, { type: 'vote', target: b, turn: g.s.turn });
  for (const v of [...rest, x]) ok(g, v, { type: 'vote', target: v === x ? a : x, turn: g.s.turn });
  leave(g.s, b, ctxOf(g));
  g.members = g.members.filter((m) => m !== b);
  assert.equal(g.s.phase, 'vote', 'вердикт чекає на того, чий голос згорів');
  assert.equal(Object.hasOwn(g.s.r!.votes, a), false);
  ok(g, a, { type: 'vote', target: x, turn: g.s.turn });
  assert.equal(g.s.phase, 'word');
  assert.equal(g.s.last!.votes[a], x);
});

test('анулювати раунд: без очок, картки в скид, той самий ведучий; новий змовник на новому слові', () => {
  const g = started(5, 10);
  word(g);
  playNext(g);
  const a = ap(g), scores = { ...g.s.scores };
  ok(g, 'p0', { type: 'voidRound' });
  assert.equal(g.s.phase, 'word');
  assert.equal(ap(g), a);
  assert.equal(g.s.r!.conspirator, null);
  assert.deepEqual(g.s.scores, scores);
  assert.equal(g.s.last, null, 'анульований раунд не стає минулим: змовник лишається таємним');
  assert.equal(g.s.log.at(-1)!.kind, 'void');
  cardsOnce(g.s);
});

test('вихід: змовник посеред play анулює раунд, ведучий передає чергу, детектив лишає картки, менше 4 дає over', () => {
  {
    const g = started(6, 11);
    word(g);
    playNext(g);
    const x = g.s.r!.conspirator!, a = ap(g);
    leave(g.s, x, ctxOf(g));
    assert.equal(g.s.phase, 'word');
    assert.equal(ap(g), a);
    assert.ok(!g.s.schedule.slice(g.s.ri + 1).includes(x));
    assert.deepEqual(Object.values(g.s.scores), [0, 0, 0, 0, 0, 0]);
    cardsOnce(g.s);
  }
  {
    const g = started(6, 12);
    word(g);
    const a = ap(g), next = g.s.schedule[g.s.ri + 1];
    leave(g.s, a, ctxOf(g));
    assert.equal(ap(g), next);
    assert.equal(g.s.schedule.length, 5);
  }
  {
    const g = started(6, 13);
    word(g);
    playNext(g);
    playNext(g);
    const r = g.s.r!, gone = r.queue.slice(0, 5).find((p) => p !== r.conspirator && g.s.r!.plays.some((x) => x.by === p))!;
    const cur = r.queue[r.qi];
    leave(g.s, gone, ctxOf(g));
    assert.equal(g.s.phase, 'play');
    assert.equal(g.s.r!.queue[g.s.r!.qi], cur);
    assert.ok(g.s.r!.plays.some((p) => p.by === gone), 'картки лишаються доказами');
    assert.ok(!g.s.r!.queue.includes(gone));
    while (g.s.phase === 'play') playNext(g);
    ok(g, ap(g), { type: 'toVote' });
    assert.ok(!g.s.r!.voters.includes(gone));
  }
  {
    const g = started(4, 14);
    toVote(g);
    voteAll(g, (v) => innocent(g, v));
    word(g);
    leave(g.s, g.s.seats.find((p) => p !== ap(g))!, ctxOf(g));
    assert.equal(g.s.phase, 'over');
    assert.equal(g.s.over!.reason, 'few');
    assert.equal(g.s.over!.players.length, 3);
    const top = Math.max(...g.s.over!.players.map((p) => g.s.scores[p]));
    assert.ok(top > 0);
    assert.deepEqual(result(g.s)!.winners.sort(), g.s.over!.players.filter((p) => g.s.scores[p] === top).sort());
  }
});

test('нічия: більше раундів з очками, далі спільна; без очок переможців немає', () => {
  const s = { over: { reason: 'done', players: ['a', 'b', 'c'] }, scores: { a: 9, b: 9, c: 3 }, scoringRounds: { a: 3, b: 2, c: 1 } } as unknown as State;
  assert.deepEqual(winners(s), ['a']);
  s.scoringRounds.b = 3;
  assert.deepEqual(winners(s), ['a', 'b']);
  s.scores = { a: 0, b: 0, c: 0 };
  assert.deepEqual(winners(s), []);
});

test('колода: 120 карток, 8 гравців, повна гра з перетасуванням скиду, жодна картка двічі; реванш бере невидані першими', () => {
  const g = started(8, 15);
  let shuffles = 0;
  while (g.s.phase !== 'over') {
    const before = g.s.discard.length;
    if (g.s.phase === 'word') word(g);
    else if (g.s.phase === 'play') playNext(g);
    else if (g.s.phase === 'discuss') ok(g, ap(g), { type: 'toVote' });
    else voteAll(g, (v, x) => (v === x ? innocent(g, v) : x));
    if (g.s.discard.length < before) shuffles++;
    assert.equal(cardsOnce(g.s), MIN_DECK);
  }
  assert.ok(shuffles > 0, 'скид перемішувався в колоду');
  assert.equal(g.s.over!.reason, 'done');
  assert.equal(g.s.history.length, 8);
  // реванш: свіжа колода, де невидані за вечір зверху
  CARDS = deckOf(200);
  const seen = new Set(g.memory.seenCards);
  ok(g, 'p0', { type: 'rematch' });
  CARDS = deckOf(MIN_DECK);
  assert.equal(g.s.phase, 'word');
  for (const p of g.s.seats) for (const c of g.s.hands[p]) assert.ok(!seen.has(c), `${c} уже бачили`);
});

test('реванш: перший ведучий наступний після першого минулої партії, глядачі сідають до 8, рахунки з нуля', () => {
  const g = started(4, 16, 'short');
  const first = g.s.firstAp!;
  ok(g, 'p0', { type: 'endGame' });
  assert.equal(g.s.over!.reason, 'ended');
  g.members.push('p4');
  ok(g, 'p0', { type: 'rematch' });
  assert.deepEqual(g.s.seats, ['p0', 'p1', 'p2', 'p3', 'p4']);
  assert.equal(g.s.schedule[0], g.s.seats[(g.s.seats.indexOf(first) + 1) % 5]);
  assert.deepEqual(Object.values(g.s.scores), [0, 0, 0, 0, 0]);
  ok(g, 'p0', { type: 'endGame' });
  ok(g, 'p0', { type: 'toSetup' });
  assert.equal(g.s.phase, 'setup');
});

test('реванш: хто не на зв’язку, звільняє місце для глядача (8 місць за столом)', () => {
  const g = started(8, 21, 'short');
  const first = g.s.firstAp!;
  ok(g, 'p0', { type: 'endGame' });
  // п’ятеро з восьми пропали, двоє глядачів на зв’язку: за столом 3 + 2 = 5, без NEED_PLAYERS
  g.offline = new Set(['p3', 'p4', 'p5', 'p6', 'p7'].filter((p) => p !== 'p0'));
  g.members.push('w1', 'w2');
  ok(g, 'p0', { type: 'rematch' });
  assert.equal(g.s.phase, 'word');
  assert.deepEqual(g.s.seats, ['p0', 'p1', 'p2', 'w1', 'w2']);
  // перший ведучий: перше місце на зв’язку після першого ведучого минулої партії
  const old = ids(8), at = old.indexOf(first);
  const next = [...old.slice(at + 1), ...old.slice(0, at + 1)].find((p) => !g.offline!.has(p))!;
  assert.equal(g.s.schedule[0], next);
});

test('хто сам обрав дивитися, дивиться й після обриву, «Ще раз» і лобі; новенькі сідають', () => {
  const g = launch(ids(5));
  ok(g, 'p4', { type: 'seat', on: false });
  join(g.s, 'p4', ctxOf(g));
  assert.deepEqual(g.s.seats, ids(4));
  assert.ok(!('out' in dc.view(g.s, 'p4')));
  ok(g, 'p0', { type: 'start' });
  g.members.push('new');
  ok(g, 'p0', { type: 'endGame' });
  ok(g, 'p0', { type: 'toSetup' });
  assert.deepEqual(g.s.seats, [...ids(4), 'new']);
  ok(g, 'p0', { type: 'start' });
  g.members.push('late');
  ok(g, 'p0', { type: 'endGame' });
  ok(g, 'p0', { type: 'rematch' });
  assert.deepEqual(g.s.seats, [...ids(4), 'new', 'late']);
  ok(g, 'p0', { type: 'endGame' });
  ok(g, 'p0', { type: 'toSetup' });
  ok(g, 'p4', { type: 'seat', on: true });
  assert.ok(g.s.seats.includes('p4'));
  // вийшов з кімнати й повернувся: сідає, як новенький; стан старої збірки поля не має
  ok(g, 'p4', { type: 'seat', on: false });
  leave(g.s, 'p4', ctxOf(g));
  join(g.s, 'p4', ctxOf(g));
  assert.ok(g.s.seats.includes('p4'));
  delete g.s.out;
  join(g.s, 'old', ctxOf(g));
  assert.ok(g.s.seats.includes('old'));
});

/* ---------- приховане: диференційні перевірки ---------- */

/** Змінює одну таємницю в копії стану; view кожного, хто її не знає, має лишитись байт-у-байт тим самим. */
type Secret = { name: string; blind: (v: string | null) => boolean; mutate: (s: State) => boolean };

function secretsOf(s: State): Secret[] {
  const out: Secret[] = [];
  const r = s.r, inRound = r && ['word', 'play', 'discuss', 'vote'].includes(s.phase);
  const open = s.phase === 'discuss' || s.phase === 'vote';
  out.push({ name: 'порядок колоди', blind: () => true, mutate: (x) => (x.deck.reverse(), x.deck.length > 1) });
  out.push({ name: 'скид', blind: () => true, mutate: (x) => (x.discard.length ? (x.discard[0] = 'v1/9999.webp', true) : false) });
  for (const q of s.seats) {
    if (s.hands[q]?.length) out.push({ name: `рука ${q}`, blind: (v) => v !== q, mutate: (x) => (x.hands[q][0] = 'v1/9998.webp', true) });
    if (s.phase !== 'over' && Object.hasOwn(s.scores, q)) out.push({ name: `рахунок ${q}`, blind: (v) => v !== q, mutate: (x) => (x.scores[q] += 7, x.scoringRounds[q] += 1, true) });
  }
  if (inRound && r.conspirator) {
    for (const c of s.seats) {
      if (c === r.ap || c === r.conspirator) continue;
      const old = r.conspirator;
      out.push({ name: `змовник ${old}→${c}`, blind: (v) => v !== old && v !== c, mutate: (x) => (x.r!.conspirator = c, true) });
    }
  }
  if (inRound && r.word && !open) {
    out.push({ name: 'слово', blind: (v) => v === null || v === r.conspirator || !s.seats.includes(v), mutate: (x) => (x.r!.word = 'інше слово', true) });
  }
  if (inRound && !open) {
    r.plays.forEach((p, i) => {
      if (p.by !== r.ap) out.push({ name: `картка ${p.by} ${p.pass}`, blind: (v) => v !== p.by, mutate: (x) => (x.r!.plays[i].card = 'v1/9997.webp', true) });
    });
  }
  if (inRound && s.phase === 'vote') {
    for (const v of Object.keys(r.votes)) {
      const alt = s.seats.find((p) => p !== v && p !== r.ap && p !== r.votes[v]);
      if (alt) out.push({ name: `голос ${v}`, blind: (w) => w !== v, mutate: (x) => (x.r!.votes[v] = alt, true) });
    }
  }
  return out;
}

/** pick: перевірити лише одну випадкову таємницю (дешевий режим fuzz). */
function assertNoLeaks(s: State, viewers: (string | null)[], pick?: () => number) {
  const base = new Map<string | null, string>();
  const seen = (v: string | null) => base.get(v) ?? base.set(v, JSON.stringify(dc.view(s, v))).get(v)!;
  let secrets = secretsOf(s);
  if (pick && secrets.length) secrets = [secrets[Math.floor(pick() * secrets.length)]];
  for (const sec of secrets) {
    const alt = copy(s);
    if (!sec.mutate(alt)) continue;
    for (const v of new Set(viewers)) {
      if (!sec.blind(v)) continue;
      assert.equal(JSON.stringify(dc.view(alt, v)), seen(v), `${sec.name} витікає до ${v} у фазі ${s.phase}`);
    }
  }
}

test('проєкція: ролі, слово змовникові лише з обговорення, рука лише своя, картки сорочкою, голоси до вердикту', () => {
  const g = started(6, 17);
  const v = (p: string | null): View => dc.view(g.s, p);
  word(g, 'маяк');
  const r = g.s.r!, x = r.conspirator!;
  assert.equal(v(r.ap).role, 'ap');
  assert.equal(v(x).role, 'conspirator');
  assert.equal(v(null).role, 'spectator');
  for (const p of g.s.seats) {
    assert.equal(v(p).word, p === x ? null : 'маяк');
    assert.ok(!JSON.stringify(v(p)).includes(x === p ? 'маяк' : '\u0000'));
    assert.deepEqual(v(p).hand, g.s.hands[p]);
  }
  assert.equal(v(null).word, null);
  assert.equal(v(null).hand, null);
  assert.equal(JSON.stringify(v(x)).includes('маяк'), false);
  playNext(g);
  const first = g.s.r!.plays[1];
  for (const p of g.s.seats) {
    const seen = v(p).plays[1].card;
    assert.equal(seen, p === first.by ? first.card : null);
    assert.equal(v(p).plays[0].card, g.s.r!.plays[0].card, 'картка слова горілиць');
  }
  while (g.s.phase === 'play') playNext(g);
  for (const p of [...g.s.seats, null]) {
    assert.equal(v(p).word, 'маяк');
    assert.ok(v(p).plays.every((c) => c.card !== null));
  }
  ok(g, g.s.r!.ap, { type: 'toVote' });
  const [a, b] = g.s.r!.voters;
  ok(g, a, { type: 'vote', target: b === x ? g.s.r!.voters[2] : b, turn: g.s.turn });
  assert.deepEqual(v(b).voted, [a]);
  assert.equal(v(b).myVote, null);
  assert.ok(v(a).myVote);
  assert.ok(!JSON.stringify(v(b)).includes(`"${a}":`), 'чужий голос не видно');
  assert.deepEqual(Object.keys(v(a).scores), [a]);
  assert.deepEqual(v(null).scores, {});
});

// check: 500 партій; DC_GAMES=5000 для довгого прогону
test('fuzz: сотні партій з випадковими діями закінчуються, стан валідний, жодна таємниця не витікає', () => {
  let games = 0, checked = 0;
  for (let seed = 1; games < Number(process.env.DC_GAMES ?? 500); seed++) {
    const rng = mulberry32(seed * 7919);
    const n = 4 + Math.floor(rng() * 5);
    const members = [...ids(n), ...(rng() < 0.3 ? ['w0'] : [])];
    const g = launch(members, seed);
    // успішні дії прямо на стані, без копії для відкату: відмова тут однаково валить тест
    const ok = (gg: G, by: string, a: Action) => dc.act(gg.s, by, dc.action.parse(a), ctxOf(gg));
    if (rng() < 0.5) ok(g, 'p0', { type: 'length', value: 'short' });
    if (g.s.seats.length > 8) ok(g, g.s.seats[8], { type: 'seat', on: false });
    ok(g, 'p0', { type: 'start' });
    const deep = seed % 100 === 0;   // кожна 100-та партія: усі таємниці на кожному кроці; решта: одна випадкова на кожному 16-му
    for (let step = 0; g.s.phase !== 'over'; step++) {
      assert.ok(step < 2000, `seed ${seed}: партія не закінчилась`);
      const s = g.s, r = s.r!;
      const roll = rng();
      if (roll < 0.004 && s.seats.length > 0) leave(s, s.seats[Math.floor(rng() * s.seats.length)], ctxOf(g));
      else if (roll < 0.008) ok(g, 'p0', { type: 'voidRound' });
      else if (roll < 0.02) ok(g, 'p0', { type: 'skip' });
      else if (roll < 0.03) run(g, members[Math.floor(rng() * members.length)], { type: 'playCard', card: 'v1/0001.webp', turn: s.turn });
      else if (s.phase === 'word') ok(g, r.ap, { type: 'chooseWord', card: s.hands[r.ap][Math.floor(rng() * HAND)], word: rng() < 0.5 ? 'маяк' : 'НЕДОВИКОРИСТАНИЙ' });
      else if (s.phase === 'play') {
        const p = r.queue[r.qi];
        ok(g, p, { type: 'playCard', card: s.hands[p][Math.floor(rng() * HAND)], turn: s.turn });
      } else if (s.phase === 'discuss') ok(g, rng() < 0.5 ? r.ap : 'p0', rng() < 0.3 ? { type: 'speak', index: Math.min(r.speaker + 1, r.queue.length / 2 - 0.5) } : { type: 'toVote' });
      else {
        const v = r.voters.find((p) => !Object.hasOwn(r.votes, p)) ?? r.voters[0];
        const targets = s.seats.filter((p) => p !== v && p !== r.ap);
        ok(g, v, { type: 'vote', target: rng() < 0.5 && r.conspirator !== v ? r.conspirator! : targets[Math.floor(rng() * targets.length)], turn: s.turn });
      }
      // інваріанти
      const t = g.s;
      cardsOnce(t);
      if (t.phase !== 'over' && t.phase !== 'setup') {
        for (const p of t.seats) assert.equal(t.hands[p].length, HAND, `seed ${seed}: рука ${p}`);
        assert.ok(t.seats.length >= 4);
        assert.ok(t.seats.includes(t.r!.ap));
        if (t.r!.conspirator) assert.ok(t.seats.includes(t.r!.conspirator) && t.r!.conspirator !== t.r!.ap);
        assert.equal(new Set(t.seats).size, t.seats.length);
      }
      if (deep || step % Number(process.env.DC_EVERY ?? 16) === 0) {
        assertNoLeaks(t, [...t.seats, ...members, null], deep ? undefined : rng);
        checked++;
      }
    }
    assert.ok(result(g.s));
    for (const p of g.s.over!.players) assert.equal(g.s.scores[p], g.s.history.reduce((sum, h) => sum + (h.deltas[p] ?? 0), 0), `seed ${seed}: сума дельт`);
    games++;
  }
  assert.ok(checked > 5 * games);
});
