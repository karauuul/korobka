// Пігулка живої гри «Каляк» поверх кімнати: чиста функція з view, як turn() з signal.ts.
import type { GameStatus } from '../../room/game-props.ts';
import { S } from '../../shared/strings/index.ts';
import type { PlayerId } from '../types.ts';
import type { View } from './types.ts';

export function status(v: View, name: (id: PlayerId) => string | undefined): GameStatus {
  if (v.phase === 'setup') return { text: S.dlSetup };
  if (v.phase === 'over') return { text: S.dlResults };
  if (v.phase === 'play') return { text: v.step % 2 ? S.dlPainting : S.dlWriting };
  const n = name(v.show!.by);
  return { text: n ? `${S.dlShows} ${n}` : S.dlShowing };
}
export const watching = (v: View, p: PlayerId) => v.phase !== 'setup' && !v.seats.includes(p);
