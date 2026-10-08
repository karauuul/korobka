// FLIP-перестановки з кривими з CSS-змінних (system.md «Рух»).
export const cssVar = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
export function flip(el: Element, mutate: () => void, ms = 320, ease = cssVar('--ease-spring')) {
  const a = el.getBoundingClientRect(); mutate(); const b = el.getBoundingClientRect();
  return el.animate([{ translate: `${a.left - b.left}px ${a.top - b.top}px` }, { translate: '0 0' }],
    { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms, easing: ease });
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
