// Меню корони «Свідків»: пропустити хід того, хто завис, і завершити партію.
import type { HostAction, PlayerAction } from '../../room/game-props.ts';
import { S } from '../../shared/strings/index.ts';
import type { Action, View } from './types.ts';

const act = (a: Action) => ({ t: 'game.action', a }) as const;

export function hostActions(v: View): HostAction[] {
  if (v.phase !== 'play') return [];
  return [
    { key: 'skip', label: S.wtSkip, icon: 'i-right', scope: v.turns, msg: act({ type: 'skip', turns: v.turns }) },
    { key: 'end', label: S.endGame, icon: 'i-close', sure: S.endGameSure, scope: v.turns, msg: act({ type: 'endGame' }) },
  ];
}
export const playerActions = (): PlayerAction[] => [];
