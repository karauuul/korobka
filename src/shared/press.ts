// Втиск на дотик, один на весь сайт (замість :active, який короткий тап на телефоні не встигає намалювати). Глибину і що саме тоне каже
// CSS самої кнопки (base.css «втиск»): --edge глибина (1px), --face лице (інакше вся кнопка), --base те, що під нею лишається на місці.
// Рух це властивість translate поверх наявної, тож :hover, .is-on і польоти на transform не збиваються.
import { SPR, still } from './motion.ts';

const SEL = 'button,a[href],[role="button"]', OFF = ':disabled,[aria-disabled="true"],.is-off', HOLD = 90, TWICE = 500, NEAR = 24, TAP = 'kb_tap';
type Part = [el: Element, pseudo: string | undefined, dy: number];
type Down = { at: number; parts: Part[]; anims: Animation[]; timer?: ReturnType<typeof setTimeout>; busy?: Promise<unknown> };
const downs = new Map<HTMLElement, Down>();

/** --face: ::after,.tile__w → псевдоелементи кнопки й вузли в ній (або поруч: кнопка-накривка .gs-open). */
const parts = (el: HTMLElement, list: string, dy: number): Part[] => list.split(',').map((s) => s.trim()).filter(Boolean).flatMap((s): Part[] => {
  if (s.startsWith('::')) return [[el, s, dy]];
  const own = el.querySelectorAll(s);
  return [...(own.length ? own : el.parentElement?.querySelectorAll(s) ?? [])].map((n) => [n, undefined, dy]);
});
const move = ([el, pseudoElement, dy]: Part, to: number, o: KeyframeAnimationOptions) =>
  el.animate([{ translate: `0 ${dy}px` }, { translate: `0 ${to}px` }], { composite: 'add', pseudoElement, ...o });

function down(el: HTMLElement): Down {
  const was = downs.get(el);
  if (was) { clearTimeout(was.timer); was.at = performance.now(); return was; }
  const cs = getComputedStyle(el), e = parseFloat(cs.getPropertyValue('--edge')), dy = Number.isFinite(e) ? e : 1;
  const face = parts(el, cs.getPropertyValue('--face'), dy);
  const ps = [...(face.length ? face : [[el, undefined, dy] as Part]), ...parts(el, cs.getPropertyValue('--base'), -dy)];
  const d: Down = { at: performance.now(), parts: ps, anims: ps.map((p) => move(p, p[2], { duration: 1, fill: 'forwards' })) };
  el.dataset.down = '';
  downs.set(el, d);
  return d;
}
function up(el: HTMLElement, spring = true) {
  const d = downs.get(el);
  if (!d || d.busy) return;
  clearTimeout(d.timer);
  const left = spring ? HOLD - (performance.now() - d.at) : 0;
  if (left > 0) { d.timer = setTimeout(up, left, el); return; }
  downs.delete(el);
  delete el.dataset.down;
  for (const a of d.anims) a.cancel();
  if (!still()) for (const p of d.parts) if (p[2]) move(p, 0, { duration: 220, easing: SPR });
}

/** Подвійний тап, між яким під пальцем змінився екран: «До кімнати» ставала «Почати», і другий тап роздавав нову партію. Другий click
 *  у те саме місце по іншій кнопці губиться. Сусідня кнопка лежить поза першою (межі зняті на її click), тож швидкі тапи по сусідах проходять.
 *  Подвійний клік мишею рахує сама система (detail 2), а на дотик detail щоразу 1. */
let was: { el?: Element; r: DOMRect; x: number; y: number; at: number } | null = null;
/** «Грати» на головній відкриває кімнату, де на тому ж місці «Почати»: останній тап їде на нову сторінку. Кличе лише головна перед входом. */
export function carryTap() {
  try { if (was) sessionStorage.setItem(TAP, JSON.stringify({ ...was, el: undefined })); } catch { /* сховище закрите */ }
}
function oneTap() {
  let mouse = false;
  try { was = JSON.parse(sessionStorage.getItem(TAP) ?? 'null'); sessionStorage.removeItem(TAP); } catch { /* сховище закрите */ }
  addEventListener('pointerdown', (e) => { mouse = e.pointerType === 'mouse'; }, { capture: true, passive: true });   // у click WebKit пише mouse і на дотик
  addEventListener('click', (e) => {
    if (!e.detail) return;   // клавіатура й el.click()
    const el = e.target instanceof Element ? e.target.closest(SEL) : null, { clientX: x, clientY: y } = e, at = performance.timeOrigin + e.timeStamp;
    if (was && el && el !== was.el && (!mouse || e.detail > 1 || !was.el) && at - was.at < (was.el ? TWICE : 800) && Math.hypot(x - was.x, y - was.y) < NEAR
      && x >= was.r.left && x <= was.r.right && y >= was.r.top && y <= was.r.bottom) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    was = el && { el, r: el.getBoundingClientRect(), x, y, at };
  }, true);
}

/** Раз на сторінку: кнопка під пальцем, мишею чи Space/Enter тоне в тому ж кадрі, стоїть щонайменше 90 мс і відпружинює; прокрутка скасовує. */
export function touchFeedback() {
  let cur: HTMLElement | null = null;
  const press = (t: EventTarget | null) => {
    const el = t instanceof Element ? t.closest<HTMLElement>(SEL) : null;
    free();
    if (el && !el.matches(OFF)) down(cur = el);
  };
  const free = (spring?: boolean) => { if (cur) up(cur, spring); cur = null; };
  const o = { capture: true, passive: true };
  addEventListener('pointerdown', (e) => { if (e.isPrimary && !e.button) press(e.target); }, o);
  addEventListener('keydown', (e) => { if (!e.repeat && (e.key === ' ' || e.key === 'Enter')) press(e.target); }, o);
  for (const t of ['pointerup', 'keyup']) addEventListener(t, () => free(), o);
  for (const t of ['pointercancel', 'scroll']) addEventListener(t, () => free(false), o);
  oneTap();
  addEventListener('blur', () => free(false));   // лише вікно: blur елемента сюди не спливає
  // Назад з bfcache: відповіді, на яку чекала втиснута кнопка, вже не буде
  addEventListener('pageshow', (e) => { if (e.persisted) for (const [el, d] of downs) { d.busy = undefined; el.removeAttribute('aria-busy'); up(el, false); } });
}

/** Кнопка лишається втиснутою з aria-busy, доки p не завершиться (байдуже, чим), тоді відпускає. Повторний тап не блокує: це справа того, хто кличе. */
export function holdDown(el: HTMLElement | null, p: Promise<unknown>) {
  if (!el) return;
  const d = down(el);
  d.busy = p;
  el.setAttribute('aria-busy', 'true');
  const end = () => {
    if (d.busy !== p) return;
    d.busy = undefined;
    el.removeAttribute('aria-busy');
    up(el);
  };
  p.then(end, end);
}
