// Рух головної (прототип «Друзі на весь зріст», home-final): Web Animations над transform і opacity; єдиний виняток це зміна
// складу компанії, де ширини карток і колонок їдуть самою розкладкою (main.ts movePeople), бо масштаб спотворив би вміст.
// Три яруси тривалості (T), усі в межах 150–300 мс: 160 відгук на дотик, 280 зміна стану, 300 вхід плити. Поява EO, зникнення EIN.
// prefers-reduced-motion: лише прозорість не довше 120 мс, без зсувів і затримок.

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
export const T = { tap: 160, state: 280, enter: 300 } as const;

/** Анімація із затримкою тримає перший кадр до старту (fill backwards): без стрибків. */
export function A(el: Element | null | undefined, kf: Keyframe[], o: number | KeyframeAnimationOptions = {}) {
  if (!el || typeof el.animate !== 'function') return null;
  const opt: KeyframeAnimationOptions = { duration: T.state, easing: EO, fill: 'backwards', ...(typeof o === 'number' ? { duration: o } : o) };
  if (still()) {
    const fade = kf.map((k) => (k.opacity === undefined ? null : { opacity: k.opacity, offset: k.offset }));
    if (fade.some((k) => !k) || fade.length < 2) return null;   // рух без прозорості: стан одразу
    return el.animate(fade as Keyframe[], { duration: Math.min(120, Number(opt.duration) || 120), easing: 'linear', fill: opt.fill });
  }
  return el.animate(kf, opt);
}
export const bump = (el: Element | null | undefined, h = 8) =>
  A(el, [{ transform: 'none' }, { transform: `translateY(${-Math.min(h, 6)}px)`, offset: 0.35 }, { transform: 'none' }], { duration: T.state, easing: EO });
export const pop = (el: Element | null | undefined, delay = 0) =>
  A(el, [{ transform: 'translateY(30%) scale(.6)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: T.state, easing: EO, delay });
export const drop = (el: Element | null | undefined, delay = 0) =>
  A(el, [{ transform: 'translateY(-140%)', opacity: 0 }, { opacity: 1, offset: 0.2 }, { transform: 'none', opacity: 1 }], { duration: T.enter, easing: SPR, delay });
/** Помилка: ±4 px за 280 мс, k лише зменшує амплітуду. */
export const shake = (el: Element | null | undefined, k = 1) => {
  const a = 4 * Math.min(1, k);
  return A(el, [{ transform: 'none' }, { transform: `translateX(${-a}px)` }, { transform: `translateX(${a}px)` }, { transform: `translateX(${-a / 2}px)` }, { transform: 'none' }], { duration: 280, easing: 'ease-out' });
};
