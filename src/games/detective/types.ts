// Змовник (у спеці «Детектив клуб», id `detective`): стан, дії, view (spec v1 6.3, v2 4.6; decisions-log 2026-12-05).
// Клієнт імпортує звідси лише типи й межі.
import { z } from 'zod';
import type { PlayerId } from '../types.ts';

/** Картка: шлях від /cards/, напр. `v1/0007.webp` (колода з теки) чи `dev/007.svg` (заглушка поза продом). */
export type CardId = string;
export type Phase = 'setup' | 'word' | 'play' | 'discuss' | 'vote' | 'over';
export type Length = 'standard' | 'short';
export type Play = { by: PlayerId; card: CardId; pass: 1 | 2 };

export type Round = {
  ap: PlayerId; word: string | null; conspirator: PlayerId | null;
  queue: PlayerId[];                           // черга play: p1..pk, ведучий, p1..pk
  qi: number;                                  // хто ходить у play
  plays: Play[];
  speaker: number;                             // індекс у [ведучий, p1..pk] під час discuss
  voters: PlayerId[];                          // p1..pk
  votes: Record<PlayerId, PlayerId | null>;    // null: утримався (skip того, хто керує)
};
/** Розіграний раунд: усе в ньому публічне. */
export type Recap = {
  round: number; ap: PlayerId; word: string; conspirator: PlayerId;
  plays: Play[]; votes: Record<PlayerId, PlayerId | null>; deltas: Record<PlayerId, number>; caught: boolean;
};
export type LogEvent =
  | { kind: 'word'; ap: PlayerId }
  | { kind: 'play'; by: PlayerId; pass: 1 | 2 }
  | { kind: 'discuss' }
  | { kind: 'vote' }
  | { kind: 'voted'; by: PlayerId }
  | { kind: 'verdict'; round: number; caught: boolean }
  | { kind: 'skip'; ap: PlayerId }
  | { kind: 'void' }
  | { kind: 'over'; reason: OverReason };
export type LogEntry = { n: number } & LogEvent;
/** done: усі раунди зіграно; ended: той, хто керує, завершив; few: за столом лишилось менше 4. */
export type OverReason = 'done' | 'ended' | 'few';

export type State = {
  phase: Phase; length: Length;
  seats: PlayerId[];                           // за столом у порядку ходу; решта учасників дивиться
  schedule: PlayerId[]; ri: number;            // ведучі раундів; ri: поточний
  firstAp: PlayerId | null;                    // перший ведучий партії: реванш починає з наступного місця
  deck: CardId[]; discard: CardId[]; hands: Record<PlayerId, CardId[]>;
  scores: Record<PlayerId, number>; scoringRounds: Record<PlayerId, number>;
  r: Round | null; last: Recap | null; history: Recap[];
  turn: number;                                // росте з кожним ходом у play і зі зміною фази
  over: { reason: OverReason; players: PlayerId[] } | null;
  log: LogEntry[]; logN: number;
  cards: number;                               // скільки карток у теці на мить останнього погляду (лобі показує причину DECK_SMALL)
};

export const HAND = 6;
export const MIN_DECK = 120;
export const WORD_MAX = 32;

/** Причини, чому не можна почати, у порядку рядка лотка (spec 6.4). */
export type Blocker = 'NEED_PLAYERS' | 'TOO_MANY' | 'DECK_SMALL';
export type Code = Blocker
  | 'NOT_HOST' | 'PHASE' | 'NOT_YOUR_TURN' | 'STALE' | 'NOT_SEATED' | 'TABLE_FULL' | 'NOT_IN_HAND' | 'WORD_FORMAT' | 'BAD_TARGET' | 'BAD_SPEAKER';

export type Role = 'ap' | 'detective' | 'conspirator' | 'player' | 'spectator';
/** Зіграна картка у view: card лише своя, ведучого й після розкриття (discuss), інакше null (сорочка). */
export type PlayView = { by: PlayerId; card: CardId | null; pass: 1 | 2 };

export type View = {
  me: PlayerId | null;                         // хто дивиться (свій id не таємниця)
  phase: Phase; length: Length;
  seats: PlayerId[];
  /** Моя роль у поточному раунді: player до слова ведучого, spectator поза столом. */
  role: Role;
  rounds: number; ri: number;                  // раундів у партії і поточний (з 0)
  ap: PlayerId | null;
  /** Слово: ведучому й детективам від chooseWord, усім з discuss; змовникові й глядачам до discuss null. */
  word: string | null;
  hand: CardId[] | null;                       // лише своя рука; глядач null
  plays: PlayView[];
  queue: PlayerId[]; qi: number;               // черга play і хто зараз кладе
  speakers: PlayerId[]; speaker: number;       // [ведучий, p1..pk] і хто пояснює
  voters: PlayerId[];
  voted: PlayerId[];                           // хто вже проголосував (за кого, видно лише після вердикту)
  myVote: PlayerId | null;                     // свій голос, доки йде голосування
  scores: Record<PlayerId, number>;            // лише свій рахунок, усі після over
  scoringRounds: Record<PlayerId, number>;     // так само
  last: Recap | null; history: Recap[];
  turn: number; deck: number;
  cards: number;                               // карток у теці (лобі)
  startBlockers: Blocker[];
  over: { reason: OverReason; players: PlayerId[]; winners: PlayerId[] } | null;
  log: LogEntry[];
};

const turn = z.number().int().min(0);
const player = z.string().min(1).max(64);
const card = z.string().min(1).max(40);

export const action = z.union([
  z.object({ type: z.literal('seat'), on: z.boolean() }),
  z.object({ type: z.literal('shuffleSeats') }),
  z.object({ type: z.literal('length'), value: z.enum(['standard', 'short']) }),
  z.object({ type: z.literal('start') }),
  z.object({ type: z.literal('chooseWord'), card, word: z.string().max(200) }),
  z.object({ type: z.literal('playCard'), card, turn }),
  z.object({ type: z.literal('speak'), index: z.number().int().min(0).max(8) }),
  z.object({ type: z.literal('toVote') }),
  z.object({ type: z.literal('vote'), target: player, turn }),
  // turn: хід, на який дивився той, хто керує; дія, що встигла раніше (карта, останній голос), робить пропуск застарілим, а не
  // пропуском наступного. Без turn (стара вкладка до перезавантаження) як раніше
  z.object({ type: z.literal('skip'), turn: turn.optional() }),
  z.object({ type: z.literal('voidRound'), turn: turn.optional() }),
  z.object({ type: z.literal('endGame') }),
  z.object({ type: z.literal('rematch') }),
  z.object({ type: z.literal('toSetup') }),
]);
export type Action = z.infer<typeof action>;
