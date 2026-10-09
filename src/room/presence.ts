// Хто щойно прийшов (рух від подій): різниця присутніх між двома знімками. Без DOM, тож перевіряється node --test.
import type { RoomView, UserId } from '../shared/protocol.ts';

/** Онлайн у next, яких не було онлайн у prev. Без prev (перший знімок після входу чи перепідключення) нікого: сцена просто є. */
export function arrivals(prev: RoomView | null, next: RoomView): UserId[] {
  if (!prev) return [];
  const was = new Set(prev.members.filter((m) => m.online).map((m) => m.id));
  return next.members.filter((m) => m.online && !was.has(m.id)).map((m) => m.id);
}

/** Порожні плитки арту Кодових імен (TILES у ui.tsx), які видно на сцені і 1440, і 375 (решту ховає градієнт під назвою чи край):
 *  одна з них підскакує кольором аватара того, хто прийшов. */
const EMPTY = [8, 6];
export function hopTile(id: UserId) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return EMPTY[Math.abs(h) % EMPTY.length];
}
