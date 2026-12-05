// Сигнал «твій хід» «Хто я?»: оболонка бере turn() з реєстру (room/games.ts), тож лише чиста функція з view.
import type { Turn } from '../../shared/attention.ts';
import type { View } from './types.ts';

/** Чекають на мене: моє питання (хід щойно перейшов до мене) або картка, яку я ще не написав. Голосувати кожне питання не стукає. */
export const turn = (v: View): Turn => ({
  turn: v.phase === 'write' ? -1 : v.turn,
  mine: v.phase === 'write' ? !!v.write?.to && v.write.word === null : v.phase === 'play' && v.me && v.asker !== null && v.cards[v.asker]?.word === null,
  over: v.phase === 'over',
});
