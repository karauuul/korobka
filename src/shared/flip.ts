// FLIP-перестановки з кривими з CSS-змінних (system.md «Рух»).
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

