// Бал масок: стан, дії, view (docs/spec-masks.md). Клієнт імпортує звідси лише типи й константи.
import { z } from 'zod';
import type { PlayerId } from '../types.ts';

/** Десять масок балу. Порядок сталий: так стоять у віялі оголошення й у правилах. */
export const MASKS = ['lion', 'sun', 'peacock', 'cat', 'raven', 'fox', 'owl', 'parrot', 'hare', 'moth'] as const;
export type Mask = (typeof MASKS)[number];
/** Місце за столом: гравець (його id) або порожній стілець `#0`, `#1` (id гравців без `#`). */
export type Spot = string;
export const isChair = (x: Spot) => x.startsWith('#');

/** Числа партії (калібровані sim.test.ts, spec-masks 3). */
export const START = 6;          // дукатів на старті
export const GOAL = 16;          // поріг перемоги
export const FINE = 1;           // штраф самозванця
/** Від скількох гравців перша половина столу починає з дукатом більше (sim: вирівнює шанси місць). */
export const EARLY_FROM = 6;
export const CLAIM_MS = 12_000;  // вікно заперечення
export const SHOW_MS = 15_000;   // показ масок на початку
/** Північ: бал починається о 20:00 (повний) чи о 22:00 (короткий) і закінчується опівночі після цілих кіл, тож ходів у всіх порівну.
 *  Повний бал це близько 48 ходів на будь-який стіл (12 кіл на чотирьох, 6 на вісьмох), короткий удвічі менше. */
export const CLOCKS = [20, 22] as const;
export type Clock = (typeof CLOCKS)[number];
export const roundsOf = (c: Clock, n: number) => Math.max(2, Math.round(((24 - c) * 12) / n));
export const turnsOf = (c: Clock, n: number) => roundsOf(c, n) * n;
export const MIN_SEATS = 4;
export const MAX_SEATS = 8;
/** Стільці з масками для малого столу: 4 гравці мають 2, 5 мають 1. Масок у грі завжди щонайменше 6. */
export const chairsFor = (n: number) => Math.max(0, 6 - n);

/** Хто що тримає: публічно лише рух дукатів. bank це банк балу (безмежний), pot скарбничка. */
export type Purse = PlayerId | 'bank' | 'pot';
export type Move = { from: Purse; to: Purse; n: number };

export type Phase = 'setup' | 'show' | 'turn' | 'under' | 'claim' | 'power' | 'over';
/** Хід під столом: звичайний (swap) чи сила Зайця (hare). */
export type Under = { by: PlayerId; target: Spot; kind: 'swap' | 'hare' };
export type Claim = { by: PlayerId; mask: Mask; deadline: number; answers: Record<PlayerId, boolean> };
/** Сила, що чекає на вибір: власник, оголошена маска і та, чию силу застосовує (Папуга повторює іншу). */
export type Power = { owner: PlayerId; claimed: Mask; mask: Mask };
/** Відкриття після заперечення: хто відкрив і що. Видно всім, поки не почався наступний хід. */
export type Reveal = { claimed: Mask; shown: { spot: Spot; mask: Mask }[]; owner: PlayerId | null };
export type OverReason = 'goal' | 'broke' | 'midnight' | 'ended';
export type Over = { reason: OverReason; winners: PlayerId[]; players: PlayerId[]; coins: Record<PlayerId, number> };

export type LogEvent =
  | { kind: 'turn'; by: PlayerId; step: number }
  | { kind: 'peek'; by: PlayerId }
  | { kind: 'under'; by: PlayerId; target: Spot; hare: boolean }
  // однаковий запис, міняли чи ні: «маски повернулись з-під столу»
  | { kind: 'swap'; by: PlayerId; target: Spot; hare: boolean }
  | { kind: 'claim'; by: PlayerId; mask: Mask }
  | { kind: 'answer'; by: PlayerId; contest: boolean }
  | { kind: 'reveal'; claimed: Mask; spots: Spot[]; owner: PlayerId | null }
  | { kind: 'power'; by: PlayerId; claimed: Mask; mask: Mask; target: Spot | null; guess: Mask | null; hit: boolean | null }
  | { kind: 'coins'; moves: Move[] }
  | { kind: 'polonaise' }
  | { kind: 'skip'; by: PlayerId }
  | { kind: 'left'; by: PlayerId; chair: Spot }
  | { kind: 'over'; reason: OverReason; winners: PlayerId[] };
export type LogEntry = { n: number } & LogEvent;

export type State = {
  phase: Phase;
  /** Лобі: хто за столом (порядок посадки). У партії: порядок ходу за столом. */
  seats: PlayerId[];
  chairs: Spot[];
  masks: Mask[];                                   // маски цієї партії (у порядку MASKS)
  /** ТАЄМНЕ: чия маска де. Лише сервер. */
  at: Record<Spot, Mask>;
  /** ТАЄМНЕ: що кожен гравець законно знає про кожне місце (null: не знає). view бере лише власне місце. */
  know: Record<PlayerId, Record<Spot, Mask | null>>;
  /** ТАЄМНЕ: що Лис щойно підгледів (лише йому, до наступного ходу). */
  peeked: Record<PlayerId, { spot: Spot; mask: Mask } | null>;
  coins: Record<PlayerId, number>;
  pot: number;
  bank: number;                                    // скільки дукатів банк видав мінус прийняв (перевірка збереження)
  clock: Clock; limit: number; step: number;       // step: скільки ходів зіграно; limit: північ
  active: number;                                  // індекс у seats того, чий хід
  first: number;                                   // хто ходив першим у цій партії (ротація на «Ще раз»)
  turn: number;                                    // лічильник для STALE: росте на кожній зміні фази в партії
  deadline: number;                                // кінець показу (show)
  ready: PlayerId[];                               // показ: хто вже запам’ятав
  under: Under | null;
  claim: Claim | null;
  power: Power | null;
  reveal: Reveal | null;
  last: Mask | null;                               // остання застосована сила (не Папуги), її повторює Папуга
  over: Over | null;
  log: LogEntry[]; logN: number;
};

export type Blocker = 'NEED_PLAYERS';
export type Code = Blocker
  | 'NOT_HOST' | 'PHASE' | 'STALE' | 'NOT_YOUR_TURN' | 'NOT_SEATED' | 'TABLE_FULL' | 'NO_PLAYER' | 'FIRST_ROUND'
  | 'BAD_TARGET' | 'BAD_MASK' | 'ANSWERED' | 'TOO_EARLY';

/** Що потрібно від власника сили. */
export type Need = 'spot' | 'player' | 'guess' | null;

export type View = {
  phase: Phase;
  seats: PlayerId[]; chairs: Spot[]; masks: Mask[];
  /** Я за столом. */
  me: boolean;
  /** Мій id, якщо я за столом (сигнал «твій хід» оболонки); глядачу null. */
  you: PlayerId | null;
  /** Моя маска, якщо я її знаю і відтоді її не могли підмінити. Глядач і хто не знає: null. */
  mine: Mask | null;
  /** Усі маски: лише показ на початку й підсумки. */
  faces: Record<Spot, Mask> | null;
  coins: Record<PlayerId, number>; pot: number;
  clock: Clock; limit: number; step: number;
  active: PlayerId | null; turn: number; firstRound: boolean;
  deadline: number | null;                         // кінець показу чи вікна заперечення (годинник сервера)
  ready: PlayerId[];
  under: Under | null;
  claim: Claim | null;
  power: (Power & { need: Need }) | null;
  reveal: Reveal | null;
  /** Лише Лисові: що він щойно підгледів. */
  peek: { spot: Spot; mask: Mask } | null;
  last: Mask | null;
  over: Over | null;
  log: LogEntry[];
  startBlockers: Blocker[];
};

const turn = z.number().int().min(0);
const player = z.string().min(1).max(64);
const mask = z.enum(MASKS);

export const action = z.union([
  z.object({ type: z.literal('seat'), sit: z.boolean() }),
  z.object({ type: z.literal('place'), player, sit: z.boolean() }),
  z.object({ type: z.literal('clock'), start: z.union([z.literal(20), z.literal(22)]) }),
  z.object({ type: z.literal('start') }),
  z.object({ type: z.literal('ready') }),
  z.object({ type: z.literal('flip'), turn }),
  z.object({ type: z.literal('peek'), turn }),
  z.object({ type: z.literal('under'), turn, target: player }),
  // вибір під столом однакової довжини: 0 або 1
  z.object({ type: z.literal('swap'), turn, did: z.union([z.literal(0), z.literal(1)]) }),
  z.object({ type: z.literal('claim'), turn, mask }),
  z.object({ type: z.literal('answer'), turn, contest: z.boolean() }),
  z.object({ type: z.literal('close'), turn }),
  z.object({ type: z.literal('power'), turn, target: player.nullable(), guess: mask.nullable() }),
  z.object({ type: z.literal('skip'), turn }),
  z.object({ type: z.literal('endGame') }),
  z.object({ type: z.literal('rematch') }),
  z.object({ type: z.literal('toSetup') }),
]);
export type Action = z.infer<typeof action>;
