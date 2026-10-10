// Меню корони Кодових імен: оболонка кімнати бере hostActions() з реєстру (room/games.ts) і тримає його в головному чанку,
// як turn() з signal.ts, тож тут лише чиста функція з view, без екрана гри.
import type { HostAction } from '../../room/game-props.ts';
import { S } from '../../shared/strings/index.ts';
import type { Action, View } from './types.ts';

const act = (a: Action) => ({ t: 'game.action', a }) as const;

/** У лобі партії ще немає: завершити = закрити сесію для всіх (game.end), і там само «Перемішати». Посеред партії дія гри
 *  endGame (підсумки без переможця). У підсумках нічого: «Ще раз» і «У кімнату» вже на них. */
export function hostActions(v: View): HostAction[] {
  const end = { key: 'end', label: S.endGame, icon: 'i-close', sure: S.endGameSure };
  if (v.phase === 'setup') return [{ ...end, scope: 'setup', msg: { t: 'game.end' } }, { key: 'shuffle', label: S.cnShuffle, icon: 'i-dice', msg: act({ type: 'shuffle' }) }];
  // озброєння в межах ходу: новий хід чи нова партія («Ще раз» з іншої вкладки, turn росте) не закривається тапом, озброєним ще для старої
  if (v.phase === 'clue' || v.phase === 'guess') return [{ ...end, scope: v.turn, msg: act({ type: 'endGame' }) }];
  return [];
}
