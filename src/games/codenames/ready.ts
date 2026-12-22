// Чи можна починати партію Кодових імен (spec 5.3, 5.4): спільне для сервера (start, rematch, view) і лобі.
// Без node-залежностей: view присутності не бачить, тож лобі рахує ті самі причини з room.members[].online.
import type { PlayerId } from '../types.ts';
import type { Blocker, Seat, Team } from './types.ts';

/** Скільки людей треба цьому столу: двоє грають удвох (duo.ts), а троє вже ні, тоді до чотирьох. */
export const tableMin = (seats: Record<PlayerId, Seat | null>) => (Object.values(seats).filter(Boolean).length > 2 ? 4 : 2);

/** Причини в порядку лотка. Рахуються лише місця тих, хто на зв’язку (`online`): місце того, хто відійшов, лишається за ним,
 *  але без нього партія не починається. Без `online` рахуються всі місця. */
export function blockers(seats: Record<PlayerId, Seat | null>, online: (p: PlayerId) => boolean = () => true): Blocker[] {
  const list = Object.entries(seats).flatMap(([p, x]) => (x && online(p) ? [x] : []));
  const has = (team: Team, role: Seat['role']) => list.some((x) => x.team === team && x.role === role);
  const out: Blocker[] = [];
  if (list.length === 2 && tableMin(seats) === 2) return out;   // рівно двоє за столом і обоє на зв’язку: партія двох за будь-якої розсадки
  if (list.length < 4) out.push('NEED_PLAYERS');
  if (!has('a', 'captain')) out.push('NEED_CAPTAIN_A');
  if (!has('b', 'captain')) out.push('NEED_CAPTAIN_B');
  if (!has('a', 'guesser')) out.push('NEED_GUESSER_A');
  if (!has('b', 'guesser')) out.push('NEED_GUESSER_B');
  return out;
}
