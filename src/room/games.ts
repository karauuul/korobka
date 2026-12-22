// Гра монтується лінивим чанком за id: src/games/<id>/Game.tsx з default-експортом за контрактом game-props.ts.
// glob, а не import: гілка гри додає файл, і оболонка підхоплює його без змін. Гра без екрана у виборі лише «скоро».
import { lazy, type ComponentType } from 'react';
import { GAMES, type GameId } from '../games/meta.ts';
import type { Turn } from '../shared/attention.ts';
import { S } from '../shared/strings/index.ts';
import type { RoomView, UserId } from '../shared/protocol.ts';
import type { GameProps, GameStatus, HostAction, PlayerAction } from './game-props.ts';

type GameView = ComponentType<GameProps<any, any>>;
const MODULES = import.meta.glob<{ default: GameView }>('../games/*/Game.tsx');
const LAZY = new Map<GameId, GameView>(), LOADS = new Map<GameId, Promise<{ default: GameView }>>();
const DONE = new Map<GameId, GameView>();   // чанк уже завантажено: екран гри монтується одразу, без кадру Suspense

declare const __BUILD__: string;

const NEED = new Set<GameId>();
// прогрів упав (CSS чи JS): Vite ці файли вже не просить знову, тож гра без стилів; потрібний екрану чанк лише після перезавантаження
let spoiled = false;

// Vite після скасованого vite:preloadError віддає undefined замість модуля: це теж невдача. Невдача не лишається в LOADS
function load(id: GameId) {
  const f = MODULES[`../games/${id}/Game.tsx`]!;
  if (!LOADS.has(id)) {
    LOADS.set(id, f().then((m) => {
      if (!m) return Promise.reject(new Error(id));
      DONE.set(id, m.default);
      return m;
    }).catch((e) => { LOADS.delete(id); throw e; }));
  }
  return LOADS.get(id)!;
}

/** Прогрів чанка: коли «Грати» вже можна натиснути чи сесія вже йде, гра після тапу не чекає мережі. */
export function preloadGame(id: GameId) {
  if (`../games/${id}/Game.tsx` in MODULES) load(id).catch(() => {});
}

/** Чанк гри ще в дорозі: проміс до кінця завантаження (успіх чи невдача), інакше null (готовий, гри без екрана, прогрів
 *  зіпсовано). Перехід на екран гри чекає його (store.ts), щоб у новому знімку було лобі, а не знак очікування. */
export function pending(id: GameId): Promise<unknown> | null {
  if (!(`../games/${id}/Game.tsx` in MODULES) || DONE.has(id) || spoiled) return null;
  return load(id).then(() => {}, () => {});
}

/** Перезавантаження після чанка, що не завантажився. WebKit (Safari, а на iPhone усі браузери) тримає такий модуль у кеші пам’яті:
 *  після reload і навіть переходу між сторінками він файла не просить, а одразу падає, і повтор нічого не дає, поки вкладку не закрито.
 *  Перезапит з cache: 'reload' міняє запис у кеші. Адреси чанків ігор лише в тексті завантажувачів glob (`() => import("./Game-….js")`):
 *  обірваний запит запису в resource timing не лишає. Так само статичні залежності чанка гри, яких сторінка сама не вантажила (з його тексту);
 *  що вже завантажилось (resource timing), не просимо. Стилі сторінки (і гри) теж з resource timing */
export async function reload(auto = false) {
  if (!auto) leaving = false;   // повтор натиснули тут і зараз: сторінку не покидають
  refreshing = true;            // вихід стежимо до самого перезавантаження, а не лише поки чанк ще вантажився
  watchLeave();
  const games = Object.values(MODULES).flatMap((f) => [...String(f).matchAll(/import\(\s*["'`]([^"'`]+)["'`]/g)].map((m) => new URL(m[1], import.meta.url).href));
  const loaded = performance.getEntriesByType('resource').map((e) => e.name);
  const css = loaded.filter((u) => /^\/assets\/[^/]+\.css$/.test(new URL(u).pathname));
  const seen = new Set(loaded.filter((u) => u.endsWith('.js')));
  const js = async (u: string): Promise<unknown> => {
    if (seen.has(u)) return;
    seen.add(u);
    const r = await fetch(u, { cache: 'reload', signal: AbortSignal.timeout(8000) }).catch(() => null);
    const deps = r?.ok ? [...(await r.text().catch(() => '')).matchAll(/from\s*["'](\.\/[^"']+\.js)["']/g)].map((m) => new URL(m[1], u).href) : [];
    return Promise.all(deps.map(js));
  };
  await Promise.all([...games.map(js), ...css.map((u) => fetch(u, { cache: 'reload', signal: AbortSignal.timeout(3000) }).catch(() => {}))]);
  if (!leaving) location.reload();   // поки перезапитували, сторінку почали покидати: перехід не перебиваємо
}

/** Перезавантаження раз на збірку: чанк, що не вантажиться й після нього, сторінку не зациклює. */
let reloading = false;
function reloadOnce() {
  try {
    if (sessionStorage.getItem('kb_reload') === __BUILD__) return false;
    sessionStorage.setItem('kb_reload', __BUILD__);
  } catch { return false; }
  void reload(true);
  return (reloading = true);
}
const never = () => new Promise<never>(() => {});

/** Сторінку покидають: WebKit на початку нової навігації одразу скасовує завантаження старої, і скасований чанк приходить як
 *  vite:preloadError. Перезавантаження тоді перебило б перехід (вийшов з кімнати, а вона відкрилась знову). Слухач лише поки чанк
 *  потрібен екрану, інакше beforeunload завжди висів би на сторінці */
let leaving = false;
const onLeave = () => { leaving = true; };
// iOS Safari beforeunload не шле: там вихід видно з кліку по посиланню (лого шапки), якого обробник не скасував
const onLink = (e: MouseEvent) => {
  const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
  if (a && !e.defaultPrevented && !a.getAttribute('target') && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) leaving = true;
};

let refreshing = false;
function watchLeave() {
  addEventListener('beforeunload', onLeave);
  addEventListener('click', onLink);
}
function unwatchLeave() {
  if (NEED.size || refreshing) return;
  removeEventListener('beforeunload', onLeave);
  removeEventListener('click', onLink);
}

/** vite:preloadError (чанк старої збірки зник після деплою, обрив): невдалий прогрів мовчить, а коли чанк потрібен екрану, перезавантаження. */
export function onPreloadError(e: Event) {
  if (NEED.size) return void (leaving || reloadOnce());
  spoiled = true;
  e.preventDefault();
}

export function gameView(id: GameId): GameView | null {
  if (!(`../games/${id}/Game.tsx` in MODULES)) return null;
  // прогрітий чанк: сам компонент, а не lazy, що навіть із готовим модулем на перший рендер дає fallback (знімок переходу
  // між екранами тоді ловив би знак очікування замість лобі). Що раз віддано, те й лишається: інакше React перемонтував би гру
  // Прогрів, після якого Vite скасував preloadError (CSS не прийшов), модуль усе ж віддає: тоді lazy, що веде до перезавантаження й повтору
  if (!LAZY.has(id) && DONE.has(id) && !spoiled) LAZY.set(id, DONE.get(id)!);
  if (!LAZY.has(id)) {
    LAZY.set(id, lazy(() => {
      // без автоматичного перезавантаження невдача доходить до Guard (Room.tsx): знак і повтор, а не гра без стилів чи вічне очікування
      if (spoiled) return reloadOnce() ? never() : Promise.reject(new Error(id));
      NEED.add(id);
      watchLeave();
      return load(id).finally(() => {
        NEED.delete(id);
        unwatchLeave();
      }).catch((e) => (reloading ? never() : Promise.reject(e)));
    }));
  }
  return LAZY.get(id)!;
}

// Тап «Грати»: очікування вже почалось, тож знак чанка гри з’являється без затримки 300 мс
let tap = -Infinity;
export const tapPlay = () => { tap = performance.now(); };
export const sinceTap = () => performance.now() - tap;

/** Ігри, які можна обрати й запустити: готові в маніфесті й мають екран. Решта маніфесту в перемикачі лише «скоро». Сервер так само відмовляє в room.pick грі без правил у реєстрі. */
export const PLAYABLE = (Object.keys(GAMES) as GameId[]).filter((id) => GAMES[id].status === 'ready' && `../games/${id}/Game.tsx` in MODULES);
/** Решта реєстру: у перемикачі й вітрині плиткою «скоро» після готових. */
export const SOON = (Object.keys(GAMES) as GameId[]).filter((id) => !PLAYABLE.includes(id));

// «Твій хід»: чиста функція з view (src/games/<id>/signal.ts), не екран: оболонка стежить за ходом і тоді, коли гру не показано
const TURNS = import.meta.glob<(v: any) => Turn>('../games/*/signal.ts', { eager: true, import: 'turn' });
export const turnOf = (id: GameId, view: unknown): Turn | null => TURNS[`../games/${id}/signal.ts`]?.(view) ?? null;
/** На кого зараз чекає стіл (signal.ts actor), усім той самий; null: ні на кого одного. У нього летять наліпки (Throw.tsx). */
const ACTORS = import.meta.glob<(v: any) => UserId | null>('../games/*/signal.ts', { eager: true, import: 'actor' });
export const actorOf = (id: GameId, view: unknown): UserId | null => ACTORS[`../games/${id}/signal.ts`]?.(view) ?? null;

// Пігулка живої гри поверх кімнати: так само чиста функція з view (src/games/<id>/status.ts). Гра без неї показує свою назву
const STATUS = import.meta.glob<(v: any, name: (id: UserId) => string | undefined) => GameStatus>('../games/*/status.ts', { eager: true, import: 'status' });
export function statusOf(id: GameId, view: unknown, room: RoomView): GameStatus {
  const f = STATUS[`../games/${id}/status.ts`];
  return f ? f(view, (u) => room.members.find((m) => m.id === u)?.name) : { text: S.title(id) };
}

// Меню корони: так само чиста функція з view (src/games/<id>/host.ts). Гра без неї має одне «Завершити партію»: game.end закриває сесію
const HOSTS = import.meta.glob<(v: any) => HostAction[]>('../games/*/host.ts', { eager: true, import: 'hostActions' });
const END: HostAction = { key: 'end', label: S.endGame, icon: 'i-close', sure: S.endGameSure, msg: { t: 'game.end' } };
export const hostActionsOf = (id: GameId, view: unknown): HostAction[] => HOSTS[`../games/${id}/host.ts`]?.(view) ?? [END];
/** scope пункту завершення (хід, партія): його зміна гасить відмову завершення, що ще в дорозі (end-notice.ts). */
const PLAYERS = import.meta.glob<(v: any, p: UserId) => PlayerAction[]>('../games/*/host.ts', { eager: true, import: 'playerActions' });
/** Дії гри щодо гравця для меню того, хто керує (пересадити, зробити тим, хто підказує); гра без них дає порожньо. */
export const playerActionsOf = (id: GameId, view: unknown, p: UserId): PlayerAction[] => PLAYERS[`../games/${id}/host.ts`]?.(view, p) ?? [];
export const endScope = (id: string, view: unknown) => hostActionsOf(id as GameId, view).find((h) => h.sure)?.scope;

// Глядач у чаті столу: так само чиста функція з view (src/games/<id>/status.ts watching). Гра без неї глядачів не позначає
// `watching` необов’язковий: гра без нього глядачів у чаті не позначає (тому модуль цілий, а не `import: 'watching'`)
const WATCHING = import.meta.glob<{ watching?: (v: any, p: UserId) => boolean }>('../games/*/status.ts', { eager: true });
export const watchingOf = (id: GameId, view: unknown, p: UserId): boolean => WATCHING[`../games/${id}/status.ts`]?.watching?.(view, p) ?? false;
