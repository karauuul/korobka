// Пігулка живої гри Кодових імен: оболонка кімнати бере status() з реєстру (room/games.ts) і тримає його в головному чанку,
// як turn() з signal.ts, тож тут лише чиста функція з view, без екрана гри.
import type { GameStatus } from '../../room/game-props.ts';
import { S } from '../../shared/strings/index.ts';
import type { PlayerId } from '../types.ts';
import type { View } from './types.ts';

/** Лобі: розсадка; підказка: хто підказує за команду ходу (немає його чи ніка: просто хід команди); відгадування: хід команди;
 *  кінець: підсумки кольором переможців. name: нік учасника кімнати за id. */
export function status(v: View, name: (id: PlayerId) => string | undefined): GameStatus {
  if (v.phase === 'setup') return { text: S.cnSeating };
  if (v.phase === 'over') return { text: S.cnResults, tone: v.over?.winner ?? undefined };
  if (v.duo) return duoStatus(v, name);
  if (v.phase === 'clue') {
    const capt = Object.entries(v.seats).find(([, s]) => s?.team === v.team && s.role === 'captain')?.[0];
    const n = capt && name(capt);
    if (n) return { text: S.cnGivesBy(n), tone: v.team };
  }
  return { text: S.cnTurn[v.team], tone: v.team };
}

/** Удвох: хто підказує чи відгадує; без права на помилку відкривають обоє, а коли ключ одного вичерпано, лише він сам. Колір один, спільний. */
function duoStatus(v: View, name: (id: PlayerId) => string | undefined): GameStatus {
  const by = v.phase === 'clue' ? [v.team] : v.duo!.guess, n = name(Object.keys(v.seats).find((p) => v.seats[p]?.team === by[0]) ?? '');
  return { text: by.length > 1 || !n ? S.cnSudden : v.phase === 'clue' ? S.cnGivesBy(n) : S.cnGuessesBy(n), tone: 'b' };
}

/** Глядач для чату столу (позначка біля ніка): без місця за столом. */
export const watching = (v: View, id: PlayerId) => !v.seats[id];
