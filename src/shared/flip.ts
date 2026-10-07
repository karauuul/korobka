// FLIP-перестановки з кривими з CSS-змінних (spec 1.6).
export const cssVar = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
export function flip(el: Element, mutate: () => void, ms = 320, ease = cssVar('--ease-settle')) {
  const a = el.getBoundingClientRect(); mutate(); const b = el.getBoundingClientRect();
  return el.animate([{ translate: `${a.left - b.left}px ${a.top - b.top}px` }, { translate: '0 0' }],
    { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms, easing: ease });
}
