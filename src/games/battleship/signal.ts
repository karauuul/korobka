// Сигнал «твій хід» Морського бою: чиста функція з view (room/games.ts).
import type { Turn } from '../../shared/attention.ts';
import type { View } from './types.ts';

/** Чекають на мене: розстановка, поки моя команда не готова; бій, коли стріляє моя команда. */
export const turn = (v: View): Turn => ({
  turn: v.phase === 'place' ? -1 : v.turns,
  mine: !!v.me && (v.phase === 'place' ? !v.boards[v.me].ready : v.phase === 'fire' && v.turn === v.me),
  over: v.phase === 'over',
});

/** На кого чекає стіл: перший за порядком приходу в команді, що стріляє, а в розстановці в тій одній, що ще не готова. */
export function actor(v: View): string | null {
  const [a, b] = [v.boards.a.ready, v.boards.b.ready];
  const team = v.phase === 'fire' ? v.turn : v.phase === 'place' && a !== b ? (a ? 'b' : 'a') : null;
  return (team && Object.keys(v.teams).find((p) => v.teams[p] === team)) || null;
}
