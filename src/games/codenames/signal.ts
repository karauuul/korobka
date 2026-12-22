// Сигнал «твій хід» Кодових імен: оболонка кімнати бере turn() з реєстру (room/games.ts) і тримає його в головному чанку,
// тож тут лише типи й одна чиста функція, без екрана гри.
import type { Turn } from '../../shared/attention.ts';
import type { View } from './types.ts';

/** Чекають на мене: у clue я підказую за команду ходу, у guess відгадую за неї; удвох у guess відкриває не той, хто підказав (duo.guess). */
export const waitingOnMe = (v: View) => !!v.me && (v.duo && v.phase === 'guess' ? v.duo.guess.includes(v.me.team) : v.me.team === v.team
  && ((v.phase === 'clue' && v.me.role === 'captain') || (v.phase === 'guess' && v.me.role === 'guesser')));

export const turn = (v: View): Turn => ({ turn: v.turn, mine: waitingOnMe(v), over: v.phase === 'over' });

/** На кого чекає стіл: хто підказує, а коли підказка вже є, перший за порядком місць, хто відгадує за команду ходу. */
export function actor(v: View): string | null {
  if (v.duo && v.phase === 'guess') return v.order.find((p) => v.seats[p] && v.duo!.guess.includes(v.seats[p]!.team)) ?? null;
  const role = v.phase === 'clue' ? 'captain' : v.phase === 'guess' ? 'guesser' : null;
  return (role && v.order.find((p) => v.seats[p]?.team === v.team && v.seats[p]?.role === role)) || null;
}
