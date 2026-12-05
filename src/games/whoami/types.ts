// Хто я?: стан, дії, view (docs/spec-whoami.md 3). Клієнт імпортує звідси лише типи й сталі без залежностей сервера.
import { z } from 'zod';
import type { PlayerId } from '../types.ts';

export const DECKS = ['world', 'ua', 'animals', 'things', 'own'] as const;
export type Deck = (typeof DECKS)[number];
export const ANSWERS = ['yes', 'no', 'idk', 'got'] as const;
export type Answer = (typeof ANSWERS)[number];
/** Підсумок питання: відповідь більшості або нічия між лідерами. */
export type Out = Answer | 'split';
/** in: ще вгадує; got: вгадав; out: вичерпав ліміт; gave: здався. */
export type Status = 'in' | 'got' | 'out' | 'gave';
/** by: автор своєї картки (набір own) або null. */
export type Card = { word: string; by: PlayerId | null; asked: number; status: Status };

export type LogEvent =
  | { kind: 'turn'; by: PlayerId }
  | { kind: 'answer'; by: PlayerId; out: Out }
  | { kind: 'open'; by: PlayerId; word: string; status: Exclude<Status, 'in'>; asked: number }
  | { kind: 'over' };
export type LogEntry = { n: number } & LogEvent;

export type State = {
  phase: 'setup' | 'write' | 'play' | 'over';
  deck: Deck;
  seats: PlayerId[];                                                   // порядок за столом = черга
  cards: Record<PlayerId, Card>;
  writes: Record<PlayerId, { by: PlayerId; word: string | null }>;    // write: адресат → автор і слово
  limit: number;
  asker: PlayerId | null; turn: number;
  q: number; votes: Record<PlayerId, Answer>;
  last: { q: number; by: PlayerId; out: Out } | null;
  over: { players: PlayerId[]; places: PlayerId[][] } | null;
  used: string[];
  log: LogEntry[]; logN: number;
};

export type Blocker = 'NEED_PLAYERS';
export type Code = Blocker | 'NOT_HOST' | 'PHASE' | 'STALE' | 'NOT_YOUR_TURN' | 'NOT_SEATED' | 'WORD_FORMAT' | 'NO_VOTES';

/** Картка у view: слово null, поки власник сам на неї дивиться і ще не відкрив. */
export type CardView = Omit<Card, 'word'> & { word: string | null };
export type View = {
  phase: State['phase'];
  deck: Deck;
  seats: PlayerId[];
  me: boolean;                                                         // я за столом
  cards: Record<PlayerId, CardView>;
  limit: number;
  asker: PlayerId | null; turn: number;
  q: number; votes: Record<PlayerId, Answer>;
  last: State['last'];
  /** write: кому пишу я і що вже написав; хто з авторів уже написав. */
  write: { to: PlayerId | null; word: string | null; wrote: PlayerId[]; authors: PlayerId[] } | null;
  over: State['over'];
  log: LogEntry[];
};

/** Своя картка: 1–32 знаки, хоч одна літера; літери, цифри, пробіл, ’, дефіс, крапка. */
export const OWN_MAX = 32;
export const OWN_RE = /^(?=.*\p{L})[\p{L}\p{M}\d ’.-]+$/u;

const q = z.number().int().min(0);
export const action = z.union([
  z.object({ type: z.literal('deck'), deck: z.enum(DECKS) }),
  z.object({ type: z.literal('start') }),
  z.object({ type: z.literal('write'), word: z.string().max(100) }),
  z.object({ type: z.literal('go') }),
  z.object({ type: z.literal('vote'), q, answer: z.enum(ANSWERS) }),
  z.object({ type: z.literal('next'), q }),
  z.object({ type: z.literal('giveUp'), q }),
  z.object({ type: z.literal('skip'), turn: q }),
  z.object({ type: z.literal('endGame') }),
  z.object({ type: z.literal('rematch') }),
]);
export type Action = z.infer<typeof action>;
export type { PlayerId };
