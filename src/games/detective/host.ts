// Меню корони Змовника: оболонка бере hostActions() з реєстру (room/games.ts), тут лише чиста функція з view.
import type { HostAction, PlayerAction } from '../../room/game-props.ts';
import { S } from '../../shared/strings/index.ts';
import type { Action, View } from './types.ts';

const act = (a: Action) => ({ t: 'game.action', a }) as const;

/** Посеред раунду: пропустити того, на кого чекає гра (spec 6.3 skip), анулювати раунд, завершити партію. Озброєння в межах ходу. */
export function hostActions(v: View): HostAction[] {
  if (v.phase === 'setup' || v.phase === 'over') return [];
  const scope = v.turn;
  return [
    { key: 'skip', label: S.dcSkip, icon: 'i-right', sure: S.dcSkipSure, scope, msg: act({ type: 'skip', turn: v.turn }) },
    { key: 'void', label: S.dcVoid, icon: 'i-retry', sure: S.dcVoidSure, scope, msg: act({ type: 'voidRound', turn: v.turn }) },
    { key: 'end', label: S.endGame, icon: 'i-close', sure: S.endGameSure, scope, msg: act({ type: 'endGame' }) },
  ];
}

/** Меню гравця в підготовці: посадити за стіл чи пересадити в глядачі робить сам гравець; у того, хто керує, тут лише дії кімнати. */
export function playerActions(_v: View, _p: string): PlayerAction[] {
  return [];
}
