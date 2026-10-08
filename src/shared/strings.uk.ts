// Увесь текст інтерфейсу (spec 1.8). Перевіряє scripts/lint-text.ts.
// Нуль пояснювального тексту (рішення 2026-10-08): видимі лише вордмарк, назви ігор, «Грати», цифри й помилки в момент помилки.
// Решта живе в aria-label.
import { GAMES, type GameId } from '../games/meta.ts';
import { nb, pluralUk } from './text.ts';

const range = (a: number, b: number) => (a === b ? `${a}` : `${a}–${b}`);
const PLAYERS = { one: 'гравець', few: 'гравці', many: 'гравців', other: 'гравця' } as Record<string, string>;
/** «1 гравець, 3 гравці, 5 гравців» (spec 1.8). */
const players = (n: number) => `${n} ${PLAYERS[pluralUk.select(n)]}`;

export const S = {
  // лендінг
  sound: 'Звук',
  gamesAria: 'Ігри',
  title: (id: GameId) => GAMES[id].title,
  play: 'Грати',
  /** Факти зі старих смужок живуть тут: гравці й хвилини з реєстру ігор. */
  newRoomAria: (id: GameId) => {
    const g = GAMES[id];
    return `Грати: ${g.title}, нова кімната, ${range(g.min, g.max)} гравців, ${g.minutes[1]} хв`;
  },
  rulesAria: (id: GameId) => `Правила: ${GAMES[id].title}`,
  roomsTooMany: 'Забагато нових кімнат.',
  roomsFull: 'Зараз забагато кімнат.',
  roomFailed: 'Не вийшло відкрити кімнату.',

  // квиток коду
  codeAria: 'Код кімнати з 4 цифр',
  codeForm: 'Зайти за кодом',
  codeWrong: 'Такої кімнати немає.',
  codeTooMany: 'Забагато спроб.',
  offline: 'Немає зв’язку.',
  gone: 'Цієї кімнати вже немає.',
  backAria: (code: string, id: GameId, count: number) => `Повернутися в кімнату ${code}, ${GAMES[id].title}, ${players(count)}`,

  homeAria: 'коробка, на головну',
  login: 'Увійти через Discord',

  // кімната (поки без ігор)
  room: 'Кімната',
  roomTitle: (code: string) => `Кімната ${code} · коробка`,
  copyLink: 'Скопіювати посилання',
  copied: 'Скопійовано',
  copyFailed: 'Не вийшло скопіювати.',

  // правила (поки лише назва й подяка авторам)
  rules: 'Правила',
  credit: {
    codenames: nb('Кодові імена за мотивами гри Влаади Хватіла.'),
    detective: nb('Детектив клуб за мотивами гри Олександра Невського та Олега Сидоренка.'),
  },

  // сервер
  notFound: 'Такої сторінки в коробці немає.',
} as const;
