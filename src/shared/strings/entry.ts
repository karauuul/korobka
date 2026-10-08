// Вхід (/): ігри, нова кімната, квиток коду.
import { GAMES, type GameId } from '../../games/meta.ts';
import { players, range } from './common.ts';

export const entry = {
  gamesAria: 'Ігри',
  /** Факти зі старих смужок живуть тут: гравці й хвилини з реєстру ігор. */
  newRoomAria: (id: GameId) => {
    const g = GAMES[id];
    return `Грати: ${g.title}, нова кімната, ${range(g.min, g.max)} гравців, ${g.minutes} хв`;
  },
  roomsTooMany: 'Забагато нових кімнат.',
  roomsFull: 'Зараз забагато кімнат.',
  roomFailed: 'Не вийшло відкрити кімнату.',

  // квиток коду
  codeAria: 'Код кімнати з 4 цифр',
  codeForm: 'Зайти за кодом',
  codeWrong: 'Такої кімнати немає.',
  codeTooMany: 'Забагато спроб.',
  gone: 'Цієї кімнати вже немає.',
  backAria: (code: string, id: GameId, count: number) => `Повернутися в кімнату ${code}, ${GAMES[id].title}, ${players(count)}`,
} as const;
