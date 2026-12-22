// Стенд фікстур Кодових імен (лише dev): Game.tsx з готовими View, шапка як у макетах 05/06.
// ?f=lobby-host | lobby-guest | lobby-words | lobby-one | lobby-need | lobby-full | clue-captain | clue-wait | clue-away | clue-left | clue-promote | guess | guess-captain
//    | guess-rival | guess-long | guess-similar | guess-similar-short | guess-tight | guess-all | guess-noguesser | clue-noguesser | captain-noguesser | wide | own-wide | end | end-guest | end-none | end-black
//    | end-long | duo-guess | duo-last
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { AvatarColor, AvatarPattern, AvatarShape } from '../../shared/avatar.ts';
import { ownEm, wordEm } from '../../shared/fit.ts';
import type { MemberView, Played, RoomView, UserId } from '../../shared/protocol.ts';
import { rebase, useTurnSignal } from '../../shared/attention.ts';
import { init, type State } from '../../room/store.ts';
import dict from './words.uk.txt?raw';
import { Bar, MBar } from '../../room/Capsule.tsx';
import Game from './Game.tsx';
import { PAIRS, duoView, guess } from './duo.ts';
import { MAX_EM } from './own.ts';
import { turn } from './signal.ts';
import type { Action, Blocker, Key, LogEntry, Seat, State as Match, Team, View } from './types.ts';

const M = (id: string, name: string, c: AvatarColor, s: AvatarShape, p: AvatarPattern, wins: number): MemberView =>
  ({ id, name, avatar: { c, s, p }, online: true, live: true, wins, plays: wins + 4 });
const FIVE = [
  M('ivan', 'Іван', 5, 'leaf', 'solid', 12), M('olia', 'Оля', 2, 'ring', 'dots', 9), M('marko', 'Марко', 1, 'tri', 'solid', 7),
  M('denys', 'Денис', 6, 'plus', 'split', 4), M('katia', 'Катя', 4, 'rhomb', 'stripes', 3),
];
const MORE = [
  M('nv', 'Наталія-Вікторія', 3, 'drop', 'stripes', 21), M('hk', 'Христофор Колумб', 7, 'arch', 'solid', 0), M('sh', 'Ш', 8, 'clover', 'dots', 1),
  M('mx', 'Максиміліан', 4, 'ring', 'split', 5), M('an', 'Анастасія', 1, 'clover', 'stripes', 2), M('sv', 'Святослав', 6, 'tri', 'dots', 8),
  M('mr', 'Мирослава', 2, 'leaf', 'split', 6), M('vo', 'Володимир', 5, 'rhomb', 'solid', 3), M('ya', 'Ярослав 2', 8, 'arch', 'stripes', 1),
];
const ALL = [...FIVE, ...MORE];
// двійники: сервер дописує другому « 2» (дедуп ніків у кімнаті), ніки на межі NICK_MAX
const TWINS = [M('t1', 'Максиміліан-Ґудз', 3, 'drop', 'solid', 2), M('t2', 'Максиміліан-Ґудз 2', 7, 'arch', 'dots', 1)];

// `live` іде за `online`: фікстури позначають відсутніх лише `online: false`
const room = (all: MemberView[], hostId = 'ivan', evening: Played[] = [], members = all.map((m) => ({ ...m, live: m.online }))): RoomView =>
  ({ id: 'Ab3dE9xY2q', code: '4821', rev: 1, now: 0, hostId, ownerId: hostId, pick: 'codenames', members, ready: members.filter((m) => m.online).length, session: null, evening });
// вечір підсумків: сині виграють утретє поспіль (Іван і Катя), Оля сиділа в помаранчевих у першій
const P = (team: 'a' | 'b' | null, b: string[], a: string[], at: number, reason = 'all'): Played => ({
  game: 'codenames', players: [...a, ...b], winners: team === 'b' ? b : team === 'a' ? a : [], team, reason,
  found: team === 'a' ? { a: 9, b: 5 } : { a: 4, b: 8 }, total: { a: 9, b: 8 }, startedAt: at, finishedAt: at + 15 * 60_000,
});
const EVENING = [
  P('a', ['ivan', 'katia'], ['olia', 'marko', 'denys'], 0), P('b', ['ivan', 'katia'], ['olia', 'marko', 'denys'], 20 * 60_000, 'black'),
  P('b', ['ivan', 'katia'], ['olia', 'marko', 'denys'], 40 * 60_000), P('b', ['ivan', 'olia', 'katia'], ['marko', 'denys'], 60 * 60_000),
];

type Seats = Record<UserId, Seat | null>;
const seat = (team: Team, role: Seat['role'] = 'guesser'): Seat => ({ team, role });
const SEATS5: Seats = { ivan: seat('b'), olia: seat('b', 'captain'), marko: seat('a', 'captain'), denys: seat('a'), katia: seat('b') };
const TEAMS5 = Object.fromEntries(Object.entries(SEATS5).map(([id, x]) => [id, x!.team]));
const NO_OLIA: Seats = Object.fromEntries(Object.entries(SEATS5).filter(([id]) => id !== 'olia'));
// сині без тих, хто відгадує на зв’язку: Іван дивиться (той, хто керує), Катя не на зв’язку; у помаранчевих двоє відгадують
const NO_B: Seats = { ivan: null, olia: seat('b', 'captain'), katia: seat('b'), marko: seat('a', 'captain'), denys: seat('a'), mx: seat('a') };
const SEATS12: Seats = {
  ...SEATS5, nv: seat('b'), hk: seat('b'), sh: seat('b'), mx: seat('a'), an: seat('a'), sv: seat('a'), mr: seat('a'), vo: null, ya: null,
};

function base(viewer: UserId, seats: Seats, o: Partial<View> = {}): View {
  return {
    phase: 'setup', me: seats[viewer] ?? null, seats, order: Object.keys(seats), exCaptains: [],
    board: [], maxEm: 0, first: 'b', team: 'b', turn: 0, guessesLeft: null, guessesMade: 0, clues: [], marks: {},
    found: { a: 0, b: 0 }, total: { a: 0, b: 0 }, startBlockers: [], over: null, log: [], words: [], timer: 0, deadline: null, duo: null, ...o,
  };
}

// 06: слова з макета, яких немає в словнику, замінено словниковими (ширші за межу lint-words тут не потрібні)
const BOARD: [string, Key][] = [
  ['скеля', 'n'], ['цирк', 'a'], ['хмара', 'b'], ['перо', 'b'], ['гриб', 'a'],
  ['лимон', 'b'], ['клітка', 'x'], ['вовк', 'a'], ['сова', 'b'], ['якір', 'n'],
  ['пісок', 'n'], ['шахи', 'a'], ['вітрило', 'b'], ['кіт', 'n'], ['потяг', 'b'],
  ['сокіл', 'a'], ['веселка', 'a'], ['мушля', 'n'], ['корона', 'b'], ['міст', 'b'],
  ['літак', 'a'], ['вікно', 'n'], ['палац', 'n'], ['комета', 'a'], ['вулкан', 'b'],
];
const CLUES: [Team, string, number, UserId][] = [
  ['b', 'жовтий', 1, 'olia'], ['a', 'ліс', 2, 'marko'], ['b', 'ріка', 2, 'olia'], ['a', 'арена', 1, 'marko'],
  ['b', 'вокзал', 1, 'olia'], ['a', 'космос', 2, 'marko'], ['b', 'птах', 2, 'olia'], ['b', 'вітер', 3, 'olia'],
];
// [плитка, хто відкрив, номер підказки]
const REVEALS: [number, UserId, number][] = [
  [5, 'ivan', 0], [7, 'denys', 1], [15, 'denys', 1], [19, 'katia', 2], [10, 'ivan', 2], [1, 'denys', 3], [14, 'ivan', 4],
  [23, 'denys', 5], [21, 'denys', 5], [3, 'katia', 6], [8, 'katia', 6], [2, 'ivan', 7], [12, 'ivan', 7], [18, 'katia', 7], [24, 'ivan', 7],
];
const maxEm = (words: string[]) => Math.ceil(Math.max(...words.map((w) => wordEm(w))) * 1000) / 1000;

type PlayOpts = { clues: number; reveals: number; keys?: boolean; words?: string[] } & Omit<Partial<View>, 'clues'>;
function play(viewer: UserId, seats: Seats, { clues, reveals, keys, words = BOARD.map(([w]) => w), ...rest }: PlayOpts): View {
  const shown = REVEALS.slice(0, reveals);
  const board = BOARD.map(([, key], i) => {
    const r = shown.find(([k]) => k === i);
    return { word: words[i], key: r || keys ? key : null, by: r?.[1] ?? null, clue: r?.[2] ?? null };
  });
  const found = (t: Team) => board.filter((x) => x.by !== null && x.key === t).length;
  const log: LogEntry[] = shown.map(([card, by], i) => ({ n: i + 1, kind: 'reveal', card, by }));
  return base(viewer, seats, {
    board, maxEm: maxEm(words), turn: 9, log,
    clues: CLUES.slice(0, clues).map(([team, word, number, by]) => ({ team, word, number, by, similar: null, targets: null })),
    found: { a: found('a'), b: found('b') }, total: { a: 8, b: 9 }, ...rest,
  });
}

// найширші 25 слів словника: підгонка на 320 і 360 (test/e2e/codenames-board.spec.ts)
const DICT = dict.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
const WIDE = [...DICT].sort((x, y) => wordEm(y) - wordEm(x)).slice(0, 25);

const OWN = ['борщик', 'карпати', 'дача', 'гамак', 'шашлик', 'ліхтарик', 'мангал', 'намет', 'бабуся', 'кузя', 'сім’я', 'кобзар'];
// найгірші допустимі слова компанії: кожна з 25 найвужчих літер стільки разів поспіль, скільки пропускає ownEm (words.ts)
const OWN_WIDE = [...'їігґвєзктхчьяабдеийлнопрс'].map((c) => {
  let n = 1;
  while (ownEm(c.repeat(n + 1)) <= MAX_EM) n++;
  return c.repeat(n);
});
const GUESS = { phase: 'guess', clues: 7, reveals: 10, guessesLeft: 2, guessesMade: 1, marks: { katia: 8, ivan: 12 } } as const;
const LOBBY_BLOCK: Blocker[] = ['NEED_PLAYERS', 'NEED_CAPTAIN_A', 'NEED_GUESSER_A', 'NEED_GUESSER_B'];

// ---- стан макетів agent/design/v6 (kit.mjs WORDS і KEY, screens.mjs G3 і G5): одна партія на всі ігрові кадри ----
const V6_WORDS = ['динозавр', 'цирк', 'небо', 'перо', 'гриб', 'лимон', 'клітка', 'вовк', 'крило', 'якір', 'пісок', 'шахи', 'гніздо', 'кіт', 'потяг',
  'сокира', 'блискавка', 'підводник', 'корона', 'міст', 'вертоліт', 'вікно', 'палац', 'ракета', 'парашут'];
const V6_KEY: Record<string, Key> = { небо: 'b', перо: 'b', лимон: 'b', крило: 'b', гніздо: 'b', потяг: 'b', підводник: 'b', міст: 'b', парашут: 'b',
  цирк: 'a', клітка: 'a', вовк: 'a', шахи: 'a', сокира: 'a', корона: 'a', вертоліт: 'a', ракета: 'a', кіт: 'x' };
const V6_CLUES: [Team, string, number, UserId][] = [['b', 'птах', 2, 'olia'], ['a', 'ліс', 2, 'marko'], ['b', 'ріка', 2, 'olia'], ['a', 'турнір', 1, 'marko']];
// [слово, хто відкрив, номер підказки]
const V6_OPEN: [string, UserId, number][] = [['перо', 'ivan', 0], ['крило', 'katia', 0], ['вовк', 'denys', 1], ['гриб', 'denys', 1], ['міст', 'ivan', 2], ['пісок', 'katia', 2], ['шахи', 'denys', 3]];
const v6i = (w: string) => V6_WORDS.indexOf(w);
function v6(viewer: UserId, o: { clues: number; opens: number; keys?: boolean } & Omit<Partial<View>, 'clues'>): View {
  const { clues, opens, keys, ...rest } = o;
  const shown = V6_OPEN.slice(0, opens);
  const board = V6_WORDS.map((word) => {
    const r = shown.find(([w]) => w === word), key = V6_KEY[word] ?? 'n';
    return { word, key: r || keys ? key : null, by: r?.[1] ?? null, clue: r?.[2] ?? null };
  });
  const found = (t: Team) => board.filter((x) => x.by !== null && x.key === t).length;
  return base(viewer, SEATS5, {
    board, maxEm: maxEm(V6_WORDS), turn: 2 * clues, log: shown.map(([w, by], i) => ({ n: i + 1, kind: 'reveal', card: v6i(w), by })),
    clues: V6_CLUES.slice(0, clues).map(([team, word, number, by]) => ({ team, word, number, by, similar: null, targets: null })),
    found: { a: found('a'), b: found('b') }, total: { a: 8, b: 9 }, ...rest,
  });
}
const V6_FIX: Record<string, () => Fixture> = {
  // кімната з підготовкою, погляд того, хто керує; Катя не на зв’язку на своєму місці
  'v6-room': () => ({ me: 'ivan', room: room(FIVE.map((m) => (m.id === 'katia' ? { ...m, online: false } : m))), view: base('ivan', SEATS5, { timer: 90 }) }),
  // хід 3: Іван відгадує, підказка «ріка 2», пропозиції Каті (пісок) і моя (міст)
  'v6-guesser': () => ({ me: 'ivan', room: room(FIVE), view: v6('ivan', { phase: 'guess', clues: 3, opens: 4, guessesLeft: 3, guessesMade: 0, timer: 90, deadline: Date.now() + 48_400, marks: { katia: v6i('пісок'), ivan: v6i('міст') } }) }),
  // найтісніша шапка: той, хто керує, на ході помаранчевих з таймером (корона, «Хід помаранчевих», відлік)
  'v6-turn-a': () => ({ me: 'ivan', room: room(FIVE), view: v6('ivan', { phase: 'clue', team: 'a', clues: 3, opens: 4, timer: 90, deadline: Date.now() + 83_400 }) }),
  // хід 5: Оля підказує (не керує), слово й задумані плитки набирає знімальний скрипт
  'v6-captain': () => ({ me: 'olia', room: room(FIVE, 'ivan'), view: v6('olia', { phase: 'clue', clues: 4, opens: 7, keys: true, timer: 90, deadline: Date.now() + 48_400 }) }),
};

type Fixture = { view: View; room: RoomView; me: UserId };
// ---- партія двох: справжні правила (duo.ts) над готовим столом. Іван (b) відгадує, судить ключ Олі (a); duo-last: бракує одного агента ----
let D: Match | null = null;
const PAIR = PAIRS.map((_, i) => PAIRS[(i * 7) % 25]);
/** Незаймана плитка: у моєму ключі own, а в ключі Олі k: різні відповіді столу з-під однакового лиця. */
const duoCard = (k: Key, own: Key = 'n') => PAIR.findIndex(([a, b], i) => a === k && b === own && D!.board[i].by === null);
const duoNow = () => structuredClone(duoView(D!, 'b', base('ivan', D!.seats, { ...D!, board: [], startBlockers: [], deadline: null, duo: null })));   // знімок, а не живий стан
function duo(found: number): Fixture {
  D = {
    phase: 'guess', seats: { olia: seat('a', 'captain'), ivan: seat('b', 'captain') }, order: ['ivan', 'olia'], exCaptains: [], maxEm: maxEm(BOARD.map(([w]) => w)),
    board: BOARD.map(([word]) => ({ word, key: 'n', by: null, clue: null })), first: 'a', team: 'a', turn: 1, guessesLeft: null, guessesMade: 1, marks: {}, over: null,
    clues: [{ team: 'a', by: 'olia', word: 'птах', number: 2, similar: null, targets: [] }], log: [], logN: 0, words: [], timer: 0, turnAt: 0, touched: true,
    duo: { keys: { a: PAIR.map((x) => x[0]), b: PAIR.map((x) => x[1]) }, tried: { a: [], b: [] }, turns: 6, sudden: false },
  };
  const last = duoCard('b');
  PAIR.flatMap((x, i) => (x.includes('b') && i !== last ? [i] : [])).slice(0, found).forEach((i, n) => {
    const by = n % 2 ? 'ivan' : 'olia';
    Object.assign(D!.board[i], { by, key: 'b', clue: 0 });
    D!.log.push({ n: ++D!.logN, kind: 'reveal', card: i, by });
  });
  return { me: 'ivan', room: room(FIVE.slice(0, 2)), view: duoNow() };
}
const longWord = (me: string) => { const view = play(me, SEATS5, GUESS); view.clues[view.clues.length - 1].word = 'відповідальність'; return { me, room: room(FIVE), view }; };
const FIXTURES: Record<string, () => Fixture> = {
  ...V6_FIX,
  'duo-guess': () => duo(0),
  'duo-last': () => duo(14),
  'lobby-host': () => ({ me: 'ivan', room: room(FIVE), view: base('ivan', SEATS5) }),
  'lobby-guest': () => ({ me: 'olia', room: room(FIVE), view: base('olia', SEATS5, { words: OWN }) }),
  // слова компанії в того, хто керує (панель за кнопкою в смузі)
  'lobby-words': () => ({ me: 'ivan', room: room(FIVE), view: base('ivan', SEATS5, { words: OWN }) }),
  'lobby-one': () => ({ me: 'ivan', room: room(FIVE.slice(0, 1)), view: base('ivan', { ivan: seat('b', 'captain') }, { startBlockers: LOBBY_BLOCK }) }),
  // той, хто підказує в синіх, не на зв’язку: місце за ним, «Підказувати» на нього не пропонуємо
  'lobby-capt-away': () => ({ me: 'ivan', room: room(FIVE.map((m) => (m.id === 'olia' ? { ...m, online: false } : m))), view: base('ivan', SEATS5) }),
  'lobby-need': () => ({ me: 'ivan', room: room(FIVE.slice(0, 4)), view: base('ivan', { ivan: seat('b', 'captain'), olia: seat('b'), marko: seat('a', 'captain'), denys: seat('b') }, { startBlockers: ['NEED_GUESSER_A'] }) }),
  'lobby-full': () => ({ me: 'ivan', room: room(ALL), view: base('ivan', SEATS12) }),
  'clue-captain': () => ({ me: 'olia', room: room(FIVE), view: play('olia', SEATS5, { phase: 'clue', clues: 6, reveals: 9, keys: true }) }),
  'clue-wait': () => ({ me: 'ivan', room: room(FIVE), view: play('ivan', SEATS5, { phase: 'clue', clues: 6, reveals: 9 }) }),
  // той, хто підказує, закрив вкладку чи вийшов: той, хто керує, садить підказувати іншого
  'clue-away': () => ({ me: 'ivan', room: room(FIVE.map((m) => (m.id === 'olia' ? { ...m, online: false } : m))), view: play('ivan', SEATS5, { phase: 'clue', clues: 6, reveals: 9 }) }),
  'clue-left': () => ({ me: 'ivan', room: room(FIVE.filter((m) => m.id !== 'olia')), view: play('ivan', NO_OLIA, { phase: 'clue', clues: 6, reveals: 9 }) }),
  guess: () => ({ me: 'ivan', room: room(FIVE), view: play('ivan', SEATS5, GUESS) }),
  // повна кімната посеред партії: 12 за столом, склад команд по 6 (рейки на 1280+, рядок над полем на 768–1279)
  'guess-full': () => ({ me: 'ivan', room: room(ALL), view: play('ivan', SEATS12, GUESS) }),
  'guess-twins': () => ({ me: 'ivan', room: room([...FIVE, ...TWINS]), view: play('ivan', { ...SEATS5, t1: seat('a'), t2: seat('a') }, GUESS) }),
  'guess-captain': () => ({ me: 'olia', room: room(FIVE), view: play('olia', SEATS5, { ...GUESS, keys: true }) }),
  // хід синіх, а дивиться той, хто підказує в помаранчевих: після промаху синіх (window.reveal) композер його
  'guess-rival': () => ({ me: 'marko', room: room(FIVE), view: play('marko', SEATS5, { ...GUESS, keys: true }) }),
  // згода: обидва, хто відгадує в синіх, на одній плитці (кільце і стос на «Відкрити»)
  // спірна підказка: поточна схожа на слово поля, одна з попередніх теж
  // ?n=0..9: число підказки (спроби n + 1), щоб перевірити позначку поруч із піпами
  'guess-similar': () => {
    const n = Number(new URLSearchParams(location.search).get('n') ?? 2);
    const view = play('ivan', SEATS5, { ...GUESS, guessesLeft: n + 1, guessesMade: 0 });
    view.clues[6] = { ...view.clues[6], word: 'коронація', number: n, similar: 'корона' };
    view.clues[3] = { ...view.clues[3], similar: 'палац' };
    return { me: 'ivan', room: room(FIVE), view };
  },
  'guess-similar-short': () => {
    const n = Number(new URLSearchParams(location.search).get('n') ?? 2);
    const view = play('ivan', SEATS5, { ...GUESS, guessesLeft: n + 1, guessesMade: 0 });
    view.clues[6] = { ...view.clues[6], word: 'корок', number: n, similar: 'корона' };
    return { me: 'ivan', room: room(FIVE), view };
  },
  'guess-all': () => ({ me: 'ivan', room: room(FIVE), view: play('ivan', SEATS5, { ...GUESS, marks: { katia: 12, ivan: 12 } }) }),
  'own-wide': () => ({ me: 'ivan', room: room(ALL), view: play('ivan', SEATS12, { ...GUESS, words: OWN_WIDE, maxEm: Math.ceil(Math.max(...OWN_WIDE.map(ownEm)) * 1000) / 1000 }) }),
  wide: () => ({ me: 'ivan', room: room(ALL), view: play('ivan', SEATS12, { ...GUESS, words: WIDE, marks: { katia: 8, ivan: 12, nv: 12, hk: 12, sh: 12 } }) }),
  end: () => ({ me: 'ivan', room: room(FIVE, 'ivan', EVENING), view: play('ivan', SEATS5, { phase: 'over', clues: 8, reveals: 15, keys: true, over: { winner: 'b', reason: 'all', players: Object.keys(SEATS5), teams: TEAMS5 } }) }),
  'end-guest': () => ({ me: 'denys', room: room(FIVE, 'ivan', EVENING), view: play('denys', SEATS5, { phase: 'over', clues: 8, reveals: 15, keys: true, over: { winner: 'b', reason: 'all', players: Object.keys(SEATS5), teams: TEAMS5 } }) }),
  // програш через чорну картку: Іван відкрив «клітку», вирішальна плитка чорна
  'end-black': () => {
    const view = play('ivan', SEATS5, { phase: 'over', clues: 8, reveals: 14, keys: true, over: { winner: 'a', reason: 'black', players: Object.keys(SEATS5), teams: TEAMS5 } });
    view.board[6] = { ...view.board[6], by: 'ivan', clue: 7 };
    view.log.push({ n: view.log.length + 1, kind: 'reveal', card: 6, by: 'ivan' });
    return { me: 'ivan', room: room(FIVE, 'ivan', [...EVENING, P('a', ['ivan', 'olia', 'katia'], ['marko', 'denys'], 80 * 60_000, 'black')]), view };
  },
  // рев’ю 2: найдовша підказка (24 літери, межа поля) у вирішальному ході на 320
  'end-long': () => {
    const view = play('ivan', SEATS5, { phase: 'over', clues: 8, reveals: 15, keys: true, over: { winner: 'b', reason: 'all', players: Object.keys(SEATS5), teams: TEAMS5 } });
    view.clues[7] = { ...view.clues[7], word: 'електроенцефалографічний', number: 'inf' };
    return { me: 'ivan', room: room(FIVE.map((m) => (m.id === 'olia' ? { ...m, name: 'Олександра-Марія' } : m)), 'ivan', EVENING), view };
  },
  'end-none': () => ({ me: 'ivan', room: room(FIVE), view: play('ivan', SEATS5, { phase: 'over', clues: 6, reveals: 9, keys: true, over: { winner: null, reason: 'ended', players: Object.keys(SEATS5), teams: TEAMS5 } }) }),
  // r2: довгий нік того, хто підказує, і підказка на 7 літер (смуга 1280); нікому відгадувати в синіх; 5 тих, хто може підказувати
  'guess-long': () => {
    const view = play('ivan', SEATS5, GUESS);
    view.clues[view.clues.length - 1].word = 'бандура';
    return { me: 'ivan', room: room(FIVE.map((m) => (m.id === 'olia' ? { ...m, name: 'Олександра-Марія' } : m))), view };
  },
  // аудит F03: довга підказка займає весь рядок, «Спроби» під нею, плюс стрічка попередніх підказок; на 375×553 дошка мусить влізти над доком
  'guess-tight': () => {
    const view = play('ivan', SEATS5, GUESS);
    view.clues[view.clues.length - 1].word = 'електростанція';
    return { me: 'ivan', room: room(FIVE), view };
  },
  // довга підказка в того, хто відгадує, і в того, хто чекає (поруч наліпка)
  'guess-word': () => longWord('ivan'),
  'guess-word-wait': () => longWord('denys'),
  'guess-noguesser': () => ({ me: 'ivan', room: room([...FIVE.map((m) => (m.id === 'katia' ? { ...m, online: false } : m)), MORE[3]]), view: play('ivan', NO_B, { ...GUESS, marks: {} }) }),
  'clue-noguesser': () => ({ me: 'ivan', room: room([...FIVE.map((m) => (m.id === 'katia' ? { ...m, online: false } : m)), MORE[3]]), view: play('ivan', NO_B, { phase: 'clue', clues: 6, reveals: 9 }) }),
  // той, хто керує, сам підказує, а відгадувати в його команді нікому: пігулки під полем
  'captain-noguesser': () => ({ me: 'olia', room: room([...FIVE.map((m) => (m.id === 'katia' ? { ...m, online: false } : m)), MORE[3]], 'olia'),
    view: play('olia', NO_B, { phase: 'clue', clues: 6, reveals: 9, keys: true }) }),
  'clue-promote': () => ({ me: 'ivan', room: room([...FIVE.map((m) => (m.id === 'olia' ? { ...m, online: false } : m)), ...MORE.slice(0, 3)]),
    view: play('ivan', { ...SEATS5, nv: seat('b'), hk: seat('b'), sh: seat('b') }, { phase: 'clue', clues: 6, reveals: 9 }) }),
};

/* шапка як у 05/06: її в кімнаті малює оболонка, тут лише для порівняння з макетами */
// шапка та сама, що в кімнаті (Capsule.tsx), лише без дій: стенд показує гру такою, якою її бачать у застосунку
function Top({ room: r, me }: { room: RoomView; me: UserId }) {
  const mine = r.members.find((m) => m.id === me)!;
  const view = r.session!.view as unknown as View;
  const no = () => {};
  // як у Room.tsx: підготовка це кімната (повна шапка), корона лише в партії
  const playing = view.phase !== 'setup';
  const p = { room: r, me: { id: me, name: mine.name, avatar: mine.avatar }, online: r.members.filter((m) => m.online), inGame: playing, offline: false, restarting: false, regained: false,
    back: no, openProfile: no, fresh: [], ret: no, crown: r.hostId === me && (view.phase === 'clue' || view.phase === 'guess') ? no : undefined };
  return matchMedia('(max-width: 767px)').matches ? <MBar {...p} /> : <Bar {...p} />;
}

const q = new URLSearchParams(location.search);
const name = q.get('f') ?? '';
const f = FIXTURES[name]?.();
// ?w=слово: поточна підказка іншим словом (довга підказка в смузі на будь-якій фікстурі гри)
const w = q.get('w');
if (f && w && f.view.clues.length) f.view.clues[f.view.clues.length - 1] = { ...f.view.clues[f.view.clues.length - 1], word: w };
const root = createRoot(document.getElementById('root')!);
init({ me: f && { id: f.me }, arrived: [] } as unknown as State);   // рейка наліпок питає, хто я (room/Throw.tsx)
// window.seal(): оболонка запечатує гру (офлайн чи рестарт сервера), як Room.tsx через проп sealed
let sealed = false;
(window as unknown as { seal: () => void }).seal = () => { sealed = true; draw(); };
// window.look(true): «← Кімната» посеред партії (лобі для читання); window.show('clue-captain'): знімок іншої фікстури тій самій
// людині (з лобі це «Почати», у партії з mix це «Ще раз»: слова на полі інші)
let peek = false;
function look(on: boolean) { peek = on; draw(); }
function show(next: string, mix = false) {
  if (!f) return;
  const { view } = FIXTURES[next]();
  f.view = mix ? { ...view, board: view.board.map((t, i, b) => ({ ...t, word: b[24 - i].word })) } : view;
  draw();
}
/** Оболонка, як Room.tsx: стук, вібрація й світіння «твій хід» за знімком (сесія стенду одна). */
function Shell({ view, children }: { view: View; children: ReactNode }) {
  useTurnSignal('fixture', turn(view));
  return children;
}
// мітка й відкриття змінюють знімок прямо тут, щоб на стенді було видно переліт чипа, згоду й переворот плитки (ключ береться з BOARD)
function draw() {
  const playing = f ? f.view.phase !== 'setup' : false;
  const over = f ? f.view.phase === 'over' : false;
  const hasCrown = f ? f.room.hostId === f.me && (f.view.phase === 'clue' || f.view.phase === 'guess') : false;
  root.render(f
    ? <div className={`app ${playing ? 'app--game app--play' : 'app--room app--launch'}${over ? ' is-over' : ''}${playing && !over ? ' has-turn' : ''}${hasCrown ? ' has-crown' : ''}`} data-game="codenames"><Top room={{ ...f.room, session: { id: 's1', game: 'codenames', view: f.view } } as unknown as RoomView} me={f.me} /><Shell view={f.view}><Game {...f} peek={peek ? { status: { text: '' }, ret: () => {} } : undefined} pick={f.room.hostId === f.me ? (id) => console.log('pick', id) : undefined} sealed={sealed} send={async (a) => { console.log('send', a); apply(a); return { ok: true }; }} backToRoom={() => console.log('backToRoom')} endSession={() => console.log('endSession')} /></Shell></div>
    : <ul style={{ padding: 24 }}>{Object.keys(FIXTURES).map((k) => <li key={k}><a href={`?f=${k}`}>{k}</a></li>)}</ul>);
}
// хід і підказка на стенді, щоб було видно рух від подій: window.pass() передає хід (як endTurn), window.give('слово', 2) дає
// підказку від того, хто підказує в команді, чий хід (так само «Надіслати» в композері); window.rebase(): наступний знімок як
// перший після перепідключення; window.redraw(): той самий знімок ще раз
function pass() {
  if (!f) return;
  const v = f.view, team: Team = v.team === 'a' ? 'b' : 'a';
  f.view = { ...v, team, phase: 'clue', turn: v.turn + 1, guessesLeft: null, guessesMade: 0, marks: {}, log: [...v.log, { n: v.log.length + 1, kind: 'turn', team }] };
  draw();
}
function give(word: string, number: number) {
  if (!f) return;
  const v = f.view, by = v.order.find((p) => v.seats[p]?.team === v.team && v.seats[p]?.role === 'captain') ?? f.me;
  f.view = { ...v, phase: 'guess', guessesLeft: number + 1, guessesMade: 0, clues: [...v.clues, { team: v.team, word, number, by, similar: null, targets: null }],
    log: [...v.log, { n: v.log.length + 1, kind: 'clue', team: v.team, word, number }] };
  draw();
}
// window.reveal(3): відкриття плитки тим, хто відгадує в команді, чий хід (так само «Відкрити» на стенді). Як на сервері, чужа
// чи нейтральна плитка або остання спроба передають хід тим самим знімком; чорна тут партії не кінчає
function reveal(card: number, by?: UserId) {
  if (!f || f.view.board[card].by !== null) return;
  const v = f.view, key = BOARD[card][1], marks = { ...v.marks };
  const who = by ?? v.order.find((p) => v.seats[p]?.team === v.team && v.seats[p]?.role === 'guesser') ?? f.me;
  for (const p of Object.keys(marks)) if (marks[p] === card) delete marks[p];
  const found = key === 'a' || key === 'b' ? { ...v.found, [key]: v.found[key] + 1 } : v.found;
  const left = key === v.team && v.guessesLeft !== null ? v.guessesLeft - 1 : v.guessesLeft;
  f.view = { ...v, marks, found, guessesLeft: left, guessesMade: v.guessesMade + 1, board: v.board.map((t, i) => (i === card ? { ...t, key, by: who } : t)),
    log: [...v.log, { n: v.log.length + 1, kind: 'reveal', card, by: who }] };
  if ((key !== v.team && key !== 'x') || left === 0) return pass();
  draw();
}
// window.win(true): те саме чорною плиткою, виграють суперники.
// window.win(): відкриття, що закінчує партію перемогою команди, чий хід, тим самим знімком, що й over, і ключ усім (як на сервері):
// плитка перевертається, ключ проявляється хвилею, виїжджає аркуш підсумків
function win(black = false) {
  if (!f) return;
  const v = f.view, t = v.team, card = v.board.findIndex((x, i) => x.by === null && BOARD[i][1] === (black ? 'x' : t));
  const by = v.order.find((p) => v.seats[p]?.team === t && v.seats[p]?.role === 'guesser') ?? f.me;
  const players = v.order.filter((p) => v.seats[p]);
  f.view = { ...v, phase: 'over', marks: {}, found: black ? v.found : { ...v.found, [t]: v.found[t] + 1 },
    board: v.board.map((x, i) => ({ ...x, key: BOARD[i][1], ...(i === card && { by, clue: v.clues.length - 1 }) })),
    log: [...v.log, { n: v.log.length + 1, kind: 'reveal', card, by }],
    over: { winner: black ? (t === 'a' ? 'b' : 'a') : t, reason: black ? 'black' : 'all', players, teams: Object.fromEntries(players.map((p) => [p, v.seats[p]!.team])) } };
  draw();
}
Object.assign(window, { duoCard, look, show, pass, give, win, reveal: (card: number) => reveal(card), rebase, redraw: () => draw() });
function apply(a: Action) {
  if (f && D) {
    if (a.type === 'mark') D.marks = a.card === null ? {} : { ivan: a.card };
    if (a.type === 'reveal') {
      const end = guess(D, 'ivan', 'b', a.card);
      if (end) Object.assign(D, { phase: 'over', over: { ...end, players: D.order, teams: { ivan: 'b', olia: 'b' } } });
    }
    f.view = duoNow();
    return draw();
  }
  if (a.type === 'endTurn') return pass();
  if (a.type === 'clue' && typeof a.number === 'number') return give(a.word, a.number);
  // «Перемішати» в лобі тут справді пересаджує (по колу на одне місце), щоб було видно переліт карток
  if (f && a.type === 'shuffle') {
    const v = f.view, ids = v.order.filter((p) => v.seats[p]), seats = { ...v.seats };
    ids.forEach((p, i) => { seats[p] = v.seats[ids[(i + 1) % ids.length]]; });
    f.view = { ...v, seats, me: seats[f.me] ?? null };
    return draw();
  }
  if (f && a.type === 'addWords') {
    const add = a.words.map((w) => w.toLocaleLowerCase('uk')).filter((w) => !f.view.words.includes(w));
    f.view = { ...f.view, words: [...f.view.words, ...add] };
    return draw();
  }
  if (f && a.type === 'dropWord') {
    f.view = { ...f.view, words: f.view.words.filter((x) => x !== a.word) };
    return draw();
  }
  if (f && a.type === 'reveal') return reveal(a.card, f.me);
  if (!f || a.type !== 'mark') return;
  const marks = { ...f.view.marks };
  if (a.card === null) delete marks[f.me];
  else marks[f.me] = a.card;
  f.view = { ...f.view, marks };
  draw();
}
draw();
