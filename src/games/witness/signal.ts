// Сигнал «твій хід» Свідків: чиста функція з view (room/games.ts).
import type { Turn } from '../../shared/attention.ts';
import type { View } from './types.ts';

export const turn = (v: View): Turn => ({
  turn: v.turns,
  // свої картки в моєму view null: так видно, що я за столом і ще граю, а хід мій
  mine: v.phase === 'play' && v.me && v.turn !== null && v.racks[v.turn] === null,
  over: v.phase === 'over',
});

/** На кого чекає стіл: той, чий хід. */
export const actor = (v: View) => (v.phase === 'play' ? v.turn : null);
