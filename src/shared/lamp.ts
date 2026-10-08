// Лампа над столом (spec 2.2): важка підвісна лампа йде за курсором, тінь кожного предмета падає від неї.
// За кадр пишемо лише translate плями, спаду і тіней (style.translate, без CSS-змінних); rAF крутиться, лише поки щось рухається.

/** Висота лампи в дизайнерських px. Фізичні 900 давали зсув тіні 3 px, тож лампа нижча: тінь коробки гойдається на ±30 px. */
const H = 280;
const SPRING = 0.06, DAMP = 0.82, CLAMP = 72;
/** Лампа висить трохи вище й лівіше за центр своєї плями (дизайнерські px), тож тіні лягають униз і праворуч навіть під нею. */
const TILT = { x: -140, y: -240 };

type Obj = { el: HTMLElement; sh: HTMLElement; h: number; ht: number; x: number; y: number };
type Point = { x: number; y: number };

export function lamp(stage: HTMLElement) {
  const pool = stage.querySelector<HTMLElement>('.lamp')!, fall = stage.querySelector<HTMLElement>('.falloff')!;
  const objs: Obj[] = [...stage.querySelectorAll<HTMLElement>('.obj[data-h]')]
    .map((el) => ({ el, sh: el.querySelector<HTMLElement>('.sh')!, h: Number(el.dataset.h), ht: Number(el.dataset.h), x: 0, y: 0 }));
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  const L: Point = { x: 0, y: 0 }, v: Point = { x: 0, y: 0 };
  let px = 1, home: Point = { x: 0, y: 0 }, box = new DOMRect(), half = 0, fhalf = 0;
  let aim: Point | null = null, toward: (Point & { k: number }) | null = null, swayAt = 0, raf = 0;

  /** Центри без transform (offset*), бо в інтро предмети ще їдуть. */
  function measure() {
    const cs = getComputedStyle(stage);
    px = stage.offsetWidth / Number(cs.getPropertyValue('--dw'));
    home = { x: Number(cs.getPropertyValue('--lx')) * px, y: Number(cs.getPropertyValue('--ly')) * px };
    box = stage.getBoundingClientRect();
    half = pool.offsetWidth / 2;
    fhalf = fall.offsetWidth / 2;
    for (const o of objs) { o.x = o.el.offsetLeft + o.el.offsetWidth / 2; o.y = o.el.offsetTop + o.el.offsetHeight / 2; }
  }

  function write() {
    pool.style.translate = `${L.x - half}px ${L.y - half}px`;
    fall.style.translate = `${L.x - fhalf}px ${L.y - fhalf}px`;
    const c = CLAMP * px, sx = L.x + TILT.x * px, sy = L.y + TILT.y * px;
    for (const o of objs) {
      const k = o.h / (H - o.h);
      o.sh.style.translate = `${Math.max(-c, Math.min(c, (o.x - sx) * k))}px ${Math.max(-c, Math.min(c, (o.y - sy) * k))}px`;
    }
  }

  function target(): Point {
    const t = aim ?? home;
    return toward ? { x: t.x + (toward.x - t.x) * toward.k, y: t.y + (toward.y - t.y) * toward.k } : t;
  }

  function frame(now: number) {
    raf = 0;
    let busy = false;
    if (swayAt) {
      // Маятник після ввімкнення: 28 px, згасає за ≈ 600 мс, період 900 мс
      const t = now - swayAt;
      if (t > 1800 || aim) swayAt = 0;
      else { L.x = home.x + 28 * px * Math.exp(-t / 600) * Math.sin((2 * Math.PI * t) / 900); L.y = home.y; busy = true; }
    }
    if (!swayAt) {
      const t = target();
      v.x = (v.x + (t.x - L.x) * SPRING) * DAMP;
      v.y = (v.y + (t.y - L.y) * SPRING) * DAMP;
      L.x += v.x; L.y += v.y;
      busy ||= Math.hypot(v.x, v.y) > 0.05 || Math.hypot(t.x - L.x, t.y - L.y) > 0.5;
    }
    for (const o of objs) {
      if (Math.abs(o.ht - o.h) > 0.05) { o.h += (o.ht - o.h) * 0.22; busy = true; } else o.h = o.ht;
    }
    write();
    if (busy) raf = requestAnimationFrame(frame);
  }

  /** Reduced motion: лампа стоїть, тіні одразу на місці. */
  function kick() {
    if (!still.matches) { raf ||= requestAnimationFrame(frame); return; }
    Object.assign(L, home);
    for (const o of objs) o.h = o.ht;
    write();
  }

  measure();
  Object.assign(L, home);
  write();
  addEventListener('resize', () => { measure(); Object.assign(L, home); aim = null; write(); });

  // Курсор тягне лампу в межах еліпса навколо її місця (rx 34%, ry 30% сцени): пляма помітно їде за мишею
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || !fine.matches) return;
    let x = e.clientX - box.left - home.x, y = e.clientY - box.top - home.y;
    const d = Math.hypot(x / (box.width * 0.34), y / (box.height * 0.3));
    if (d > 1) { x /= d; y /= d; }
    aim = { x: home.x + x, y: home.y + y };
    kick();
  }, { passive: true });
  document.documentElement.addEventListener('mouseleave', () => { aim = null; kick(); });

  const find = (el: Element) => objs.find((o) => o.el === el);
  return {
    /** Висота предмета над столом: тінь відходить далі й лягає м’якше. Без h повертає на стіл. */
    lift(el: Element, h?: number) {
      const o = find(el);
      if (o) { o.ht = h ?? Number(o.el.dataset.h); kick(); }
    },
    /** Лампа хилиться до предмета на частку k шляху; null повертає її курсору. */
    lean(el: Element | null, k = 0.3) {
      const o = el && find(el);
      toward = o ? { x: o.x, y: o.y, k } : null;
      kick();
    },
    sway() {
      if (still.matches) return;
      swayAt = performance.now();
      kick();
    },
  };
}
