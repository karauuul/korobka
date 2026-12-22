// Перехід між екранами всередині сторінки (View Transitions API, system.md «Рух»): кімната, лобі, гра, підсумки.
// Прогресивно: без API, у прихованій вкладці, під prefers-reduced-motion чи поверх переходу, що ще йде, зміна просто стається.
// Імена переходу є лише під html.is-vt (room.css, codenames.css): поза переходом нічого не сплющено й не відрізано від натисків.
import { flushSync } from 'react-dom';

type T = { ready: Promise<unknown>; finished: Promise<unknown>; updateCallbackDone: Promise<unknown>; skipTransition(): void };
export type Doc = {
  hidden: boolean;
  startViewTransition?: (update: () => void) => T;
  documentElement: { classList: { add(c: string): void; remove(c: string): void } };
};
/** mark: перед кожним знімком (старим і новим) знімає ім’я з того, кого на екрані не видно; ready: перехід почався (тут
 *  рамки летять лише transform); calm: підписка на reduced motion, що ввімкнули посеред переходу (повертає відписку). */
export type Env = {
  doc: Doc; still: () => boolean; flush: (f: () => void) => void;
  mark?: () => void; ready?: () => void; calm?: (f: () => void) => () => void;
};

const REDUCE = '(prefers-reduced-motion: reduce)';
const env = (): Env => ({
  doc: document as unknown as Doc,
  still: () => matchMedia(REDUCE).matches,
  flush: flushSync,
  mark: unseen,
  ready: flat,
  calm: (f) => {
    const m = matchMedia(REDUCE), h = () => { if (m.matches) f(); };
    m.addEventListener('change', h);
    return () => m.removeEventListener('change', h);
  },
});

let running = false;
/** Перехід цього модуля ще йде (від виклику до finished): FLIP поверх нього не стартує. */
export const busy = () => running;

/**
 * update застосовує новий екран. З переходом браузер спершу знімає старий кадр, далі update синхронно (flushSync, щоб React
 * встиг до нового знімка); без переходу update одразу, у тому самому завданні. true, якщо перехід почався.
 */
export function transition(update: () => void, e: Env = env()): boolean {
  const d = e.doc;
  if (running || !d.startViewTransition || d.hidden || e.still()) {
    update();
    return false;
  }
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    e.flush(update);
    e.mark?.();
  };
  const root = d.documentElement.classList;
  root.add('is-vt');
  e.mark?.();
  let t: T;
  try {
    t = d.startViewTransition.call(d, run);
  } catch {
    root.remove('is-vt');
    run();
    return false;
  }
  running = true;
  // reduced motion посеред переходу: кінцевий кадр одразу (CSS base.css гасить і самі анімації)
  const off = e.calm?.(() => t.skipTransition()) ?? (() => {});
  // пропущений чи обірваний перехід (вкладку сховали, дубль імені) не падає в консоль; update однаково відбудеться
  t.ready.then(() => e.ready?.(), () => {});
  t.updateCallbackDone.catch(run);
  t.finished.catch(() => {}).finally(() => {
    run();
    off();
    running = false;
    root.remove('is-vt');
  });
  return true;
}

/* ---------- DOM: лише в браузері ---------- */

type Clip = { x: boolean; y: boolean; fixed: boolean; r: DOMRect | null };

/** Аватар з ім’ям, якого на екрані не видно (поза вікном, за краєм свого блока з overflow, під доком, схований), лишається
 *  без імені: інакше він вилітав би з місця, якого людина не бачить. Половина площі на виду, тоді летить. Хіт-тест під час
 *  переходу Chromium вимикає, тож лише геометрія. Спершу всі заміри (зі спільним кешем предків), потім усі записи атрибута. */
function unseen() {
  for (const el of document.querySelectorAll('[data-vt-off]')) el.removeAttribute('data-vt-off');
  let bottom = innerHeight;
  for (const k of document.querySelectorAll('.dock:not([inert])')) {
    const r = (k.firstElementChild ?? k).getBoundingClientRect();
    if (r.height > 0 && r.top < bottom) bottom = r.top;
  }
  const cache = new Map<Element, Clip>();
  const off: HTMLElement[] = [];
  for (const el of document.querySelectorAll<HTMLElement>('[data-vt]')) {
    if (!seen(el, bottom, cache)) off.push(el);
  }
  for (const el of off) el.setAttribute('data-vt-off', '');
}

/** Аватар на виду, коли половина його рамки (getBoundingClientRect) у вікні вище за bottom і в межах кожного предка з overflow;
 *  fixed-предок теж ріже своїм краєм (прокручені підсумки), далі вгору не йдемо. Менше половини на виду: без імені.
 *  Прозорість: схований лише цілком прозорий (opacity 0 на ньому чи предку, checkVisibility), тож аватар, що саме сідає
 *  (.is-new, перші кадри з opacity 0), летіти не буде, а той, що вже напівпроявився, летить. */
export function seen(el: HTMLElement, bottom: number, cache?: Map<Element, Clip>) {
  if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
  const r = el.getBoundingClientRect(), area = r.width * r.height;
  if (!area) return false;
  let l = Math.max(r.left, 0), t = Math.max(r.top, 0), rr = Math.min(r.right, innerWidth), b = Math.min(r.bottom, bottom);
  for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    let c = cache?.get(p);
    if (!c) {
      const s = getComputedStyle(p);
      const x = s.overflowX !== 'visible', y = s.overflowY !== 'visible';
      c = { x, y, fixed: s.position === 'fixed', r: x || y ? p.getBoundingClientRect() : null };
      cache?.set(p, c);
    }
    if (c.r) {
      if (c.x) { l = Math.max(l, c.r.left); rr = Math.min(rr, c.r.right); }
      if (c.y) { t = Math.max(t, c.r.top); b = Math.min(b, c.r.bottom); }
    }
    if (c.fixed) break;
  }
  return rr > l && b > t && (rr - l) * (b - t) >= area / 2;
}

/** Розмір із ключового кадру групи: лише скінченні додатні px, інакше null (Safari 18.0–18.2 віддає `auto`, WebKit 285277). */
const px = (v: unknown) => {
  const m = /^(-?\d*\.?\d+(?:e[-+]?\d+)?)px$/.exec(String(v));
  const n = m ? Number(m[1]) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};
type Fx = Pick<KeyframeEffect, 'pseudoElement' | 'getKeyframes' | 'setKeyframes'>;
type Mx = { translate(x: number, y: number): Mx; multiply(m: Mx): Mx; scale(x: number, y: number): Mx; toFloat64Array(): Float64Array | number[]; toString(): string };

/** Рамки летять лише transform: стандартні ключові кадри групи міняють width/height, і браузер рахує розкладку щокадру.
 *  Розмір групи лишається кінцевим, а старий бере масштаб: знімки в групі на всю ширину з auto-висотою, тож картинка та сама,
 *  що й зі стандартними кадрами, але рух на композиторі. Масштаб рівний (за шириною), висоту знімок бере сам.
 *  Хоч одна група з розміром чи матрицею, що не читається (не px, NaN, auto), і жодну не чіпаємо: стандартні кадри браузера
 *  повільніші, але правильні, а ключовим кадрам такого браузера не віримо. */
export function flat(
  list: Fx[] = document.getAnimations().map((a) => a.effect as KeyframeEffect | null).filter((e): e is KeyframeEffect => !!e),
  M = (globalThis as { DOMMatrix?: unknown }).DOMMatrix as (new (init?: string) => Mx) | undefined,
) {
  if (!M) return;
  const plan: [Fx, Keyframe[]][] = [];
  for (const fx of list) {
    if (!fx.pseudoElement?.startsWith('::view-transition-group(')) continue;
    const k = fx.getKeyframes();
    if (k.length < 2 || !k.some((x) => 'width' in x || 'height' in x)) continue;
    const from = k[0], to = k[k.length - 1];
    const w0 = px(from.width), h0 = px(from.height), w1 = px(to.width), h1 = px(to.height);
    if (w0 === null || h0 === null || w1 === null || h1 === null) return;
    let m0: Mx, m1: Mx;
    try {
      m0 = new M(String(from.transform ?? 'none'));
      m1 = new M(String(to.transform ?? 'none'));
    } catch {
      return;
    }
    // transform групи діє від її центру (transform-origin 50% 50%): старий вигляд у системі кінцевого розміру
    const s = w0 / w1;
    const eff = new M().translate(w0 / 2, h0 / 2).multiply(m0).translate(-w0 / 2, -h0 / 2).scale(s, s);
    const start = new M().translate(-w1 / 2, -h1 / 2).multiply(eff).translate(w1 / 2, h1 / 2);
    if (![...start.toFloat64Array(), ...m1.toFloat64Array()].every(Number.isFinite)) return;
    plan.push([fx, [
      // крива переходу в CSS-анімації живе в ключовому кадрі (animation-timing-function), не в таймінгу ефекту
      { transform: start.toString(), offset: 0, easing: from.easing ?? 'linear' },
      { transform: m1.toString(), offset: 1 },
    ]]);
  }
  for (const [fx, kf] of plan) fx.setKeyframes(kf);
}
