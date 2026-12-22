// Меню корони Кодових імен: оболонка кімнати бере hostActions() з реєстру (room/games.ts) і тримає його в головному чанку,
// як turn() з signal.ts, тож тут лише чиста функція з view, без екрана гри.
import type { HostAction, PlayerAction } from '../../room/game-props.ts';
import type { PlayerId } from '../types.ts';
import { S } from '../../shared/strings/index.ts';
import type { Action, Team, View } from './types.ts';
import { TEAM_MAX } from './ui.ts';

const act = (a: Action) => ({ t: 'game.action', a }) as const;

/** У лобі партії ще немає: завершити = закрити сесію для всіх (game.end), і там само «Перемішати». Посеред партії дія гри
 *  endGame (підсумки без переможця). У підсумках нічого: «Ще раз» і «У кімнату» вже на них. */
export function hostActions(v: View): HostAction[] {
  const end = { key: 'end', label: S.endGame, icon: 'i-close', sure: S.endGameSure };
  if (v.phase === 'setup') return [];   // підготовка це сама кімната: завершувати нічого, «Перемішати» стоїть у доці
  // озброєння в межах ходу: новий хід чи нова партія («Ще раз» з іншої вкладки, turn росте) не закривається тапом, озброєним ще для старої
  if (v.phase === 'clue' || v.phase === 'guess') return [{ ...end, scope: v.turn, msg: act({ type: 'endGame' }) }];
  return [];
}

/** Меню гравця в того, хто керує (макет room): у підготовці посадити того, хто підказуватиме, перенести в іншу команду чи в глядачі;
 *  того, хто дивиться, посадити в команду. У грі місця міняють лише аварійні пігулки дока (нікому підказувати чи відгадувати). */
export function playerActions(v: View, p: PlayerId): PlayerAction[] {
  if (v.phase !== 'setup' || !Object.hasOwn(v.seats, p)) return [];
  const size = (t: Team) => Object.values(v.seats).filter((x) => x?.team === t).length;
  const to = (t: Team): PlayerAction => ({ key: `to-${t}`, label: S.cnMoveTo[t], icon: 'i-swap', msg: act({ type: 'setRole', player: p, team: t, role: 'guesser' }) });
  const seat = v.seats[p];
  if (!seat) return (['a', 'b'] as const).filter((t) => size(t) < TEAM_MAX).map(to);
  const watch: PlayerAction = { key: 'watch', label: S.cnToWatch, icon: 'i-close', msg: act({ type: 'setRole', player: p, team: null }) };
  if (size('a') + size('b') === 2) return [watch];   // двоє за столом грають удвох: команд і ролей немає
  const o: Team = seat.team === 'a' ? 'b' : 'a';
  return [
    ...(seat.role === 'captain' ? [] : [{ key: 'capt', label: S.cnWillCaptain, icon: 'i-eye', msg: act({ type: 'setRole', player: p, team: seat.team, role: 'captain' }) }]),
    ...(size(o) < TEAM_MAX ? [to(o)] : []),
    watch,
  ];
}
