// Сигнал «твій хід» Балу масок: оболонка кімнати бере turn() з реєстру (room/games.ts), тож тут лише чиста функція з view.
import type { Turn } from '../../shared/attention.ts';
import type { View } from './types.ts';

/** Чекають на мене: мій хід, моє рішення під столом, моя сила, вікно заперечення, де я ще не відповів, показ, де я ще не готовий. */
export function waitingOnMe(v: View, me: string | null): boolean {
  if (!me || !v.me) return false;
  if (v.phase === 'turn') return v.active === me;
  if (v.phase === 'under') return v.under?.by === me;
  if (v.phase === 'power') return v.power?.owner === me;
  if (v.phase === 'claim') return !!v.claim && v.claim.by !== me && v.claim.answers[me] === undefined;
  return false;
}

/** Оболонка не передає мого id, тож проєкція гравця несе його сама (view.you). */
export const turn = (v: View): Turn => ({ turn: v.turn, mine: waitingOnMe(v, v.you), over: v.phase === 'over' });

/** На кого чекає стіл: хто вирішує під столом чи про свою силу, чий хід; після оголошення (і під час показу)
 *  перший за місцями, хто ще не відповів. */
export function actor(v: View): string | null {
  if (v.phase === 'show') return v.seats.find((p) => !v.ready.includes(p)) ?? null;
  if (v.phase === 'turn') return v.active;
  if (v.phase === 'under') return v.under?.by ?? null;
  if (v.phase === 'power') return v.power?.owner ?? null;
  if (v.phase === 'claim' && v.claim) return v.seats.find((p) => p !== v.claim!.by && v.claim!.answers[p] === undefined) ?? v.claim.by;
  return null;
}
