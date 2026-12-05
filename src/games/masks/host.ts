// Меню корони Балу масок (оболонка кімнати, room/games.ts): пропустити хід, що завис, і завершити партію; меню гравця в лобі.
import type { HostAction, PlayerAction } from '../../room/game-props.ts';
import { S } from '../../shared/strings/index.ts';
import type { PlayerId } from '../types.ts';
import { MAX_SEATS, type Action, type View } from './types.ts';

const act = (a: Action) => ({ t: 'game.action', a }) as const;
const PLAY = ['turn', 'under', 'claim', 'power'];

/** Посеред партії: «Пропустити хід» (хтось відійшов і всі чекають) і «Завершити партію» (підсумки без переможця). Обидва в межах ходу. */
export function hostActions(v: View): HostAction[] {
  if (v.phase === 'show') return [{ key: 'end', label: S.endGame, icon: 'i-close', sure: S.endGameSure, scope: v.turn, msg: act({ type: 'endGame' }) }];
  if (!PLAY.includes(v.phase)) return [];
  return [
    { key: 'skip', label: S.mkSkip, icon: 'i-right', scope: v.turn, msg: act({ type: 'skip', turn: v.turn }) },
    { key: 'end', label: S.endGame, icon: 'i-close', sure: S.endGameSure, scope: v.turn, msg: act({ type: 'endGame' }) },
  ];
}

/** Лобі: посадити за стіл чи підняти дивитися. */
export function playerActions(v: View, p: PlayerId): PlayerAction[] {
  if (v.phase !== 'setup') return [];
  if (v.seats.includes(p)) return [{ key: 'stand', label: S.mkStand, icon: 'i-eye', msg: act({ type: 'place', player: p, sit: false }) }];
  return v.seats.length < MAX_SEATS ? [{ key: 'sit', label: S.mkToTable, icon: 'i-plus', msg: act({ type: 'place', player: p, sit: true }) }] : [];
}
