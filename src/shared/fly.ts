// Політ плити гри з головної в дошку кімнати для того, у кого профіль є. До першого room.state у кімнаті дошки немає, тож перехід
// між сторінками (@view-transition) її на першому кадрі не бачить. Тому головна перед виходом кладе прямокутник і колір плити
// в sessionStorage. Кімната ще до першого кадру ставить на те саме місце плиту того самого кольору (hold): перехід між сторінками
// переносить на неї стару плиту, і поки кімната чекає сервер, плита стоїть, де була. Щойно дошка вперше з’явилась (pickup), вона
// вилітає з плити на своє місце, а плита розтає в неї (лише translate, scale й opacity, 300 мс). Назад, з кімнати на головну, летить
// сам перехід між сторінками: у дошки кімнати під html.is-nav-vt ім’я table, як у плити головної (codenames.css, home.css).
import { EO, still } from './motion.ts';

const KEY = 'kb-fly', FRESH = 5000, WAIT = 4000;
type Rect = [number, number, number, number];
type Stash = { path: string; r: Rect; t: number; bg: string; rad: string };

/** Головна: плита, з якої летіти, і адреса кімнати. */
export function stash(el: Element | null, url: string) {
  try {
    if (!el) return sessionStorage.removeItem(KEY);
    const b = el.getBoundingClientRect(), face = getComputedStyle(el.querySelector('.sl-f') ?? el);
    const s: Stash = { path: new URL(url, location.href).pathname, r: [b.left, b.top, b.width, b.height], t: Date.now(), bg: face.backgroundColor, rad: face.borderRadius };
    sessionStorage.setItem(KEY, JSON.stringify(s));
  } catch { /* приватний режим: без польоту */ }
}

/** Запис для цієї сторінки, якщо свіжий; take ще й прибирає його. */
function read(take: boolean): Stash | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (take) sessionStorage.removeItem(KEY);
    const s = raw ? (JSON.parse(raw) as Stash) : null;
    return s && s.path === location.pathname && Date.now() - s.t < FRESH ? s : null;
  } catch {
    return null;
  }
}

let ghost: HTMLElement | null = null;
/** Плита-заступник розтає й зникає. */
function melt(g: HTMLElement, to?: DOMRect) {
  const end = () => g.remove();
  const b = g.getBoundingClientRect();
  // за дошкою, що з неї вилітає, плита розтає за першу половину руху: синій прямокутник не лежить поверх дошки
  const k: Keyframe[] = to
    ? [{ opacity: 1 }, { opacity: 0, offset: 0.5 }, { translate: `${Math.round(to.left + to.width / 2 - (b.left + b.width / 2))}px ${Math.round(to.top + to.height / 2 - (b.top + b.height / 2))}px`,
      scale: `${(to.width / b.width).toFixed(3)} ${(to.height / b.height).toFixed(3)}`, opacity: 0 }]
    : [{ opacity: 1 }, { opacity: 0 }];
  g.animate(k, { duration: to ? 300 : 200, easing: EO, fill: 'forwards' }).finished.then(end, end);
}

/** Кімната, синхронно до першого кадру: плита того самого кольору на місці плити головної. */
/** Плита, яку поставив вбудований скрипт чи hold. */
const placed = () => ghost ?? document.querySelector<HTMLElement>('.fly-ghost');

export function hold() {
  const s = read(false);
  let g = placed();
  // запис протух, поки модуль кімнати вантажився (вбудований скрипт плиту вже поставив), чи рух вимкнено: плита гасне одразу
  if (!s || still()) return void (g && melt(g));
  // зазвичай її вже поставив вбудований скрипт до першого кадру (src/server/vt-hush.ts); без pagereveal ставимо тут
  if (!g) {
    g = document.createElement('div');
    g.className = 'fly-ghost';
    g.setAttribute('aria-hidden', 'true');
    g.style.cssText = `position:fixed;left:${s.r[0]}px;top:${s.r[1]}px;width:${s.r[2]}px;height:${s.r[3]}px;border-radius:${s.rad};background:${s.bg};z-index:50;pointer-events:none`;
    document.documentElement.append(g);
  }
  ghost = g;
  // дошки так і немає (немає зв’язку, кімната повна): плита гасне, а не висить
  setTimeout(() => { if (ghost === g) { ghost = null; melt(g); } }, WAIT);
}

/** Крок профілю (гість): політ не для нього, стіл перелітає переходом між сторінками. */
export function drop() {
  read(true);
  const g = placed();
  if (g) melt(g);
  ghost = null;
}

/** Кімната: дошка з’явилась уперше. Летить з плити головної, коли туди щойно пішли з неї. */
export function pickup(el: HTMLElement | null) {
  const s = read(true), g = placed();
  ghost = null;
  const b = el?.getBoundingClientRect();
  if (!el || !s || !b?.width || !b.height || still() || typeof el.animate !== 'function') return void (g && melt(g));
  const r = g ? g.getBoundingClientRect() : { left: s.r[0], top: s.r[1], width: s.r[2], height: s.r[3] };
  const k = Math.min(r.width / b.width, r.height / b.height);
  const dx = r.left + r.width / 2 - (b.left + b.width / 2), dy = r.top + r.height / 2 - (b.top + b.height / 2);
  el.animate([
    { translate: `${Math.round(dx)}px ${Math.round(dy)}px`, scale: String(k), opacity: 0 },
    { opacity: 1, offset: 0.4 },
    { translate: '0 0', scale: '1', opacity: 1 },
  ], { duration: 300, easing: EO });
  if (g) melt(g, b);
}
