// Пігулка живої гри Балу масок (оболонка кімнати, room/games.ts): коротко, хто зараз діє.
import type { GameStatus } from '../../room/game-props.ts';
import { S } from '../../shared/strings/index.ts';
import type { PlayerId } from '../types.ts';
import type { View } from './types.ts';

export function status(v: View, name: (id: PlayerId) => string | undefined): GameStatus {
  if (v.phase === 'setup') return { text: S.mkSeating };
  if (v.phase === 'show') return { text: S.mkShow };
  if (v.phase === 'over') return { text: S.mkResults };
  const who = v.phase === 'under' ? v.under?.by : v.phase === 'power' ? v.power?.owner : v.phase === 'claim' ? v.claim?.by : v.active;
  const n = who && name(who);
  return { text: n ? S.mkTurnOf(n) : S.title('masks') };
}
