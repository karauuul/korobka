// Пігулка живої гри Морського бою поверх кімнати: чиста функція з view, як turn() з signal.ts.
import type { GameStatus } from '../../room/game-props.ts';
import { S } from '../../shared/strings/index.ts';
import type { PlayerId } from '../types.ts';
import type { View } from './types.ts';

export function status(v: View): GameStatus {
  if (v.phase === 'setup') return { text: S.bsSeating };
  if (v.phase === 'place') return { text: S.bsPlacing };
  if (v.phase === 'over') return { text: S.bsResults, tone: v.over?.winner ?? undefined };
  return { text: S.bsTurn[v.turn], tone: v.turn };
}

/** Глядач для чату столу: без команди. */
export const watching = (v: View, id: PlayerId) => !v.teams[id];
