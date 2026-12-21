// Хто я? Ключі з префіксом wh: S це плоске злиття модулів. Минулий час має рід, тож про людей лише безособово («вгадано»).
import { pluralUk } from '../text.ts';
import { players } from './common.ts';

const Q = { one: 'питання', few: 'питання', many: 'питань', other: 'питання' } as Record<string, string>;

export const whoami = {
  whDeck: { world: 'Герої', ua: 'Українці', animals: 'Тварини', things: 'Предмети', own: 'Свої слова' },
  whDecks: 'Набір',
  whAnswer: { yes: 'Так', no: 'Ні', idk: 'Не знаю', got: 'Вгадано' },
  whOut: { yes: 'Так', no: 'Ні', idk: 'Не знаю', got: 'Вгадано', split: 'Спірно' },
  /** «7 питань». */
  whQ: (n: number) => `${n} ${Q[pluralUk.select(n)]}`,
  /** Лічильник на картці: «7 з 20». */
  whOf: (n: number, max: number) => `${n} з ${max}`,
  whAsks: 'Питає',
  whAskMe: 'Твоє питання',
  whNext: 'Далі',
  whGiveUp: 'Здаюсь',
  whGiveUpSure: 'Так, здаюсь',
  whSkip: 'Пропустити хід',
  whStart: 'Почати',
  whNeed: (n: number) => `Ще ${players(n)}`,
  whStarts: 'Запускає',
  whWriteFor: 'Картка для',
  whWrite: 'Готово',
  whWordField: 'Слово',
  whWritten: 'Написано',
  whGoNow: 'Почати без них',
  whSetup: 'Підготовка',
  whWriting: 'Пишемо картки',
  whResults: 'Підсумки',
  whWin: 'Перемога',
  whNobody: 'Ніхто не вгадав',
  whPlace: (n: number) => `${n} місце`,
  whMissed: 'не вгадано',
  whAgain: 'Ще раз',
  whToRoom: 'До кімнати',
  whMyCard: 'Твоя картка',
  whNotes: 'Твої нотатки',
  whNote: 'Нотатка',
  whCardOf: (name: string, word: string | null) => (word ? `${name}: ${word}` : name),
  whVotes: (n: number) => `${n}`,
  whErr: {
    NEED_PLAYERS: 'Потрібно щонайменше 3 гравці на зв’язку',
    NOT_HOST: 'Це вирішує той, хто керує',
    NOT_YOUR_TURN: 'Зараз не твоє питання',
    NOT_SEATED: 'Ти дивишся цю партію',
    WORD_FORMAT: 'Лише літери, цифри, пробіл і дефіс, до 32 знаків',
    NO_VOTES: 'Ще ніхто не відповів',
    OFFLINE: 'Немає зв’язку',
  } as Record<string, string>,
  whFail: 'Не вийшло, спробуй ще раз',
} as const;
