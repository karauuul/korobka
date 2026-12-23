// Лічба питань і нотатки: чисті функції, спільні для сервера й клієнта.
import { CARD, CATS, DECK, type Ask, type View } from './types.ts';
import type { PlayerId } from '../types.ts';

export const fits = (id: string, q: Ask) => {
  const c = CARD[id];
  return (c.color === q.is || c.time === q.is) && (q.cat === null || c.cat === q.cat);
};

/** Скільки карток під питання бачить гравець to: усі таємні картки за столом, крім його власних. */
export const answer = (racks: Record<PlayerId, string[]>, to: PlayerId, q: Ask) =>
  Object.entries(racks).reduce((n, [p, cards]) => n + (p === to ? 0 : cards.filter((c) => fits(c, q)).length), 0);

/** Картки, які точно не мої: видимі (у інших, у підказках, у тих, хто пішов) і відкинуті прямою відповіддю «у тебе N», коли вона не лишає
 *  вибору: жодної, або всі (одна в групі, три в усіх). Висновки з кількох відповідей разом гра лишає гравцеві. */
export function notMine(v: View, me: PlayerId): Set<string> {
  const out = new Set([...v.alibi, ...v.gone]);
  for (const [p, r] of Object.entries(v.racks)) if (p !== me) for (const c of r ?? []) out.add(c);
  for (const e of v.log) {
    if (e.kind !== 'ask' || e.self === null || e.self === undefined) continue;
    const all = e.self === (e.cat ? 1 : CATS.length);
    if (e.self && !all) continue;
    for (const c of DECK) if ((e.cat === null || c.cat === e.cat) && fits(c.id, e) !== all) out.add(c.id);
  }
  return out;
}
