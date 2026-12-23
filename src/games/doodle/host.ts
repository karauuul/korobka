// Меню корони «Каляк»: закрити крок, не чекаючи тих, хто завис, і завершити партію.
import type { HostAction, PlayerAction } from '../../room/game-props.ts';
import { S } from '../../shared/strings/index.ts';
import type { Action, View } from './types.ts';

const act = (a: Action) => ({ t: 'game.action', a }) as const;

export function hostActions(v: View): HostAction[] {
  if (v.phase !== 'play' && v.phase !== 'show') return [];
  const end: HostAction = { key: 'end', label: S.endGame, icon: 'i-close', sure: S.endGameSure, scope: v.turn, msg: act({ type: 'endGame' }) };
  return v.phase === 'play' ? [{ key: 'go', label: S.dlGo, icon: 'i-right', scope: v.turn, msg: act({ type: 'go', turn: v.turn }) }, end] : [end];
}
export const playerActions = (): PlayerAction[] => [];
