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

/** Аватар з ім’ям, якого на екрані не видно (поза вікном, за краєм свого блока з overflow, під доком, схований), лишається
 *  без імені: інакше він вилітав би з місця, якого людина не бачить. Половина площі на виду, тоді летить. Хіт-тест під час
 *  переходу Chromium вимикає, тож лише геометрія. */
function unseen() {
  for (const el of document.querySelectorAll('[data-vt-off]')) el.removeAttribute('data-vt-off');
  let bottom = innerHeight;
  for (const k of document.querySelectorAll('.dock')) {
    const r = (k.firstElementChild ?? k).getBoundingClientRect();
    if (r.height > 0 && r.top < bottom) bottom = r.top;
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-vt]')) {
    if (!seen(el, bottom)) el.setAttribute('data-vt-off', '');
  }
}

function seen(el: HTMLElement, bottom: number) {
  if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
  const r = el.getBoundingClientRect(), area = r.width * r.height;
  if (!area) return false;
  let l = Math.max(r.left, 0), t = Math.max(r.top, 0), rr = Math.min(r.right, innerWidth), b = Math.min(r.bottom, bottom);
  for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    const s = getComputedStyle(p);
    if (s.position === 'fixed') break;
    const x = s.overflowX !== 'visible', y = s.overflowY !== 'visible';
    if (!x && !y) continue;
    const q = p.getBoundingClientRect();
    if (x) { l = Math.max(l, q.left); rr = Math.min(rr, q.right); }
    if (y) { t = Math.max(t, q.top); b = Math.min(b, q.bottom); }
  }
  return rr > l && b > t && (rr - l) * (b - t) >= area / 2;
}

/** Рамки летять лише transform: стандартні ключові кадри групи міняють width/height, і браузер рахує розкладку щокадру.
 *  Розмір групи лишається кінцевим, а старий бере масштаб: знімки в групі на всю ширину з auto-висотою, тож картинка та сама,
 *  що й зі стандартними кадрами, але рух на композиторі. Масштаб рівний (за шириною), висоту знімок бере сам. */
export function flat() {
  for (const a of document.getAnimations()) {
    const fx = a.effect as KeyframeEffect | null;
    if (!fx?.pseudoElement?.startsWith('::view-transition-group(')) continue;
    const k = fx.getKeyframes();
    if (k.length < 2 || !('width' in k[0])) continue;
    const from = k[0], to = k[k.length - 1];
    const w0 = parseFloat(String(from.width)), h0 = parseFloat(String(from.height));
    const w1 = parseFloat(String(to.width)), h1 = parseFloat(String(to.height));
    if (!(w0 > 0 && w1 > 0 && h0 > 0 && h1 > 0)) continue;
    // transform групи діє від її центру (transform-origin 50% 50%): старий вигляд у системі кінцевого розміру
    const m0 = new DOMMatrix(String(from.transform ?? 'none')), m1 = new DOMMatrix(String(to.transform ?? 'none'));
    const s = w0 / w1;
    const eff = new DOMMatrix().translate(w0 / 2, h0 / 2).multiply(m0).translate(-w0 / 2, -h0 / 2).scale(s, s);
    const start = new DOMMatrix().translate(-w1 / 2, -h1 / 2).multiply(eff).translate(w1 / 2, h1 / 2);
    fx.setKeyframes([
      // крива переходу в CSS-анімації живе в ключовому кадрі (animation-timing-function), не в таймінгу ефекту
      { transform: start.toString(), offset: 0, easing: from.easing ?? 'linear' },
      { transform: m1.toString(), offset: 1 },
    ]);
  }
}
