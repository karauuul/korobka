// Кодові імена: правила, стани, проєкція (spec v1 5.2–5.7, 5.10; v2 1.5, 4.6). Лише сервер.
// Коди відмов: тип Code у types.ts. Хост-дії перевіряються через ctx.hostId.
import { z } from 'zod';
import { GameError, type Ctx, type GameDef, type Memory, type PlayerId } from '../types.ts';
import { GAMES } from '../meta.ts';
import { ownEm, wordEm } from '../../shared/fit.ts';
import { cleanText } from '../../shared/text.ts';
import { clueError, similarOnBoard } from './clue.ts';
import * as duo from './duo.ts';
import { ADD_CHARS } from './own.ts';
import { blockers } from './ready.ts';
import { TWINS, WORDS, ownWord } from './words.ts';
import type { Action, Code, Key, LogEvent, Over, Seat, State, Team, View } from './types.ts';

const zTeam = z.enum(['a', 'b']);
const zRole = z.enum(['captain', 'guesser']);
const zCard = z.number().int().min(0).max(24);
const zTurn = z.number().int().min(0);
const zPlayer = z.string().min(1).max(64);

const action: z.ZodType<Action> = z.union([
  z.object({ type: z.literal('seat'), team: z.null() }),
  z.object({ type: z.literal('seat'), team: zTeam, role: zRole }),
  z.object({ type: z.literal('shuffle') }),
  z.object({ type: z.literal('setRole'), player: zPlayer, team: z.null() }),
  z.object({ type: z.literal('setRole'), player: zPlayer, team: zTeam, role: zRole }),
  z.object({ type: z.literal('start') }),
  z.object({ type: z.literal('timer'), sec: z.union([z.literal(0), z.literal(60), z.literal(90), z.literal(120)]) }),
  z.object({ type: z.literal('clue'), word: z.string().max(100), number: z.union([z.number().int().min(0).max(9), z.literal('inf')]), targets: z.array(zCard).max(9) }),
  z.object({ type: z.literal('mark'), card: zCard.nullable() }),
  z.object({ type: z.literal('reveal'), card: zCard, turn: zTurn }),
  z.object({ type: z.literal('endTurn'), turn: zTurn }),
  z.object({ type: z.literal('endGame') }),
  z.object({ type: z.literal('rematch') }),
  z.object({ type: z.literal('toSetup') }),
  // пакетом: вставлений список однією дією, бо дія на слово впиралась у ліміт частоти сокета. Разом до 400 знаків, як поле
  // панелі: навіть зі знаками, які JSON пише \uXXXX (6 байтів), пакет менший за 16 KB
  z.object({ type: z.literal('addWords'), words: z.array(z.string().max(32)).min(1).max(200).refine((ws) => ws.join('').length <= ADD_CHARS) }),
  z.object({ type: z.literal('dropWord'), word: z.string().max(40) }),
]);

export { blockers, WORDS };

const MAX = GAMES.codenames.max;
const TEAMS: Team[] = ['a', 'b'];
const other = (t: Team): Team => (t === 'a' ? 'b' : 'a');

function need(ok: unknown, code: Code): asserts ok {
  if (!ok) throw new GameError(code);
}
const set = (s: State, patch: Partial<State>) => Object.assign(s, patch);

function shuffled<T>(xs: readonly T[], rng: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Скільки слів компанії найбільше на одному полі: третина. */
export const OWN_SHARE = 8;

const PAIRS = new Set(TWINS.flatMap(([a, b]) => [`${a} ${b}`, `${b} ${a}`]));

/** Двійники на одному полі: спільні перші 4 літери; коротше слово з 3–4 літер, що ділить з іншим перші 3 (сани, санки; куб, кубик);
 *  пари TWINS, де спільний початок ще коротший (гора, гірка). */
export function twins(a: string, b: string): boolean {
  let p = 0;
  while (p < 4 && p < a.length && a[p] === b[p]) p++;
  return p === 4 || (p === 3 && Math.min(a.length, b.length) <= 4) || PAIRS.has(`${a} ${b}`);
}

/**
 * 25 слів без повторів за вечір і без двійників (twins). Забракло: пам’ять вечора очищується.
 * `own`: слова компанії, спершу до OWN_SHARE з них, решту дає словник; тоді поле перемішується, щоб свої не стояли першими.
 */
export function pickWords(words: readonly string[], memory: Memory, rng: () => number, own: readonly string[] = []): string[] {
  const mine = new Set(own);
  for (let attempt = 0; attempt < 2; attempt++) {
    const used = new Set(memory.usedWords);
    const picked: string[] = [];
    let taken = 0;
    for (const w of [...shuffled(own.filter((x) => !used.has(x)), rng), ...shuffled(words.filter((x) => !used.has(x) && !mine.has(x)), rng)]) {
      if ((mine.has(w) && taken >= OWN_SHARE) || picked.some((x) => twins(x, w))) continue;
      picked.push(w);
      if (mine.has(w)) taken++;
      if (picked.length === 25) {
        memory.usedWords.push(...picked);
        return taken ? shuffled(picked, rng) : picked;
      }
    }
    memory.usedWords = [];
  }
  throw new Error('словник замалий для поля');
}

// seats приходить з JSON, тож id з дії шукаємо лише серед власних ключів (не __proto__)
const seatOf = (s: State, p: PlayerId): Seat | null | undefined => (Object.hasOwn(s.seats, p) ? s.seats[p] : undefined);
const seated = (s: State) => Object.values(s.seats).filter((x) => x !== null).length;
const captainOf = (s: State, t: Team) => Object.keys(s.seats).find((p) => s.seats[p]?.team === t && s.seats[p]?.role === 'captain');
const found = (s: State, t: Team) => s.board.filter((x) => x.by !== null && x.key === t).length;
const total = (s: State, t: Team) => (s.board.length === 0 ? 0 : t === s.first ? 9 : 8);

/** Хто на зв’язку для правил (ctx.members[].online: сокет або grace): лише вони роблять стіл готовим до start і rematch. */
const live = (ctx: Ctx) => {
  const on = new Set(ctx.members.filter((m) => m.online).map((m) => m.id));
  return (p: PlayerId) => on.has(p);
};

/** Хто підказував за вечір; записи пам’яті до появи поля його не мають. */
const captained = (m: Memory) => (m.captained ??= []);
const noteCaptain = (m: Memory, p: PlayerId) => { if (!captained(m).includes(p)) captained(m).push(p); };

const TRIES = 8;   // скільки випадкових розсадок порівнює seatAll

/**
 * Перші MAX порівну у дві команди, решта дивляться. Капітани насамперед з тих, хто ще не підказував за вечір
 * (усі вже підказували: коло вечора починається знову). Серед TRIES випадкових розсадок береться та,
 * де суми перемог команд найближчі.
 */
function seatAll(s: State, ids: PlayerId[], ctx: Ctx) {
  const { rng, memory } = ctx;
  for (const p of Object.keys(s.seats)) s.seats[p] = null;
  for (const p of ids) {
    s.seats[p] = null;
    if (!s.order.includes(p)) s.order.push(p);
  }
  const table = ids.slice(0, MAX);
  // усі за столом уже підказували: коло починається знову. Пам’ять вечора тут не чіпаємо (розсадка буває й для одного,
  // хто зайшов у кімнату першим): її скидає старт партії (newMatch)
  const rest = table.filter((p) => !captained(memory).includes(p));
  const fresh = rest.length ? rest : table;
  const wins = new Map(ctx.members.map((m) => [m.id, m.wins]));
  const odd: Team = rng() < 0.5 ? 'a' : 'b';   // команда, якій дістанеться непарний гравець
  const gapOf = (seq: PlayerId[]) => Math.abs(seq.reduce((sum, p, j) => sum + (j % 2 === 0 ? 1 : -1) * (wins.get(p) ?? 0), 0));
  let best = [...table], gap = Infinity;   // за столом менше двох: рівняти нічого, капітан один або нікого
  for (let i = 0; i < TRIES && gap > 0 && table.length >= 2; i++) {
    // перші двоє стають капітанами: спершу свіжі, одного свіжого доповнює будь-хто
    const caps = shuffled(fresh, rng).slice(0, 2);
    const [c0, c1, ...rest] = [...caps, ...shuffled(table.filter((p) => !caps.includes(p)), rng)];
    // обидва боки для пари капітанів, перший навмання: інакше єдиний свіжий завжди йшов би в більшу команду, зокрема при рівних сумах
    const both = [[c0, c1, ...rest], [c1, c0, ...rest]];
    for (const seq of rng() < 0.5 ? both : both.reverse()) {
      const diff = gapOf(seq);
      if (diff < gap) [best, gap] = [seq, diff];
    }
  }
  best.forEach((p, i) => {
    s.seats[p] = { team: i % 2 === 0 ? odd : other(odd), role: i < 2 ? 'captain' : 'guesser' };
  });
}

const log = (s: State, e: LogEvent) => s.log.push({ n: ++s.logN, ...e });

function toSetup(s: State) {
  // замінений капітан дивився лише до кінця партії: далі він без місця, як новенький (sitLate, join)
  for (const p of s.exCaptains) if (s.seats[p] === null) delete s.seats[p];
  set(s, { touched: true, phase: 'setup', board: [], maxEm: 0, clues: [], marks: {}, over: null, exCaptains: [], log: [], guessesLeft: null, guessesMade: 0, duo: null });
}

/** Новенький сідає в меншу команду (при рівності в сині): у підготовці перший у команді підказує, у грі лише відгадують. */
function sit(s: State, p: PlayerId) {
  s.seats[p] = null;
  if (!s.order.includes(p)) s.order.push(p);
  if (s.exCaptains.includes(p) || seated(s) >= MAX) return;
  const size = (t: Team) => Object.values(s.seats).filter((x) => x?.team === t).length;
  const team: Team = size('a') < size('b') ? 'a' : 'b';
  s.seats[p] = { team, role: s.phase === 'setup' && captainOf(s, team) === undefined ? 'captain' : 'guesser' };
}

/** Хто зайшов посеред партії двох (join) чи був заміненим капітаном (toSetup), є в order, а місця не має: у підготовці він сідає, як кожен новенький. null (сам обрав
 *  дивитися) лишається. Хто зараз не на зв’язку, сяде, коли повернеться (join). */
const sitLate = (s: State, ctx: Ctx) => { for (const p of s.order.filter(live(ctx))) if (seatOf(s, p) === undefined) sit(s, p); };

function newMatch(s: State, ctx: Ctx) {
  const words = pickWords(WORDS, ctx.memory, ctx.rng, ctx.memory.words);
  const keys = shuffled<Key>([...Array<Key>(9).fill(s.first), ...Array<Key>(8).fill(other(s.first)), ...Array<Key>(7).fill('n'), 'x'], ctx.rng);
  set(s, {
    phase: 'clue', team: s.first, turn: s.turn + 1, guessesLeft: null, guessesMade: 0, clues: [], marks: {}, over: null, log: [],
    board: words.map((word, i) => ({ word, key: keys[i], by: null, clue: null })),
    // слова компанії з запасом на округлення гліфів (ownEm), один кегль на все поле
    maxEm: Math.ceil(Math.max(...words.map((w) => (ctx.memory.words?.includes(w) ? ownEm(w) : wordEm(w)))) * 1000) / 1000,
    exCaptains: TEAMS.map((t) => captainOf(s, t)).filter((p) => p !== undefined),
  });
  if (seated(s) === 2) return duo.deal(s, shuffled(duo.PAIRS, ctx.rng));   // підказують обоє, тож коло вечора не рахуємо
  const table = Object.keys(s.seats).filter((p) => s.seats[p]);
  if (table.every((p) => captained(ctx.memory).includes(p))) ctx.memory.captained = [];   // коло вечора пройдено
  for (const p of s.exCaptains) noteCaptain(ctx.memory, p);
}

function passTurn(s: State) {
  set(s, { team: other(s.team), phase: 'clue', turn: s.turn + 1, marks: {}, guessesLeft: null, guessesMade: 0 });
  log(s, { kind: 'turn', team: s.team });
}

function finish(s: State, winner: Team | null, reason: Over['reason']) {
  const players = Object.keys(s.seats).filter((p) => s.seats[p]);
  set(s, { phase: 'over', over: { winner, reason, players, teams: Object.fromEntries(players.map((p) => [p, s.duo ? 'b' : s.seats[p]!.team])) }, marks: {} });
  log(s, { kind: 'over', winner, reason });
}

/** Капітан кожної команди переходить до наступного в order гравця тієї самої команди (spec 5.7). */
function rotateCaptains(s: State) {
  for (const t of TEAMS) {
    const team = s.order.filter((p) => seatOf(s, p)?.team === t);
    if (!team.length) continue;
    const next = team[(team.findIndex((p) => s.seats[p]?.role === 'captain') + 1) % team.length];
    for (const p of team) s.seats[p] = { team: t, role: p === next ? 'captain' : 'guesser' };
  }
}

/** Дія й відмітка часу: щойно почалась нова фаза ходу (підказка чи відгадування), її початок стає turnAt для відліку таймера. */
function act(s: State, by: PlayerId, a: Action, ctx: Ctx): void {
  const was = `${s.phase}:${s.turn}`;
  apply(s, by, a, ctx);
  if (`${s.phase}:${s.turn}` !== was && (s.phase === 'clue' || s.phase === 'guess')) s.turnAt = ctx.now;
}

function apply(s: State, by: PlayerId, a: Action, ctx: Ctx): void {
  const host = () => need(by === ctx.hostId, 'NOT_HOST');
  const phase = (...ps: State['phase'][]) => need(ps.includes(s.phase), 'PHASE');
  const guesser = () => {
    const me = seatOf(s, by);
    if (s.duo) return need(duo.guesses(s, me?.team), 'NOT_YOUR_TURN');
    need(me?.team === s.team && me.role === 'guesser', 'NOT_YOUR_TURN');
  };

  switch (a.type) {
    case 'seat': {
      phase('setup');
      s.touched = true;
      if (a.team === null) {
        s.seats[by] = null;
        return;
      }
      const cap = captainOf(s, a.team);
      need(a.role !== 'captain' || cap === undefined || cap === by, 'SEAT_TAKEN');
      need(seatOf(s, by) || seated(s) < MAX, 'TABLE_FULL');
      s.seats[by] = { team: a.team, role: a.role };
      if (!s.order.includes(by)) s.order.push(by);
      return;
    }
    case 'shuffle':
      host(); phase('setup');
      s.touched = true;
      return seatAll(s, ctx.members.filter((m) => m.online).map((m) => m.id), ctx);
    case 'setRole': {
      host(); phase('setup', 'clue', 'guess');
      need(!s.duo, 'PHASE');   // удвох місця не міняються: ключ у кожного свій
      const cur = seatOf(s, a.player);
      need(cur !== undefined, 'NO_PLAYER');
      s.touched = true;
      const inGame = s.phase !== 'setup';
      if (a.team !== null) {
        need(!inGame || a.role === 'captain' || !s.exCaptains.includes(a.player), 'SAW_KEY');
        need(cur || seated(s) < MAX, 'TABLE_FULL');
      }
      delete s.marks[a.player];
      if (a.team === null) {
        s.seats[a.player] = null;
        return;
      }
      if (a.role === 'captain') {
        const old = captainOf(s, a.team);
        // у грі колишній капітан бачив ключ, тож до кінця партії дивиться
        if (old !== undefined && old !== a.player) s.seats[old] = inGame ? null : { team: a.team, role: 'guesser' };
        if (inGame && !s.exCaptains.includes(a.player)) s.exCaptains.push(a.player);
        if (inGame) noteCaptain(ctx.memory, a.player);
      }
      s.seats[a.player] = { team: a.team, role: a.role };
      return;
    }
    case 'timer':
      host(); phase('setup');
      s.timer = a.sec;
      return;
    case 'start': {
      host(); phase('setup');
      const [blocker] = blockers(s.seats, live(ctx));
      if (blocker) throw new GameError(blocker);
      return newMatch(s, ctx);
    }
    case 'clue': {
      phase('clue');
      need(by === captainOf(s, s.team), 'NOT_YOUR_TURN');
      const code = clueError(a.word, s.board.filter((x) => x.by === null).map((x) => x.word));
      if (code) throw new GameError(code);
      need(new Set(a.targets).size === a.targets.length && a.targets.every((i) => s.board[i].by === null), 'BAD_TARGETS');
      const word = cleanText(a.word);
      const similar = similarOnBoard(word, s.board.filter((x) => x.by === null).map((x) => x.word));
      s.clues.push({ team: s.team, word, number: a.number, targets: a.targets, by, similar });
      set(s, { phase: 'guess', guessesLeft: s.duo || a.number === 0 || a.number === 'inf' ? null : a.number + 1, guessesMade: 0, marks: {} });
      log(s, { kind: 'clue', team: s.team, word, number: a.number });
      return;
    }
    case 'mark':
      phase('guess'); guesser();
      if (a.card === null) {
        delete s.marks[by];
        return;
      }
      need(s.duo ? duo.open(s, seatOf(s, by)!.team, a.card) : s.board[a.card].by === null, 'REVEALED');
      s.marks[by] = a.card;
      return;
    case 'reveal': {
      need(a.turn === s.turn, 'STALE');   // раніше за фазу: тап після зміни ходу завжди STALE
      phase('guess'); guesser();
      const tile = s.board[a.card];
      if (tile.by !== null) return;      // подвійний тап: no-op
      if (s.duo) {
        const end = duo.guess(s, by, seatOf(s, by)!.team, a.card);
        return end ? finish(s, end.winner, end.reason) : undefined;
      }
      tile.by = by;
      tile.clue = s.clues.length - 1;
      s.guessesMade++;
      for (const p of Object.keys(s.marks)) if (s.marks[p] === a.card) delete s.marks[p];
      log(s, { kind: 'reveal', card: a.card, by });
      const opp = other(s.team);
      if (tile.key === 'x') return finish(s, opp, 'black');
      if (tile.key === s.team) {
        if (found(s, s.team) === total(s, s.team)) return finish(s, s.team, 'all');
        if (s.guessesLeft !== null && --s.guessesLeft === 0) passTurn(s);
        return;
      }
      if (tile.key === opp && found(s, opp) === total(s, opp)) return finish(s, opp, 'gift');
      return passTurn(s);
    }
    case 'endTurn':
      need(a.turn === s.turn, 'STALE');
      phase('guess'); guesser();
      need(!s.duo?.sudden, 'PHASE');
      need(s.guessesMade > 0, 'NEED_FIRST_GUESS');
      return s.duo ? duo.pass(s) : passTurn(s);
    case 'endGame':
      host(); phase('clue', 'guess');
      return finish(s, null, 'ended');
    case 'rematch': {
      host(); phase('over');
      const pair = !!s.duo;
      rotateCaptains(s);
      s.first = other(s.first);
      toSetup(s);
      if (!pair) sitLate(s, ctx);
      // інакше лобі зі збереженими місцями і причиною. Від великого столу лишилось двоє: теж лобі, гра вдвох починається з «Почати»
      if (blockers(s.seats, live(ctx)).length === 0 && pair === (seated(s) === 2)) newMatch(s, ctx);
      else sitLate(s, ctx);
      return;
    }
    case 'toSetup':
      host(); phase('over');
      s.first = other(s.first);
      toSetup(s);
      sitLate(s, ctx);
      return;
    // слова компанії правляться в лобі; живуть у пам’яті кімнати, стан тримає копію для view
    // пакет: кожне слово окремо, годяться додаються, решта мовчки ні. Клієнт сам знає, що надіслав:
    // відхилене те, чого після знімка з rev цієї дії немає в списку (формат і ширину він перевіряє заздалегідь тим самим own.ts)
    case 'addWords': {
      host(); phase('setup');
      const own = [...(ctx.memory.words ?? [])];
      for (const w of a.words) {
        const r = ownWord(w, own);
        if ('word' in r) own.push(r.word);
      }
      s.words = ctx.memory.words = own;
      return;
    }
    case 'dropWord':
      host(); phase('setup');
      s.words = ctx.memory.words = (ctx.memory.words ?? []).filter((w) => w !== a.word);
      return;
  }
}

function view(s: State, viewer: PlayerId | null, spectator?: () => View): View {
  const me = viewer === null ? null : seatOf(s, viewer) ?? null;
  const over = s.phase === 'over';
  const captain = me?.role === 'captain';
  const table = spectator?.();
  const common = table ?? {
    phase: s.phase,
    seats: structuredClone(s.seats), order: [...s.order], exCaptains: [...s.exCaptains],
    maxEm: s.maxEm,
    first: s.first, team: s.team, turn: s.turn,
    guessesLeft: s.guessesLeft, guessesMade: s.guessesMade,
    marks: { ...s.marks },
    found: { a: found(s, 'a'), b: found(s, 'b') }, total: { a: total(s, 'a'), b: total(s, 'b') },
    startBlockers: blockers(s.seats),   // без присутності (view її не бачить): лобі звіряє ті самі місця з room.members
    over: s.over && structuredClone(s.over),
    log: structuredClone(s.log),
    words: [...(s.words ?? [])],
    timer: s.timer ?? 0,
    deadline: (s.timer ?? 0) > 0 && (s.phase === 'clue' || s.phase === 'guess') && s.turnAt ? s.turnAt + s.timer * 1000 : null,
  };
  const v: View = {
    ...common, me: me && { ...me }, duo: null,
    board: table && (!captain || over) ? table.board
      : s.board.map((t) => ({ word: t.word, key: over || captain || t.by !== null ? t.key : null, by: t.by, clue: t.clue })),
    // Колишній капітан також бачить власні задуми, тому перевіряємо автора, а не поточну роль.
    clues: table && (over || !s.clues.some(c => c.by === viewer)) ? table.clues
      : s.clues.map((c) => ({ team: c.team, word: c.word, number: c.number, by: c.by, similar: c.similar ?? null, targets: over || c.by === viewer ? [...c.targets] : null })),
  };
  return s.duo ? duo.duoView(s, me && me.team, v) : v;
}

export const codenames: GameDef<State, Action, View> = {
  id: 'codenames',
  action,
  init(members, ctx) {
    const s: State = {
      phase: 'setup', seats: {}, order: [], exCaptains: [], board: [], maxEm: 0,
      first: ctx.rng() < 0.5 ? 'a' : 'b', team: 'a', turn: 0, guessesLeft: null, guessesMade: 0,
      clues: [], marks: {}, over: null, log: [], logN: 0, words: [...(ctx.memory.words ?? [])], timer: 0, turnAt: 0, touched: false, duo: null,
    };
    seatAll(s, members, ctx);
    return s;
  },
  act,
  view,
  /** Хто вже був і дивиться, лишається глядачем; решта сідає (sit). */
  join(s, p, ctx) {
    if (seatOf(s, p) !== undefined) return;
    if (s.duo) {   // партію двох (і її підсумки) новенький дивиться, місце дістане з наступною підготовкою (sitLate)
      if (!s.order.includes(p)) s.order.push(p);
      return;
    }
    // хто сидить, але зараз не на зв’язку (рестарт сервера, обрив): їхні місця чекають на них, тож стіл наново не розсаджуємо,
    // інакше вони повернулись би глядачами (join для них нічого не робить), а start не набрав би гравців
    const on = live(ctx), away = Object.keys(s.seats).some((x) => s.seats[x] && !on(x));
    // підготовка, якої ще ніхто не чіпав: стіл розсаджується наново з усіма, хто на зв’язку, тож перша партія має те саме,
    // що давав запуск (рівні суми перемог, свіжі в ролі тих, хто підказує), і тому, хто керує, не треба знати про «Перемішати»
    if (s.phase === 'setup' && !s.touched && !away) {
      const ids = new Set([...ctx.members.filter((m) => m.online).map((m) => m.id), p]);
      return seatAll(s, [...ids].filter((id) => id === p || Object.hasOwn(s.seats, id)), ctx);
    }
    sit(s, p);
  },
  leave(s, p) {
    if (s.duo && s.phase !== 'over' && seatOf(s, p)) finish(s, null, 'ended');   // удвох без одного грати нікому
    delete s.seats[p];
    delete s.marks[p];
    s.order = s.order.filter((x) => x !== p);
  },
  /** Сесія з часів до captained: хто бачив ключ у поточній партії, той уже підказував. До будь-якого шляху, що стирає exCaptains (toSetup, game.end). */
  restore(s, memory) {
    memory.captained ??= [...s.exCaptains];
    s.words ??= [...(memory.words ?? [])];   // сесія з часів до слів компанії
    s.timer ??= 0;                           // і до таймера ходу
    s.turnAt ??= 0;
    s.duo ??= null;                          // і до гри вдвох
    s.touched ??= true;                      // розсадку старої сесії вже бачили: наново не розсаджуємо
  },
  playing: (s) => s.phase === 'clue' || s.phase === 'guess',
  result(s) {
    if (s.phase !== 'over' || !s.over) return null;
    // ponytail: ?? для сесій, що стояли в over до появи players у SQLite; прибрати, коли таких не лишиться
    const players = s.over.players ?? Object.keys(s.seats).filter((p) => s.seats[p] !== null);
    const { winner, reason } = s.over;
    if (s.duo) return { players, winners: winner ? [...players] : [], reason };   // удвох: виграли обоє або ніхто, команд немає
    // команда, причина й рахунок для стрічки вечора: після over ключ відкритий усім, тож нічого прихованого
    return {
      players, winners: players.filter((p) => (s.over?.teams?.[p] ?? s.seats[p]?.team) === winner),
      team: winner, reason, found: { a: found(s, 'a'), b: found(s, 'b') }, total: { a: total(s, 'a'), b: total(s, 'b') },
    };
  },
};
