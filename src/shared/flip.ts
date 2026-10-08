// FLIP-перестановки з кривими з CSS-змінних (system.md «Рух»).
export const cssVar = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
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

/** FLIP для елемента, якого React міг перестворити: стара точка з попереднього знімка, переліт дугою вгору. */
export function flyFrom(el: Element, from: [number, number], o: { ms?: number; delay?: number; lift?: number; ease?: string } = {}) {
  const [x, y] = pagePos(el), dx = from[0] - x, dy = from[1] - y;
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return null;
  const lift = o.lift ?? 0, tilt = lift ? (dx > 0 ? -2 : 2) : 0;
  return el.animate([
    { translate: `${dx}px ${dy}px`, scale: '1', rotate: '0deg', zIndex: 2 },
    { translate: `${dx / 2}px ${dy / 2 - lift}px`, scale: lift ? '1.06' : '1', rotate: `${tilt}deg`, zIndex: 2, offset: 0.5 },
    { translate: '0 0', scale: '1', rotate: '0deg', zIndex: 2 },
  ], { duration: o.ms ?? 650, delay: o.delay ?? 0, easing: o.ease ?? cssVar('--ease-in-out'), fill: 'backwards' });
}

// Перехід між сторінками (@view-transition) браузер пропускає, коли вкладка прихована або клік швидкий,
// і тоді його проміси падають у консоль як uncaught. Глушимо лише їх.
export function quietPageTransitions() {
  const hush = (e: Event) => {
    const t = (e as Event & { viewTransition?: ViewTransition | null }).viewTransition;
    t?.ready.catch(() => {}); t?.finished.catch(() => {}); t?.updateCallbackDone.catch(() => {});
  };
  addEventListener('pageswap', hush); addEventListener('pagereveal', hush);
}
