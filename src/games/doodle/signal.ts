// Сигнал «твій хід» «Каляк»: оболонка бере turn() з реєстру (room/games.ts), тож тут лише чисті функції з view.
import type { Turn } from '../../shared/attention.ts';
import type { View } from './types.ts';

/** Чекають на мене: новий аркуш у руках (раз на крок) або мій ланцюжок на показі (раз на ланцюжок, а не на кожен аркуш). */
export const turn = (v: View): Turn => ({
  turn: v.phase === 'show' ? 1000 * (v.show!.c + 1) + v.turn - v.show!.items.length : v.turn,
  mine: v.phase === 'play' ? !!v.task && !v.ready.includes(v.you!) : v.phase === 'show' && v.show!.by === v.you,
  over: v.phase === 'over',
});

/** На кого чекає стіл: перший, хто ще не здав; на показі той, чия фраза. */
export const actor = (v: View): string | null => (v.phase === 'play' ? v.seats.find((p) => !v.ready.includes(p)) ?? null : v.phase === 'show' ? v.show!.by : null);
