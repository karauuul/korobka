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

// Перехід між сторінками (@view-transition) браузер пропускає, коли вкладка прихована або клік швидкий,
// і тоді його проміси падають у консоль як uncaught. Глушимо лише їх.
export function quietPageTransitions() {
  const hush = (e: Event) => {
    const t = (e as Event & { viewTransition?: ViewTransition | null }).viewTransition;
    t?.ready.catch(() => {}); t?.finished.catch(() => {}); t?.updateCallbackDone.catch(() => {});
  };
  addEventListener('pageswap', hush); addEventListener('pagereveal', hush);
}
