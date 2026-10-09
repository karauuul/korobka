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

// Перехід між сторінками (@view-transition) браузер пропускає, коли вкладка прихована або клік швидкий,
// і тоді його проміси падають у консоль як uncaught. Глушимо лише їх.
export function quietPageTransitions() {
  const hush = (e: Event) => {
    const t = (e as Event & { viewTransition?: ViewTransition | null }).viewTransition;
    t?.ready.catch(() => {}); t?.finished.catch(() => {}); t?.updateCallbackDone.catch(() => {});
  };
  addEventListener('pageswap', hush); addEventListener('pagereveal', hush);
}
