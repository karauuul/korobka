// Кого екран Кодових імен уже показує: оболонка бере shown() з реєстру (room/games.ts) і лишає в капсулі гри аватари лише решті,
// тож кожна людина на екрані один раз (і ім’я переходу av-<id> однозначне). Чиста функція з view, як status() і turn().
import type { PlayerId } from '../types.ts';
import type { View } from './types.ts';

/** Лобі: усі (місця команд і ті, хто дивиться); партія й підсумки: ті, хто сидить у командах (рейки, картки команд). */
export function shown(v: View): readonly PlayerId[] | 'all' {
  if (v.phase === 'setup') return 'all';
  return Object.keys(v.seats).filter((p) => v.seats[p]);
}
