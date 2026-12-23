import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameError, type Ctx, type Memory } from '../types.ts';
import { alibiFor, witness } from './rules.ts';
import { answer, notMine } from './clues.ts';
import { CARD, CATS, COLORS, DECK, TIMES, TRAITS, type State, type View } from './types.ts';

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

test('колода: у групі кожне поєднання кольору й часу рівно одне; підказки порівну', () => {
  assert.equal(DECK.length, 24);
  for (const c of CATS) for (const col of COLORS) for (const t of TIMES) assert.equal(DECK.filter((d) => d.cat === c && d.color === col && d.time === t).length, 1);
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
  assert.equal(run(g, b, { type: 'ask', turns: g.s.turns, to: a, is: 'red', cat: null }), 'NOT_YOUR_TURN');
  assert.equal(run(g, a, { type: 'ask', turns: g.s.turns, to: a, is: 'red', cat: null }), 'BAD_TARGET');
  ok(g, a, { type: 'ask', turns: g.s.turns, to: b, is: 'red', cat: null });
  const e = g.s.log.at(-1)!;
  assert.ok(e.kind === 'ask');
  if (e.kind !== 'ask') return;
  assert.equal(e.answer, answer(g.s.racks, b, { is: 'red', cat: null }));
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

test('назвати свої: правильно виграє; хибно виводить з гри й відкриває свої; лишився один: він виграв', () => {
  const g = started(4);
  const [a, b, c, d] = g.s.seats;
  const wrong = (p: string) => [DECK.find((x) => x.cat === 'who' && x.id !== g.s.racks[p][0])!.id, ...g.s.racks[p].slice(1)];
  assert.equal(run(g, a, { type: 'name', turns: g.s.turns, cards: [...wrong(a)].reverse() }), 'BAD_CARDS');
  assert.equal(witness.view(g.s, a).racks[a], null);
  ok(g, a, { type: 'name', turns: g.s.turns, cards: wrong(a) });
  assert.deepEqual(g.s.out, [a]);
  assert.deepEqual(witness.view(g.s, a).racks[a], g.s.racks[a], 'свої видно, щойно помилка');
  assert.equal(g.s.turn, b);
  ok(g, b, { type: 'ask', turns: g.s.turns, to: a, is: 'night', cat: 'what' });
  ok(g, c, { type: 'ask', turns: g.s.turns, to: a, is: 'green', cat: null });
  assert.equal(g.s.turn, d);
  ok(g, d, { type: 'ask', turns: g.s.turns, to: a, is: 'day', cat: null });
  assert.equal(g.s.turn, b, 'хто помилився, того хід минає');
  const h = JSON.parse(JSON.stringify(g.s)) as State;
  ok(g, b, { type: 'name', turns: g.s.turns, cards: g.s.racks[b] });
  assert.deepEqual([g.s.phase, result(g.s)!.winners], ['over', [b]]);
  assert.deepEqual(witness.view(g.s, b).racks[b], g.s.racks[b], 'після кінця свої видно');
  g.s = h;
  ok(g, b, { type: 'name', turns: g.s.turns, cards: wrong(b) });
  assert.equal(g.s.phase, 'play');
  ok(g, c, { type: 'name', turns: g.s.turns, cards: wrong(c) });
  assert.deepEqual([g.s.phase, result(g.s)!.winners], ['over', [d]]);
});

test('нотатки: закреслене точно не моє, а своя картка не закреслена ніколи', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const g = started(3 + (seed % 4), seed);
    for (let k = 0; k < 40; k++) {
      const p = g.s.turn!, to = g.s.seats[(g.s.seats.indexOf(p) + 1) % g.s.seats.length];
      ok(g, p, { type: 'ask', turns: g.s.turns, to, is: TRAITS[Math.floor(g.rng() * 6)], cat: g.rng() < 0.3 ? null : CATS[Math.floor(g.rng() * 3)] });
      for (const x of g.s.seats) {
        const no = notMine(witness.view(g.s, x), x);
        for (const c of g.s.racks[x]) assert.ok(!no.has(c), `${x}: закреслено свою ${c}`);
      }
    }
    // питань про кожну групу вистачає, щоб лишилась одна картка
    for (const x of g.s.seats) assert.equal(DECK.length - notMine(witness.view(g.s, x), x).size >= 3, true);
  }
  const g = started(3), [a, b, c] = g.s.seats, mine = CARD[g.s.racks[a][0]];
  const q = (is: string) => { while (g.s.turn !== a) ok(g, 'p0', { type: 'skip', turns: g.s.turns }); ok(g, a, { type: 'ask', turns: g.s.turns, to: b, is, cat: 'who' }); };
  q(mine.color); q(mine.time);
  assert.deepEqual(DECK.filter((d) => d.cat === 'who' && !notMine(witness.view(g.s, a), a).has(d.id)).map((d) => d.id), [mine.id], 'колір і час лишають одну');
  assert.ok(c);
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
        ? { type: 'name', turns: g.s.turns, cards: CATS.map((c) => DECK.filter((d) => d.cat === c)[Math.floor(rng() * 8)].id) }
        : { type: 'ask', turns: g.s.turns, to, is: TRAITS[Math.floor(rng() * 6)], cat: rng() < 0.5 ? null : CATS[Math.floor(rng() * 3)] };
      ok(g, p, a);
      for (const v of [...g.members, null]) {
        const view: View = witness.view(g.s, v);
        if (v && g.s.seats.includes(v) && !g.s.out.includes(v) && (g.s.phase as string) === 'play') {
          assert.equal(view.racks[v], null);
          for (const own of g.s.racks[v]) assert.ok(!JSON.stringify({ ...view, log: view.log.filter((e) => e.kind !== 'name') }).includes(`"${own}"`) || g.s.seats.some((q) => q !== v && g.s.racks[q].includes(own)), `${v} бачить свою картку`);
        }
        for (const q of g.s.seats) if (q !== v) for (const c of g.s.alibi[q] ?? []) if (!(v && g.s.alibi[v]?.includes(c))) assert.ok(!view.alibi.includes(c));
      }
    }
  }
});
