// Сигнал «твій хід» Кодових імен: оболонка кімнати бере turn() з реєстру (room/games.ts) і тримає його в головному чанку,
// тож тут лише типи й одна чиста функція, без екрана гри.
import type { Turn } from '../../shared/attention.ts';
import type { View } from './types.ts';

/** Чекають на мене: у clue я підказую за команду ходу, у guess відгадую за неї. */
export const waitingOnMe = (v: View) => !!v.me && v.me.team === v.team
  && ((v.phase === 'clue' && v.me.role === 'captain') || (v.phase === 'guess' && v.me.role === 'guesser'));

export const turn = (v: View): Turn => ({ turn: v.turn, mine: waitingOnMe(v), over: v.phase === 'over' });
