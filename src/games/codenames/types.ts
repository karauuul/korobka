// Кодові імена: стан, дії, view (spec v1 5.3, v2 4.6). Клієнт імпортує звідси лише типи.
import { z } from 'zod';
import type { PlayerId } from '../types.ts';
import { ADD_CHARS } from './own.ts';

export type Team = 'a' | 'b';                       // a = Помаранчеві, b = Сині
export type Key = Team | 'n' | 'x';                 // n нейтральна, x чорна
export type Role = 'captain' | 'guesser';
export type Seat = { team: Team; role: Role };
export type Tile = { word: string; key: Key; by: PlayerId | null; clue: number | null };   // by != null: відкрита
// similar: невідкрите слово поля, схоже на підказку в мить її появи (similarOnBoard), або null; позначка для всіх, без штрафу
export type Clue = { team: Team; word: string; number: number | 'inf'; targets: number[]; by: PlayerId; similar: string | null };
// ended: endGame, без переможця; players: хто сидів за столом у мить кінця (той, хто прийшов на підсумки, не грав);
// teams: їхні команди в ту мить, тож вихід із кімнати після кінця не міняє переможців
export type Over = { winner: Team | null; reason: 'all' | 'black' | 'gift' | 'ended'; players: PlayerId[]; teams: Record<PlayerId, Team> };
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
};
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
};

const team = z.enum(['a', 'b']);
const role = z.enum(['captain', 'guesser']);
const card = z.number().int().min(0).max(24);
const turn = z.number().int().min(0);
const player = z.string().min(1).max(64);

export const action = z.union([
  z.object({ type: z.literal('seat'), team: z.null() }),
  z.object({ type: z.literal('seat'), team, role }),
  z.object({ type: z.literal('shuffle') }),
  z.object({ type: z.literal('setRole'), player, team: z.null() }),
  z.object({ type: z.literal('setRole'), player, team, role }),
  z.object({ type: z.literal('start') }),
  z.object({ type: z.literal('timer'), sec: z.union([z.literal(0), z.literal(60), z.literal(90), z.literal(120)]) }),
  z.object({ type: z.literal('clue'), word: z.string().max(100), number: z.union([z.number().int().min(0).max(9), z.literal('inf')]), targets: z.array(card).max(9) }),
  z.object({ type: z.literal('mark'), card: card.nullable() }),
  z.object({ type: z.literal('reveal'), card, turn }),
  z.object({ type: z.literal('endTurn'), turn }),
  z.object({ type: z.literal('endGame') }),
  z.object({ type: z.literal('rematch') }),
  z.object({ type: z.literal('toSetup') }),
  // пакетом: вставлений список однією дією, бо дія на слово впиралась у ліміт частоти сокета. Разом до 400 знаків, як поле
  // панелі: навіть зі знаками, які JSON пише \uXXXX (6 байтів), пакет менший за 16 KB
  z.object({ type: z.literal('addWords'), words: z.array(z.string().max(32)).min(1).max(200).refine((ws) => ws.join('').length <= ADD_CHARS) }),
  z.object({ type: z.literal('dropWord'), word: z.string().max(40) }),
]);
export type Action = z.infer<typeof action>;
