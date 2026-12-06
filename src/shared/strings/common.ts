// Спільні тексти і помічники для інших модулів strings/.
import { GAMES, type GameId } from '../../games/meta.ts';
import { nb, pluralUk } from '../text.ts';

export const range = (a: number, b: number) => (a === b ? `${a}` : `${a}–${b}`);
const PLAYERS = { one: 'гравець', few: 'гравці', many: 'гравців', other: 'гравця' } as Record<string, string>;
/** «1 гравець, 3 гравці, 5 гравців» (spec 1.8). */
export const players = (n: number) => `${n} ${PLAYERS[pluralUk.select(n)]}`;

export const common = {
  sound: 'Звук',
  /** Пігулка біля моєї фішки. */
  you: 'ти',
  /** Біля ніка того, хто не на зв’язку. */
  away: 'офлайн',
  title: (id: GameId) => GAMES[id].title,
  /** Підпис плитки гри: «4–12 · 15 хв» (system.md «Плитка гри в перемикачі»). */
  gameMeta: (id: GameId) => `${range(GAMES[id].min, GAMES[id].max)} · ${GAMES[id].minutes} хв`,
  /** Чип на плитці гри, яка ще не готова (є в реєстрі, немає екрана). */
  soon: 'скоро',
  play: 'Грати',
  enter: 'Увійти',
  close: 'Закрити',
  link: 'Посилання',
  offline: 'Немає зв’язку',
  online: 'Знову на зв’язку',
  homeAria: 'коробка, на головну',
  /** Лічильник місць для скрінрідера: «4 з 12», а не «4 скісна 12». */
  outOf: (n: number, max: number) => `${n} з ${max}`,

  // правила (поки лише назва й подяка авторам)
  rules: 'Правила',
  rulesLearn: 'Як грати',
  rulesFind: 'Знайти відповідь',
  rulesNow: 'Зараз',
  rulesSearch: 'Пошук у правилах',
  rulesNone: 'Не знайшли.',
  rulesAll: 'Усі запитання',
  rulesTurn: 'Твій хід',
  rulesAria: (id: GameId) => `Правила: ${GAMES[id].title}`,
  credit: {
    codenames: nb('Кодові імена за мотивами гри Влаади Хватіла.'),
    detective: nb('Змовник за мотивами гри Олександра Невського та Олега Сидоренка.'),
  },

  // сервер
  notFound: 'Такої сторінки в коробці немає.',
} as const;
