// Рух головної (прототип «Друзі на весь зріст», home-final): Web Animations лише над transform і opacity.
// prefers-reduced-motion: жодної анімації, стан змінюється одразу.

export const EO = 'cubic-bezier(.22,1,.36,1)';
export const EIO = 'cubic-bezier(.65,0,.35,1)';
export const EIN = 'cubic-bezier(.5,0,.75,0)';
/** Пружина з перельотом: фішка сідає, плита з’являється. */
export const SPR = 'linear(0,.05 2%,.2 5%,.48 10%,.8 16%,1.02 21%,1.1 25%,1.11 28%,1.08 33%,1.02 40%,.99 47%,.985 54%,1 68%,1)';
/** М’яка пружина: підскок кнопки, хвиля дошки. */
export const SOFT = 'linear(0,.08 4%,.32 10%,.66 18%,.9 26%,1.02 34%,1.04 40%,1.02 50%,1 64%,1)';

const reduce = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
/** Без руху: користувач попросив або ми малюємо стан одразу (перший кадр). */
export const still = () => !!reduce?.matches;

/** Анімація із затримкою тримає перший кадр до старту (fill backwards): без стрибків. */
export function A(el: Element | null | undefined, kf: Keyframe[], o: number | KeyframeAnimationOptions = {}) {
  if (!el || still() || typeof el.animate !== 'function') return null;
  return el.animate(kf, { duration: 420, easing: EO, fill: 'backwards', ...(typeof o === 'number' ? { duration: o } : o) });
}
export const bump = (el: Element | null | undefined, h = 8) =>
  A(el, [{ transform: 'none' }, { transform: `translateY(${-h}px)`, offset: 0.3 }, { transform: 'none' }], { duration: 560, easing: SOFT });
export const pop = (el: Element | null | undefined, delay = 0) =>
  A(el, [{ transform: 'translateY(40%) scale(.4)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 620, easing: SPR, delay });
export const drop = (el: Element | null | undefined, delay = 0) =>
  A(el, [{ transform: 'translateY(-140%)', opacity: 0 }, { opacity: 1, offset: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 640, easing: SPR, delay });
export const shake = (el: Element | null | undefined, k = 1) =>
  A(el, [{ transform: 'none' }, { transform: `translateX(${-8 * k}px)` }, { transform: `translateX(${7 * k}px)` }, { transform: `translateX(${-4 * k}px)` }, { transform: `translateX(${2 * k}px)` }, { transform: 'none' }], { duration: 420, easing: 'ease-out' });
