import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameError, type Ctx, type Memory } from '../types.ts';
import { alibiFor, witness } from './rules.ts';
import { answer } from './count.ts';
import { CARD, CATS, COLORS, DECK, type State, type View } from './types.ts';

const { join, leave, result } = witness as Required<typeof witness>;

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type G = { s: State; memory: Memory; members: string[]; host: string; rng: () => number; offline: Set<string> };
const ctxOf = (g: G): Ctx => ({
  now: 0, rng: g.rng, hostId: g.host, memory: g.memory,
  members: g.members.map((id) => ({ id, name: id, online: !g.offline.has(id), wins: 0 })),
});
const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);
function room(n: number, seed = 1): G {
  const g: G = { members: ids(n), host: 'p0', rng: mulberry32(seed), memory: { usedWords: [], seenCards: [] }, offline: new Set(), s: null as unknown as State };
  g.s = witness.init(g.members, ctxOf(g));
  return g;
}
function run(g: G, by: string, raw: unknown): string | null {
  const parsed = witness.action.safeParse(raw);
  if (!parsed.success) return 'BAD_ACTION';
  const draft = JSON.parse(JSON.stringify(g.s)) as State;
  try {
    witness.act(draft, by, parsed.data, ctxOf(g));
  } catch (e) {
    if (e instanceof GameError) return e.message;
    throw e;
  }
  g.s = draft;
  return null;
}
const ok = (g: G, by: string, a: unknown) => assert.equal(run(g, by, a), null);
const started = (n: number, seed = 1) => {
  const g = room(n, seed);
  ok(g, 'p0', { type: 'start' });
  return g;
};

test('колода: три групи по 8, у кожній по дві картки кожного кольору; підказки порівну', () => {
  assert.equal(DECK.length, 24);
  for (const c of CATS) for (const col of COLORS) assert.equal(DECK.filter((d) => d.cat === c && d.color === col).length, 2);
  assert.deepEqual([3, 4, 5, 6].map(alibiFor), [2, 2, 1, 1]);
});

test('роздача: кожному хто, де, чим; ніяких повторів; своїх карток не видно, чужі видно; підказки лише свої', () => {
  const g = started(4);
  const all = [...Object.values(g.s.racks).flat(), ...Object.values(g.s.alibi).flat()];
  assert.equal(new Set(all).size, all.length);
  for (const p of g.s.seats) assert.deepEqual(g.s.racks[p].map((c) => CARD[c].cat), [...CATS]);
  for (const p of g.s.seats) {
    const v = witness.view(g.s, p);
    assert.equal(v.racks[p], null);
    for (const q of g.s.seats) if (q !== p) assert.deepEqual(v.racks[q], g.s.racks[q]);
    assert.deepEqual(v.alibi, g.s.alibi[p]);
  }
  const spec = witness.view(g.s, null);
  assert.deepEqual(spec.alibi, []);
  for (const p of g.s.seats) assert.ok(spec.racks[p]);
});

test('питання: відповідь рахує все, крім карток того, кого питають; кожному лише його висновок', () => {
  const g = started(4);
  const [a, b] = g.s.seats;
  assert.equal(run(g, b, { type: 'ask', turns: g.s.turns, to: a, color: 'red', cat: null }), 'NOT_YOUR_TURN');
  assert.equal(run(g, a, { type: 'ask', turns: g.s.turns, to: a, color: 'red', cat: null }), 'BAD_TARGET');
  ok(g, a, { type: 'ask', turns: g.s.turns, to: b, color: 'red', cat: null });
  const e = g.s.log.at(-1)!;
  assert.ok(e.kind === 'ask');
  if (e.kind !== 'ask') return;
  assert.equal(e.answer, answer(g.s.racks, b, { color: 'red', cat: null }));
  assert.equal(g.s.turn, g.s.seats[1]);
  for (const p of g.s.seats) {
    const v = witness.view(g.s, p).log.at(-1)!;
    assert.ok(v.kind === 'ask');
    if (v.kind !== 'ask') continue;
    const own = g.s.racks[p].filter((c) => CARD[c].color === 'red').length;
    assert.equal(v.self, p === b ? null : own);
    // той самий висновок, що й з відповіді мінус видиме
    if (p !== b) {
      const seen = g.s.seats.filter((q) => q !== p && q !== b).flatMap((q) => g.s.racks[q]).filter((c) => CARD[c].color === 'red').length;
      assert.equal(v.self, e.answer - seen);
    }
    assert.ok(!JSON.stringify(witness.view(g.s, p)).includes('selfs'));
  }
  assert.equal(witness.view(g.s, null).log.at(-1)!.kind === 'ask' && (witness.view(g.s, null).log.at(-1) as { self: unknown }).self, null);
});

test('режим «лише колір»: питання про групу відкидається', () => {
  const g = room(3);
  ok(g, 'p0', { type: 'mode', mode: 'color' });
  ok(g, 'p0', { type: 'start' });
  const [a, b] = g.s.seats;
  assert.equal(run(g, a, { type: 'ask', turns: g.s.turns, to: b, color: 'blue', cat: 'who' }), 'BAD_ASK');
  ok(g, a, { type: 'ask', turns: g.s.turns, to: b, color: 'blue', cat: null });
});

test('звинувачення: правильне виграє, хибне виводить з гри; усі вибули: без переможця', () => {
  const g = started(3);
  const [a, b, c] = g.s.seats;
  const wrong = [...g.s.racks[a]];
  wrong[0] = DECK.find((d) => d.cat === 'who' && d.id !== wrong[0])!.id;
  assert.equal(run(g, a, { type: 'accuse', turns: g.s.turns, cards: [wrong[1], wrong[0], wrong[2]] }), 'BAD_CARDS');
  ok(g, a, { type: 'accuse', turns: g.s.turns, cards: wrong });
  assert.deepEqual(g.s.out, [a]);
  assert.equal(g.s.turn, b);
  ok(g, b, { type: 'ask', turns: g.s.turns, to: a, color: 'green', cat: 'what' });
  assert.equal(g.s.turn, c, 'вибулий пропускається');
  ok(g, c, { type: 'ask', turns: g.s.turns, to: a, color: 'green', cat: null });
  assert.equal(g.s.turn, b);
  ok(g, b, { type: 'accuse', turns: g.s.turns, cards: g.s.racks[b] });
  assert.equal(g.s.phase, 'over');
  assert.deepEqual(result(g.s)!.winners, [b]);
  assert.deepEqual(witness.view(g.s, b).racks[b], g.s.racks[b], 'після кінця свої видно');
  const h = started(3, 5);
  for (const p of [...h.s.seats]) {
    const bad = [...h.s.racks[p]];
    bad[2] = DECK.find((d) => d.cat === 'what' && d.id !== bad[2])!.id;
    ok(h, p, { type: 'accuse', turns: h.s.turns, cards: bad });
  }
  assert.equal(h.s.phase, 'over');
  assert.deepEqual(result(h.s)!.winners, []);
});

test('пішов посеред партії: картки відкриваються, хід далі; новенький лише дивиться', () => {
  const g = started(4);
  const [a, b] = g.s.seats;
  const cards = [...g.s.racks[a]];
  leave(g.s, a, ctxOf(g));
  assert.deepEqual(g.s.gone, cards);
  assert.equal(g.s.turn, b);
  g.members.push('p9');
  join(g.s, 'p9', ctxOf(g));
  assert.ok(!g.s.seats.includes('p9'));
  assert.deepEqual(witness.view(g.s, 'p9').alibi, []);
  leave(g.s, g.s.seats[0], ctxOf(g));
  leave(g.s, g.s.seats[0], ctxOf(g));
  assert.equal(g.s.phase, 'over');
});

test('той, хто керує: пропустити хід, завершити, «Ще раз» роздає наново', () => {
  const g = started(3);
  const t = g.s.turn;
  assert.equal(run(g, 'p1', { type: 'skip', turns: g.s.turns }), 'NOT_HOST');
  ok(g, 'p0', { type: 'skip', turns: g.s.turns });
  assert.notEqual(g.s.turn, t);
  ok(g, 'p0', { type: 'endGame' });
  assert.equal(result(g.s)!.winners.length, 0);
  ok(g, 'p0', { type: 'rematch' });
  assert.equal(g.s.phase, 'play');
  const s3 = room(2);
  assert.equal(run(s3, 'p0', { type: 'start' }), 'NEED_PLAYERS');
});

test('випадкові партії: своїх карток і чужих підказок не видно нікому', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const rng = mulberry32(seed * 13);
    const g = started(3 + (seed % 4), seed);
    for (let k = 0; k < 120 && g.s.phase === 'play'; k++) {
      const p = g.s.turn!;
      const to = g.s.seats.find((x) => x !== p)!;
      const a = rng() < 0.08
        ? { type: 'accuse', turns: g.s.turns, cards: CATS.map((c) => DECK.filter((d) => d.cat === c)[Math.floor(rng() * 8)].id) }
        : { type: 'ask', turns: g.s.turns, to, color: COLORS[Math.floor(rng() * 4)], cat: rng() < 0.5 ? null : CATS[Math.floor(rng() * 3)] };
      ok(g, p, a);
      for (const v of [...g.members, null]) {
        const view: View = witness.view(g.s, v);
        if (v && g.s.seats.includes(v) && (g.s.phase as string) === 'play') {
          assert.equal(view.racks[v], null);
          for (const own of g.s.racks[v]) assert.ok(!JSON.stringify({ ...view, log: view.log.filter((e) => e.kind !== 'accuse') }).includes(`"${own}"`) || g.s.seats.some((q) => q !== v && g.s.racks[q].includes(own)), `${v} бачить свою картку`);
        }
        for (const q of g.s.seats) if (q !== v) for (const c of g.s.alibi[q] ?? []) if (!(v && g.s.alibi[v]?.includes(c))) assert.ok(!view.alibi.includes(c));
      }
    }
  }
});
