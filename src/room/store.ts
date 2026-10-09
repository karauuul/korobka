// Один стор сторінки кімнати: незмінний об’єкт, нова копія на кожну зміну, підписка через useSyncExternalStore.
import { useSyncExternalStore } from 'react';
import type { GameId } from '../games/meta.ts';
import type { Profile, RoomBoot, RoomView, UserId } from '../shared/protocol.ts';

export type State = {
  code: string;
  me: Profile | null;               // null: крок профілю (немає профілю або сервер закрив 4001)
  present: RoomBoot['present'];     // хто всередині, з boot: для кроку профілю
  game: { id: GameId; since: number } | null;   // гра, що йде, з boot: since у годиннику клієнта
  landing: boolean;                 // крок профілю дограє посадку, хоча me вже є
  room: RoomView | null;            // останній room.state
  offline: boolean;                 // понад 1.5 с без сокета (10 с, якщо сервер попрощався bye)
  restarting: boolean;              // сервер перезапускається: іскра в смузі зв’язку, дії запечатані, кімната не тьмяніє
  back: boolean;                    // зв’язок щойно повернувся після offline: смуга 1.2 с м’ятна з галочкою
  full: boolean;                    // закриття 4409
  limited: boolean;                 // закриття 4430 до welcome: ліміт кодів, наступна спроба за хвилину
  peek: string | null;              // id сесії, поверх якої людина дивиться на кімнату
  arrived: UserId[];                // щойно прийшли (presence.ts): їхні аватари сідають на місця, 1.5 с
};

let state: State;
const subs = new Set<() => void>();

export const get = () => state;
export const init = (s: State) => { state = s; };
export function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  for (const f of subs) f();
}
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => { subs.delete(f); };
};
export const useStore = () => useSyncExternalStore(subscribe, get);
