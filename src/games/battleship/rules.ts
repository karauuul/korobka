// Морський бій: правила, стани, проєкція (docs/spec-battleship.md). Лише сервер. Коди відмов: Code у types.ts.
import { GameError, type Ctx, type GameDef, type PlayerId } from '../types.ts';
import { GAMES } from '../meta.ts';
import { halo, randomFleet } from './fleet.ts';
import { FLEET, TEAMS, other, type Action, type BoardView, type Code, type LogEvent, type Ship, type State, type Team, type View } from './types.ts';
import { action } from './action.ts';

const MIN = GAMES.battleship.min;
const MAX = GAMES.battleship.max;
/** У команді до половини столу. */
export const TEAM_MAX = MAX / 2;

function need(ok: unknown, code: Code): asserts ok {
  if (!ok) throw new GameError(code);
}

const log = (s: State, e: LogEvent) => s.log.push({ n: ++s.logN, ...e });
const live = (ctx: Ctx) => {
  const on = new Set(ctx.members.filter((m) => m.online).map((m) => m.id));
  return (p: PlayerId) => on.has(p);
};
export const members = (s: Pick<State, 'teams'>, t: Team) => Object.keys(s.teams).filter((p) => s.teams[p] === t);
/** Команда, де менше людей (нарівні перша). */
const lighter = (s: State): Team => (members(s, 'a').length <= members(s, 'b').length ? 'a' : 'b');
/** Сідає в меншу команду, поки за столом є місце. */
const sit = (s: State, p: PlayerId) => { if (!s.teams[p] && Object.keys(s.teams).length < MAX) s.teams[p] = lighter(s); };

const sunkOf = (ships: Ship[], shots: number[]) => {
  const hit = new Set(shots);
  return ships.filter((sh) => sh.every((i) => hit.has(i)));
};

function begin(s: State, ctx: Ctx) {
  const on = live(ctx);
  const seated = Object.keys(s.teams).filter(on);
  need(seated.length >= MIN, 'NEED_PLAYERS');
  need(TEAMS.every((t) => members(s, t).some(on)), 'NEED_TEAM');
  Object.assign(s, {
    phase: 'place', fleets: { a: randomFleet(ctx.rng), b: randomFleet(ctx.rng) }, shots: { a: [], b: [] }, auto: { a: [], b: [] },
    ready: { a: false, b: false }, turn: s.first, last: null, over: null, log: [],
  } satisfies Partial<State>);
  s.n++;
}

function finish(s: State, winner: Team | null, reason: NonNullable<State['over']>['reason']) {
  s.phase = 'over';
  s.over = { winner, players: Object.keys(s.teams), teams: { ...s.teams }, reason };
  s.n++;
  log(s, { kind: 'over', winner });
}

function fire(s: State, by: PlayerId, cell: number) {
  const t = s.turn, target = other(t);
  need(!s.shots[target].includes(cell) && !s.auto[target].includes(cell), 'SHOT_TWICE');
  s.shots[target].push(cell);
  const ship = s.fleets[target].find((sh) => sh.includes(cell)) ?? null;
  const hit = !!ship;
  const sunk = ship && ship.every((i) => s.shots[target].includes(i)) ? [...ship] : null;
  const auto = sunk ? halo(sunk).filter((i) => !s.shots[target].includes(i) && !s.auto[target].includes(i)) : [];
  s.auto[target].push(...auto);
  s.last = { by, team: t, cell, hit, sunk };
  s.n++;
  log(s, { kind: 'shot', by, team: t, cell, hit, sunk, auto });
  if (sunk && sunkOf(s.fleets[target], s.shots[target]).length === s.fleets[target].length) return finish(s, t, 'sunk');
  // влучив: стріляє ще; мимо: хід іншої команди
  if (!hit) {
    s.turn = target;
    s.turns++;
  }
}

function act(s: State, by: PlayerId, a: Action, ctx: Ctx): void {
  const host = () => need(by === ctx.hostId, 'NOT_HOST');
  const phase = (...ps: State['phase'][]) => need(ps.includes(s.phase), 'PHASE');
  const mine = () => {
    const t = s.teams[by];
    need(t, 'NOT_SEATED');
    return t;
  };
  switch (a.type) {
    case 'team': {
      phase('setup', 'over');
      if (s.teams[by] === a.team) return;
      need(members(s, a.team).length < TEAM_MAX, 'TEAM_FULL');
      need(s.teams[by] || Object.keys(s.teams).length < MAX, 'TEAM_FULL');
      // переходить у кінець порядку: ключ видаляється й додається знову
      delete s.teams[by];
      s.teams[by] = a.team;
      return;
    }
    case 'mix': {
      host(); phase('setup');
      const ids = Object.keys(s.teams);
      for (let i = ids.length - 1; i > 0; i--) {
        const j = Math.floor(ctx.rng() * (i + 1));
        [ids[i], ids[j]] = [ids[j], ids[i]];
      }
      s.teams = Object.fromEntries(ids.map((p, i) => [p, TEAMS[i % 2]]));
      return;
    }
    case 'first':
      host(); phase('setup');
      s.first = a.team;
      return;
    case 'start':
      host(); phase('setup');
      return begin(s, ctx);
    case 'shuffle': {
      phase('place');
      const t = mine();
      need(!s.ready[t], 'READY');
      s.fleets[t] = randomFleet(ctx.rng);
      return;
    }
    case 'ready': {
      phase('place');
      const t = mine();
      if (s.ready[t] === a.on) return;
      s.ready[t] = a.on;
      if (a.on) log(s, { kind: 'ready', team: t });
      if (s.ready.a && s.ready.b) {
        s.phase = 'fire';
        s.n++;
        s.turns++;
        log(s, { kind: 'fire' });
      }
      return;
    }
    case 'fire': {
      phase('fire');
      need(a.n === s.n, 'STALE');
      need(mine() === s.turn, 'NOT_YOUR_TURN');
      return fire(s, by, a.cell);
    }
    case 'skip':
      // аварійне: команда, на яку чекають, уся не на зв’язку. Розстановка: бій зараз; бій: хід суперникам
      host(); phase('place', 'fire');
      need(a.turns === s.turns, 'STALE');
      if (s.phase === 'place') {
        s.ready = { a: true, b: true };
        s.phase = 'fire';
        log(s, { kind: 'fire' });
      } else s.turn = other(s.turn);
      s.n++;
      s.turns++;
      return;
    case 'endGame':
      host(); phase('place', 'fire');
      return finish(s, null, 'ended');
    case 'rematch': {
      host(); phase('over');
      s.first = other(s.first);
      const on = live(ctx);
      // хто прийшов посеред партії й дивився, сідає тепер
      for (const m of ctx.members) if (m.online) sit(s, m.id);
      if (Object.keys(s.teams).filter(on).length >= MIN && TEAMS.every((t) => members(s, t).some(on))) return begin(s, ctx);
      Object.assign(s, { phase: 'setup', last: null, over: null, log: [] });
      s.n++;
      return;
    }
  }
}

function board(s: State, t: Team, open: boolean): BoardView {
  const ships = s.fleets[t], shots = s.shots[t];
  const all = new Set(ships.flat());
  const sunk = sunkOf(ships, shots);
  const afloat = Array.from({ length: Math.max(...FLEET) + 1 }, () => 0);
  for (const sh of ships) if (!sunk.includes(sh)) afloat[sh.length]++;
  return {
    ships: open ? ships.map((sh) => [...sh]) : null,
    shots: [...shots], hits: shots.filter((i) => all.has(i)), auto: [...s.auto[t]],
    sunk: sunk.map((sh) => [...sh]), afloat, ready: s.ready[t],
  };
}

function view(s: State, viewer: PlayerId | null): View {
  const me = viewer !== null ? s.teams[viewer] ?? null : null;
  const open = (t: Team) => s.phase === 'over' || (me === t && s.phase !== 'setup');
  return {
    phase: s.phase, teams: { ...s.teams }, me, turn: s.turn, first: s.first, n: s.n, turns: s.turns,
    boards: { a: board(s, 'a', open('a')), b: board(s, 'b', open('b')) },
    last: s.last && { ...s.last, sunk: s.last.sunk && [...s.last.sunk] },
    over: s.over && { ...s.over, players: [...s.over.players], teams: { ...s.over.teams } },
    log: s.log.map((e) => ({ ...e })),
  };
}

export const battleship: GameDef<State, Action, View> = {
  id: 'battleship',
  action,
  init(ids) {
    const teams: Record<PlayerId, Team> = {};
    ids.slice(0, MAX).forEach((p, i) => { teams[p] = TEAMS[i % 2]; });
    return {
      phase: 'setup', teams, fleets: { a: [], b: [] }, shots: { a: [], b: [] }, auto: { a: [], b: [] }, ready: { a: false, b: false },
      turn: 'a', first: 'a', n: 0, turns: 0, last: null, over: null, log: [], logN: 0,
    };
  },
  act,
  view,
  /** Новий учасник сідає в меншу команду в лобі й на підсумках, поки є місце. Посеред партії дивиться: інакше той, хто вийшов з
   *  однієї команди й зайшов знову, міг би сісти в другу, уже бачивши її флот. */
  join(s, p) {
    if (s.phase !== 'place' && s.phase !== 'fire') sit(s, p);
  },
  /** Команда, що лишилась без людей посеред партії, закінчує партію без переможця. */
  leave(s, p) {
    if (!s.teams[p]) return;
    delete s.teams[p];
    if ((s.phase === 'place' || s.phase === 'fire') && TEAMS.some((t) => !members(s, t).length)) finish(s, null, 'left');
  },
  playing: (s) => s.phase === 'place' || s.phase === 'fire',
  result(s) {
    if (s.phase !== 'over' || !s.over) return null;
    const { winner, players, teams, reason } = s.over;
    const sunk = (t: Team) => sunkOf(s.fleets[other(t)], s.shots[other(t)]).length;
    return {
      players: [...players], winners: winner ? players.filter((p) => teams[p] === winner) : [], team: winner, reason,
      found: { a: sunk('a'), b: sunk('b') }, total: { a: FLEET.length, b: FLEET.length },
    };
  },
};
