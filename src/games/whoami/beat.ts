// Такт сцени «Хто я?» (agent/design/v7/brief.md «стіл не видає раніше за картку»): знімок із закритим питанням уже несе наступний хід,
// але стіл ще мить стоїть на попередньому, доки фішки з’їдуть, картка перевернеться й ляже печатка. Лише вигляд: дії йдуть за живим view, крім голосу: він за питання на столі.
// Чисті функції без DOM.
import type { UserId } from '../../shared/protocol.ts';
import { fresh, lastN } from './events.ts';
import type { Out, View } from './types.ts';

/** Мс від знімка: фішки поїхали, штамп відповіді, переворот, печатка «Вгадано» (вона ж у sfx.ts). */
export const AT = { chips: 60, stamp: 220, flip: 140, got: 700 } as const;
/** Скільки стіл тримає попередній хід: те саме питання далі, хід пішов, картку відкрито. */
const HOLD = { stay: 380, pass: 900, open: 1400 } as const;
/** Остання картка партії відкрилась, стіл відпущено: за скільки приходять підсумки. */
export const END_AT = 500;

/** Штамп відповіді доживає і після того, як стіл відпущено. */
const STAMP = 1250;

/** hold: скільки тримати попередній знімок; ms: скільки живе сам такт (штамп). */
export type Beat = { n: number; by: UserId; out: Out | null; open: boolean; hold: number; ms: number };
export type Stage = { key: string; n: number; live: View; held: View | null; beat: Beat | null };

export const begin = (v: View, key: string): Stage => ({ key, n: lastN(v.log, null), live: v, held: null, beat: null });
/** Новий знімок. Нова відповідь посеред такту ставить стіл на останній бачений знімок, тож недограний такт скінчився одразу. calm: без руху. */
export function step(s: Stage, v: View, key: string, calm: boolean): Stage {
  if (v === s.live && key === s.key) return s;
  if (key !== s.key) return begin(v, key);
  const n = lastN(v.log, s.n), next = { ...s, n, live: v };
  let beat: Beat | null = null;
  for (const e of fresh(v.log, s.n)) {
    if (e.kind === 'answer') beat = { n: e.n, by: e.by, out: e.out, open: false, hold: v.asker === e.by ? HOLD.stay : HOLD.pass, ms: STAMP };
    if (e.kind === 'open') beat = { n: e.n, by: e.by, out: beat?.out ?? null, open: true, hold: HOLD.open, ms: HOLD.open };
  }
  if (!beat) return next;
  if (calm || !v.cards[beat.by]) return { ...next, held: null, beat: { ...beat, hold: 0 } };
  return { ...next, held: s.live, beat: { ...beat, ms: Math.max(beat.hold, beat.ms) } };
}
/** Стіл відпущено; all: і штамп догорів. */
export const release = (s: Stage, all = false): Stage => (s.held || (all && s.beat) ? { ...s, held: null, beat: all ? null : s.beat } : s);
/** Що зараз на столі: попередній знімок, але картка, яку саме відкривають, уже нова. */
export function shown({ held, beat, live }: Stage): View {
  if (!held || !beat) return held ?? live;
  const c = live.cards[beat.by];
  return beat.open && c && held.cards[beat.by] ? { ...held, cards: { ...held.cards, [beat.by]: { ...held.cards[beat.by], word: c.word, status: c.status, asked: c.asked } } } : held;
}
