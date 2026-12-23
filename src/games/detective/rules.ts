// Змовник (id `detective`): правила, стани, проєкція (spec v1 6.2, 6.3, 6.10; v2 4.6). Лише сервер.
// Відходи від spec (decisions-log 2026-12-05): голоси таємні й одночасні до вердикту, картки детективів до обговорення лежать
// сорочкою (свою бачиш, картки ведучого горілиць). Коди відмов: тип Code у types.ts. Хост-дії через ctx.hostId.
import { GameError, type Ctx, type GameDef, type Outcome, type PlayerId } from '../types.ts';
import { GAMES } from '../meta.ts';
import { cleanWord } from './word.ts';
import {
  HAND, type Action, type Blocker, type CardId, type Code, type Length, type LogEvent, type OverReason,
  type PlayView, type Role, type Round, type State, type View,
} from './types.ts';
import { action } from './action.ts';
import { blockers } from './blockers.ts';
export { blockers };

const MIN = GAMES.detective.min;
const MAX = GAMES.detective.max;

/** Копія даних стану: JSON швидший за structuredClone у Node, а стан і так JSON. */
const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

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

/** Раундів у партії: при 4–5 гравцях кожен веде двічі, у «Короткій» і від 6 гравців раз (spec 6.2). */
export const roundsFor = (n: number, length: Length) => (n <= 5 && length === 'standard' ? 2 * n : n);

/** Причини, чому не почати: гравців за столом (лише ті, хто на зв’язку, коли online дано) і карток у теці. */

const live = (ctx: Ctx) => {
  const on = new Set(ctx.members.filter((m) => m.online).map((m) => m.id));
  return (p: PlayerId) => on.has(p);
};
const canSit = (s: State, p: PlayerId) => !s.seats.includes(p) && !s.out?.includes(p) && s.seats.length < MAX;
/** Хто дивився, бо зайшов посеред партії, сідає, поки є місце. */
const sitLate = (s: State, ctx: Ctx) => { for (const m of ctx.members) if (m.online && canSit(s, m.id)) s.seats.push(m.id); };
const log = (s: State, e: LogEvent) => s.log.push({ n: ++s.logN, ...e });
const inRound = (s: State) => s.phase === 'word' || s.phase === 'play' || s.phase === 'discuss' || s.phase === 'vote';
/** p1..pk: місця після ведучого за годинниковою стрілкою. */
function after(seats: readonly PlayerId[], ap: PlayerId): PlayerId[] {
  const i = seats.indexOf(ap);
  return [...seats.slice(i + 1), ...seats.slice(0, i)];
}
/** Детективи й змовник раунду з черги play: її перша половина (черга завжди p1..pk, ведучий, p1..pk). */
const othersOf = (r: Round) => r.queue.slice(0, (r.queue.length - 1) / 2);

/** Картка з колоди в руку; порожня колода: скид перемішується в неї. Кожна видана картка йде в пам’ять вечора. */
function draw(s: State, p: PlayerId, ctx: Ctx) {
  if (!s.deck.length) {
    s.deck = shuffled(s.discard, ctx.rng);
    s.discard = [];
  }
  const c = s.deck.pop();
  if (c === undefined) return;
  s.hands[p].push(c);
  if (!ctx.memory.seenCards.includes(c)) ctx.memory.seenCards.push(c);
}

function newRound(s: State) {
  if (s.ri >= s.schedule.length) return finish(s, 'done');
  s.r = { ap: s.schedule[s.ri], word: null, conspirator: null, queue: [], qi: 0, plays: [], speaker: 0, voters: [], votes: {} };
  s.phase = 'word';
  s.turn++;
}

function finish(s: State, reason: OverReason) {
  if (s.r) s.discard.push(...s.r.plays.map((p) => p.card));
  s.r = null;
  s.phase = 'over';
  s.over = { reason, players: [...s.seats] };
  s.turn++;
  log(s, { kind: 'over', reason });
}

/** Нова партія з тими, хто сидить: колода з теки (спершу невидані за вечір), по 6 карток, черга ведучих від first. */
function newMatch(s: State, cards: CardId[], first: number, ctx: Ctx) {
  const seen = new Set(ctx.memory.seenCards);
  // видача з кінця масиву: невидані за вечір лежать зверху
  s.deck = [...shuffled(cards.filter((c) => seen.has(c)), ctx.rng), ...shuffled(cards.filter((c) => !seen.has(c)), ctx.rng)];
  s.discard = [];
  s.cards = cards.length;
  s.hands = {};
  s.scores = {};
  s.scoringRounds = {};
  for (const p of s.seats) {
    s.hands[p] = [];
    s.scores[p] = 0;
    s.scoringRounds[p] = 0;
  }
  for (let i = 0; i < HAND; i++) for (const p of s.seats) draw(s, p, ctx);
  const n = s.seats.length;
  s.schedule = Array.from({ length: roundsFor(n, s.length) }, (_, i) => s.seats[(first + i) % n]);
  s.firstAp = s.schedule[0];
  Object.assign(s, { ri: 0, last: null, history: [], over: null, log: [] });
  newRound(s);
}

/** Раунд без очок: картки зі столу в скид, той самий ведучий (чи наступний, якщо цього вже немає в черзі) починає знову. */
function voidRound(s: State) {
  if (s.r) s.discard.push(...s.r.plays.map((p) => p.card));
  s.r = null;
  log(s, { kind: 'void' });
  newRound(s);
}

function toDiscuss(s: State) {
  Object.assign(s.r!, { speaker: 0 });
  s.phase = 'discuss';
  s.turn++;
  log(s, { kind: 'discuss' });
}

function toVote(s: State) {
  const r = s.r!;
  r.voters = othersOf(r);
  r.votes = {};
  s.phase = 'vote';
  s.turn++;
  log(s, { kind: 'vote' });
}

/** Вердикт (spec 6.2 п. 6): +3 кожному, хто вказав на змовника; 0–1 голос за змовника: змовник +5, ведучий +4. */
function resolve(s: State) {
  const r = s.r!, x = r.conspirator!;
  const caught = r.voters.filter((v) => r.votes[v] === x).length;
  const deltas: Record<PlayerId, number> = Object.fromEntries([r.ap, ...othersOf(r)].map((p) => [p, 0]));
  for (const v of r.voters) if (r.votes[v] === x && v !== x) deltas[v] += 3;
  if (caught <= 1) {
    deltas[x] += 5;
    deltas[r.ap] += 4;
  }
  for (const [p, d] of Object.entries(deltas)) {
    if (!Object.hasOwn(s.scores, p)) continue;
    s.scores[p] += d;
    if (d > 0) s.scoringRounds[p]++;
  }
  const recap = { round: s.ri, ap: r.ap, word: r.word!, conspirator: x, plays: copy(r.plays), votes: { ...r.votes }, deltas, caught: caught >= 2 };
  s.last = recap;
  s.history.push(copy(recap));
  s.r = null;
  log(s, { kind: 'verdict', round: s.ri, caught: recap.caught });
  s.ri++;
  newRound(s);
}

function play(s: State, by: PlayerId, card: CardId, ctx: Ctx) {
  const r = s.r!, hand = s.hands[by];
  const i = hand.indexOf(card);
  need(i >= 0, 'NOT_IN_HAND');
  hand.splice(i, 1);
  r.plays.push({ by, card, pass: r.qi < (r.queue.length - 1) / 2 ? 1 : 2 });
  draw(s, by, ctx);
  r.qi++;
  s.turn++;
  log(s, { kind: 'play', by, pass: r.plays.at(-1)!.pass });
  if (r.qi >= r.queue.length) toDiscuss(s);
}

function vote(s: State, by: PlayerId, target: PlayerId | null) {
  const r = s.r!;
  const first = !Object.hasOwn(r.votes, by);
  r.votes[by] = target;
  if (first) log(s, { kind: 'voted', by });
  if (r.voters.every((v) => Object.hasOwn(r.votes, v))) resolve(s);
}

const toSetup = (s: State) => Object.assign(s, {
  phase: 'setup', schedule: [], ri: 0, deck: [], discard: [], hands: {}, scores: {}, scoringRounds: {}, r: null, last: null, history: [], over: null, log: [],
} satisfies Partial<State>);

/** Правила з колодою з теки: cards() читається на старті кожної партії, тож партія, що вже йде, тримає свій знімок. */
export function makeDetective(cards: () => CardId[]): GameDef<State, Action, View> {
  function act(s: State, by: PlayerId, a: Action, ctx: Ctx): void {
    const host = () => need(by === ctx.hostId, 'NOT_HOST');
    const phase = (...ps: State['phase'][]) => need(ps.includes(s.phase), 'PHASE');
    const r = s.r;

    switch (a.type) {
      case 'seat': {
        phase('setup');
        const i = s.seats.indexOf(by);
        if (!a.on) {
          if (i >= 0) s.seats.splice(i, 1);
          if (!s.out?.includes(by)) s.out = [...s.out ?? [], by];
          return;
        }
        if (i >= 0) return;
        need(s.seats.length < MAX, 'TABLE_FULL');
        s.seats.push(by);
        if (s.out) s.out = s.out.filter((x) => x !== by);
        return;
      }
      case 'shuffleSeats':
        host(); phase('setup');
        s.seats = shuffled(s.seats, ctx.rng);
        return;
      case 'length':
        host(); phase('setup');
        s.length = a.value;
        return;
      case 'start': {
        host(); phase('setup');
        const list = cards();
        s.cards = list.length;
        // хто не на зв’язку, стіл не наповнює: на старті він дивиться
        const [b] = blockers(s.seats, list.length, live(ctx));
        if (b) throw new GameError(b);
        s.seats = s.seats.filter(live(ctx));
        return newMatch(s, list, Math.floor(ctx.rng() * s.seats.length), ctx);
      }
      case 'chooseWord': {
        phase('word');
        need(by === r!.ap, 'NOT_YOUR_TURN');
        const hand = s.hands[by], i = hand.indexOf(a.card);
        need(i >= 0, 'NOT_IN_HAND');
        const word = cleanWord(a.word);
        need(word !== null, 'WORD_FORMAT');
        // минулий раунд досі лежав на столі: тепер його картки йдуть у скид
        if (s.last) s.discard.push(...s.last.plays.map((p) => p.card));
        s.last = null;
        hand.splice(i, 1);
        r!.plays.push({ by, card: a.card, pass: 1 });
        draw(s, by, ctx);
        const others = after(s.seats, by);
        r!.word = word;
        r!.conspirator = others[Math.floor(ctx.rng() * others.length)];
        r!.queue = [...others, by, ...others];
        r!.qi = 0;
        s.phase = 'play';
        s.turn++;
        log(s, { kind: 'word', ap: by });
        return;
      }
      case 'playCard':
        need(a.turn === s.turn, 'STALE');
        phase('play');
        need(by === r!.queue[r!.qi], 'NOT_YOUR_TURN');
        return play(s, by, a.card, ctx);
      case 'speak':
        phase('discuss');
        need(by === r!.ap || by === ctx.hostId || by === [r!.ap, ...othersOf(r!)][r!.speaker], 'NOT_YOUR_TURN');
        need(a.index <= othersOf(r!).length, 'BAD_SPEAKER');
        r!.speaker = a.index;
        return;
      case 'toVote':
        phase('discuss');
        need(by === r!.ap || by === ctx.hostId, 'NOT_YOUR_TURN');
        return toVote(s);
      case 'vote':
        need(a.turn === s.turn, 'STALE');
        phase('vote');
        need(r!.voters.includes(by), 'NOT_YOUR_TURN');
        need(a.target !== by && a.target !== r!.ap && s.seats.includes(a.target), 'BAD_TARGET');
        return vote(s, by, a.target);
      case 'skip':
        host(); phase('word', 'play', 'discuss', 'vote');
        need(a.turn === undefined || a.turn === s.turn, 'STALE');
        if (s.phase === 'word') {
          // ведучий пропускає свою чергу: раунд без очок, далі наступний
          log(s, { kind: 'skip', ap: r!.ap });
          s.r = null;
          s.ri++;
          return newRound(s);
        }
        if (s.phase === 'play') {
          const p = r!.queue[r!.qi];
          return play(s, p, s.hands[p][Math.floor(ctx.rng() * s.hands[p].length)], ctx);
        }
        if (s.phase === 'discuss') return toVote(s);
        // голосування: хто ще не голосував, утримується
        for (const v of r!.voters) if (!Object.hasOwn(r!.votes, v)) r!.votes[v] = null;
        return resolve(s);
      case 'voidRound':
        host(); phase('word', 'play', 'discuss', 'vote');
        need(a.turn === undefined || a.turn === s.turn, 'STALE');
        return voidRound(s);
      case 'endGame':
        host(); phase('word', 'play', 'discuss', 'vote');
        return finish(s, 'ended');
      case 'rematch': {
        host(); phase('over');
        // місця ті самі, плюс ті, хто дивився не з власного вибору (до 8); перший ведучий наступний після першого минулої партії
        // хто не на зв’язку, звільняє місце до того, як сідають глядачі: інакше 8 старих місць не пускали б нікого
        const on = live(ctx);
        const old = s.seats, pi = s.firstAp === null ? -1 : old.indexOf(s.firstAp);
        const first = [...old.slice(pi + 1), ...old.slice(0, pi + 1)].find(on) ?? null;
        s.seats = old.filter(on);
        sitLate(s, ctx);
        const list = cards();
        s.cards = list.length;
        toSetup(s);
        if (blockers(s.seats, list.length, on).length) return;   // лобі з місцями й причиною
        return newMatch(s, list, Math.max(0, first === null ? 0 : s.seats.indexOf(first)), ctx);
      }
      case 'toSetup':
        host(); phase('over');
        s.cards = cards().length;
        toSetup(s);
        sitLate(s, ctx);
        return;
    }
  }

  function view(s: State, viewer: PlayerId | null): View {
    const seated = viewer !== null && s.seats.includes(viewer);
    const r = inRound(s) ? s.r : null;
    const open = s.phase === 'discuss' || s.phase === 'vote';
    const role: Role = !seated ? 'spectator'
      : !r ? 'player'
      : viewer === r.ap ? 'ap'
      : r.conspirator === null ? 'player'
      : viewer === r.conspirator ? 'conspirator' : 'detective';
    const knows = open || role === 'ap' || role === 'detective';
    const over = s.phase === 'over';
    const own = viewer !== null && Object.hasOwn(s.scores, viewer);
    const mine = <T,>(rec: Record<PlayerId, T>): Record<PlayerId, T> => (over ? { ...rec } : own ? { [viewer!]: rec[viewer!] } : {});
    const plays: PlayView[] = r ? r.plays.map((p) => ({ by: p.by, pass: p.pass, card: open || p.by === viewer || p.by === r.ap ? p.card : null })) : [];
    return {
      me: viewer,
      phase: s.phase, length: s.length,
      seats: [...s.seats],
      role,
      rounds: s.schedule.length, ri: s.ri,
      ap: r?.ap ?? null,
      word: r && knows ? r.word : null,
      hand: seated && Object.hasOwn(s.hands, viewer!) ? [...s.hands[viewer!]] : null,
      plays,
      queue: r ? [...r.queue] : [], qi: r?.qi ?? 0,
      speakers: r && s.phase !== 'word' ? [r.ap, ...othersOf(r)] : [], speaker: r?.speaker ?? 0,
      voters: r ? [...r.voters] : [],
      voted: r ? r.voters.filter((v) => Object.hasOwn(r.votes, v)) : [],
      myVote: r && viewer !== null && Object.hasOwn(r.votes, viewer) ? r.votes[viewer] : null,
      scores: mine(s.scores), scoringRounds: mine(s.scoringRounds),
      // записи раунду й логу після появи не змінюються, тож view ділить їх зі станом (view одразу йде в JSON)
      last: s.last, history: [...s.history],
      turn: s.turn, deck: s.deck.length, cards: s.cards,
      startBlockers: blockers(s.seats, s.cards),
      over: s.over && { ...s.over, players: [...s.over.players], winners: winners(s) },
      log: [...s.log],
    };
  }

  return {
    id: 'detective',
    action,
    /** Усі, хто на зв’язку, за joinedAt; понад 8 дивляться (spec v2 4.6). */
    init(members) {
      return {
        phase: 'setup', length: 'standard', seats: members.slice(0, MAX), schedule: [], ri: 0, firstAp: null,
        deck: [], discard: [], hands: {}, scores: {}, scoringRounds: {}, r: null, last: null, history: [], turn: 0,
        over: null, log: [], logN: 0, cards: cards().length,
      };
    },
    act,
    view,
    /** Новенький у лобі сідає, якщо є місце; посеред партії дивиться до реваншу (spec 6.3). */
    join(s, p) {
      if (s.phase === 'setup' && canSit(s, p)) s.seats.push(p);
    },
    leave(s, p) {
      if (s.out) s.out = s.out.filter((x) => x !== p);
      const i = s.seats.indexOf(p);
      if (i < 0) return;
      s.seats.splice(i, 1);
      if (Object.hasOwn(s.hands, p)) s.discard.push(...s.hands[p]);
      delete s.hands[p];
      if (!inRound(s)) return;
      const r = s.r!;
      // майбутні черги ведучого без нього; поточну (якщо веде він) прибирає анулювання нижче
      s.schedule = s.schedule.filter((x, j) => j <= s.ri || x !== p);
      if (s.seats.length < MIN) return finish(s, 'few');
      if (r.ap === p) {
        s.schedule.splice(s.ri, 1);
        return voidRound(s);
      }
      if (r.conspirator === p) return voidRound(s);
      // детектив: його картки лишаються на столі, сам він зникає з черги, мовців і виборців
      const speakers = [r.ap, ...othersOf(r)], at = speakers.indexOf(p);
      r.qi -= r.queue.slice(0, r.qi).filter((x) => x === p).length;
      r.queue = r.queue.filter((x) => x !== p);
      if (at >= 0 && at < r.speaker) r.speaker--;
      r.speaker = Math.min(r.speaker, othersOf(r).length);
      r.voters = r.voters.filter((x) => x !== p);
      delete r.votes[p];
      // голос за того, хто пішов, нічого не важить: хто так голосував, голосує знову, і вердикт його чекає
      for (const v of Object.keys(r.votes)) if (r.votes[v] === p) delete r.votes[v];
      if (s.phase === 'play' && r.qi >= r.queue.length) return toDiscuss(s);
      if (s.phase === 'vote' && r.voters.every((v) => Object.hasOwn(r.votes, v))) return resolve(s);
    },
    playing: (s) => inRound(s),
    result(s) {
      if (s.phase !== 'over' || !s.over) return null;
      return { players: [...s.over.players], winners: winners(s) } satisfies Outcome;
    },
  };
}

/** Найбільший рахунок; нічия: більше раундів з очками; далі перемога спільна. Партія без жодного очка переможців не має. */
export function winners(s: State): PlayerId[] {
  if (!s.over) return [];
  const ps = s.over.players.filter((p) => Object.hasOwn(s.scores, p));
  const top = Math.max(0, ...ps.map((p) => s.scores[p]));
  if (top === 0) return [];
  const best = ps.filter((p) => s.scores[p] === top);
  const most = Math.max(...best.map((p) => s.scoringRounds[p] ?? 0));
  return best.filter((p) => (s.scoringRounds[p] ?? 0) === most);
}
