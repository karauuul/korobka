import type { RoomView, UserId } from '../shared/protocol.ts';
export type GameProps<V, A> = { view: V; room: RoomView; me: UserId; send: (a: A) => Promise<{ ok: true } | { ok: false; code: string }>; backToRoom: () => void;
  /** Немає зв’язку чи сервер перезапускається: модальні dialog гри (showModal) виходять з-під inert предка, тож гра запечатує їх сама. */
  sealed?: boolean };
