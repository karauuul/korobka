// Увесь текст інтерфейсу (spec 1.8). Перевіряє scripts/lint-text.ts.
import { GAMES, type GameId } from '../games/meta.ts';

const NB = '\u{A0}';
/** «№ 01» з нерозривним пробілом (рішення 30). */
export const no = (n: string) => `№${NB}${n}`;

const range = (a: number, b: number) => (a === b ? `${a}` : `${a}–${b}`);
const players = (min: number, max: number) => `${range(min, max)}${NB}гравців`;
const all = Object.values(GAMES);

/** Інфо-смужка: групи з’єднані нерозривними пробілами, рядок переноситься лише на « · ». */
const strip = (...groups: string[]) => groups.map((g) => g.replaceAll(' ', NB)).join(' · ');

export const S = {
  // лендінг: кришка
  tagline: 'Сідайте, роздаю.',
  open: 'Відкрити',
  openAria: 'Відкрити коробку',
  closeAria: 'Закрити коробку',
  boxStrip: strip(
    no('00'),
    players(Math.min(...all.map((g) => g.min)), Math.max(...all.map((g) => g.max))),
    `${range(Math.min(...all.map((g) => g.minutes[0])), Math.max(...all.map((g) => g.minutes[1])))} хв`,
    'для своїх',
  ),

  sound: 'Звук',
  gamesAria: 'Ігри',

  // лендінг: відсіки
  title: (id: GameId) => GAMES[id].title,
  gameStrip: (id: GameId) => {
    const g = GAMES[id];
    return strip(no(g.no), players(g.min, g.max), `${g.minutes[1]} хв`);
  },
  blurb: {
    codenames: 'Дві команди, 25 слів. Капітан підказує одним словом і числом, команда шукає свої. Чорну краще не чіпати.',
    detective: 'Слово бачать усі, крім одного. Кожен двічі кладе картку-асоціацію. Потім голосування: хто блефував?',
  },
  newRoom: 'Нова кімната',
  newRoomAria: (id: GameId) => `Нова кімната: ${GAMES[id].title}`,
  rules: 'Правила',
  roomsTooMany: 'Забагато нових кімнат. Зачекай хвилину.',
  roomsFull: 'Зараз забагато кімнат. Спробуй пізніше.',
  roomFailed: 'Не вийшло відкрити кімнату. Спробуй ще раз.',

  // лендінг: квитки
  codeLabel: 'Є код? Впиши.',
  codeAria: 'Код кімнати з 4 цифр',
  codeForm: 'Зайти за кодом',
  enter: 'Зайти',
  codeShort: 'Тут 4 цифри. Глянь у Discord.',
  codeWrong: 'Такої кімнати немає. Перевір цифри.',
  codeTooMany: 'Забагато спроб. Зачекай хвилину.',
  offline: 'Немає зв’язку. Перевір інтернет.',
  gone: 'Цієї кімнати вже немає. Відкрий нову коробку.',
  back: 'Повернутися в',
  backMeta: (id: GameId, count: number) => strip(no(GAMES[id].no), `за столом ${count}`),
  backAria: (code: string, id: GameId, count: number) => `Повернутися в кімнату ${code}, ${GAMES[id].title}, за столом ${count}`,

  // хедер і футер
  homeAria: 'коробка, на головну',
  login: 'Увійти',
  credits: 'Кодові імена за мотивами гри Влаади Хватіла. Детектив клуб за мотивами гри Олександра Невського та Олега Сидоренка. Оригінали варто мати вдома.',
  footerStamp: `коробка ${no('00')} · для своїх`,

  // кімната (поки без ігор)
  roomTitle: (code: string) => `Кімната ${code} · коробка`,
  copyLink: 'Скопіювати посилання',
  copied: 'Скопійовано. Кидай у Discord.',
  copyFailed: (url: string) => `Не вийшло скопіювати. Ось посилання: ${url}`,
  tableSetup: 'Стіл ще розкладаємо. Ігри з’являться в наступній збірці.',

  // сервер
  notFound: 'Такої сторінки в коробці немає.',
} as const;
