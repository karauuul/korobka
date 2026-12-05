// Меню корони «Хто я?»: чиста функція з view (room/games.ts). Посеред партії: пропустити хід того, хто питає, і завершити партію.
import type { HostAction, PlayerAction } from '../../room/game-props.ts';
import { S } from '../../shared/strings/index.ts';
import type { Action, View } from './types.ts';

const act = (a: Action) => ({ t: 'game.action', a }) as const;

export function hostActions(v: View): HostAction[] {
  if (v.phase !== 'write' && v.phase !== 'play') return [];
  const end: HostAction = { key: 'end', label: S.endGame, icon: 'i-close', sure: S.endGameSure, scope: `${v.phase}:${v.turn}`, msg: act({ type: 'endGame' }) };
  if (v.phase === 'write') return [{ key: 'go', label: S.whGoNow, icon: 'i-play', msg: act({ type: 'go' }) }, end];
  return [{ key: 'skip', label: S.whSkip, icon: 'i-right', scope: v.turn, msg: act({ type: 'skip', turn: v.turn }) }, end];
}

export const playerActions = (): PlayerAction[] => [];
