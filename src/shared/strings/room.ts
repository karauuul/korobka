// Кімната (/r/:code). Той, хто керує, у тексті «Керує Іван», ніколи не «ведучий».
import { GAMES, type GameId } from '../../games/meta.ts';
import { pluralUk } from '../text.ts';
import { players, range } from './common.ts';

/** Форма іменника за числом: one, few, many (spec v2 В14: 1 перемога, 2–4 перемоги, 5 перемог). */
const form = (n: number, one: string, few: string, many: string) => ({ one, few, many } as Record<string, string>)[pluralUk.select(n)] ?? few;

/** «1 партія, 2 партії, 5 партій». */
const matchesN = (n: number) => `${n} ${form(n, 'партія', 'партії', 'партій')}`;
/** «40 хв», «2 год», «1 год 40 хв». */
const duration = (min: number) => (min < 60 ? `${min} хв` : min % 60 ? `${Math.floor(min / 60)} год ${min % 60} хв` : `${min / 60} год`);

export const room = {
  room: 'Кімната',
  roomTitle: (code: string) => `коробка ${code}`,   // v2 4.3: <title>
  // розгортка посилання в Discord/Telegram: «Кімната 4821 · Кодові імена», «Грають · 12 хв · 5 онлайн · Іван, Оля»
  ogTitle: (code: string, game: GameId | null) => (game ? `Кімната ${code} · ${GAMES[game].title}` : `Кімната ${code}`),
  ogPlaying: (min: number) => `Грають · ${duration(min)}`,
  ogOnline: (n: number) => `${n} онлайн`,
  gameTitle: (id: GameId) => `коробка · ${GAMES[id].title}`,
  baseTitle: 'коробка',                 // <title> room.html: крок профілю й до першого знімка
  turnTitle: '● Твій хід · коробка',    // прихована вкладка, spec v1 4.8
  overTitle: '● Кінець · коробка',
  copyLink: 'Скопіювати посилання',
  copied: 'Скопійовано',
  copyFailed: 'Не вийшло скопіювати',
  invite: 'Запросити',
  home: 'Головна',
  linkAria: 'Посилання на кімнату',
  roomCodeAria: (code: string) => `Код кімнати ${code}`,
  chosenGame: 'Обрана гра',
  hostTitle: (name: string) => `Керує ${name}`,
  picks: (name: string) => `Обирає ${name}`,
  /** «4–12 гравців» на сцені. */
  gamePlayers: (id: GameId) => players(GAMES[id].max).replace(/^\d+/, range(GAMES[id].min, GAMES[id].max)),
  minutes: (id: GameId) => `${GAMES[id].minutes} хв`,
  /** Скільки хвилин іде гра (крок профілю). */
  minutesN: (n: number) => `${n} хв`,
  /** Головна кнопка, поки онлайн менше за мінімум: «Ще 1 гравець». */
  needPlayers: (n: number) => `Ще ${players(n)}`,
  seatsNeed: (n: number) => `ще ${n}`,
  watching: (n: number) => `${n} ${form(n, 'дивиться', 'дивляться', 'дивляться')}`,
  /** Мій стан у доці лобі, коли я не за столом. */
  watchingMe: 'Дивишся',
  /** Мій стан у доці лобі, коли я за столом. */
  seated: 'За столом',
  winsLabel: 'Перемоги',
  playersLabel: 'Гравці',
  /** «+2» у капсулі: ті, хто не влізли. */
  morePlayersAria: (n: number) => `Гравці, ще ${n}`,
  // історія вечора (ідея 07): «5 партій · 1 год 40 хв», +N за вечір, серія перемог поспіль
  evening: 'Вечір',
  matchesN,
  duration,
  eveningMeta: (n: number, min: number) => `${matchesN(n)} · ${duration(min)}`,
  eveningCard: 'Вечір картинкою',
  eveningShare: 'Поділитися',
  eveningSave: 'Зберегти',
  eveningGain: (n: number) => `+${n} за вечір`,
  streakN: (n: number) => `${n} поспіль`,
  // аркуш підсумків (room/Results.tsx), спільний для всіх ігор
  resWin: 'Перемога',
  resOver: 'Кінець',
  resAgain: 'Ще раз',
  resToRoom: 'До кімнати',
  resDecides: (name: string) => `Вирішує ${name}`,
  resWant: 'Хочу ще',   // гість у підсумках: голос за ще одну партію, запускає той, хто керує
  resWants: (n: number, of: number) => `Хочуть ще ${n} з ${of}`,
  resNext: 'Інша гра',
  resFans: (n: number) => `хочуть ${n}`,
  pipNone: 'Без переможця',
  pipBlack: 'Чорна картка',
  winsWord: (n: number) => form(n, 'перемога', 'перемоги', 'перемог'),
  playsWord: (n: number) => form(n, 'гра', 'гри', 'ігор'),
  winsN: (n: number) => `${n} ${form(n, 'перемога', 'перемоги', 'перемог')}`,
  chipTeam: { a: 'Помаранчеві', b: 'Сині' },
  tryAgain: 'Не вийшло, спробуй ще раз',
  retry: 'Спробувати ще раз',
  roomFull: 'Кімната повна',
  profileOf: (name: string) => `Профіль: ${name}`,
  leave: 'Вийти з кімнати',
  leaveSure: 'Так, вийти',
  needNick: 'Потрібен нік',
  crown: 'Передати керування',
  kick: 'Прибрати з кімнати',
  kickSure: 'Так, прибрати',
  /** Пігулка живої гри поверх кімнати: видно стан («Хід синіх · 7 хв»), скрінрідер чує ще й дію. */
  liveAria: (status: string) => `Повернутися: ${status}`,
  hostMenu: 'Керування',               // меню корони в шапці того, хто керує
  endGame: 'Завершити партію',
  endGameSure: 'Так, завершити',
  // чат і реакції столу: кнопка в шапці з лічильником непрочитаного, панель (десктоп) чи шторка (телефон)
  chat: 'Чат',
  chatAria: (n: number) => (n ? `Чат, нових ${n}` : 'Чат'),
  chatPlaceholder: 'Повідомлення',
  chatSend: 'Надіслати',
  chatLog: 'Повідомлення столу',
  reactions: 'Реакції',
  reactAria: (e: string) => `Реакція ${e}`,
  reactBy: (name: string, e: string) => `${name}: ${e}`,
  chatResend: 'Не надіслано, повторити',
  chatDown: (n: number) => (n ? `Донизу, нових ${n}` : 'Донизу'),
  chatWatcher: 'дивиться',
  stRules: 'Читає правила',
  stTyping: 'Пише',
  chatSlow: 'Не так швидко',
} as const;
