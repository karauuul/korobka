// Пігулка живої гри Свідків поверх кімнати: чиста функція з view, як turn() з signal.ts.
import type { GameStatus } from '../../room/game-props.ts';
import { S } from '../../shared/strings/index.ts';
import type { PlayerId } from '../types.ts';
import type { View } from './types.ts';

export function status(v: View, name: (id: PlayerId) => string | undefined): GameStatus {
  if (v.phase === 'setup') return { text: S.wtSetup };
  if (v.phase === 'over') return { text: S.wtResults };
  const n = v.turn ? name(v.turn) : undefined;
  return { text: n ? `${S.wtTurn}: ${n}` : S.title('witness') };
}

/** Глядач для чату столу: без місця. */
export const watching = (v: View, id: PlayerId) => v.phase !== 'setup' && !v.seats.includes(id);
