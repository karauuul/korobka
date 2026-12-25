// Меню корони Морського бою: чиста функція з view (room/games.ts). Посеред партії лише завершити її.
import type { HostAction, PlayerAction } from '../../room/game-props.ts';
import { S } from '../../shared/strings/index.ts';
import type { PlayerId } from '../types.ts';
import type { Action, View } from './types.ts';

const act = (a: Action) => ({ t: 'game.action', a }) as const;

export function hostActions(v: View): HostAction[] {
  if (v.phase !== 'place' && v.phase !== 'fire') return [];
  const skip: HostAction = { key: 'skip', label: v.phase === 'place' ? S.bsGoNow : S.bsSkip, icon: v.phase === 'place' ? 'i-play' : 'i-right', scope: v.turns, msg: act({ type: 'skip', turns: v.turns }) };
  return [skip, { key: 'end', label: S.endGame, icon: 'i-close', sure: S.endGameSure, scope: `${v.phase}:${v.turns}`, msg: act({ type: 'endGame' }) }];
}

export const playerActions = (_v: View, _p: PlayerId): PlayerAction[] => [];
