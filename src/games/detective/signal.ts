// Сигнал «твій хід» Змовника: оболонка кімнати бере turn() з реєстру (room/games.ts), тож тут лише чиста функція з view.
import type { Turn } from '../../shared/attention.ts';
import type { View } from './types.ts';

/** Чекають на мене: слово (я ведучий), моя картка в play, мій голос, якого ще немає. */
export function waitingOnMe(v: View): boolean {
  const me = v.me;
  if (me === null) return false;
  if (v.phase === 'word') return v.ap === me;
  if (v.phase === 'play') return v.queue[v.qi] === me;
  if (v.phase === 'vote') return v.voters.includes(me) && !v.voted.includes(me);
  return false;
}

export const turn = (v: View): Turn => ({ turn: v.turn, mine: waitingOnMe(v), over: v.phase === 'over' });
