// Свідки: правила, стани, проєкція (docs/spec-witness.md). Лише сервер. Коди відмов: Code у types.ts.
import { GameError, type Ctx, type GameDef, type PlayerId } from '../types.ts';
import { GAMES } from '../meta.ts';
import { answer, fits } from './count.ts';
import { CARD, CATS, DECK, type Action, type Code, type LogEvent, type State, type View } from './types.ts';
import { action } from './action.ts';

const MIN = GAMES.witness.min;
const MAX = GAMES.witness.max;
/** Підказок кожному: по дві, поки зайвих карток вистачає на всіх порівну. */
export const alibiFor = (n: number) => Math.min(2, Math.floor((DECK.length - 3 * n) / n));

function need(ok: unknown, code: Code): asserts ok {
  if (!ok) throw new GameError(code);
}
function shuffled<T>(xs: readonly T[], rng: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const live = (ctx: Ctx) => {
  const on = new Set(ctx.members.filter((m) => m.online).map((m) => m.id));
  return (p: PlayerId) => on.has(p);
};
const log = (s: State, e: LogEvent & { selfs?: Record<PlayerId, number> }) => s.log.push({ n: ++s.logN, ...e });
const active = (s: State) => s.seats.filter((p) => !s.out.includes(p));

function begin(s: State, ctx: Ctx) {
  const on = live(ctx);
  const table = [...new Set([...s.seats.filter(on), ...ctx.members.filter((m) => m.online).map((m) => m.id)])].slice(0, MAX);
  need(table.length >= MIN, 'NEED_PLAYERS');
  const seats = shuffled(table, ctx.rng);
  const piles = Object.fromEntries(CATS.map((c) => [c, shuffled(DECK.filter((d) => d.cat === c).map((d) => d.id), ctx.rng)]));
  const racks: State['racks'] = {};
  for (const p of seats) racks[p] = CATS.map((c) => piles[c].pop()!);
  const rest = shuffled(CATS.flatMap((c) => piles[c]), ctx.rng);
  const k = alibiFor(seats.length), alibi: State['alibi'] = {};
  for (const p of seats) alibi[p] = rest.splice(0, k);
  Object.assign(s, { phase: 'play', seats, racks, alibi, gone: [], out: [], turn: seats[0], over: null, log: [] } satisfies Partial<State>);
  s.turns++;
}

function finish(s: State, winner: PlayerId | null) {
  s.phase = 'over';
  s.over = { winner, players: [...s.seats], racks: Object.fromEntries(s.seats.map((p) => [p, [...s.racks[p]]])) };
  s.turn = null;
  s.turns++;
  log(s, { kind: 'over', winner });
}

/** Хід наступному за столом, хто ще в грі; нікого: кінець без переможця. */
function pass(s: State, from: number) {
  const n = s.seats.length;
  for (let k = 1; k <= n; k++) {
    const p = s.seats[(from + k) % n];
    if (!s.out.includes(p)) {
      s.turn = p;
      s.turns++;
      return;
    }
  }
  finish(s, null);
}

function act(s: State, by: PlayerId, a: Action, ctx: Ctx): void {
  const host = () => need(by === ctx.hostId, 'NOT_HOST');
  const phase = (...ps: State['phase'][]) => need(ps.includes(s.phase), 'PHASE');
  const myTurn = (turns: number) => {
    phase('play');
    need(s.seats.includes(by), 'NOT_SEATED');
    need(turns === s.turns, 'STALE');
    need(!s.out.includes(by), 'OUT');
    need(s.turn === by, 'NOT_YOUR_TURN');
  };
  switch (a.type) {
    case 'mode':
      host(); phase('setup');
      s.mode = a.mode;
      return;
    case 'start':
      host(); phase('setup');
      return begin(s, ctx);
    case 'ask': {
      myTurn(a.turns);
      need(a.to !== by && s.seats.includes(a.to), 'BAD_TARGET');
      need(s.mode === 'both' || a.cat === null, 'BAD_ASK');
      const q = { color: a.color, cat: a.cat };
      const selfs: Record<PlayerId, number> = {};
      for (const p of s.seats) if (p !== a.to) selfs[p] = s.racks[p].filter((c) => fits(c, q)).length;
      log(s, { kind: 'ask', by, to: a.to, color: a.color, cat: a.cat, answer: answer(s.racks, a.to, q), selfs });
      return pass(s, s.seats.indexOf(by));
    }
    case 'accuse': {
      myTurn(a.turns);
      need(CATS.every((c, i) => CARD[a.cards[i]]?.cat === c), 'BAD_CARDS');
      const ok = a.cards.every((c, i) => s.racks[by][i] === c);
      log(s, { kind: 'accuse', by, cards: [...a.cards], ok });
      if (ok) return finish(s, by);
      s.out.push(by);
      return pass(s, s.seats.indexOf(by));
    }
    case 'skip':
      host(); phase('play');
      need(a.turns === s.turns, 'STALE');
      return pass(s, s.seats.indexOf(s.turn!));
    case 'endGame':
      host(); phase('play');
      return finish(s, null);
    case 'rematch': {
      host(); phase('over');
      if (ctx.members.filter((m) => m.online).length >= MIN) return begin(s, ctx);
      const on = live(ctx);
      Object.assign(s, { phase: 'setup', seats: s.seats.filter(on), racks: {}, alibi: {}, gone: [], out: [], turn: null, over: null, log: [] } satisfies Partial<State>);
      s.turns++;
      return;
    }
  }
}

function view(s: State, viewer: PlayerId | null): View {
  const seated = viewer !== null && s.seats.includes(viewer);
  const hide = (p: PlayerId) => seated && p === viewer && s.phase === 'play';
  return {
    phase: s.phase, mode: s.mode, seats: [...s.seats], me: seated,
    racks: Object.fromEntries(Object.entries(s.racks).map(([p, r]) => [p, hide(p) ? null : [...r]])),
    alibi: seated ? [...(s.alibi[viewer] ?? [])] : [],
    gone: [...s.gone], out: [...s.out], turn: s.turn, turns: s.turns,
    over: s.over && { winner: s.over.winner, players: [...s.over.players], racks: Object.fromEntries(Object.entries(s.over.racks).map(([p, r]) => [p, [...r]])) },
    log: s.log.map(({ selfs, ...e }) => (e.kind === 'ask' ? { ...e, self: viewer !== null && selfs && Object.hasOwn(selfs, viewer) ? selfs[viewer] : null } : { ...e })),
  };
}

export const witness: GameDef<State, Action, View> = {
  id: 'witness',
  action,
  init(members) {
    return { phase: 'setup', mode: 'both', seats: members.slice(0, MAX), racks: {}, alibi: {}, gone: [], out: [], turn: null, turns: 0, over: null, log: [], logN: 0 };
  },
  act,
  view,
  /** Сідає лише в підготовці: посеред партії картки вже роздано, новенький дивиться. */
  join(s, p) {
    if (s.phase !== 'setup' || s.seats.includes(p) || s.seats.length >= MAX) return;
    s.seats.push(p);
  },
  /** Посеред партії картки того, хто пішов, відкриваються всім: висновки решти лишаються правильними. */
  leave(s, p) {
    const at = s.seats.indexOf(p);
    if (at < 0) return;
    if (s.phase !== 'play') {
      s.seats.splice(at, 1);
      delete s.racks[p];
      delete s.alibi[p];
      return;
    }
    const cards = s.racks[p];
    s.gone.push(...cards);
    log(s, { kind: 'gone', by: p, cards: [...cards] });
    s.seats.splice(at, 1);
    delete s.racks[p];
    delete s.alibi[p];
    s.out = s.out.filter((x) => x !== p);
    if (s.seats.length < 2 || !active(s).length) return finish(s, null);
    if (s.turn === p) {
      s.turn = null;
      pass(s, at - 1);
    }
  },
  playing: (s) => s.phase === 'play',
  result(s) {
    if (s.phase !== 'over' || !s.over) return null;
    return { players: [...s.over.players], winners: s.over.winner ? [s.over.winner] : [] };
  },
};
