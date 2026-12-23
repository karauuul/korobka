// Бал масок: правила, стани, проєкція (docs/spec-masks.md). Лише сервер.
// Таємне: at (де чия маска), know (що кожен законно знає), peeked (що щойно підгледів Лис). view бере з know лише своє місце,
// тож чи був обмін під столом, не видно ні з чого: обидві гілки дають той самий публічний лог і ту саму проєкцію для всіх, крім того, хто міняв.
import { GameError, type Ctx, type GameDef, type PlayerId } from '../types.ts';
import {
  chairsFor, CLAIM_MS, EARLY_FROM, FINE, GOAL, MASKS, MAX_SEATS, MIN_SEATS, SHOW_MS, START, turnsOf,
  type Action, type Blocker, type Code, type LogEvent, type Mask, type Move, type Need, type OverReason, type Phase, type Purse, type Spot, type State, type View,
} from './types.ts';
import { action } from './action.ts';

const PLAY: Phase[] = ['show', 'turn', 'under', 'claim', 'power'];
/** Маски, що є в кожній партії: Лев дає дукати з банку, Кіт повертає скарбничку в гру. */
const CORE: Mask[] = ['lion', 'cat'];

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

const log = (s: State, e: LogEvent) => s.log.push({ n: ++s.logN, ...e });
const spots = (s: State): Spot[] => [...s.seats, ...s.chairs];
const actor = (s: State) => s.seats[s.active];
const firstRound = (s: State) => s.step < s.seats.length;
/** Що потрібно від власника сили, щоб її застосувати. */
export const needOf = (m: Mask): Need => (m === 'fox' || m === 'hare' ? 'spot' : m === 'raven' ? 'player' : m === 'owl' ? 'guess' : null);
export const blockers = (seated: number): Blocker[] => (seated < MIN_SEATS ? ['NEED_PLAYERS'] : []);

/** Хто на зв’язку (ctx.members[].online): лише вони сідають до партії. */
const live = (ctx: Ctx) => {
  const on = new Set(ctx.members.filter((m) => m.online).map((m) => m.id));
  return (p: PlayerId) => on.has(p);
};

const canSit = (s: State, p: PlayerId) => !s.seats.includes(p) && !s.out?.includes(p) && s.seats.length < MAX_SEATS;

// ---------- дукати ----------

/** Переказ з гаманця в гаманець, не більше, ніж є. Банк безмежний; bank рахує, скільки він видав (збереження в sim). */
function pay(s: State, moves: Move[], from: Purse, to: Purse, want: number) {
  const have = from === 'bank' ? Infinity : from === 'pot' ? s.pot : s.coins[from] ?? 0;
  const n = Math.min(want, have);
  if (n <= 0) return;
  if (from === 'bank') s.bank += n; else if (from === 'pot') s.pot -= n; else s.coins[from] -= n;
  if (to === 'bank') s.bank -= n; else if (to === 'pot') s.pot += n; else s.coins[to] += n;
  moves.push({ from, to, n });
}

// ---------- знання ----------

/** Усі за столом бачать маску на місці x (відкриття, влучна Сова). */
function everyoneSees(s: State, x: Spot) {
  for (const o of s.seats) s.know[o][x] = s.at[x];
}
/** Обмін під столом: same для всіх, крім того, хто міняв. Ніхто інший не знає, що тепер на цих двох місцях. */
function swapUnder(s: State, by: PlayerId, target: Spot, did: boolean) {
  const mine = s.know[by];
  if (did) {
    [s.at[by], s.at[target]] = [s.at[target], s.at[by]];
    [mine[by], mine[target]] = [mine[target], mine[by]];
  }
  for (const o of s.seats) {
    if (o === by) continue;
    s.know[o][by] = null;
    s.know[o][target] = null;
  }
}
/** Полонез Метелика: маска кожного гравця переходить до наступного за столом; що хто знав, переходить разом з маскою. */
function polonaise(s: State) {
  const n = s.seats.length, at = { ...s.at };
  s.seats.forEach((p, i) => { s.at[s.seats[(i + 1) % n]] = at[p]; });
  for (const o of s.seats) {
    const k = { ...s.know[o] };
    s.seats.forEach((p, i) => { s.know[o][s.seats[(i + 1) % n]] = k[p]; });
  }
}

// ---------- партія ----------

function deal(s: State, ctx: Ctx) {
  const n = s.seats.length, chairs = chairsFor(n);
  s.chairs = Array.from({ length: chairs }, (_, i) => `#${i}`);
  const rest = shuffled(MASKS.filter((m) => !CORE.includes(m)), ctx.rng).slice(0, n + chairs - CORE.length);
  s.masks = MASKS.filter((m) => CORE.includes(m) || rest.includes(m));
  const dealt = shuffled(s.masks, ctx.rng);
  s.at = Object.fromEntries(spots(s).map((x, i) => [x, dealt[i]]));
  // показ: кожен бачить усі маски, тож на старті знає все
  s.know = Object.fromEntries(s.seats.map((p) => [p, { ...s.at }]));
  s.peeked = Object.fromEntries(s.seats.map((p) => [p, null]));
  // на великому столі пізні місця виграють частіше (sim: ходять останніми в першому колі й рідше під ударом лідерові), тож перша половина
  // столу від того, хто ходить першим, приходить на бал з дукатом більше
  const k = s.first % n;
  s.coins = Object.fromEntries(s.seats.map((p, i) => [p, START + (n >= EARLY_FROM && (i - k + n) % n < Math.floor(n / 2) ? 1 : 0)]));
  s.bank = Object.values(s.coins).reduce((a, b) => a + b, 0);
  Object.assign(s, {
    pot: 0, limit: turnsOf(s.clock, n), step: 0, active: s.first % n, phase: 'show', turn: s.turn + 1, deadline: ctx.now + SHOW_MS,
    ready: [], under: null, claim: null, power: null, reveal: null, last: null, over: null, log: [],
  } satisfies Partial<State>);
}

/** Лобі після балу: хто зайшов посеред нього, сідає, як кожен новенький. */
function toSetup(s: State, ctx: Ctx) {
  for (const m of ctx.members) if (m.online && canSit(s, m.id)) s.seats.push(m.id);
  Object.assign(s, {
    phase: 'setup', chairs: [], masks: [], at: {}, know: {}, peeked: {}, coins: {}, pot: 0, bank: 0, step: 0, deadline: 0, ready: [],
    under: null, claim: null, power: null, reveal: null, last: null, over: null, log: [],
  } satisfies Partial<State>);
}

function finish(s: State, reason: OverReason) {
  const pool = reason === 'goal' ? s.seats.filter((p) => s.coins[p] >= GOAL) : s.seats;
  const winners = reason === 'ended' ? [] : pool.filter((p) => s.coins[p] === Math.max(...pool.map((q) => s.coins[q])));
  Object.assign(s, { phase: 'over', under: null, claim: null, power: null, over: { reason, winners, players: [...s.seats], coins: { ...s.coins } } } satisfies Partial<State>);
  log(s, { kind: 'over', reason, winners });
}

/** Хід закінчився: кінець балу або наступний за столом. Відкриття й підглянуте лишаються до першої дії наступного. */
function nextTurn(s: State) {
  s.under = s.claim = s.power = null;
  s.step++;
  if (s.seats.some((p) => s.coins[p] >= GOAL)) return finish(s, 'goal');
  if (s.seats.some((p) => s.coins[p] <= 0)) return finish(s, 'broke');
  if (s.step >= s.limit) return finish(s, 'midnight');
  s.active = (s.active + 1) % s.seats.length;
  s.phase = 'turn';
  s.turn++;
  log(s, { kind: 'turn', by: actor(s), step: s.step });
}

/** Перша дія нового ходу гасить відкриття й підглянуте попереднього. */
function fresh(s: State) {
  s.reveal = null;
  for (const p of Object.keys(s.peeked)) s.peeked[p] = null;
}

/** Сила маски m у руках owner. target і guess уже перевірені. Повертає true, якщо хід іде під стіл (Заєць). */
function apply(s: State, owner: PlayerId, claimed: Mask, m: Mask, target: Spot | null, guess: Mask | null): boolean {
  const moves: Move[] = [];
  let hit: boolean | null = null;
  switch (m) {
    case 'lion': {
      const poorest = s.seats.every((p) => s.coins[owner] <= s.coins[p]);
      pay(s, moves, 'bank', owner, poorest ? 3 : 2);
      break;
    }
    case 'sun':
      pay(s, moves, 'bank', owner, 2);
      break;
    case 'peacock': {
      const mine = s.coins[owner];
      for (const p of s.seats) if (p !== owner && s.coins[p] > mine) pay(s, moves, p, owner, 1);
      break;
    }
    case 'cat':
      if (s.pot > 0) pay(s, moves, 'pot', owner, Math.ceil(s.pot / 2)); else pay(s, moves, 'bank', owner, 1);
      break;
    case 'raven':
      pay(s, moves, target!, owner, 2);
      break;
    case 'fox':
      pay(s, moves, 'bank', owner, 2);
      s.peeked[owner] = { spot: target!, mask: s.at[target!] };
      s.know[owner][target!] = s.at[target!];
      break;
    case 'owl':
      hit = s.at[target!] === guess;
      if (hit) {
        pay(s, moves, target!, owner, 3);
        everyoneSees(s, target!);
      } else pay(s, moves, owner, 'pot', 1);
      break;
    case 'parrot':   // Папуга без жодної сили до нього: просто дукат
      pay(s, moves, 'bank', owner, 1);
      break;
    case 'hare':
      pay(s, moves, 'bank', owner, 2);
      break;
    case 'moth':
      pay(s, moves, 'bank', owner, 2);
      polonaise(s);
      break;
  }
  if (m !== 'parrot') s.last = m;
  log(s, { kind: 'power', by: owner, claimed, mask: m, target, guess, hit });
  if (m === 'moth') log(s, { kind: 'polonaise' });
  if (moves.length) log(s, { kind: 'coins', moves });
  if (m !== 'hare') return false;
  s.under = { by: owner, target: target!, kind: 'hare' };
  s.phase = 'under';
  s.turn++;
  log(s, { kind: 'under', by: owner, target: target!, hare: true });
  return true;
}

/** Сила оголошеної маски в руках owner: Папуга бере останню застосовану. Потрібен вибір: фаза power, інакше одразу. */
function claimPower(s: State, owner: PlayerId, claimed: Mask) {
  const m = claimed === 'parrot' ? s.last ?? 'parrot' : claimed;
  if (needOf(m)) {
    Object.assign(s, { phase: 'power', power: { owner, claimed, mask: m }, turn: s.turn + 1 } satisfies Partial<State>);
    return;
  }
  apply(s, owner, claimed, m, null, null);
  nextTurn(s);
}

/** Вікно заперечення закрилось. Ніхто не заперечив: сила тому, хто оголосив, без відкриття. Інакше всі заявники відкривають маски,
 *  справжній власник застосовує силу, самозванці платять штраф у скарбничку (або Сонцю, якщо сила це Сонце). */
function resolve(s: State) {
  const c = s.claim!;
  const n = s.seats.length, at = s.seats.indexOf(c.by);
  const rivals = Array.from({ length: n - 1 }, (_, i) => s.seats[(at + 1 + i) % n]).filter((p) => c.answers[p] === true);
  if (!rivals.length) return claimPower(s, c.by, c.mask);
  const all = [c.by, ...rivals];
  const owner = all.find((p) => s.at[p] === c.mask) ?? null;
  for (const p of all) everyoneSees(s, p);
  s.reveal = { claimed: c.mask, shown: all.map((p) => ({ spot: p, mask: s.at[p] })), owner };
  log(s, { kind: 'reveal', claimed: c.mask, spots: all, owner });
  const m = c.mask === 'parrot' ? s.last ?? 'parrot' : c.mask;
  const to: Purse = owner && m === 'sun' ? owner : 'pot';
  const moves: Move[] = [];
  for (const p of all) if (p !== owner) pay(s, moves, p, to, FINE);
  if (moves.length) log(s, { kind: 'coins', moves });
  if (owner) return claimPower(s, owner, c.mask);
  nextTurn(s);
}

function act(s: State, by: PlayerId, a: Action, ctx: Ctx): void {
  const host = () => need(by === ctx.hostId, 'NOT_HOST');
  const phase = (...ps: Phase[]) => need(ps.includes(s.phase), 'PHASE');
  const stale = (t: number) => need(t === s.turn, 'STALE');
  const mover = () => need(actor(s) === by, 'NOT_YOUR_TURN');
  const spot = (x: Spot, self: PlayerId) => need(x !== self && spots(s).includes(x), 'BAD_TARGET');
  const player = (x: Spot, self: PlayerId) => need(x !== self && s.seats.includes(x), 'BAD_TARGET');

  switch (a.type) {
    case 'seat':
    case 'place': {
      phase('setup');
      const p = a.type === 'seat' ? by : a.player;
      if (a.type === 'place') {
        host();
        need(ctx.members.some((m) => m.id === p), 'NO_PLAYER');
      }
      if (!a.sit) {
        s.seats = s.seats.filter((x) => x !== p);
        if (!s.out?.includes(p)) s.out = [...s.out ?? [], p];
        return;
      }
      if (s.seats.includes(p)) return;
      need(s.seats.length < MAX_SEATS, 'TABLE_FULL');
      s.seats.push(p);
      if (s.out) s.out = s.out.filter((x) => x !== p);
      return;
    }
    case 'clock':
      host(); phase('setup');
      s.clock = a.start;
      return;
    case 'start': {
      host(); phase('setup');
      const on = live(ctx);
      const table = s.seats.filter(on);
      const [b] = blockers(table.length);
      if (b) throw new GameError(b);
      s.seats = shuffled(table, ctx.rng);
      s.first = 0;
      return deal(s, ctx);
    }
    case 'ready':
      phase('show');
      need(s.seats.includes(by), 'NOT_SEATED');
      if (!s.ready.includes(by)) s.ready.push(by);
      if (s.seats.every((p) => s.ready.includes(p))) begin(s);
      return;
    case 'flip':
      stale(a.turn); phase('show');
      need(ctx.now >= s.deadline, 'TOO_EARLY');
      return begin(s);
    case 'peek':
      stale(a.turn); phase('turn'); mover();
      fresh(s);
      s.know[by][by] = s.at[by];
      log(s, { kind: 'peek', by });
      return nextTurn(s);
    case 'under':
      stale(a.turn); phase('turn'); mover(); spot(a.target, by);
      fresh(s);
      Object.assign(s, { phase: 'under', under: { by, target: a.target, kind: 'swap' }, turn: s.turn + 1 } satisfies Partial<State>);
      log(s, { kind: 'under', by, target: a.target, hare: false });
      return;
    case 'swap': {
      stale(a.turn); phase('under');
      const u = s.under!;
      need(u.by === by, 'NOT_YOUR_TURN');
      swapUnder(s, by, u.target, a.did === 1);
      s.reveal = null;   // заперечений Заєць: відкриті лиця вже могли помінятися (гасне в обох гілках, інакше це видало б обмін)
      log(s, { kind: 'swap', by, target: u.target, hare: u.kind === 'hare' });
      return nextTurn(s);
    }
    case 'claim':
      stale(a.turn); phase('turn'); mover();
      need(!firstRound(s), 'FIRST_ROUND');
      need(s.masks.includes(a.mask), 'BAD_MASK');
      fresh(s);
      Object.assign(s, { phase: 'claim', claim: { by, mask: a.mask, deadline: ctx.now + CLAIM_MS, answers: {} }, turn: s.turn + 1 } satisfies Partial<State>);
      log(s, { kind: 'claim', by, mask: a.mask });
      return;
    case 'answer': {
      stale(a.turn); phase('claim');
      const c = s.claim!;
      need(s.seats.includes(by) && by !== c.by, 'NOT_SEATED');
      need(c.answers[by] === undefined, 'ANSWERED');
      c.answers[by] = a.contest;
      log(s, { kind: 'answer', by, contest: a.contest });
      if (s.seats.every((p) => p === c.by || c.answers[p] !== undefined)) resolve(s);
      return;
    }
    case 'close':
      stale(a.turn); phase('claim');
      need(ctx.now >= s.claim!.deadline, 'TOO_EARLY');
      return resolve(s);
    case 'power': {
      stale(a.turn); phase('power');
      const p = s.power!;
      need(p.owner === by, 'NOT_YOUR_TURN');
      const k = needOf(p.mask);
      if (k === 'spot') spot(a.target ?? '', by);
      else player(a.target ?? '', by);
      if (k === 'guess') need(a.guess !== null && s.masks.includes(a.guess), 'BAD_MASK');
      if (!apply(s, by, p.claimed, p.mask, a.target, k === 'guess' ? a.guess : null)) nextTurn(s);
      return;
    }
    case 'skip':
      // той, хто керує, знімає хід, що завис (хтось відійшов): без відкриття й без сили; вікно заперечення закривається, як за часом
      host(); stale(a.turn); phase('turn', 'under', 'claim', 'power');
      if (s.phase === 'claim') return resolve(s);
      fresh(s);
      log(s, { kind: 'skip', by: s.phase === 'under' ? s.under!.by : s.phase === 'power' ? s.power!.owner : actor(s) });
      return nextTurn(s);
    case 'endGame':
      host(); phase(...PLAY);
      return finish(s, 'ended');
    case 'rematch': {
      host(); phase('over');
      const on = live(ctx);
      const table = s.seats.filter(on);
      if (blockers(table.length).length) {
        s.seats = table;
        return toSetup(s, ctx);
      }
      s.seats = table;
      s.first = (s.first + 1) % table.length;
      return deal(s, ctx);
    }
    case 'toSetup':
      host(); phase('over');
      return toSetup(s, ctx);
  }
}

function begin(s: State) {
  Object.assign(s, { phase: 'turn', active: s.first % s.seats.length, turn: s.turn + 1, ready: [] } satisfies Partial<State>);
  log(s, { kind: 'turn', by: actor(s), step: 0 });
}

function view(s: State, viewer: PlayerId | null): View {
  const me = viewer !== null && s.seats.includes(viewer);
  const playing = PLAY.includes(s.phase);
  const p = s.power;
  return {
    phase: s.phase, seats: [...s.seats], chairs: [...s.chairs], masks: [...s.masks],
    me, you: me ? viewer : null,
    mine: me && playing ? s.know[viewer!]?.[viewer!] ?? null : null,
    faces: s.phase === 'show' || s.phase === 'over' ? { ...s.at } : null,
    coins: { ...s.coins }, pot: s.pot,
    clock: s.clock, limit: s.limit, step: s.step,
    active: playing && s.phase !== 'show' ? actor(s) : null, turn: s.turn, firstRound: playing && firstRound(s),
    deadline: s.phase === 'show' ? s.deadline : s.phase === 'claim' ? s.claim!.deadline : null,
    ready: [...s.ready],
    under: s.under && { ...s.under },
    claim: s.claim && structuredClone(s.claim),
    power: p && { ...p, need: needOf(p.mask) },
    reveal: s.reveal && structuredClone(s.reveal),
    peek: me && s.peeked[viewer!] ? { ...s.peeked[viewer!]! } : null,
    last: s.last,
    over: s.over && structuredClone(s.over),
    log: s.log.map((e) => (e.kind === 'coins' ? { ...e, moves: e.moves.map((m) => ({ ...m })) } : { ...e })),
    startBlockers: blockers(s.seats.length),
  };
}

export const masks: GameDef<State, Action, View> = {
  id: 'masks',
  action,
  init(members) {
    const s = {
      phase: 'setup', seats: members.slice(0, MAX_SEATS), chairs: [], masks: [], at: {}, know: {}, peeked: {}, coins: {}, pot: 0, bank: 0,
      clock: 20, limit: 0, step: 0, active: 0, first: 0, turn: 0, deadline: 0, ready: [],
      under: null, claim: null, power: null, reveal: null, last: null, over: null, log: [], logN: 0,
    } satisfies State;
    return s;
  },
  act,
  view,
  /** Новенький у лобі сідає, якщо є місце; посеред партії дивиться до наступної. */
  join(s, p) {
    if (s.phase === 'setup' && canSit(s, p)) s.seats.push(p);
  },
  /** Вихід посеред партії: місце стає порожнім стільцем з тією самою маскою, дукати повертаються в банк. Хід, що на ньому висів, іде далі.
   *  За столом менше трьох: бал закінчується без переможця. */
  leave(s, p) {
    if (s.out) s.out = s.out.filter((x) => x !== p);
    const i = s.seats.indexOf(p);
    if (i < 0) return;
    if (!PLAY.includes(s.phase)) {
      s.seats.splice(i, 1);
      return;
    }
    const chair = `#${s.chairs.length}`;
    s.chairs.push(chair);
    s.at[chair] = s.at[p];
    delete s.at[p];
    delete s.know[p];
    for (const o of s.seats) {
      if (o === p) continue;
      s.know[o][chair] = s.know[o][p];
      delete s.know[o][p];
      const pk = s.peeked[o];
      if (pk?.spot === p) pk.spot = chair;
    }
    delete s.peeked[p];
    s.bank -= s.coins[p] ?? 0;
    delete s.coins[p];
    const a = s.active, mine = a === i;
    s.seats.splice(i, 1);
    s.ready = s.ready.filter((x) => x !== p);
    if (s.reveal) {
      for (const x of s.reveal.shown) if (x.spot === p) x.spot = chair;
      if (s.reveal.owner === p) s.reveal.owner = chair;
      // полонез уже повіз відкриті лиця далі за столом: без цього місця їх не простежити
      if (s.log.findLast((e) => e.kind === 'reveal' || e.kind === 'polonaise')?.kind === 'polonaise') s.reveal = null;
    }
    if (s.under?.target === p) s.under.target = chair;
    log(s, { kind: 'left', by: p, chair });
    const n = s.seats.length;
    if (n < 3) return finish(s, 'ended');
    // хід того, хто пішов, переходить до того, хто сидів після нього: active на крок назад, і nextTurn ступить саме на нього
    s.active = i < a ? a - 1 : mine ? (a - 1 + n) % n : a;
    s.first %= n;
    if (s.phase === 'show') {
      if (s.seats.every((x) => s.ready.includes(x))) begin(s);
      return;
    }
    // оголошення живе до кінця ходу, але розв’язується лише у вікні заперечення: після нього вихід не повторює силу й штрафи
    const open = s.phase === 'claim';
    if ((s.phase === 'turn' && mine) || s.under?.by === p || (open && s.claim?.by === p) || s.power?.owner === p) return nextTurn(s);
    if (open && s.claim) {
      delete s.claim.answers[p];
      const c = s.claim;
      if (s.seats.every((x) => x === c.by || c.answers[x] !== undefined)) resolve(s);
    }
  },
  playing: (s) => PLAY.includes(s.phase),
  result(s) {
    if (s.phase !== 'over' || !s.over) return null;
    const o = s.over;
    const sums = [...new Set(o.players.map((p) => o.coins[p] ?? 0))].sort((a, b) => b - a);
    return {
      players: [...o.players], winners: [...o.winners], reason: o.reason,
      placements: o.reason === 'ended' ? undefined : sums.map((n) => o.players.filter((p) => (o.coins[p] ?? 0) === n)),
    };
  },
};
