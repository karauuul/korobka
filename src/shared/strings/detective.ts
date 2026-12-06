// Змовник (id detective). Ключі з префіксом dc: S це плоске злиття модулів. Слово «ведучий» живе лише тут.
import { pluralUk } from '../text.ts';
import { players } from './common.ts';

const ROUNDS = { one: 'раунд', few: 'раунди', many: 'раундів', other: 'раунду' } as Record<string, string>;
const PTS = { one: 'очко', few: 'очки', many: 'очок', other: 'очка' } as Record<string, string>;
const CARDS = { one: 'картка', few: 'картки', many: 'карток', other: 'картки' } as Record<string, string>;

export const detective = {
  /** «8 раундів». */
  dcRounds: (n: number) => `${n} ${ROUNDS[pluralUk.select(n)]}`,
  dcRound: (i: number, n: number) => `Раунд ${i} з ${n}`,
  /** «12 очок». */
  dcPts: (n: number) => `${n} ${PTS[pluralUk.select(n)]}`,
  dcLength: 'Тривалість',
  dcStandard: 'Стандарт',
  dcShort: 'Коротка',
  dcSeat: 'Сісти',
  dcWatch: 'Дивитися',
  dcSeats: 'За столом',
  dcStart: 'Почати',
  dcShuffle: 'Перемішати',
  dcStarts: 'Запускає',
  dcNeedPlayers: (n: number) => `Ще ${players(n)}`,
  dcTooMany: 'Максимум 8',
  /** Карток у теці замало: «64 картки». */
  dcDeckSmall: (n: number) => `${n} ${CARDS[pluralUk.select(n)]}`,
  dcFree: 'Вільне місце',
  dcPlayerMenu: (name: string) => `${name}: дії`,

  // ролі (spec v2 2.10: другий рядок конверта це назва ролі)
  dcRole: { ap: 'Ведучий', detective: 'Детектив', conspirator: 'Змовник', player: 'Гравець', spectator: 'Дивишся' },
  dcNoWord: 'Слова немає',
  dcHold: 'Утримуй',
  dcEnvelope: 'Конверт',
  dcThinks: 'Ведучий думає',
  dcYours: 'Твоє слово',
  dcSealed: 'Відкриють на обговоренні',
  dcWord: 'Слово',

  // статус
  dcYourWord: 'Твій хід: слово',
  dcYourTurn: 'Твій хід',
  dcSeeks: (name: string) => `Слово шукає ${name}`,
  dcPlays: (name: string) => `Ходить ${name}`,
  dcExplains: (name: string) => `Пояснює ${name}`,
  dcVoting: 'Голосування',
  dcWhom: 'Кого звинувачуєш?',
  dcVotedN: (n: number, of: number) => `${n} з ${of}`,
  dcPass: (p: 1 | 2) => `Коло ${p} з 2`,
  dcCaught: (name: string) => `Спіймали. Змовник: ${name}`,
  dcMissed: (name: string) => `Не спіймали. Змовник: ${name}`,
  dcStamp: 'У змові',
  dcGot: 'Спіймали',
  dcMiss: 'Не спіймали',
  dcAway: 'не на зв’язку',

  // дії
  dcWordField: 'Твоє слово',
  dcDeal: 'Роздати конверти',
  dcPick: 'Обери картку',
  dcPlay: 'Зіграти',
  dcNext: (name: string) => `Далі: ${name}`,
  dcToVote: 'До голосування',
  dcAccuse: (name: string) => `Звинуватити: ${name}`,
  dcAccused: (name: string) => `Твій голос: ${name}`,
  dcHand: 'Рука',
  dcTable: 'Стіл',
  dcApCards: 'Картки ведучого',
  dcCard: 'Картка',
  dcCardOf: (name: string, round: number) => `${name}, раунд ${round}`,
  dcFaceDown: 'Сорочкою',
  dcTapLoad: 'Торкнись, щоб завантажити',
  dcClose: 'Закрити',

  // корона
  dcSkip: 'Пропустити хід',
  dcSkipSure: 'Точно пропустити?',
  dcVoid: 'Анулювати раунд',
  dcVoidSure: 'Точно анулювати?',

  // фінал
  dcResults: 'Підсумки',
  dcTie: 'нарівно',
  dcPoints: (n: number) => `${n}`,
  dcAgain: 'Ще раз',
  dcToRoom: 'До кімнати',
  dcOverFew: 'Гравців менше 4',
  dcRoundsLog: 'Раунди',
  dcVotes: 'Голоси',
  dcScore: 'Рахунок',

  dcErr: {
    NEED_PLAYERS: 'Потрібно щонайменше 4',
    TOO_MANY: 'Максимум 8 за столом',
    DECK_SMALL: 'Замало карток у колоді',
    NOT_HOST: 'Це робить той, хто керує',
    NOT_YOUR_TURN: 'Зараз не твій хід',
    TABLE_FULL: 'За столом уже 8',
    NOT_IN_HAND: 'Цієї картки вже немає',
    WORD_FORMAT: 'Одне слово чи фраза до 32 знаків',
    BAD_TARGET: 'За цього гравця не можна',
    BAD_SPEAKER: 'Такого мовця немає',
  } as Record<string, string>,
  dcFail: 'Не вийшло, спробуй ще раз',
} as const;
