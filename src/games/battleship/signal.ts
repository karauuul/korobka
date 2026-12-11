// Сигнал «твій хід» Морського бою: чиста функція з view (room/games.ts).
import type { Turn } from '../../shared/attention.ts';
import type { View } from './types.ts';

/** Чекають на мене: розстановка, поки моя команда не готова; бій, коли стріляє моя команда. */
export const turn = (v: View): Turn => ({
  turn: v.phase === 'place' ? -1 : v.turns,
  mine: !!v.me && (v.phase === 'place' ? !v.boards[v.me].ready : v.phase === 'fire' && v.turn === v.me),
  over: v.phase === 'over',
});
