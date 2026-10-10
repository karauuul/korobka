// Один стор сторінки кімнати: незмінний об’єкт, нова копія на кожну зміну, підписка через useSyncExternalStore.
import { useSyncExternalStore } from 'react';
import type { GameId } from '../games/meta.ts';
import type { Profile, RoomBoot, RoomView, UserId } from '../shared/protocol.ts';
import { transition } from '../shared/vt.ts';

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
let shown: State;   // що бачить React: під час переходу на кадр відстає від state, доки браузер знімає старий екран
let held = false;
const subs = new Set<() => void>();

/** Ключ екрана: кімната, лобі, гра, підсумки; null до кімнати (крок профілю, очікування першого знімка). */
export function screen(s: State): 'room' | 'setup' | 'play' | 'over' | null {
  if (!s.me || s.landing || !s.room || s.full) return null;
  const ses = s.room.session;
  if (!ses || s.peek === ses.id) return 'room';
  const phase = (ses.view as { phase?: unknown }).phase;
  return phase === 'setup' ? 'setup' : phase === 'over' ? 'over' : 'play';
}

const notify = () => {
  held = false;
  shown = state;
  for (const f of subs) f();
};

export const get = () => state;
export const init = (s: State) => { state = shown = s; };
/** Новий стан одразу (get() його бачить); екран, що змінився, React показує через перехід (shared/vt.ts).
 *  still: перший знімок після (пере)підключення, без руху. Зміни, що прийшли, поки браузер знімає старий кадр, ідуть тим самим рендером. */
export function set(patch: Partial<State>, still = false) {
  const was = screen(state);
  state = { ...state, ...patch };
  if (held) return;
  const now = screen(state);
  if (!still && was && now && was !== now) {
    held = true;
    transition(notify);
  } else notify();
}
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => { subs.delete(f); };
};
export const useStore = () => useSyncExternalStore(subscribe, () => shown);
