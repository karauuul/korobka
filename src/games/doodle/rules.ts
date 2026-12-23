// Каляки: правила, стани, проєкція (docs/spec-doodle.md). Лише сервер. Коди відмов: Code у types.ts.
// Таємне: chains і made до показу. Гравець бачить лише останній аркуш свого ланцюжка, показ лише те, що вже відкрили.
import { readFileSync } from 'node:fs';
import { GameError, type Ctx, type GameDef, type PlayerId } from '../types.ts';
import { GAMES } from '../meta.ts';
import { cleanText } from '../../shared/text.ts';
import { isInk } from './ink.ts';
import { GRACE_MS, MAX_STEPS, TEXT_MAX, TEXT_MS, type Action, type Code, type Item, type Kind, type State, type View } from './types.ts';
import { action } from './action.ts';

const MIN = GAMES.doodle.min, MAX = GAMES.doodle.max;
/** Фрази для «кубика» і для тих, хто не встиг написати свою. */
export const IDEAS: readonly string[] = readFileSync(new URL('ideas.uk.txt', import.meta.url), 'utf8')
  .split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));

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

/** Який ланцюжок у руках p на цьому кроці. */
const chainOf = (s: State, p: PlayerId) => {
  const n = s.order.length;
  return (s.order.indexOf(p) - s.step + n) % n;
};
/** Що робити далі: фразу малюють, малюнок описують. Пропущений крок аркуша не лишає, тож наступний береться за той самий останній. */
const kindOf = (chain: readonly Item[]): Kind => (chain.at(-1)?.kind === 'text' ? 'ink' : 'text');

function begin(s: State, ctx: Ctx) {
  const on = live(ctx);
  const table = [...new Set([...s.seats.filter(on), ...ctx.members.filter((m) => m.online).map((m) => m.id)])].slice(0, MAX);
  need(table.length >= MIN, 'NEED_PLAYERS');
  const order = shuffled(table, ctx.rng);
  // роздане пам’ятає кімната, а не сесія: лобі чи інша гра посередині не повертають старих ідей
  let used = ctx.memory.usedIdeas ?? [], free = IDEAS.filter((x) => !used.includes(x));
  if (free.length < order.length * 3) { used = []; free = [...IDEAS]; }
  const deal = shuffled(free, ctx.rng).slice(0, order.length * 3);
  ctx.memory.usedIdeas = [...used, ...deal];
  Object.assign(s, {
    phase: 'play', seats: [...order], order, steps: Math.min(order.length, MAX_STEPS), step: 0, chains: order.map(() => []), made: {},
    ideas: Object.fromEntries(order.map((p, i) => [p, deal.slice(i * 3, i * 3 + 3)])), at: { c: 0, n: 0 }, votes: order.map(() => ({})), over: null,
  } satisfies Partial<State>);
  clock(s, ctx);
}

/** Новий крок: відлік за найдовшим завданням. */
function clock(s: State, ctx: Ctx) {
  s.turn++;
  s.until = ctx.now + (s.seats.some((p) => kindOf(s.chains[chainOf(s, p)]) === 'ink') ? s.time * 1000 : TEXT_MS);
}

/** Крок закрито: зроблене лягає в ланцюжки. Хто не встиг, того ланцюжок просто йде далі без аркуша; лише перша фраза береться з запасу. */
function close(s: State, ctx: Ctx) {
  for (const p of s.seats) {
    const chain = s.chains[chainOf(s, p)], v = s.made[p]?.v ?? (s.step === 0 ? s.ideas[p][0] : undefined);
    if (v !== undefined) chain.push({ by: p, kind: kindOf(chain), v });
  }
  s.made = {};
  s.step++;
  if (s.step < s.steps) return clock(s, ctx);
  s.phase = 'show';
  s.turn++;
  s.at = { c: 0, n: 1 };
}
/** Здали всі, хто на зв’язку: крок закривається сам. */
function settle(s: State, ctx: Ctx) {
  const table = s.seats.filter(live(ctx));
  if (table.length && table.every((p) => s.made[p] && !s.made[p].open)) close(s, ctx);
}

/** Сердечка за всю партію: чий аркуш, тому й серце. */
export function tally(s: Pick<State, 'chains' | 'votes'>, players: readonly PlayerId[]): Record<PlayerId, number> {
  const out = Object.fromEntries(players.map((p) => [p, 0]));
  s.votes.forEach((vs, c) => { for (const i of Object.values(vs)) { const by = s.chains[c][i]?.by; if (by in out) out[by]++; } });
  return out;
}
function finish(s: State) {
  const players = s.order.filter((p) => s.seats.includes(p)), hearts = tally(s, players), top = Math.max(0, ...Object.values(hearts));
  Object.assign(s, { phase: 'over', made: {}, ideas: {}, over: { players, hearts, winners: top ? players.filter((p) => hearts[p] === top) : [] } } satisfies Partial<State>);
}

function act(s: State, by: PlayerId, a: Action, ctx: Ctx): void {
  const host = () => need(by === ctx.hostId, 'NOT_HOST');
  const phase = (...ps: State['phase'][]) => need(ps.includes(s.phase), 'PHASE');
  const stale = (t: number) => need(t === s.turn, 'STALE');
  const seated = () => need(s.seats.includes(by), 'NOT_SEATED');
  switch (a.type) {
    case 'pace':
      host(); phase('setup');
      s.time = a.time;
      return;
    case 'start':
      host(); phase('setup');
      return begin(s, ctx);
    case 'submit': {
      stale(a.turn); phase('play'); seated();
      let v = a.v;
      if (kindOf(s.chains[chainOf(s, by)]) === 'ink') need(isInk(v), 'BAD_INK');
      else {
        v = cleanText(v);
        need(/[\p{L}\d]/u.test(v) && [...v].length <= TEXT_MAX, 'BAD_TEXT');
      }
      if (a.open) {   // чернетка: крок на неї не зважає, а здане не відкриває
        if (!s.made[by] || s.made[by].open) s.made[by] = { v, open: true };
        return;
      }
      s.made[by] = { v };
      return settle(s, ctx);
    }
    case 'edit':
      stale(a.turn); phase('play'); seated();
      if (s.made[by]) s.made[by].open = true;
      return;
    case 'time':
      stale(a.turn); phase('play');
      need(ctx.now >= s.until + GRACE_MS, 'TOO_EARLY');
      return close(s, ctx);
    case 'go':
      host(); stale(a.turn); phase('play');
      return close(s, ctx);
    case 'next':
      stale(a.turn); phase('show');
      need(by === ctx.hostId || by === s.order[s.at.c], 'NOT_YOUR_TURN');
      s.turn++;
      if (s.at.n < s.chains[s.at.c].length) s.at.n++;
      else if (s.at.c + 1 < s.chains.length) s.at = { c: s.at.c + 1, n: 1 };
      else finish(s);
      return;
    case 'heart': {
      phase('show'); seated();
      need(a.c === s.at.c, 'STALE');
      need(a.n < s.at.n, 'BAD_ITEM');
      need(s.chains[a.c][a.n].by !== by, 'OWN_ITEM');
      const vs = s.votes[a.c];
      if (vs[by] === a.n) delete vs[by]; else vs[by] = a.n;
      return;
    }
    case 'endGame':
      host(); phase('play', 'show');
      return finish(s);
    case 'rematch': {
      host(); phase('over');
      // на зв’язку замало: лобі з тими, хто є
      if (ctx.members.filter((m) => m.online).length >= MIN) return begin(s, ctx);
      Object.assign(s, { phase: 'setup', seats: s.seats.filter(live(ctx)), order: [], chains: [], votes: [], over: null } satisfies Partial<State>);
    }
  }
}

const copy = (xs: readonly Item[]) => xs.map((x) => ({ ...x }));
function view(s: State, viewer: PlayerId | null): View {
  const you = viewer !== null && s.seats.includes(viewer) ? viewer : null, playing = s.phase === 'play';
  const chain = playing && you ? s.chains[chainOf(s, you)] : null;
  return {
    phase: s.phase, time: s.time, seats: [...s.seats], order: [...s.order], you,
    steps: s.steps, step: s.step, until: playing ? s.until : null, turn: s.turn,
    ready: playing ? s.seats.filter((p) => s.made[p] && !s.made[p].open) : [],
    task: chain && { kind: kindOf(chain), from: chain.at(-1)?.v ?? null, ideas: s.step === 0 ? [...s.ideas[you!]] : [], mine: s.made[you!]?.v ?? null },
    show: s.phase === 'show' ? { c: s.at.c, len: s.chains[s.at.c].length, by: s.order[s.at.c], items: copy(s.chains[s.at.c].slice(0, s.at.n)), votes: { ...s.votes[s.at.c] } } : null,
    over: s.over && { players: [...s.over.players], winners: [...s.over.winners], hearts: { ...s.over.hearts }, book: s.chains.map(copy), votes: s.votes.map((x) => ({ ...x })) },
  };
}

export const doodle: GameDef<State, Action, View> = {
  id: 'doodle',
  action,
  init(members) {
    return {
      phase: 'setup', time: 90, seats: members.slice(0, MAX), order: [], steps: 0, step: 0, until: 0, turn: 0, chains: [], made: {}, ideas: {},
      at: { c: 0, n: 0 }, votes: [], over: null,
    };
  },
  act,
  view,
  /** Лобі: сідає, якщо є місце. Посеред партії дивиться до наступної: коло вже склалось. */
  join(s, p) {
    if (s.phase === 'setup' && !s.seats.includes(p) && s.seats.length < MAX) s.seats.push(p);
  },
  /** Його аркуші лишаються в показі, а ланцюжки, що мали б прийти до нього, йдуть повз. На першій фразі ланцюжка ще немає: коло стискається. */
  leave(s, p, ctx) {
    if (!s.seats.includes(p)) return;
    s.seats = s.seats.filter((x) => x !== p);
    delete s.made[p];
    if (s.phase !== 'play') return;
    if (s.seats.length < 2) return finish(s);
    if (s.step === 0) {
      s.order = s.order.filter((x) => x !== p);
      s.chains.pop();
      s.votes.pop();
      s.steps = Math.min(s.order.length, MAX_STEPS);
    }
    settle(s, ctx);
  },
  away(s, _p, ctx) {
    if (s.phase === 'play') settle(s, ctx);
  },
  restore(s, memory) {
    memory.usedIdeas ??= (s as State & { used?: string[] }).used;   // стан з часів, коли роздане пам’ятала сесія
  },
  playing: (s) => s.phase === 'play' || s.phase === 'show',
  result(s) {
    if (s.phase !== 'over' || !s.over) return null;
    const { players, winners, hearts } = s.over, sums = [...new Set(players.map((p) => hearts[p]))].sort((a, b) => b - a);
    return { players: [...players], winners: [...winners], placements: winners.length ? sums.map((n) => players.filter((p) => hearts[p] === n)) : undefined };
  },
};
