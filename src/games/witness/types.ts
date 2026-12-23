// Свідки: стан, дії, view (docs/spec-witness.md). Клієнт імпортує звідси лише типи й сталі без залежностей сервера.
import type { PlayerId } from '../types.ts';

export const CATS = ['who', 'where', 'what'] as const;
export type Cat = (typeof CATS)[number];
export const COLORS = ['red', 'blue', 'green', 'yellow'] as const;
export type Color = (typeof COLORS)[number];
export const TIMES = ['day', 'night'] as const;
export type Time = (typeof TIMES)[number];
/** Про що питають: колір або день і ніч. */
export const TRAITS = [...COLORS, ...TIMES] as const;
export type Trait = (typeof TRAITS)[number];

/** Картка: id це `${cat}:${k}`. У групі кожне поєднання кольору й часу рівно одне, тож питаннями можна вирахувати будь-яку. */
export type Card = { id: string; cat: Cat; name: string; color: Color; time: Time };
// перша четвірка й друга йдуть тими самими кольорами; ніч: зірочка біля назви
const NAMES: Record<Cat, string[]> = {
  who: ['Пекарка*', 'Рибалка*', 'Гончар', 'Вчителька', 'Листоноша', 'Мірошник', 'Знахарка*', 'Коваль*'],
  where: ['Млин', 'Ярмарок', 'Пасіка', 'Криниця', 'Вокзал*', 'Маяк*', 'Театр*', 'Пристань*'],
  what: ['Глечик', 'Ключ*', 'Парасолька', 'Ножиці', 'Чайник*', 'Люлька', 'Сопілка*', 'Підкова*'],
};
export const DECK: Card[] = CATS.flatMap((cat) => NAMES[cat].map((n, k): Card => ({ id: `${cat}:${k}`, cat, name: n.replace('*', ''), color: COLORS[k % 4], time: n.endsWith('*') ? 'night' : 'day' })));
export const CARD: Record<string, Card> = Object.fromEntries(DECK.map((c) => [c.id, c]));

/** Питання: скільки карток з ознакою is (у групі cat, якщо є) бачить гравець. */
export type Ask = { is: Trait; cat: Cat | null };
export type LogEvent =
  | { kind: 'ask'; by: PlayerId; to: PlayerId; is: Trait; cat: Cat | null; answer: number }
  | { kind: 'name'; by: PlayerId; cards: string[]; ok: boolean }
  | { kind: 'gone'; by: PlayerId; cards: string[] }
  | { kind: 'over'; winner: PlayerId | null };
export type LogEntry = { n: number } & LogEvent;
/** Запис у стані: у питання ще скільки таких карток у кожного, хто не to (ТАЄМНЕ: кожному лише своє). */
export type StateEntry = LogEntry & { selfs?: Record<PlayerId, number> };
/** Запис у view: self це скільки таких карток у мене (той самий висновок, що з відповіді й видимих карток). */
export type ViewEntry = LogEntry & { self?: number | null };

export type State = {
  phase: 'setup' | 'play' | 'over';
  seats: PlayerId[];                                    // порядок за столом = черга
  /** Три таємні картки кожного: хто, де, чим (власник їх не бачить). */
  racks: Record<PlayerId, string[]>;
  /** Підказки: зайві картки, які бачить лише власник. */
  alibi: Record<PlayerId, string[]>;
  /** Картки тих, хто пішов посеред партії: відкриті всім. */
  gone: string[];
  out: PlayerId[];                                      // назвали хибно: більше не ходять і бачать свої картки
  turn: PlayerId | null; turns: number;
  over: { winner: PlayerId | null; players: PlayerId[]; racks: Record<PlayerId, string[]> } | null;
  log: StateEntry[]; logN: number;
};

export type Code = 'NEED_PLAYERS' | 'NOT_HOST' | 'PHASE' | 'STALE' | 'NOT_YOUR_TURN' | 'NOT_SEATED' | 'BAD_TARGET' | 'BAD_CARDS';

export type View = {
  phase: State['phase'];
  seats: PlayerId[];
  me: boolean;
  /** Картки за столом: свої null, поки я ще вгадую. */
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
