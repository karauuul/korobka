import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameError, type Ctx, type Memory } from '../types.ts';
import { battleship, members, TEAM_MAX } from './rules.ts';
import { halo, randomFleet, valid } from './fleet.ts';
import { CELLS, FLEET, TEAMS, other, type State, type Team, type View } from './types.ts';

const { join, leave, result } = battleship as Required<typeof battleship>;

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
  g.s = battleship.init(g.members, ctxOf(g));
  return g;
}
/** Як рушій: zod, act на клоні через JSON, commit лише без відмови. */
function run(g: G, by: string, raw: unknown): string | null {
  const parsed = battleship.action.safeParse(raw);
  if (!parsed.success) return 'BAD_ACTION';
  const draft = JSON.parse(JSON.stringify(g.s)) as State;
  try {
    battleship.act(draft, by, parsed.data, ctxOf(g));
  } catch (e) {
    if (e instanceof GameError) return e.message;
    throw e;
  }
  g.s = draft;
  return null;
}
const ok = (g: G, by: string, a: unknown) => assert.equal(run(g, by, a), null);
const shooter = (g: G, t: Team) => members(g.s, t)[0];
function toFire(g: G) {
  ok(g, g.host, { type: 'start' });
  ok(g, shooter(g, 'a'), { type: 'ready', on: true });
  ok(g, shooter(g, 'b'), { type: 'ready', on: true });
  assert.equal(g.s.phase, 'fire');
}

test('флот навмання завжди за правилами: розміри, прямі, не торкаються', () => {
  const rng = mulberry32(7);
  for (let i = 0; i < 300; i++) assert.ok(valid(randomFleet(rng)));
  assert.equal(valid([[0, 1, 2, 3], [20, 21, 22], [24, 25, 26], [40, 41], [43, 44], [46, 47], [60], [62], [64], [66]]), true);
  assert.equal(valid([[0, 1, 2, 3], [11, 12, 13], [24, 25, 26], [40, 41], [43, 44], [46, 47], [60], [62], [64], [66]]), false, 'торкаються');
  assert.equal(valid([[0, 1, 2, 3], [20, 21, 22], [24, 25, 26], [40, 41], [43, 44], [46, 47], [60], [62], [64]]), false, 'бракує корабля');
  assert.equal(valid([[8, 9, 10, 11], [30, 31, 32], [34, 35, 36], [50, 51], [53, 54], [56, 57], [70], [72], [74], [76]]), false, 'через край');
  assert.deepEqual(halo([0]), [1, 10, 11]);
});

test('склад: по черзі в команди, перехід, межа команди, глядач понад 12', () => {
  const g = room(5);
  assert.deepEqual(members(g.s, 'a'), ['p0', 'p2', 'p4']);
  ok(g, 'p4', { type: 'team', team: 'b' });
  assert.deepEqual(members(g.s, 'b'), ['p1', 'p3', 'p4']);
  const big = room(12);
  assert.equal(run(big, 'p0', { type: 'team', team: 'b' }), 'TEAM_FULL');
  big.members.push('p12');
  join(big.s, 'p12', ctxOf(big));
  assert.equal(big.s.teams.p12, undefined, 'тринадцятий дивиться');
  assert.equal(TEAM_MAX, 6);
});

test('старт: двоє на зв’язку в різних командах; флоти таємні від суперника й глядачів', () => {
  const g = room(2);
  g.offline.add('p1');
  assert.equal(run(g, 'p0', { type: 'start' }), 'NEED_PLAYERS');
  g.offline.clear();
  assert.equal(run(g, 'p1', { type: 'start' }), 'NOT_HOST');
  ok(g, 'p0', { type: 'start' });
  assert.equal(g.s.phase, 'place');
  for (const t of TEAMS) assert.ok(valid(g.s.fleets[t]));
  const va = battleship.view(g.s, 'p0'), vb = battleship.view(g.s, 'p1'), vs = battleship.view(g.s, null), vx = battleship.view(g.s, 'zz');
  assert.ok(va.boards.a.ships && !va.boards.b.ships);
  assert.ok(vb.boards.b.ships && !vb.boards.a.ships);
  for (const v of [vs, vx]) assert.ok(!v.boards.a.ships && !v.boards.b.ships);
  const one = room(3);
  ok(one, 'p1', { type: 'team', team: 'a' });
  assert.equal(run(one, 'p0', { type: 'start' }), 'NEED_TEAM');
});

test('розстановка: перемішати до «Готово», обидві готові: бій', () => {
  const g = room(4);
  ok(g, 'p0', { type: 'start' });
  const before = JSON.stringify(g.s.fleets.a);
  ok(g, 'p2', { type: 'shuffle' });
  assert.notEqual(JSON.stringify(g.s.fleets.a), before);
  ok(g, 'p0', { type: 'ready', on: true });
  assert.equal(run(g, 'p2', { type: 'shuffle' }), 'READY');
  ok(g, 'p2', { type: 'ready', on: false });
  ok(g, 'p2', { type: 'shuffle' });
  ok(g, 'p2', { type: 'ready', on: true });
  assert.equal(run(g, 'p1', { type: 'fire', n: g.s.n, cell: 0 }), 'PHASE');
  ok(g, 'p3', { type: 'ready', on: true });
  assert.equal(g.s.phase, 'fire');
  assert.equal(run(g, 'zz', { type: 'shuffle' }), 'PHASE');
});

test('постріл: мимо передає хід, влучив стріляє ще, потоплений обводиться, двічі не можна, STALE', () => {
  const g = room(4);
  toFire(g);
  const t = g.s.turn, foe = other(t);
  const ships = g.s.fleets[foe], deck = new Set(ships.flat());
  const water = [...Array(CELLS).keys()].find((i) => !deck.has(i))!;
  assert.equal(run(g, shooter(g, foe), { type: 'fire', n: g.s.n, cell: water }), 'NOT_YOUR_TURN');
  assert.equal(run(g, 'zz', { type: 'fire', n: g.s.n, cell: water }), 'NOT_SEATED');
  const n = g.s.n;
  const one = ships.find((sh) => sh.length === 1)!;
  ok(g, members(g.s, t)[1], { type: 'fire', n, cell: one[0] });
  assert.equal(g.s.turn, t, 'влучив: ще');
  assert.deepEqual(g.s.last?.sunk, one);
  assert.deepEqual([...g.s.auto[foe]].sort((a, b) => a - b), halo(one).sort((a, b) => a - b));
  assert.equal(run(g, shooter(g, t), { type: 'fire', n, cell: water }), 'STALE');
  assert.equal(run(g, shooter(g, t), { type: 'fire', n: g.s.n, cell: one[0] }), 'SHOT_TWICE');
  if (g.s.auto[foe].length) assert.equal(run(g, shooter(g, t), { type: 'fire', n: g.s.n, cell: g.s.auto[foe][0] }), 'SHOT_TWICE');
  const miss = [...Array(CELLS).keys()].find((i) => !deck.has(i) && !g.s.auto[foe].includes(i))!;
  ok(g, shooter(g, t), { type: 'fire', n: g.s.n, cell: miss });
  assert.equal(g.s.turn, foe);
  const v = battleship.view(g.s, 'zz');
  assert.deepEqual(v.boards[foe].hits, [one[0]]);
  assert.deepEqual(v.boards[foe].sunk, [one]);
  assert.equal(v.boards[foe].afloat[1], 3);
  assert.equal(v.boards[foe].ships, null, 'потоплений видно через sunk, решта таємна');
});

test('усі кораблі потоплено: перемога команди, рахунок, флоти відкриті, «Ще раз» міняє першого', () => {
  const g = room(4);
  toFire(g);
  const t = g.s.turn, foe = other(t);
  for (const sh of g.s.fleets[foe]) for (const c of sh) ok(g, shooter(g, t), { type: 'fire', n: g.s.n, cell: c });
  assert.equal(g.s.phase, 'over');
  const r = result(g.s)!;
  assert.equal(r.team, t);
  assert.deepEqual(r.winners.sort(), members(g.s, t).sort());
  assert.deepEqual(r.found, { [t]: FLEET.length, [foe]: 0 });
  const v = battleship.view(g.s, null);
  assert.ok(v.boards.a.ships && v.boards.b.ships);
  const first = g.s.first;
  ok(g, 'p0', { type: 'rematch' });
  assert.equal(g.s.phase, 'place');
  assert.equal(g.s.turn, other(first));
});

test('пішла вся команда посеред партії: кінець без переможця; новенький і той, хто повернувся, посеред партії дивляться', () => {
  const g = room(4);
  toFire(g);
  g.members.push('p9');
  join(g.s, 'p9', ctxOf(g));
  assert.equal(g.s.teams.p9, undefined);
  const v = battleship.view(g.s, 'p9');
  assert.ok(!v.boards.a.ships && !v.boards.b.ships, 'новенький не бачить жодного флоту');
  // вийшов із синіх і зайшов знову: не сідає до помаранчевих, флот яких бачив би
  leave(g.s, 'p1', ctxOf(g));
  join(g.s, 'p1', ctxOf(g));
  assert.equal(g.s.teams.p1, undefined);
  leave(g.s, 'p3', ctxOf(g));
  assert.equal(g.s.phase, 'over');
  join(g.s, 'p9', ctxOf(g));
  assert.equal(g.s.teams.p9, 'b', 'на підсумках сідає в меншу');
  assert.equal(result(g.s)!.winners.length, 0);
});

test('«Ще раз» саджає того, хто прийшов посеред партії, у меншу команду; кому місця немає чи хто не на зв’язку, далі дивиться', () => {
  const g = room(3);
  toFire(g);
  g.members.push('p8', 'p9');
  g.offline.add('p9');
  for (const p of ['p8', 'p9']) join(g.s, p, ctxOf(g));
  ok(g, 'p0', { type: 'endGame' });
  ok(g, 'p0', { type: 'rematch' });
  assert.equal(g.s.phase, 'place');
  assert.equal(g.s.teams.p8, 'b');
  assert.equal(g.s.teams.p9, undefined);
  const big = room(12);
  toFire(big);
  big.members.push('p12');
  join(big.s, 'p12', ctxOf(big));
  ok(big, 'p0', { type: 'endGame' });
  ok(big, 'p0', { type: 'rematch' });
  assert.equal(big.s.teams.p12, undefined);
});

test('той, хто керує: завершити партію, перемішати команди', () => {
  const g = room(6);
  ok(g, 'p0', { type: 'mix' });
  assert.equal(members(g.s, 'a').length, 3);
  assert.equal(run(g, 'p1', { type: 'mix' }), 'NOT_HOST');
  toFire(g);
  ok(g, 'p0', { type: 'endGame' });
  assert.equal(result(g.s)!.winners.length, 0);
});

test('випадкові партії: нічого прихованого не тече, рушій не падає', () => {
  for (let seed = 1; seed <= 16; seed++) {
    const rng = mulberry32(seed * 31);
    const g = room(2 + (seed % 7), seed);
    ok(g, 'p0', { type: 'start' });
    for (let k = 0; k < 250 && g.s.phase !== 'over'; k++) {
      const p = g.members[Math.floor(rng() * g.members.length)];
      const r = rng();
      const a = r < 0.1 ? { type: 'shuffle' } : r < 0.25 ? { type: 'ready', on: true } : { type: 'fire', n: g.s.n, cell: Math.floor(rng() * CELLS) };
      run(g, p, a);
      for (const viewer of [...g.members, null]) {
        const v: View = battleship.view(g.s, viewer);
        const mine = viewer ? g.s.teams[viewer] : null;
        const over = (g.s.phase as string) === 'over';
        for (const t of TEAMS) {
          if (!over && t !== mine) assert.equal(v.boards[t].ships, null, `${seed}: ${viewer} бачить флот ${t}`);
          assert.ok(!JSON.stringify(v.log).includes('"ships"'));
        }
      }
    }
  }
});

test('«Пропустити хід» того, хто керує: розстановка йде в бій, у бою хід суперникам; старий хід не рахується', () => {
  const g = room(2);
  ok(g, 'p0', { type: 'start' });
  assert.equal(run(g, 'p1', { type: 'skip', turns: g.s.turns }), 'NOT_HOST');
  ok(g, 'p0', { type: 'skip', turns: g.s.turns });
  assert.equal(g.s.phase, 'fire');
  const t = g.s.turn, was = g.s.turns;
  ok(g, 'p0', { type: 'skip', turns: was });
  assert.equal(g.s.turn, other(t));
  assert.equal(run(g, 'p0', { type: 'skip', turns: was }), 'STALE');
});
