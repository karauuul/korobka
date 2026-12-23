// Головна (/): «Друзі на весь зріст» (home-final): плити людей, код кімнати, ігри, профіль.
import { GAMES, type GameId } from '../../games/meta.ts';
import { players } from './common.ts';

/** Збірні числівники без роду: «Троє вже тут». */
const CROWD = ['', '', 'Двоє', 'Троє', 'Четверо', 'П’ятеро', 'Шестеро', 'Семеро', 'Восьмеро', 'Дев’ятеро', 'Десятеро', 'Одинадцятеро'];

export const entry = {
  goBack: 'Повернутися',
  toRoom: 'У кімнату',
  newRoom: 'Створити кімнату',
  games: 'Ігри',
  allGames: 'Усі ігри',
  friendSeat: 'Місце для друга',
  /** Лічильник над іграми для скрінрідера. */
  gamesN: (n: number) => `Ігор: ${n}`,
  roomLabel: 'Кімната',
  /** Заголовок знайомої кімнати: хто там зараз (без мене). Два рядки: хто і «вже тут». */
  here: (n: number, name: string): [string, string] => (n === 0 ? ['Поки', 'нікого'] : [n === 1 ? name : CROWD[n] ?? String(n), 'вже тут']),
  roomAria: (code: string) => `Кімната ${code}`,
  inRoom: (n: number) => `У кімнаті ${players(n)}`,
  roomsTooMany: 'Забагато нових кімнат',
  roomsFull: 'Зараз забагато кімнат',
  roomFailed: 'Не вийшло відкрити кімнату',

  // плити людей і місце для друга
  callFriends: 'Покликати друзів',
  joinRoom: 'Зайти',
  yourNick: 'Твій нік',
  otherChip: 'Інша фішка',
  soonTag: 'Скоро',
  vibration: 'Вібрація',
  /** Скільки ще людей треба до гри: «+2». */
  need: (n: number) => `+${n}`,
  needAria: (n: number) => `Бракує: ${players(n)}`,
  winsAria: (n: number) => `Перемог: ${n}`,
  /** Пігулка замість «Грати» в кімнаті в того, хто не керує: «Запускає Іван». */
  moreAria: (n: number) => `Ще ${players(n)}`,
  leaveShort: 'Вийти',
  linkShort: 'Посилання',
  /** Друг зараз у якійсь кімнаті чи на головній (присутність з сервера). */
  friendHere: 'у кімнаті',
  friendSite: 'на сайті',
  /** Друг уже в моїй кімнаті. */
  friendWithMe: 'тут',
  /** Покликати друга з профілю: поділитися посиланням чинної кімнати (product-v3 розділ 2). */
  invite: 'Покликати',
  inviteAria: (name: string) => `Покликати в кімнату: ${name}`,
  /** Історія партій акаунта: гра, дата, своя участь. */
  history: 'Партії',
  won: 'перемога',
  lost: 'поразка',
  playedOnly: 'зіграно',
  place: (n: number) => `${n} місце`,

  // Google, друзі, рейтинг (home-final PR 2)
  signInGoogle: 'Увійти через Google',
  google: 'Google',
  signOut: 'Вийти',
  privacy: 'Приватність',
  friends: 'Друзі',
  rating: 'Рейтинг',
  evening: 'Вечір',
  playedWith: 'Грали разом',
  look: 'Вигляд',
  profileAsks: (n: number) => `Профіль, запитів у друзі: ${n}`,
  addFriend: (name: string) => `Додати в друзі: ${name}`,
  addFriends: 'Додати в друзі',
  friendsAsks: (n: number) => `Запитів у друзі: ${n}`,
  accept: 'Прийняти',
  declineAria: (name: string) => `Відхилити запит: ${name}`,
  withdrawAria: (name: string) => `Скасувати запит: ${name}`,
  unfriendAria: (name: string) => `Прибрати друга: ${name}`,
  asked: 'Запит',
  /** «з 7»: зіграні партії поруч із перемогами. */
  ofPlays: (n: number) => `з ${n}`,
  champAria: (game: string, n: number) => `${game}: перемог у лідера ${n}`,

  // код кімнати (spec v2 2.4)
  codeLabel: 'Код кімнати',
  codeNone: 'Такої кімнати немає',
  codeClosed: 'Кімната закрита',
  kickedOut: 'Тебе прибрали з кімнати',
  codeTooMany: 'Забагато спроб',
  backRoomAria: (code: string) => `У кімнату ${code}`,
  backAria: (code: string, id: GameId, count: number) => `Повернутися в кімнату ${code}, ${GAMES[id].title}, ${players(count)}`,
} as const;
