// Свідки: стан, дії, view (docs/spec-witness.md). Клієнт імпортує звідси лише типи й сталі без залежностей сервера.
import type { PlayerId } from '../types.ts';

export const CATS = ['who', 'where', 'what'] as const;
export type Cat = (typeof CATS)[number];
export const COLORS = ['red', 'blue', 'green', 'yellow'] as const;
export type Color = (typeof COLORS)[number];
export const MODES = ['both', 'color'] as const;
/** both: питати про колір по всіх картках чи в одній групі; color: лише про колір по всіх. */
export type Mode = (typeof MODES)[number];

/** Картка: id це `${cat}:${k}`, у кожній групі по дві картки кожного кольору. */
export type Card = { id: string; cat: Cat; name: string; color: Color };
const NAMES: Record<Cat, string[]> = {
  who: ['Пекарка', 'Рибалка', 'Гончар', 'Вчителька', 'Листоноша', 'Мірошник', 'Знахарка', 'Коваль'],
  where: ['Млин', 'Ярмарок', 'Пасіка', 'Криниця', 'Вокзал', 'Маяк', 'Театр', 'Пристань'],
  what: ['Глечик', 'Ключ', 'Парасолька', 'Ножиці', 'Чайник', 'Люлька', 'Сопілка', 'Підкова'],
};
export const DECK: Card[] = CATS.flatMap((cat) => NAMES[cat].map((name, k) => ({ id: `${cat}:${k}`, cat, name, color: COLORS[k % COLORS.length] })));
export const CARD: Record<string, Card> = Object.fromEntries(DECK.map((c) => [c.id, c]));

/** Питання: скільки карток кольору color (у групі cat, якщо є) бачить гравець to. */
export type Ask = { color: Color; cat: Cat | null };
export type LogEvent =
  | { kind: 'ask'; by: PlayerId; to: PlayerId; color: Color; cat: Cat | null; answer: number }
  | { kind: 'accuse'; by: PlayerId; cards: string[]; ok: boolean }
  | { kind: 'gone'; by: PlayerId; cards: string[] }
  | { kind: 'over'; winner: PlayerId | null };
export type LogEntry = { n: number } & LogEvent;
/** Запис у стані: у питання ще скільки таких карток у кожного, хто не to (ТАЄМНЕ: кожному лише своє). */
export type StateEntry = LogEntry & { selfs?: Record<PlayerId, number> };
/** Запис у view: self це скільки таких карток у мене (той самий висновок, що з відповіді й видимих карток). */
export type ViewEntry = LogEntry & { self?: number | null };

export type State = {
  phase: 'setup' | 'play' | 'over';
  mode: Mode;
  seats: PlayerId[];                                    // порядок за столом = черга
  /** Три таємні картки кожного: хто, де, чим (власник їх не бачить). */
  racks: Record<PlayerId, string[]>;
  /** Підказки: зайві картки, які бачить лише власник. */
  alibi: Record<PlayerId, string[]>;
  /** Картки тих, хто пішов посеред партії: відкриті всім. */
  gone: string[];
  out: PlayerId[];                                      // звинуватили хибно: більше не ходять
  turn: PlayerId | null; turns: number;
  over: { winner: PlayerId | null; players: PlayerId[]; racks: Record<PlayerId, string[]> } | null;
  log: StateEntry[]; logN: number;
};

export type Code = 'NEED_PLAYERS' | 'NOT_HOST' | 'PHASE' | 'STALE' | 'NOT_YOUR_TURN' | 'NOT_SEATED' | 'BAD_TARGET' | 'BAD_ASK' | 'BAD_CARDS' | 'OUT';

export type View = {
  phase: State['phase'];
  mode: Mode;
  seats: PlayerId[];
  me: boolean;
  /** Картки за столом: свої null, поки йде партія. */
  racks: Record<PlayerId, string[] | null>;
  alibi: string[];
  gone: string[];
  out: PlayerId[];
  turn: PlayerId | null; turns: number;
  over: State['over'];
  log: ViewEntry[];
};

export type { Action } from './action.ts';
export type { PlayerId };
