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
/** Підскок на px у відповідь на удар поруч (сусіди плитки, кнопка, що ожила). */
export const hop = (el: Element | null | undefined, px: number, delay = 0) =>
  A(el, [{ transform: 'none' }, { transform: `translateY(${-px}px)`, offset: 0.35 }, { transform: 'none' }], { duration: T.state, easing: EO, delay });
export const bump = (el: Element | null | undefined, h = 8) => hop(el, Math.min(h, 6));
export const pop = (el: Element | null | undefined, delay = 0) =>
  A(el, [{ transform: 'translateY(30%) scale(.6)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: T.state, easing: EO, delay });
export const drop = (el: Element | null | undefined, delay = 0) =>
  A(el, [{ transform: 'translateY(-140%)', opacity: 0 }, { opacity: 1, offset: 0.2 }, { transform: 'none', opacity: 1 }], { duration: T.enter, easing: SPR, delay });
/** Помилка: ±4 px за 280 мс, k лише зменшує амплітуду. */
export const shake = (el: Element | null | undefined, k = 1) => {
  const a = 4 * Math.min(1, k);
  return A(el, [{ transform: 'none' }, { transform: `translateX(${-a}px)` }, { transform: `translateX(${a}px)` }, { transform: `translateX(${-a / 2}px)` }, { transform: 'none' }], { duration: 280, easing: 'ease-out' });
};

/** Рух зайвий: reduced motion або вкладку сховано, одразу кінцевий стан. */
export const off = () => still() || document.hidden;

let fx: HTMLElement | null = null;
/** Єдиний шар польотів над грою (base.css .flights): фіксований, без вводу, невидимий для скрінрідера. Кличуть burst і flip.ts. */
export function flights(): HTMLElement {
  if (fx?.isConnected) return fx;
  fx = document.createElement('div');
  fx.className = 'flights';
  fx.inert = true;
  fx.setAttribute('aria-hidden', 'true');
  document.body.append(fx);
  return fx;
}

/** Плита встає або лягає. from.r: видимий прямокутник (getBoundingClientRect) того, з чого вона починає, з нахилом from.deg; el стає на
 *  нього нижнім краєм і шириною, висота окремим масштабом, і йде на своє місце з нахилом to.deg, як у її CSS. Перспектива в самому
 *  transform (1.9 ширини), а якщо батько має свою, то його. Встає 620 мс, лягає 420. */
export function standUp(el: HTMLElement, from: { r: DOMRect; deg: number }, to: { deg: number }, o: { ms?: number } = {}): Animation | null {
  const b = el.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
  if (off() || !w || !h || !from.r.width || typeof el.animate !== 'function') return null;
  const rise = to.deg < from.deg, P = w * 1.9, rad = from.deg * Math.PI / 180;
  const cam = el.parentElement && getComputedStyle(el.parentElement).perspective !== 'none' ? '' : `perspective(${P}px) `;
  const seen = h * Math.cos(rad) * P / (P + h * Math.sin(rad));   // яким заввишки el видно під нахилом from.deg
  const at = (x: number, y: number, sx: number, sy: number, deg: number) => ({ transform: `translate(${x}px,${y}px) scale(${sx},${sy}) ${cam}rotateX(${deg}deg)` });
  const was = el.style.transformOrigin;
  el.style.transformOrigin = '50% 100%';
  const a = el.animate([
    at(from.r.left + from.r.width / 2 - (b.left + b.width / 2), from.r.bottom - b.bottom, from.r.width / w, from.r.height / seen, from.deg),
    { ...at(0, rise ? -6 : 0, 1, 1, to.deg + (rise ? -4 : 2.35)), offset: 0.8 },
    at(0, 0, 1, 1, to.deg),
  ], { duration: o.ms ?? (rise ? 620 : 420), easing: rise ? 'cubic-bezier(.3,0,.2,1)' : 'cubic-bezier(.4,0,.2,1)', fill: 'backwards' });
  a.onfinish = a.oncancel = () => { el.style.transformOrigin = was; };
  return a;
}

/** Пласкі іскри від середини at: летять на reach px і прибирають себе самі. */
export function burst(at: Element, o: { n?: number; color?: string; reach?: number } = {}) {
  const r = at.getBoundingClientRect(), { n = 6, reach = 64 } = o;
  if (off() || !r.width) return;
  for (let i = 0; i < n; i++) {
    const s = document.createElement('i'), a = (i / n) * Math.PI * 2 + 0.4, d = reach * (i % 2 ? 1 : 0.72);
    s.className = 'spark';
    s.style.cssText = `position:absolute;left:${r.left + r.width / 2 - 8}px;top:${r.top + r.height / 2 - 8}px;--s:16px;color:${o.color ?? 'var(--av-1)'}`;
    flights().append(s);
    const x = Math.cos(a) * d, y = Math.sin(a) * d;
    const an = s.animate([{ transform: 'scale(.2)', opacity: 1, easing: EO }, { transform: `translate(${x}px,${y}px) rotate(90deg)`, opacity: 1, offset: 0.6, easing: EIN },
      { transform: `translate(${x}px,${y + 12}px) rotate(110deg)`, opacity: 0 }], { duration: 620, fill: 'both' });
    an.onfinish = an.oncancel = () => s.remove();
  }
}
