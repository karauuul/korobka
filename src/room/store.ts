// Один стор сторінки кімнати: незмінний об’єкт, нова копія на кожну зміну, підписка через useSyncExternalStore.
import { useSyncExternalStore } from 'react';
import type { GameId } from '../games/meta.ts';
import type { Profile, RoomBoot, RoomView, UserId } from '../shared/protocol.ts';
import { transition } from '../shared/vt.ts';

export type State = {
  id: string;                       // незмінний id кімнати: посилання й сокет
  code: string;
  me: Profile | null;               // null: крок профілю (немає профілю або сервер закрив 4001)
  present: RoomBoot['present'];     // хто всередині, з boot: для кроку профілю
  game: { id: GameId; since: number } | null;   // гра, що йде, з boot: since у годиннику клієнта
  pick: GameId | null;              // обрана гра кімнати з boot: гість за посиланням бачить її ще до входу
  landing: boolean;                 // крок профілю дограє посадку, хоча me вже є
  room: RoomView | null;            // останній room.state
  offline: boolean;                 // понад 1.5 с без сокета (10 с, якщо сервер попрощався bye)
  restarting: boolean;              // сервер перезапускається: іскра в смузі зв’язку, дії запечатані, кімната не тьмяніє
  back: boolean;                    // зв’язок щойно повернувся після offline: смуга 1.2 с м’ятна з галочкою
  full: boolean;                    // закриття 4409
  limited: boolean;                 // закриття 4430 до welcome: ліміт кодів, наступна спроба за хвилину
  peek: string | null;              // id сесії, поверх якої людина дивиться на кімнату
  arrived: UserId[];                // щойно прийшли (presence.ts): їхні аватари сідають на місця, 1.5 с
  acct?: number;                    // я акаунт: росте з кожним приводом перепитати друзів (Friends.tsx); undefined у гостя
  skew: number;                     // годинник клієнта мінус годинник сервера (boot, знімки): хвилини партії в пігулці живої гри
};

let state: State;
let shown: State;   // що бачить React: під час переходу на кадр відстає від state, доки браузер знімає старий екран
let held = false;
let wait = 0, seq = 0;   // номер переходу, що чекає чанк гри (0: ніхто не чекає)
const subs = new Set<() => void>();
const raw = new Set<(s: State) => void>();
/** Кожен новий стан, і той, що React через перехід не показав окремим рендером (end-notice бачить кожну зміну контексту). */
export const watch = (f: (s: State) => void) => { raw.add(f); return () => { raw.delete(f); }; };

/** Ключ екрана: кімната, лобі, гра, підсумки; null до кімнати (крок профілю, очікування першого знімка). */
export function screen(s: State): 'room' | 'setup' | 'play' | 'over' | null {
  if (!s.me || s.landing || !s.room || s.full) return null;
  const ses = s.room.session;
  if (!ses || s.peek === ses.id) return 'room';
  const phase = (ses.view as { phase?: unknown }).phase;
  return phase === 'setup' ? 'setup' : phase === 'over' ? 'over' : 'play';
}

/** Кінець партії наживо показує сам стіл: остання картка ще летить, далі аркуш виїжджає своїм рухом. Перехід тут лише знімав би старий кадр
 *  (стіл завмирав би саме перед останньою карткою, тобто видавав би кінець) і двічі рахував стиль усієї сторінки. Виняток: Кодові імена
 *  завершено без відкриття. */
const flying = (s: State) => {
  const ses = s.room?.session, over = (ses?.view as { over?: { reason?: string } | null } | undefined)?.over;
  return ses?.game !== 'codenames' || !!over && over.reason !== 'ended';
};

/** Партія починається з лобі сама: стіл встає й роздає, а фішки людей летять на свої місця (seats-fx.ts, games/codenames/deal.ts).
 *  Перехід поверх цього лише знімав би старий екран і рахував стиль усієї сторінки двічі: на слабкому телефоні це пів сотні мс і більше
 *  до першого кадру столу. «Ще раз» так само в Кодових іменах; решта ігор прибирає свій стіл переходом. */
const deals = (s: State, was: string, now: string) => now === 'play' && (was === 'setup' || was === 'over' && s.room?.session?.game === 'codenames');

/** Нова збірка сервера: тихо перезавантажитись можна лише там, де нічого не йде (v1 3.4): кімната, тобто підготовка гри (сесія
 *  в setup є завжди, тож «без сесії» майже не буває), або прихована вкладка. Посеред партії й у підсумках чекаємо. */
export function reloadable(room: RoomView | null, hidden: boolean): boolean {
  const ses = room?.session;
  return hidden || !!room && (!ses || (ses.view as { phase?: unknown }).phase === 'setup');
}

/** Підгляд не липкий: нова сесія, нова партія («Ще раз»: інший номер партії, і коли сам перехід пропущено офлайн) чи вихід
 *  з підсумків у лобі або гру повертають усіх на екран гри (переходом, бо змінився ключ екрана). Старт партії з лобі
 *  (matchStartedAt теж міняється) підгляд не скидає. true: скинути peek. */
export function unpeek(prev: RoomView | null, next: RoomView): boolean {
  const a = prev?.session, b = next.session;
  if (!a || !b || a.id !== b.id || a.match !== b.match) return true;
  const phase = (v: unknown) => (v as { phase?: unknown }).phase;
  return phase(a.view) === 'over' && phase(b.view) !== 'over';
}

const notify = () => {
  held = false;
  wait = 0;
  shown = state;
  for (const f of subs) f();
};

/** Скільки перехід на екран гри чекає її чанк: далі екран міняється без переходу (знак очікування, потім лобі). */
export const CHUNK_WAIT = 300;
let pend: (s: State) => Promise<unknown> | null = () => null;
/** Чанк гри нового екрана ще в дорозі (games.ts pending): проміс, інакше null. Окремо, бо games.ts тягне import.meta.glob. */
export const gate = (f: typeof pend) => { pend = f; };

export const get = () => state;
export const init = (s: State) => { state = shown = s; };
/** Новий стан одразу (get() його бачить); екран, що змінився, React показує через перехід (shared/vt.ts).
 *  still: перший знімок після (пере)підключення, без руху. Зміни, що прийшли, поки браузер знімає старий кадр, ідуть тим самим рендером. */
export function set(patch: Partial<State>, still = false) {
  const was = screen(state), game = state.room?.session?.game;
  state = { ...state, ...patch };
  for (const f of raw) f(state);
  // перший знімок після перепідключення не чекає чанка: показуємо одразу, без переходу
  if (held && still && wait) return notify();
  if (held) return;
  const now = screen(state);
  // інша гра в тому самому лобі: екран той самий, але без її чанка на 300 мс лишилася б порожнеча (Suspense), тож теж чекаємо
  const other = was === 'setup' && now === 'setup' && !!game && state.room?.session?.game !== game && !!pend(state);
  if (!still && was && now && (other || (was !== now && !(was === 'play' && now === 'over' && flying(state)) && !deals(state, was, now)))) {
    held = true;
    // екран гри без завантаженого чанка в новому знімку мав би знак очікування, і дошка згасла б замість перельоту: чекаємо
    // чанк до CHUNK_WAIT, далі перехід (зміни за цей час ідуть тим самим рендером) або, якщо чанк ще не прийшов, без переходу
    const p = now === 'room' ? null : pend(state);
    if (!p) return void transition(notify);
    const n = wait = ++seq;
    const t = setTimeout(() => { if (wait === n) notify(); }, CHUNK_WAIT);
    void p.then(() => {
      clearTimeout(t);
      if (wait !== n) return;   // уже показано: запізнився чи прийшов перший знімок сокета
      if (screen(state) === screen(shown)) return notify();
      wait = 0;
      transition(notify);
    });
  } else notify();
}
export const subscribe = (f: () => void) => {
  subs.add(f);
  return () => { subs.delete(f); };
};
export const useStore = () => useSyncExternalStore(subscribe, () => shown);
