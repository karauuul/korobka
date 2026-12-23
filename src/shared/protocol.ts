// Протокол кімнати (spec v2 4.2, 4.3; конверт, ack, heartbeat і версія з v1 3.4).
// Сокет: wss://<PUBLIC_URL>/ws?room=<id>. Відкриття сокета і є room.join, reconnect це той самий URL. id незмінний, code лише 4 цифри для вводу.
import type { Status } from './chat.ts';
import type { Change } from './delta.ts';
import type { GameId } from '../games/meta.ts';
import type { Outcome } from '../games/types.ts';
import type { Avatar, AvatarColor } from './avatar.ts';

export type UserId = string;
export type Profile = { id: UserId; name: string; avatar: Avatar };   // = рядок users

/** Тіло POST /api/profile (profile.update, В17). Відповідь 200 { me: Profile }. */
export type ProfileUpdate = { name: string; avatar: Avatar };

/** Проєкція стану гри. Створює лише project() у server/rooms.ts через def.view(), тож сирий стан у room.state не проходить typecheck. */
export type Projected<V> = V & { readonly __projected: true };

/** Партія поточного вечора (рядок matches, В18): записується в мить over, тож у ній немає нічого прихованого. */
export type Played = Outcome & { game: GameId; startedAt: number; finishedAt: number };

/** `online` для показу (з 12-секундним запасом тихого рестарту), `live` для правил: справді на зв’язку, як `online()` у start на сервері. */
export type MemberView = { id: UserId; name: string; avatar: Avatar; online: boolean; live: boolean; wins: number; plays: number };
export type RoomView = {
  id: string; code: string; rev: number; now: number;
  hostId: UserId; ownerId: UserId | null; pick: GameId;
  members: MemberView[];                            // усі учасники, клієнт фільтрує за online; name уже з суфіксом «2»
  ready: number;                                    // скільки сяде за стіл при запуску: після рестарту online показує й тих, хто ще перепідключається
  // match: номер партії в сесії («Ще раз» +1, скидає підгляд); matchStartedAt: старт поточної партії (start чи rematch, до того
  // запуск чи кінець попередньої; null: невідомий, сесія старої збірки до наступного старту), matchEndedAt: її кінець (over) або null;
  // обидва в годиннику сервера, для хвилин пігулки живої гри
  session: { id: string; game: GameId; match: number; matchStartedAt: number | null; matchEndedAt: number | null; view: Projected<unknown> } | null;
  evening: Played[];                                // партії вечора від найдавнішої: «Вечір», «Остання гра», +N і серії
};

/** Людина чинної кімнати на головній: me лише в мене, wins перемоги цього вечора, host: зараз керує (корона на плиті). id для меню
 *  гравця того, хто керує (передати керування, прибрати): той самий, що всі учасники й так бачать у RoomView. */
export type HomeMember = { id: UserId; name: string; avatar: Avatar; online: boolean; me: boolean; wins: number; host: boolean;
  /** Перемоги вечора по одній, від найдавнішої: гра кожної (цеглинки на плиті людини). */
  won: GameId[] };
/** Плівка вечора під плитою гри: рядок на кожну партію вечора з переможцем (кольори переможців), в акаунта ще й смуга рейтингу
 *  серед мене й друзів (колір і перемоги кожного, від лідера). Лише кольори: хто саме, видно в поповері рейтингу. */
export type Film = { rows: AvatarColor[][]; band?: { c: AvatarColor; n: number }[] };
/** Boot JSON сторінок (4.3). room: остання ще чинна кімната, куди можна повернутися того самого вечора (product-v3, розділ 3). */
export type IndexBoot = {
  me: Profile | null;
  /** host: я зараз керую (меню гравця на плитах); owner: я власник (лише він передає керування). */
  room: { id: string; code: string; game: GameId | null; pick: GameId; members: HomeMember[]; host: boolean; owner: boolean } | null;
  /** Посилання вело в закриту кімнату: «Кімната закрита»; цифри лише для старого цифрового посилання. */
  gone?: string;
  /** off: Google не налаштовано, кнопки немає; pending: акаунт є, але злиття з гостем чекає кінця партії (product-v3 розділ 2). */
  auth: 'off' | 'guest' | 'account' | 'pending';
  /** Скільки запитів у друзі чекає на мене (лише акаунт). */
  asks?: number;
  /** Чемпіон гри на плитці: в акаунта перше місце серед мене й друзів, у гостя переможці цього вечора в цій грі. */
  champs: Partial<Record<GameId, Champ[]>>;
  film: Partial<Record<GameId, Film>>;
};
export type Champ = { name: string; avatar: Avatar; wins: number; me: boolean };
/** Людина в профілі: друг, запит, той, з ким грали. */
export type Person = { id: UserId; name: string; avatar: Avatar };
/** Друг у профілі: on, якщо зараз на зв’язку: у якійсь кімнаті чи на головній (присутність, без того, де саме). */
export type Friend = Person & { on?: 'room' | 'site' };
/** Партія з історії акаунта: лише своя участь (гра, коли, перемога чи місце, скільки було за столом), без кімнати й логу. */
export type PastMatch = { game: GameId; at: number; won: boolean; place: number | null; players: number };
/** Рядок рейтингу серед мене й друзів за грою: рівні перемоги дають спільне місце. */
export type RateRow = Person & { wins: number; plays: number; place: number; me: boolean };
/** GET /api/friends (лише акаунт). played: акаунти, з якими була спільна завершена партія, ще не друзі й без запиту. */
export type Friends = { friends: Friend[]; incoming: Person[]; outgoing: Person[]; played: Person[]; rating: Partial<Record<GameId, RateRow[]>>; history: PastMatch[] };
/** startedAt: початок сесії, що йде (хвилини гри на кроці профілю); now: годинник сервера, від нього рахує клієнт. */
export type RoomBoot = {
  me: Profile | null; id: string; code: string; game: GameId | null; startedAt: number | null; now: number;
  present: { name: string; avatar: Avatar; host?: boolean }[];
};

export type ClientMsg =
  | { t: 'room.pick'; id: string; game: GameId }    // той, хто керує; лише без сесії
  | { t: 'game.launch'; id: string }                // той, хто керує; запускає room.pick
  | { t: 'game.action'; id: string; a: unknown }    // будь-хто; валідує def.action
  | { t: 'game.end'; id: string; game?: GameId }    // той, хто керує; game: одразу лобі іншої гри (підсумки)
  | { t: 'room.kick' | 'room.crown'; id: string; user: UserId }   // той, хто керує
  | { t: 'room.leave'; id: string }
  | { t: 'chat.say'; id: string; text: string }     // будь-який учасник, і глядач; ack без rev++ і без знімка
  | { t: 'chat.react'; id: string; e: number; to?: UserId }   // індекс у REACTIONS (shared/chat.ts); to: у кого кинуто
  | { t: 'chat.status'; id: string; s: Status | null }   // читаю правила, пишу; null: нічого
  | { t: 'room.want'; id: string; on: boolean; game?: GameId }   // гість у підсумках: «Ще раз» або інша гра (голос, вирішує той, хто керує)
  | { t: 'hb' };

/** Рядок чату столу: знімок автора на мить повідомлення (автор міг уже вийти). n росте й через рестарт (від часу), за ним «непрочитане». */
export type ChatLine = { n: number; by: UserId; name: string; avatar: Avatar; text: string; at: number };

export type ServerMsg =
  // pending: цей гість чекає злиття з акаунтом (product-v3 розділ 2): клієнт питає HTTP, щоб сервер злив і дав sid акаунта
  // acct: це акаунт Google, тож є що питати в /api/friends
  | { t: 'welcome'; me: Profile; build: string; now: number; pending?: true; acct?: true }
  | { t: 'me'; me: Profile }                        // лише власнику: профіль змінився тут, в іншій вкладці чи на іншому пристрої
  | { t: 'friends' }                                // лише акаунту: запит у друзі, згода чи новий акаунт за столом, спитати /api/friends знову
  | { t: 'merge' }                                  // партія, що тримала злиття, скінчилась: те саме HTTP-питання
  | { t: 'room.state'; room: RoomView }
  | { t: 'd'; i: number; now: number; d: Change }     // лише ?v=2, після повного знімка цього сокета
  | { t: 'home'; match: string | null }              // зміни головної, ключ поточної партії або null у підготовці
  | { t: 'gather' }                                 // лише сокету головної: той, хто керує, натиснув «Грати», усі в кімнату
  | { t: 'ack'; id: string; ok: true; rev: number }
  | { t: 'ack'; id: string; ok: false; code: string }   // ErrorCode або код GameError гри
  | { t: 'hb'; now: number }
  | { t: 'bye'; reason: 'restart' }
  // чат і реакції поза RoomView: без rev і без знімка. history одразу після welcome кожного сокета замінює список
  | { t: 'chat.history'; lines: ChatLine[] }
  | { t: 'chat'; line: ChatLine }
  | { t: 'react'; by: UserId; e: number; to?: UserId }
  // статуси біля фішок: all одразу після welcome (заміна), далі по одному; null знімає
  | { t: 'status.all'; all: [UserId, Status][] }
  | { t: 'status'; by: UserId; s: Status | null }
  // хто в підсумках хоче ще раз (all) і хто іншу гру (games): увесь список партії key = «сесія:партія», поза RoomView; новий key чи
  // порожній список скидає. games немає у сервера старої збірки
  | { t: 'want'; key: string; all: UserId[]; games?: [UserId, GameId][] };

/** Коди відмов платформи. NOT_HOST і IN_SESSION spec не називає (decisions-log 2026-10-08). */
export type ErrorCode = 'BAD_ACTION' | 'INTERNAL' | 'NOT_HOST' | 'NO_SESSION' | 'IN_SESSION' | 'NEED_PLAYERS' | 'SLOW';   // SLOW: тротлінг чату й реакцій

/** Коди закриття: на них клієнт не перепідключається. На 1012 (рестарт) пробує кожні 500 мс, на решту backoff. */
export const CLOSE = {
  NO_PROFILE: 4001,
  KICKED: 4003,
  NO_ROOM: 4004,
  BAD_MSG: 4400,
  FULL: 4409,
  FLOOD: 4429,
  LIMIT: 4430,   // ліміт кодів (v2 4.7) до welcome: клієнт пробує знову за хвилину
} as const;
