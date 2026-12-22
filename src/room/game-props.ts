import type { GameId } from '../games/meta.ts';
import type { RoomView, UserId } from '../shared/protocol.ts';
import type { Anchor } from './ui.tsx';
export type GameProps<V, A> = { view: V; room: RoomView; me: UserId; send: (a: A) => Promise<{ ok: true } | { ok: false; code: string }>;
  /** «← Кімната»: подивитися на кімнату поверх сесії; сесія триває в усіх, і в того, хто керує. */
  backToRoom: () => void;
  /** «У кімнату» в підсумках того, хто керує: закрити сесію для всіх (game.end), next: одразу в лобі іншої гри; відмову оболонка
   *  повертає через notice. */
  endSession: (next?: GameId) => void;
  /** Немає зв’язку чи сервер перезапускається: модальні dialog гри (showModal) виходять з-під inert предка, тож гра запечатує їх сама. */
  sealed?: boolean;
  /** Відмова дії, яку за того, хто керує, послала оболонка (завершити партію з меню корони): гра показує її там само, де відмови своїх дій. */
  notice?: string | null;
  /** Годинник клієнта мінус годинник сервера (мс): час сервера з view (кінець відліку таймера) + skew = час клієнта. */
  skew?: number;
  /** «← Кімната» посеред партії: та сама кімната (місця команд) лише для читання, з пігулкою живої гри на місці запуску. */
  peek?: { status: GameStatus; since?: number; until?: number; ret: () => void };
  /** Лише в того, хто керує: меню гравця (дії гри з playerActions, передати керування, прибрати) від його місця. */
  pick?: (id: UserId, at: Anchor) => void;
  /** Хто щойно зайшов у кімнату (store.ts, 1.5 с): лобі віддає його в useArrivals (lobby.tsx). */
  arrived?: readonly UserId[] };

/** Пункт меню гравця в того, хто керує (src/games/<id>/host.ts playerActions): дія гри щодо цього гравця. */
export type PlayerAction = { key: string; label: string; icon: string; msg: { t: 'game.action'; a: unknown } };

/** Пункт меню корони (src/games/<id>/host.ts): що шле оболонка, коли той, хто керує, його обирає. key сталий (той самий вузол кнопки).
 *  sure: підпис другого тапу, тоді перший лише озброює (shared/sure.ts); scope: озброєння скидається, коли він змінився (хід, партія).
 *  Дію гри перевіряє сервер (def.action), game.end дозволено будь-коли (v2 1.5). */
export type HostAction = { key: string; label: string; icon: string; sure?: string; scope?: string | number; msg: { t: 'game.action'; a: unknown } | { t: 'game.end'; game?: GameId } };

/** Стан гри для пігулки живої гри (src/games/<id>/status.ts): коротко, без пояснень («Хід синіх», «Підказує Оля», «Підсумки»).
 *  tone: колір крапки (команда ходу, переможці; room.css .live[data-tone]), без нього акцент. */
export type GameStatus = { text: string; tone?: string };
