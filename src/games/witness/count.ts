// Відповідь на питання: чисті функції, спільні для сервера й клієнта.
import { CARD, type Ask } from './types.ts';
import type { PlayerId } from '../types.ts';

export const fits = (id: string, q: Ask) => CARD[id]?.color === q.color && (q.cat === null || CARD[id].cat === q.cat);

/** Скільки карток під питання бачить гравець to: усі таємні картки за столом, крім його власних. */
export function answer(racks: Record<PlayerId, string[]>, to: PlayerId, q: Ask): number {
  let n = 0;
  for (const [p, cards] of Object.entries(racks)) if (p !== to) for (const c of cards) if (fits(c, q)) n++;
  return n;
}
