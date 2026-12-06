// Чому партію ще не почати: спільне для сервера й лобі; без zod і правил, щоб клієнт не тягнув їх у бандл.
import { GAMES } from '../meta.ts';
import type { PlayerId } from '../types.ts';
import { MIN_DECK, type Blocker } from './types.ts';

const MIN = GAMES.detective.min;
const MAX = GAMES.detective.max;

export function blockers(seats: readonly PlayerId[], cards: number, online?: (p: PlayerId) => boolean): Blocker[] {
  const n = online ? seats.filter(online).length : seats.length;
  const out: Blocker[] = [];
  if (n < MIN) out.push('NEED_PLAYERS');
  if (n > MAX) out.push('TOO_MANY');
  if (cards < MIN_DECK) out.push('DECK_SMALL');
  return out;
}
