// Пігулка живої гри «Хто я?» поверх кімнати: чиста функція з view, як turn() з signal.ts.
import type { GameStatus } from '../../room/game-props.ts';
import { S } from '../../shared/strings/index.ts';
import type { PlayerId } from '../types.ts';
import type { View } from './types.ts';

export function status(v: View, name: (id: PlayerId) => string | undefined): GameStatus {
  if (v.phase === 'setup') return { text: S.whSetup };
  if (v.phase === 'write') return { text: S.whWriting };
  if (v.phase === 'over') return { text: S.whResults };
  const n = v.asker ? name(v.asker) : undefined;
  return { text: n ? `${S.whAsks} ${n}` : S.title('whoami') };
}
