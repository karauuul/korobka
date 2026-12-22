// Кодові імена: стан, дії, view (spec v1 5.3, v2 4.6). Лише типи й константи, без zod: клієнт не тягне валідатор у бандл.
import type { PlayerId } from '../types.ts';

export type Team = 'a' | 'b';                       // a = Помаранчеві, b = Сині
export type Key = Team | 'n' | 'x';                 // n нейтральна, x чорна
export type Role = 'captain' | 'guesser';
export type Seat = { team: Team; role: Role };
export type Tile = { word: string; key: Key; by: PlayerId | null; clue: number | null };   // by != null: відкрита
// similar: невідкрите слово поля, схоже на підказку в мить її появи (similarOnBoard), або null; позначка для всіх, без штрафу
export type Clue = { team: Team; word: string; number: number | 'inf'; targets: number[]; by: PlayerId; similar: string | null };
// ended: endGame, без переможця; players: хто сидів за столом у мить кінця (той, хто прийшов на підсумки, не грав);
// teams: їхні команди в ту мить, тож вихід із кімнати після кінця не міняє переможців
export type Over = { winner: Team | null; reason: 'all' | 'black' | 'gift' | 'ended' | 'miss'; players: PlayerId[]; teams: Record<PlayerId, Team> };
export type LogEvent =
  | { kind: 'clue'; team: Team; word: string; number: number | 'inf' }
  | { kind: 'reveal'; card: number; by: PlayerId }
  | { kind: 'turn'; team: Team }
  | { kind: 'over'; winner: Team | null; reason: Over['reason'] };
export type LogEntry = { n: number } & LogEvent;

export type State = {
  phase: 'setup' | 'clue' | 'guess' | 'over';
  seats: Record<PlayerId, Seat | null>;              // null: дивиться або ще не обрав
  order: PlayerId[];                                 // порядок посадки, для ротації капітанів
  exCaptains: PlayerId[];                            // бачили ключ у цій партії
  board: Tile[]; maxEm: number;
  first: Team; team: Team; turn: number;             // turn росте при кожній зміні команди і новій партії
  guessesLeft: number | null; guessesMade: number;   // null: без ліміту (0 і ∞)
  clues: Clue[];
  marks: Record<PlayerId, number>;                   // чип гравця на плитці
  over: Over | null;
  log: LogEntry[]; logN: number;                     // лог поточної партії, n монотонний на всю сесію
  words: string[];                                   // слова компанії: копія Memory.words, бо view пам’яті не бачить
  // таймер ходу (бриф v5): 0 вимкнено. Пісковий годинник, а не правило: turnAt це мить початку фази (підказка, відгадування)
  // у годиннику сервера, клієнти показують відлік; сервер по нулю нічого не робить (старі сесії без полів: restore)
  timer: Timer; turnAt: number;
  // розсадку вже хтось міняв руками (сів, пересадив, перемішав): доти кожен, хто заходить у підготовку, розсаджує стіл наново,
  // як колись запуск (рівні суми перемог, підказують ті, хто за вечір ще не підказував)
  touched: boolean;
  duo?: Duo | null;                                  // партія двох (duo.ts); null чи немає поля: звичайна
};
/** Партія двох: ключі обох сторін (лише сервер), нейтральні для кожної сторони (хто відкривав), ходи, що лишились, і чи вже без права на помилку. */
export type Duo = { keys: Record<Team, Key[]>; tried: Record<Team, number[]>; turns: number; sudden: boolean };
export const TIMERS = [0, 60, 90, 120] as const;
export type Timer = (typeof TIMERS)[number];

/** Причини, чому не можна почати, у порядку рядка лотка (spec 5.4). */
export type Blocker = 'NEED_PLAYERS' | 'NEED_CAPTAIN_A' | 'NEED_CAPTAIN_B' | 'NEED_GUESSER_A' | 'NEED_GUESSER_B';
/** Усі коди GameError цієї гри. */
export type Code = Blocker
  | 'NOT_HOST' | 'PHASE' | 'NOT_YOUR_TURN' | 'STALE' | 'NO_PLAYER' | 'SEAT_TAKEN' | 'TABLE_FULL' | 'SAW_KEY'
  | 'CLUE_FORMAT' | 'CLUE_ON_BOARD' | 'BAD_TARGETS' | 'REVEALED' | 'NEED_FIRST_GUESS'
  | 'WORD_FORMAT' | 'WORD_WIDE' | 'WORD_DUP' | 'WORDS_FULL';

export type View = {
  phase: State['phase'];
  me: Seat | null;
  seats: Record<PlayerId, Seat | null>; order: PlayerId[]; exCaptains: PlayerId[];
  board: (Omit<Tile, 'key'> & { key: Key | null })[];                 // key невідкритих лише капітанам і після over
  maxEm: number;
  first: Team; team: Team; turn: number;
  guessesLeft: number | null; guessesMade: number;
  clues: (Omit<Clue, 'targets'> & { targets: number[] | null })[];   // targets лише автору підказки і після over
  marks: Record<PlayerId, number>;
  found: Record<Team, number>; total: Record<Team, number>;
  startBlockers: Blocker[];
  over: Over | null;
  log: LogEntry[];
  words: string[];                                                   // слова компанії; список бачить кожен, панель лише той, хто керує
  timer: Timer; deadline: number | null;                             // таймер ходу в секундах (0 вимкнено) і кінець відліку фази в годиннику сервера
  duo: DuoView | null;                                               // партія двох; board[i].key тоді лише мій ключ
};
/** done: чиїх агентів уже знайдено всіх; guess: хто зараз відкриває; keys: обидва ключі, лише після over. */
export type DuoView = Omit<Duo, 'keys'> & { done: Team[]; guess: Team[]; keys: Record<Team, Key[]> | null };

export type Action =
  | { type: 'seat'; team: null }
  | { type: 'seat'; team: Team; role: Role }
  | { type: 'shuffle' }
  | { type: 'setRole'; player: string; team: null }
  | { type: 'setRole'; player: string; team: Team; role: Role }
  | { type: 'start' }
  | { type: 'timer'; sec: Timer }
  | { type: 'clue'; word: string; number: number | 'inf'; targets: number[] }
  | { type: 'mark'; card: number | null }
  | { type: 'reveal'; card: number; turn: number }
  | { type: 'endTurn'; turn: number }
  | { type: 'endGame' }
  | { type: 'rematch' }
  | { type: 'toSetup' }
  | { type: 'addWords'; words: string[] }
  | { type: 'dropWord'; word: string };
