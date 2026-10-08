// Вхід (/): нова кімната, повернення в кімнату, код кімнати.
import { GAMES, type GameId } from '../../games/meta.ts';
import { players } from './common.ts';

export const entry = {
  newRoom: 'Нова кімната',
  create: 'Створити',
  goBack: 'Повернутися',
  games: 'Ігри',
  roomLabel: 'Кімната',
  roomAria: (code: string) => `Кімната ${code}`,
  inRoom: (n: number) => `У кімнаті ${players(n)}`,
  rooms: 'Кімнати',
  roomsTooMany: 'Забагато нових кімнат',
  roomsFull: 'Зараз забагато кімнат',
  roomFailed: 'Не вийшло відкрити кімнату',

  // код кімнати (spec v2 2.4)
  codeLabel: 'Код кімнати',
  codeWrong: (code: string) => `Кімнати ${code} немає`,
  codeTooMany: 'Забагато спроб',
  backRoomAria: (code: string) => `Повернутися в кімнату ${code}`,
  backAria: (code: string, id: GameId, count: number) => `Повернутися в кімнату ${code}, ${GAMES[id].title}, ${players(count)}`,
} as const;
