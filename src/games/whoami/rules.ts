// Хто я?: правила, стани, проєкція (docs/spec-whoami.md). Лише сервер. Коди відмов: Code у types.ts.
import { GameError, type Ctx, type GameDef, type PlayerId } from '../types.ts';
import { GAMES } from '../meta.ts';
import { cleanText } from '../../shared/text.ts';
import { cardsOf } from './decks.ts';
import { OWN_MAX, OWN_RE, type Action, type Answer, type Code, type LogEvent, type Out, type State, type View } from './types.ts';
import { action } from './action.ts';

const MIN = GAMES.whoami.min;
const MAX = GAMES.whoami.max;

/** Ліміт питань на гравця від столу на старті: партія близько 20 хв і на 10 гравцях. */
export const limitFor = (n: number) => (n <= 5 ? 20 : n <= 7 ? 15 : 12);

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

/** Хто на зв’язку (сокет або grace): лише вони сідають на старті й рахуються в порозі голосу. */
const live = (ctx: Ctx) => {
  const on = new Set(ctx.members.filter((m) => m.online).map((m) => m.id));
  return (p: PlayerId) => on.has(p);
};

const log = (s: State, e: LogEvent) => s.log.push({ n: ++s.logN, ...e });

/** Картка з набору, якої ще не було в сесії й немає на столі. Набір вичерпано: його слова знову вільні. */
function draw(s: State, rng: () => number): string {
  const pool = cardsOf(s.deck);
  const table = new Set(Object.values(s.cards).map((c) => c.word.toLocaleLowerCase('uk')));
  for (let attempt = 0; attempt < 2; attempt++) {
    const used = new Set(s.used);
    const free = pool.filter((w) => !used.has(w) && !table.has(w.toLocaleLowerCase('uk')));
    if (free.length) {
      const w = free[Math.floor(rng() * free.length)];
      s.used.push(w);
      return w;
    }
    const mine = new Set(pool);
    s.used = s.used.filter((w) => !mine.has(w));
  }
  throw new Error('набір замалий для столу');
}

const fresh = (word: string, by: PlayerId | null) => ({ word, by, asked: 0, status: 'in' as const });

/** Перший після `from` у черзі, хто ще вгадує (сам from теж, якщо інших немає), або null. */
function nextIn(s: State, from: number): PlayerId | null {
  const n = s.seats.length;
  for (let k = 1; k <= n; k++) {
    const p = s.seats[(from + k) % n];
    if (s.cards[p]?.status === 'in') return p;
  }
  return null;
}

function setAsker(s: State, p: PlayerId | null) {
  s.votes = {};
  if (p === s.asker) return;
  s.asker = p;
  s.turn++;
  if (p) log(s, { kind: 'turn', by: p });
}

/** Хід переходить від гравця на позиції at (він міг уже піти: тоді at це його колишнє місце мінус один). */
function passFrom(s: State, at: number) {
  const p = nextIn(s, at);
  if (!p || s.seats.length < 2) return finish(s);
  setAsker(s, p);
}
const pass = (s: State) => passFrom(s, s.seats.indexOf(s.asker!));

function open(s: State, p: PlayerId, status: 'got' | 'out' | 'gave') {
  const c = s.cards[p];
  c.status = status;
  log(s, { kind: 'open', by: p, word: c.word, status, asked: c.asked });
}

/** Місця: ті, хто вгадав, за кількістю питань (рівні ділять місце), далі всі інші разом. Ніхто не вгадав: місць немає. */
export function places(s: Pick<State, 'seats' | 'cards'>): PlayerId[][] {
  const got = s.seats.filter((p) => s.cards[p]?.status === 'got').sort((a, b) => s.cards[a].asked - s.cards[b].asked);
  if (!got.length) return [];
  const out: PlayerId[][] = [];
  for (const p of got) {
    const g = out.at(-1);
    if (g && s.cards[g[0]].asked === s.cards[p].asked) g.push(p);
    else out.push([p]);
  }
  const rest = s.seats.filter((p) => s.cards[p] && s.cards[p].status !== 'got');
  if (rest.length) out.push(rest);
  return out;
}

function finish(s: State) {
  const players = s.seats.filter((p) => s.cards[p]);
  s.phase = 'over';
  s.over = { players, places: places(s) };
  s.asker = null;
  s.votes = {};
  s.writes = {};
  log(s, { kind: 'over' });
}

/** Хто відповідає на поточне питання: за столом, не той, хто питає, на зв’язку або вже проголосував. */
function voters(s: State, ctx: Ctx): PlayerId[] {
  const on = live(ctx);
  return s.seats.filter((p) => p !== s.asker && (on(p) || Object.hasOwn(s.votes, p)));
}

/** Підсумок голосів: відповідь з найбільшою кількістю, нічия між лідерами дає split. */
export function tally(votes: Record<PlayerId, Answer>): { counts: Record<Answer, number>; top: Out | null } {
  const counts: Record<Answer, number> = { yes: 0, no: 0, idk: 0, got: 0 };
  for (const a of Object.values(votes)) counts[a]++;
  const max = Math.max(...Object.values(counts));
  if (max === 0) return { counts, top: null };
  const lead = (Object.keys(counts) as Answer[]).filter((a) => counts[a] === max);
  return { counts, top: lead.length === 1 ? lead[0] : 'split' };
}

/** Питання закривається, коли якась відповідь має більше половини виборців або проголосували всі на зв’язку. */
function settle(s: State, ctx: Ctx, force = false) {
  if (s.phase !== 'play' || !s.asker) return;
  const vs = voters(s, ctx);
  const { counts, top } = tally(s.votes);
  if (!top) return;
  const majority = Math.max(...Object.values(counts)) * 2 > vs.length;
  const all = vs.every((p) => Object.hasOwn(s.votes, p));
  if (!force && !majority && !all) return;
  resolve(s, top);
}

function resolve(s: State, out: Out) {
  const by = s.asker!, c = s.cards[by];
  s.last = { q: s.q, by, out };
  s.q++;
  s.votes = {};
  log(s, { kind: 'answer', by, out });
  if (out === 'idk' || out === 'split') return;
  c.asked++;
  if (out === 'got') open(s, by, 'got');
  else if (c.asked >= s.limit) open(s, by, 'out');
  if (out === 'yes' && c.status === 'in') return;
  pass(s);
}

/** Старт партії: стіл з тих, хто на зв’язку (сиділи, далі глядачі до MAX), новий порядок, нові картки. */
function begin(s: State, ctx: Ctx) {
  const on = live(ctx);
  const table = [...new Set([...s.seats.filter(on), ...ctx.members.filter((m) => m.online).map((m) => m.id)])].slice(0, MAX);
  need(table.length >= MIN, 'NEED_PLAYERS');
  Object.assign(s, {
    seats: shuffled(table, ctx.rng), cards: {}, writes: {}, limit: limitFor(table.length), asker: null, votes: {}, last: null, over: null, log: [],
  });
  if (s.deck === 'own') {
    s.phase = 'write';
    s.seats.forEach((p, i) => { s.writes[s.seats[(i + 1) % s.seats.length]] = { by: p, word: null }; });
    return;
  }
  for (const p of s.seats) s.cards[p] = fresh(draw(s, ctx.rng), null);
  play(s);
}

/** Написання скінчилось: картки з написаного, бракує чи пішов автор: з запасу. */
function fromWrites(s: State, ctx: Ctx) {
  for (const p of s.seats) {
    if (s.cards[p]) continue;
    const w = s.writes[p];
    s.cards[p] = w?.word ? fresh(w.word, w.by) : fresh(draw(s, ctx.rng), null);
  }
  s.writes = {};
  play(s);
}

function play(s: State) {
  s.phase = 'play';
  s.asker = null;
  if (s.seats.length < 2) return finish(s);
  setAsker(s, s.seats[0]);
}

/** Усі автори на зв’язку написали: гра сама. */
function writtenAll(s: State, ctx: Ctx) {
  const on = live(ctx);
  const authors = Object.values(s.writes).filter((w) => s.seats.includes(w.by) && on(w.by));
  if (authors.length && authors.every((w) => w.word)) fromWrites(s, ctx);
}

function act(s: State, by: PlayerId, a: Action, ctx: Ctx): void {
  const host = () => need(by === ctx.hostId, 'NOT_HOST');
  const phase = (...ps: State['phase'][]) => need(ps.includes(s.phase), 'PHASE');
  switch (a.type) {
    case 'deck':
      host(); phase('setup');
      s.deck = a.deck;
      return;
    case 'start':
      host(); phase('setup');
      return begin(s, ctx);
    case 'write': {
      phase('write');
      const to = Object.keys(s.writes).find((t) => s.writes[t].by === by);
      need(to !== undefined, 'NOT_SEATED');
      const word = cleanText(a.word);
      need(word.length >= 1 && [...word].length <= OWN_MAX && OWN_RE.test(word), 'WORD_FORMAT');
      s.writes[to].word = word;
      return writtenAll(s, ctx);
    }
    case 'go':
      host(); phase('write');
      return fromWrites(s, ctx);
    case 'vote': {
      need(a.q === s.q, 'STALE');
      phase('play');
      need(s.seats.includes(by), 'NOT_SEATED');
      need(by !== s.asker, 'NOT_YOUR_TURN');
      if (s.votes[by] === a.answer) return;
      s.votes[by] = a.answer;
      return settle(s, ctx);
    }
    case 'next':
      need(a.q === s.q, 'STALE');
      phase('play');
      need(by === s.asker, 'NOT_YOUR_TURN');
      need(Object.keys(s.votes).length > 0, 'NO_VOTES');
      return settle(s, ctx, true);
    case 'giveUp':
      need(a.q === s.q, 'STALE');
      phase('play');
      need(by === s.asker, 'NOT_YOUR_TURN');
      s.q++;
      open(s, by, 'gave');
      return pass(s);
    case 'skip':
      host();
      need(a.turn === s.turn, 'STALE');
      phase('play');
      s.q++;
      return pass(s);
    case 'endGame':
      host(); phase('write', 'play');
      if (s.phase === 'write') {
        // з карток ще нічого не відкривали: підсумки з тим, що є, без місць
        for (const p of s.seats) s.cards[p] ??= fresh(s.writes[p]?.word ?? draw(s, ctx.rng), s.writes[p]?.word ? s.writes[p].by : null);
      }
      return finish(s);
    case 'rematch': {
      host(); phase('over');
      // на зв’язку замало: лобі з тими, хто є, і причиною на «Почати»
      const on = live(ctx);
      if (ctx.members.filter((m) => m.online).length >= MIN) return begin(s, ctx);
      Object.assign(s, { phase: 'setup', seats: s.seats.filter(on), cards: {}, writes: {}, asker: null, votes: {}, last: null, over: null, log: [] });
      return;
    }
  }
}

function view(s: State, viewer: PlayerId | null): View {
  const seated = viewer !== null && s.seats.includes(viewer);
  const hide = (p: PlayerId) => seated && p === viewer && s.phase !== 'over' && s.cards[p].status === 'in';
  const mine = viewer === null ? undefined : Object.keys(s.writes).find((t) => s.writes[t].by === viewer);
  return {
    phase: s.phase, deck: s.deck, seats: [...s.seats], me: seated,
    cards: Object.fromEntries(Object.entries(s.cards).map(([p, c]) => [p, { word: hide(p) ? null : c.word, by: c.by, asked: c.asked, status: c.status }])),
    limit: s.limit, asker: s.asker, turn: s.turn, q: s.q, votes: { ...s.votes },
    last: s.last && { ...s.last },
    write: s.phase === 'write' ? {
      to: mine ?? null, word: mine === undefined ? null : s.writes[mine].word,
      wrote: Object.values(s.writes).filter((w) => w.word !== null).map((w) => w.by),
      authors: Object.values(s.writes).map((w) => w.by),
    } : null,
    over: s.over && { players: [...s.over.players], places: s.over.places.map((g) => [...g]) },
    log: s.log.map((e) => ({ ...e })),
  };
}

export const whoami: GameDef<State, Action, View> = {
  id: 'whoami',
  action,
  init(members) {
    return {
      phase: 'setup', deck: 'world', seats: members.slice(0, MAX), cards: {}, writes: {}, limit: limitFor(Math.min(members.length, MAX)),
      asker: null, turn: 0, q: 0, votes: {}, last: null, over: null, used: [], log: [], logN: 0,
    };
  },
  act,
  view,
  /** Підготовка: сідає, якщо є місце. Гра: сідає в кінець черги зі стандартною карткою. Підсумки: дивиться до «Ще раз». */
  join(s, p, ctx) {
    if (s.seats.includes(p) || s.seats.length >= MAX || s.phase === 'over') return;
    s.seats.push(p);
    if (s.phase === 'setup') return;
    s.cards[p] = fresh(draw(s, ctx.rng), null);
    if (s.phase === 'play' && !s.asker) setAsker(s, p);
  },
  /** Місце й картка зникають; той, хто питав, передає хід; поріг голосу рахується наново. */
  leave(s, p, ctx) {
    const at = s.seats.indexOf(p);
    if (at < 0) return;
    s.seats.splice(at, 1);
    if (s.phase === 'over') return;   // підсумки це знімок кінця партії: картка того, хто вийшов, лишається на них
    delete s.cards[p];
    delete s.votes[p];
    delete s.writes[p];
    for (const t of Object.keys(s.writes)) if (s.writes[t].by === p) delete s.writes[t];
    if (s.phase === 'write') {
      if (s.seats.length < 2) return finish(s);
      return writtenAll(s, ctx);
    }
    if (s.phase !== 'play') return;
    if (s.asker === p) {
      // голоси, що ще в дорозі до питання того, хто пішов, не мають лягти на питання наступного
      s.asker = null;
      s.q++;
      s.votes = {};
      return s.seats.length ? passFrom(s, at - 1) : finish(s);
    }
    if (s.seats.length < 2) return finish(s);
    settle(s, ctx);
  },
  /** Хтось закрив вкладку: поріг голосу без нього (spec 81), і якщо решта на зв’язку вже відповіла чи написала, питання
   *  закривається, а партія починається сама (spec 40, 71), а не чекає «Далі» чи «Почати зараз». */
  away(s, _p, ctx) {
    if (s.phase === 'write') return writtenAll(s, ctx);
    if (s.phase === 'play') settle(s, ctx);
  },
  playing: (s) => s.phase === 'write' || s.phase === 'play',
  result(s) {
    if (s.phase !== 'over' || !s.over) return null;
    const { players, places } = s.over;
    const first = places[0] ?? [];
    const winners = first.every((p) => s.cards[p]?.status === 'got') ? [...first] : [];
    return { players: [...players], winners, placements: places.map((g) => [...g]) };
  },
};
