// Кодові імена вдвох (правила Duet): одна команда, у кожного свій ключ. Чиста логіка над State: rules.ts кличе її, коли s.duo є.
// Місця a і b це дві сторони столу, а не команди: s.team той, хто підказує, і його ключ судить; відгадує інший.
// Обидва ключі живуть лише в s.duo.keys. На дошці (Tile.key) до кінця партії тільки те, що вже відкрито всім.
import { GameError, type PlayerId } from '../types.ts';
import type { Key, Over, State, Team, View } from './types.ts';

export const TURNS = 9, AGENTS = 15;
/** Пари «ключ a, ключ b» на 25 плиток: b агент, n нейтральна, x чорна. У кожному ключі 9 агентів, 3 чорні, 13 нейтральних. */
export const PAIRS: readonly [Key, Key][] = ([
  ['b', 'b', 3], ['b', 'n', 5], ['n', 'b', 5], ['b', 'x', 1], ['x', 'b', 1], ['x', 'x', 1], ['x', 'n', 1], ['n', 'x', 1], ['n', 'n', 7],
] as const).flatMap(([a, b, n]) => Array.from({ length: n }, (): [Key, Key] => [a, b]));

const SIDES: readonly Team[] = ['a', 'b'];
const other = (t: Team): Team => (t === 'a' ? 'b' : 'a');
/** На ключі цієї сторони ще є незнайдені агенти: підказувати їй є що. */
const left = (s: State, t: Team) => s.board.some((x, i) => x.by === null && s.duo!.keys[t][i] === 'b');
const found = (s: State) => s.board.filter((x) => x.by !== null && x.key === 'b').length;

/** Нова партія двох: поле вже роздано (newMatch), лишаються ключі й місця. pairs це PAIRS у випадковому порядку. */
export function deal(s: State, pairs: readonly (readonly [Key, Key])[]) {
  const [p, q] = Object.keys(s.seats).filter((x) => s.seats[x]);
  const swap = s.seats[p]!.team === 'b' && s.seats[q]!.team === 'a';
  s.seats[swap ? q : p] = { team: 'a', role: 'captain' };
  s.seats[swap ? p : q] = { team: 'b', role: 'captain' };
  s.exCaptains = [];
  for (const t of s.board) t.key = 'n';
  s.duo = { keys: { a: pairs.map((x) => x[0]), b: pairs.map((x) => x[1]) }, tried: { a: [], b: [] }, turns: TURNS, sudden: false };
}

/** Чи може ця сторона зараз відкривати. Без права на помилку можуть обоє, крім того, для кого в ключі партнера вже нічого не
 *  лишилось: йому кожна плитка була б поразкою. */
export const guesses = (s: State, side: Team | undefined): boolean =>
  s.phase === 'guess' && !!side && (s.duo!.sudden ? left(s, other(side)) : side !== s.team);

/** Плитку можна пропонувати й відкривати: не знайдена і не нейтральна для цієї сторони. */
export const open = (s: State, side: Team, card: number) => s.board[card].by === null && !s.duo!.tried[side].includes(card);

/** Відкриття за ключем партнера. Повертає кінець партії або null. */
export function guess(s: State, by: PlayerId, side: Team, card: number): Pick<Over, 'winner' | 'reason'> | null {
  if (!open(s, side, card)) throw new GameError('REVEALED');
  const d = s.duo!, tile = s.board[card], key = d.keys[other(side)][card];
  s.guessesMade++;
  for (const p of Object.keys(s.marks)) if (s.marks[p] === card) delete s.marks[p];
  s.log.push({ n: ++s.logN, kind: 'reveal', card, by });
  if (key === 'n' && !d.sudden) {
    d.tried[side].push(card);
    pass(s);
    return null;
  }
  Object.assign(tile, { by, key, clue: d.sudden ? null : s.clues.length - 1 });   // без помилок підказки вже немає
  if (key === 'b' && found(s) < AGENTS) return null;
  if (!d.sudden) d.turns--;   // партія скінчилась посеред ходу: його теж витрачено
  if (key === 'b') return { winner: 'b', reason: 'all' };
  return { winner: null, reason: key === 'x' ? 'black' : 'miss' };
}

/** Відгадування скінчилось: хід витрачено. Підказує інший, а коли його агентів уже знайдено, той самий. Ходів немає: без права на
 *  помилку, відкривають обоє. */
export function pass(s: State) {
  const d = s.duo!;
  d.turns--;
  Object.assign(s, { turn: s.turn + 1, marks: {}, guessesLeft: null, guessesMade: 0 });
  if (d.turns === 0) Object.assign(d, { sudden: true });
  else {
    s.phase = 'clue';
    if (left(s, other(s.team))) s.team = other(s.team);
  }
  s.log.push({ n: ++s.logN, kind: 'turn', team: s.team });
}

/** View двох: свій ключ своїй стороні, глядачу жодного. Чий ключ вичерпано, за правилами знають усі; скільки в ньому лишилось,
 *  ні: з цього числа видно, чи моє знайдене слово було агентом і в партнера. Після кінця обидва ключі відкриті. */
export function duoView(s: State, side: Team | null, v: View): View {
  const d = s.duo!, over = s.phase === 'over', { a, b } = d.keys;
  const all = (i: number): Key => (a[i] === 'b' || b[i] === 'b' ? 'b' : a[i] === 'x' || b[i] === 'x' ? 'x' : 'n');
  return {
    ...v,
    board: s.board.map((t, i) => ({ word: t.word, by: t.by, clue: t.clue, key: t.by !== null ? t.key : over ? all(i) : side && d.keys[side][i] })),
    found: { a: 0, b: found(s) }, total: { a: 0, b: AGENTS },
    duo: {
      turns: d.turns, sudden: d.sudden, tried: { a: [...d.tried.a], b: [...d.tried.b] },
      done: SIDES.filter((t) => !left(s, t)), guess: SIDES.filter((t) => guesses(s, t)),
      keys: over ? { a: [...a], b: [...b] } : null,
    },
  };
}
