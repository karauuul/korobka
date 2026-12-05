// Пігулка живої гри Змовника: оболонка кімнати бере status() з реєстру (room/games.ts), тут лише чиста функція з view.
import type { GameStatus } from '../../room/game-props.ts';
import { S } from '../../shared/strings/index.ts';
import type { PlayerId } from '../types.ts';
import type { View } from './types.ts';

export function status(v: View, name: (id: PlayerId) => string | undefined): GameStatus {
  if (v.phase === 'setup') return { text: S.dcSeats };
  if (v.phase === 'over') return { text: S.dcResults };
  const ap = v.ap ? name(v.ap) : undefined;
  if (v.phase === 'word' && ap) return { text: S.dcSeeks(ap) };
  if (v.phase === 'play') {
    const n = name(v.queue[v.qi]);
    if (n) return { text: S.dcPlays(n) };
  }
  if (v.phase === 'discuss') {
    const n = name(v.speakers[v.speaker]);
    if (n) return { text: S.dcExplains(n) };
  }
  if (v.phase === 'vote') return { text: S.dcVoting };
  return { text: S.dcRound(v.ri + 1, v.rounds) };
}
