// Кодові імена. Ключі з префіксом cn: S це плоске злиття модулів. Слово «капітан» не пишемо: має рід.
import { pluralUk } from '../text.ts';
import { players } from './common.ts';

const WORDS = { one: 'слово', few: 'слова', many: 'слів', other: 'слова' } as Record<string, string>;
const word = (n: number) => WORDS[pluralUk.select(n)];
const TRY = { one: 'спроба', few: 'спроби', many: 'спроб', other: 'спроби' } as Record<string, string>;
const TURN = { one: 'хід', few: 'ходи', many: 'ходів', other: 'ходу' } as Record<string, string>;
const OWN = { one: 'своє слово', few: 'свої слова', many: 'своїх слів', other: 'свого слова' } as Record<string, string>;

export const codenames = {
  cnTeam: { a: 'Помаранчеві', b: 'Сині' },
  cnTurn: { a: 'Хід помаранчевих', b: 'Хід синіх' },
  cnToTeam: { a: 'до помаранчевих', b: 'до синіх' },
  /** «8 слів» без числа: число в розмітці жирне. */
  cnWordsOf: word,
  /** «1 слово, 2 слова, 8 слів». */
  cnWords: (n: number) => `${n} ${word(n)}`,
  cnPlayers: players,
  cnNeedPlayers: (n: number) => `Ще ${players(n)}`,
  cnHostBy: (name: string) => `Керує ${name}`,
  cnMinutes: (n: number) => `${n} хв`,

  // лобі (05)
  cnStart: 'Почати',
  cnShuffle: 'Перемішати',
  cnFirst: 'Починають',
  cnJoin: 'Перейти',
  cnWatchers: 'Дивляться',
  cnStarts: 'Запускає',
  cnRole: { captain: 'Підказуєш', guesser: 'Відгадуєш', none: 'Дивишся' },
  cnNeedCaptain: 'Нікому підказувати',
  cnNeedGuesser: 'Нікому відгадувати',
  // слова компанії
  /** «1 своє слово, 3 свої слова, 12 своїх слів». */
  cnOwnN: (n: number) => `${n} ${OWN[pluralUk.select(n)]}`,
  cnOwn: 'Свої слова',
  cnOwnWord: 'Слово',
  cnOwnAdd: 'Додати',
  cnOwnDrop: (w: string) => `Прибрати ${w}`,
  cnMoveAria: (name: string, to: string) => `${name}: перенести ${to}`,
  cnCaptAria: (name: string) => `Підказує ${name}`,
  cnCaptNext: (name: string) => `Підказує ${name}, змінити`,
  cnNoCaptain: 'Ніхто не підказує',
  cnBeCaptain: 'Підказувати',
  cnBeGuesser: 'Відгадувати',
  cnSwitchTeam: 'Змінити команду',
  cnWatch: 'Дивитися',
  // меню гравця в того, хто керує (підготовка)
  cnWillCaptain: 'Підказуватиме',
  cnMoveTo: { a: 'До помаранчевих', b: 'До синіх' },
  cnToWatch: 'У глядачі',
  cnPlayerMenu: (name: string) => `${name}: дії`,
  cnChange: 'До кімнати',   // toSetup: місця лишаються; підпис той самий, що в решти ігор
  // таймер ходу в підготовці
  cnTimer: 'Таймер ходу',
  cnTimerOff: 'вимк',
  cnSec: (n: number) => `${n} с`,
  cnSeatAria: (name: string) => `${name}: посадити`,

  // гра (06)
  cnGives: 'Підказує',
  cnAway: 'не на зв’язку',
  cnPromoteAria: (name: string) => `${name}: підказувати`,
  cnGuessAria: (name: string) => `${name}: відгадувати`,
  cnTries: 'Спроби',
  /** «ще 3 спроби»: число в розмітці жирне, тож слова окремо. */
  cnLeft: 'ще',
  cnTryWord: (n: number) => TRY[pluralUk.select(n)],
  /** Рахунок команди для скрінрідера: «Лишилось 7 з 9». */
  cnLeftOf: (left: number, total: number) => `Лишилось ${left} з ${total}`,
  cnTriesAria: (left: number, total: number) => `Лишилось ${left} з ${total}`,
  cnNoLimit: 'Без ліміту',
  cnOf: (n: number) => `з ${n}`,
  cnFound: (n: number, total: number) => `Знайдено ${n} з ${total}`,
  cnRoster: 'Гравці',
  cnClues: 'Підказки',
  cnPrevClues: 'Попередні підказки',
  cnBoard: 'Поле',
  cnRevealed: 'Відкрито:',
  cnEndTurn: 'Завершити хід',
  cnReveal: 'Відкрити',
  cnKey: { a: 'помаранчеві', b: 'сині', n: 'нейтральна', x: 'чорна картка' },
  cnClosed: 'закрита',
  cnOpen: 'відкрита',
  cnPropose: 'пропонують',
  /** Скрінрідер при відкритті: «Яблуко: сині. Оля». Без дієслова, бо «відкрив» чи «відкрила» має рід. */
  cnSay: (word: string, key: string, name?: string) => (name ? `${word}: ${key}. ${name}` : `${word}: ${key}`),

  // композер
  cnClueWord: 'Підказка',
  cnNumber: 'Число',
  cnLess: 'Менше',
  cnMore: 'Більше',
  cnSend: 'Надіслати',
  cnSendAnyway: 'Все одно надіслати',
  cnSimilar: 'Схоже на',
  cnErr: {
    CLUE_ON_BOARD: 'Це слово є на полі',
    CLUE_FORMAT: 'Одне слово',
    NOT_YOUR_TURN: 'Зараз не твій хід',
    NOT_HOST: 'Це вирішує той, хто керує',
    SEAT_TAKEN: 'Уже є той, хто підказує',
    TABLE_FULL: 'За столом 12',
    SAW_KEY: 'Ти вже бачиш ключ',
    NEED_FIRST_GUESS: 'Спершу хоча б одне слово',
    WORD_FORMAT: 'Одне слово, лише літери',
    WORD_WIDE: 'Задовге для плитки',
    WORD_DUP: 'Таке слово вже є',
    WORDS_FULL: 'Більше не влізе',
  } as Record<string, string>,
  cnFail: 'Не вийшло',

  // удвох (Duo.tsx)
  cnDuo: 'Удвох',
  cnSudden: 'Без помилок',
  cnDuoTurns: (n: number) => `Ходів лишилось: ${n}`,
  cnGuesses: 'Відгадує',
  /** Плитку вже пробували за ключем партнера: «Оля: нейтральна». */
  cnDuoTried: (name: string) => `${name}: нейтральна`,
  cnDuoLoss: 'Поразка',
  cnDuoOut: { black: 'Чорна картка', miss: 'Помилка' } as Record<string, string>,
  /** «7 ходів». */
  cnDuoUsed: (n: number) => `${n} ${TURN[pluralUk.select(n)]}`,

  // підсумки (08)
  cnWin: 'Перемога',
  cnOver: 'Кінець',
  cnNoWinner: 'Без переможця',
  cnReason: { black: 'Чорна картка', gift: 'Останнє слово відкрили суперники' },
  cnClueAria: (name: string, word: string, n: string) => `Підказка ${name}: ${word} ${n}`,
  cnToRoom: 'До кімнати',
  // гість у підсумках замість кнопок (spec 2.7)
  // пігулка живої гри (status.ts): поверх кімнати, у шапці й на місці головної дії
  cnSeating: 'Розсадка',
  cnGivesBy: (name: string) => `Підказує ${name}`,
  cnGuessesBy: (name: string) => `Відгадує ${name}`,
  cnResults: 'Підсумки',
  cnAgain: 'Ще раз',
} as const;
