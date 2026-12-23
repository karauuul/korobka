// Каляки: стан, дії, view (docs/spec-doodle.md). Клієнт імпортує звідси лише типи й сталі без залежностей сервера.
import type { PlayerId } from '../types.ts';

/** Скільки секунд малюємо: обирає той, хто керує. */
export const TIMES = [60, 90, 120] as const;
export type Time = (typeof TIMES)[number];
export const TEXT_MS = 45_000;    // написати чи описати
export const GRACE_MS = 4_000;    // після кінця відліку: чернетки ще долітають, тоді крок закриває будь-хто (time)
export const MAX_STEPS = 7;       // довшого ланцюжка на великому столі не чекаємо
export const TEXT_MAX = 60;

export type Kind = 'text' | 'ink';
/** Аркуш ланцюжка: фраза або малюнок (ink.ts) і хто його зробив. */
export type Item = { by: PlayerId; kind: Kind; v: string };
/** Голос: який аркуш поточного ланцюжка (індекс) сподобався. Один на ланцюжок. */
export type Votes = Record<PlayerId, number>;
export type Over = { players: PlayerId[]; winners: PlayerId[]; hearts: Record<PlayerId, number> };

export type State = {
  phase: 'setup' | 'play' | 'show' | 'over';
  time: Time;
  seats: PlayerId[];                 // хто за столом зараз
  order: PlayerId[];                 // коло партії, сталий від старту: ланцюжок i на кроці k робить order[(i + k) % n]
  steps: number; step: number;
  until: number;                     // кінець відліку кроку
  turn: number;                      // росте на кожному кроці й кожному відкритому аркуші (STALE)
  /** ТАЄМНЕ до показу: ланцюжок i починає order[i]. */
  chains: Item[][];
  /** ТАЄМНЕ: зроблене на цьому кроці; open: людина ще править чи сховала сторінку, але час скінчиться і підемо з тим, що є. */
  made: Record<PlayerId, { v: string; open?: true }>;
  ideas: Record<PlayerId, string[]>;
  at: { c: number; n: number };      // показ: ланцюжок і скільки його аркушів відкрито
  votes: Votes[];
  over: Over | null;
};

export type Blocker = 'NEED_PLAYERS';
export type Code = Blocker | 'NOT_HOST' | 'PHASE' | 'STALE' | 'NOT_SEATED' | 'NOT_YOUR_TURN' | 'BAD_TEXT' | 'BAD_INK' | 'TOO_EARLY' | 'BAD_ITEM' | 'OWN_ITEM';

export type View = {
  phase: State['phase'];
  time: Time;
  seats: PlayerId[]; order: PlayerId[];
  you: PlayerId | null;              // я за столом
  steps: number; step: number; until: number | null; turn: number;
  ready: PlayerId[];                 // хто вже здав цей крок
  /** Моє завдання: що зробити і з чого (фраза чи малюнок сусіда; null: перша фраза). mine: що я вже здав. */
  task: { kind: Kind; from: string | null; ideas: string[]; mine: string | null } | null;
  /** Показ: лише відкриті аркуші поточного ланцюжка. */
  show: { c: number; len: number; by: PlayerId; items: Item[]; votes: Votes } | null;
  over: (Over & { book: Item[][]; votes: Votes[] }) | null;
};

export type { Action } from './action.ts';
export type { PlayerId };
