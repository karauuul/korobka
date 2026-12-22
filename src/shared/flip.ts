// FLIP-перестановки з кривими з CSS-змінних (system.md «Рух») і польоти в спільному шарі (motion.ts flights).
import { EIN, EIO, EO, flights, off } from './motion.ts';

export const cssVar = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
/** CSS-час у мілісекундах: `640ms`, `.64s` (так його пише мініфікований білд), список через кому дає найдовший;
 *  нерозібране чи від’ємне дає null (animate() з від’ємною тривалістю кидає виняток). */
export function cssMs(v: string): number | null {
  let best: number | null = null;
  for (const part of v.split(',')) {
    const m = /^\s*([-+]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[-+]?\d+)?)(ms|s)\s*$/i.exec(part);
    if (!m) return null;
    const n = Number(m[1]) * (m[2].toLowerCase() === 's' ? 1000 : 1);
    if (!Number.isFinite(n) || n < 0) return null;
    best = best === null ? n : Math.max(best, n);
  }
  return best;
}
/** Тривалість руху для el.animate(): з prefers-reduced-motion нуль (CSS-правило base.css Web Animations не зачіпає). */
export const motion = (ms: number) => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms);
export function flip(el: Element, mutate: () => void, ms = 320, ease = cssVar('--ease-spring')) {
  const a = el.getBoundingClientRect(); mutate();
  return flipFrom(el, a, ms, ease);
}
/** FLIP, коли зміну вже зробив React: el зараз на новому місці, a його колишній прямокутник (зокрема іншого вузла). */
export function flipFrom(el: Element, a: { left: number; top: number }, ms = 320, ease = cssVar('--ease-spring')) {
  const b = el.getBoundingClientRect();
  return el.animate([{ translate: `${a.left - b.left}px ${a.top - b.top}px` }, { translate: '0 0' }], { duration: motion(ms), easing: ease });
}

/** Рух вимкнено (prefers-reduced-motion): пакет перельотів пропускаємо цілком. */
export const calm = () => motion(1) === 0;

/** Точка на сторінці (не у в’юпорті), тож прокрутка між двома знімками не дає хибного зсуву. */
export const pagePos = (el: Element): [number, number] => {
  const r = el.getBoundingClientRect();
  return [r.left + scrollX, r.top + scrollY];
};

/**
 * FLIP для елемента, якого React міг перестворити: зсув [dx, dy] від нового місця до старого рахує той, хто кличе,
 * для всього пакета наперед, бо замір між animate() змушує браузер рахувати розкладку щоразу. Переліт дугою вгору.
 */
export function flyBy(el: Element, [dx, dy]: [number, number], o: { ms: number; delay: number; lift: number; ease: string }) {
  const tilt = o.lift ? (dx > 0 ? -2 : 2) : 0;
  return el.animate([
    { translate: `${dx}px ${dy}px`, scale: '1', rotate: '0deg', zIndex: 2 },
    { translate: `${dx / 2}px ${dy / 2 - o.lift}px`, scale: o.lift ? '1.06' : '1', rotate: `${tilt}deg`, zIndex: 2, offset: 0.5 },
    { translate: '0 0', scale: '1', rotate: '0deg', zIndex: 2 },
  ], { duration: o.ms, delay: o.delay, easing: o.ease, fill: 'backwards' });
}

/** Де el стане, коли його рух і рух предків скінчиться: ціль, яка ще летить на місце (роздача фішок на старті), інакше міряється на пів дорозі. */
export function restBox(el: Element): DOMRect {
  const live = document.getAnimations().flatMap((a) => {
    const e = a.effect as KeyframeEffect | null, end = Number(e?.getComputedTiming().endTime);
    return a.playState === 'running' && e?.target?.contains(el) && Number.isFinite(end) ? [{ a, end, was: a.currentTime }] : [];
  });
  for (const { a, end } of live) a.currentTime = end;
  const b = el.getBoundingClientRect();
  for (const { a, was } of live) a.currentTime = was;   // у тому ж кадрі: на екрані нічого не смикнулось
  return b;
}

/* ---------- польоти ---------- */

const live = new Set<() => void>();
/** Кінець польоту один: долетів, скасовано чи clearFlights(). Обіцянка виконується завжди. */
const flight = (as: Animation[], end?: () => void) => new Promise<void>((res) => {
  const fin = () => {
    if (!live.delete(fin)) return;
    for (const a of as) a.cancel();
    end?.();
    res();
  };
  live.add(fin);
  as[0].onfinish = as[0].oncancel = fin;
});
/** Усі польоти одразу на місці, шар порожній: перепідключення, новий матч, вихід з екрана. */
export function clearFlights() {
  while (live.size) for (const fin of [...live]) fin();   // кинуте з stick після удару стає ще одним польотом
  document.querySelector('.flights')?.replaceChildren();
}

type Box = { left: number; top: number; width: number; height: number };
/** Зсув центрів і масштаб, з якими b лежить на a. */
const lay = (a: Box, b: Box) => [a.left + a.width / 2 - b.left - b.width / 2, a.top + a.height / 2 - b.top - b.height / 2, Math.min(a.width / b.width, a.height / b.height)];
/** Дуга з a на своє місце b: крива часу одна на весь політ, тож вершина посередині шляху. */
function arcTo(a: Box, b: Box, lift: number, spin: number): Keyframe[] {
  const [dx, dy, k] = lay(a, b);
  return Array.from({ length: 9 }, (_, i) => {
    const p = i / 8, q = 1 - p;
    return { translate: `${dx * q}px ${dy * q - 4 * lift * p * q}px`, scale: String(k * q + p), rotate: `${spin * q}deg` };
  });
}
/** Вузол у шарі, лівий верхній кут у точці вікна. */
function put(n: HTMLElement, x: number, y: number) {
  Object.assign(n.style, { position: 'absolute', margin: '0', inset: 'auto', left: `${x}px`, top: `${y}px` });
  flights().append(n);
}

let names = new Set<string>(), sheets = 0;
/** Імена всіх CSS-змінних сайту для copy(). Перший раз це десятки мілісекунд на телефоні: стіл кличе scanVars() у тиші, до першого польоту. */
export function scanVars() {
  if (sheets === document.styleSheets.length) return;
  sheets = document.styleSheets.length;
  names = new Set();
  const read = (rules: Iterable<CSSRule & { style?: CSSStyleDeclaration; cssRules?: CSSRuleList }>) => {
    for (const r of rules) {
      if (r.style) for (const p of r.style) if (p.startsWith('--')) names.add(p);
      if (r.cssRules?.length) read(r.cssRules);
    }
  };
  for (const s of document.styleSheets) try { read(s.cssRules); } catch { /* чужа таблиця */ }
}
/** Копія el для шару. У body немає того, що el успадковує: змінні, шрифт і колір переносимо, розмір закріплюємо. Правил на кшталт
 *  «.предок .картка» копія не бачить: вигляд, що залежить від предка, став змінною або класом на самій картці. */
function copy(el: HTMLElement, b: DOMRect) {
  scanVars();
  const c = el.cloneNode(true) as HTMLElement, cs = getComputedStyle(el), root = getComputedStyle(document.documentElement);
  for (const n of [c, ...c.querySelectorAll('[id],[data-who],[data-fly]')]) for (const a of ['id', 'data-who', 'data-fly']) n.removeAttribute(a);
  for (const i of c.querySelectorAll('img')) i.decoding = 'sync';
  for (const n of names) { const v = cs.getPropertyValue(n); if (v !== root.getPropertyValue(n)) c.style.setProperty(n, v); }
  let m = new DOMMatrix(cs.transform);   // нахил картки разом з нахилом її місця
  for (let p = el.parentElement; p; p = p.parentElement) {
    for (const n of p.style) if (n.startsWith('--')) c.style.setProperty(n, cs.getPropertyValue(n));
    const t = getComputedStyle(p).transform;
    if (t !== 'none') m = new DOMMatrix(t).multiply(m);
  }
  m.e = m.f = 0;   // зсув уже в прямокутнику b
  const width = el.offsetWidth, height = el.offsetHeight;
  c.dataset.copy = '';
  if (el.classList.contains('av')) c.style.setProperty('--size', `${width}px`);   // задане в cqw, поза своїм місцем воно було б часткою вікна
  Object.assign(c.style, { font: cs.font, color: cs.color, width: `${width}px`, height: `${height}px`, transform: String(m), transformOrigin: '50% 50%' });
  put(c, b.left + (b.width - width) / 2, b.top + (b.height - height) / 2);
  return c;
}

/** el прилітає на своє місце з прямокутника from. layer: летить його копія в шарі над усім, а сам el прозорий, але живий (тап і фокус),
 *  тож політ не обрізає overflow. arc: підйом дуги в px, spin: нахил на старті в градусах.
 *  to: місце el, коли його вже зміряно (пакет польотів: замір після кожного animate() змушує браузер рахувати стилі знову). */
export function flyIn(el: HTMLElement, from: DOMRect, o: { ms?: number; arc?: number; spin?: number; delay?: number; layer?: boolean; to?: DOMRect } = {}): Promise<void> {
  const b = o.to ?? el.getBoundingClientRect(), { ms: duration = 380, arc = 40, spin = 0, delay = 0 } = o;
  if (off() || !b.width || !b.height || !from.width || !from.height) return Promise.resolve();
  const kf = arcTo(from, b, arc, spin), t = { duration, delay, easing: EO, fill: 'backwards' } as const;
  if (!o.layer) return flight([el.animate(kf, t)]);
  const c = copy(el, b);
  return flight([c.animate(kf, t), el.animate([{ opacity: 0 }, { opacity: 0 }], t)], () => c.remove());
}

/** node (новий вузол, розмір з його CSS) летить з from у центр to; обіцянка виконується в мить удару. stick: ще стільки мс лежить на to
 *  і відпадає (або з першою прокруткою); без stick зникає одразу. */
export function throwAt(node: HTMLElement, from: DOMRect, to: Element, o: { ms?: number; lift?: number; spin?: number; stick?: number } = {}): Promise<void> {
  const b = to.getBoundingClientRect(), { ms: duration = 420, lift = 60, spin = 0, stick = 0 } = o, calm = off();
  if (!b.width || (calm && !stick)) return Promise.resolve();
  put(node, 0, 0);
  const width = node.offsetWidth, height = node.offsetHeight, at = { left: b.left + (b.width - width) / 2, top: b.top + (b.height - height) / 2, width, height };
  put(node, at.left, at.top);
  const rest = () => {
    if (!stick) return node.remove();
    const a = node.animate([{ opacity: 1, translate: '0 0', rotate: '0deg' }, calm ? { opacity: 0 } : { opacity: 0, translate: '0 60px', rotate: '40deg' }],
      { duration: calm ? 120 : 260, delay: stick, easing: EIN });
    const peel = () => { a.currentTime = Math.max(Number(a.currentTime), stick); };
    addEventListener('scroll', peel, { capture: true, passive: true });
    void flight([a], () => { removeEventListener('scroll', peel, true); node.remove(); });
  };
  if (!calm && width && height && from.width && from.height) return flight([node.animate(arcTo(from, at, lift, spin), { duration, easing: EIO })], rest);
  rest();
  return Promise.resolve();
}

/** Плита виростає з прямокутника from. Тягнеться лише її тло, тобто el::before (як у .pp); діти el проступають одразу на своїх місцях,
 *  тож текст не спотворено. */
export function grow(el: HTMLElement, from: DOMRect, ms = 460): Promise<void> {
  const b = el.getBoundingClientRect(), calm = off();
  if (document.hidden || !b.width || !b.height || !from.width || !from.height) return Promise.resolve();
  const [dx, dy] = lay(from, b);
  const as = [...el.children].map((c) => c.animate([{ opacity: 0, offset: 0 }], calm ? 120 : { duration: ms * 0.5, delay: ms * 0.35, easing: EO, fill: 'backwards' }));
  if (!calm) as.unshift(el.animate([{ translate: `${dx}px ${dy}px`, scale: `${from.width / b.width} ${from.height / b.height}` }, { translate: '0 0', scale: '1' }],
    { duration: ms, easing: EO, pseudoElement: '::before' }));
  if (!as.length) return Promise.resolve();
  const was = el.style.zIndex;
  el.style.zIndex = '3';   // росте над сусідами, що стоять далі в розмітці
  return flight(as, () => { el.style.zIndex = was; });
}
