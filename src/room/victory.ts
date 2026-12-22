// Кінець партії, що прийшов наживо (Results.tsx, agent/design/v7 brief «Підсумки»): смуга виїжджає й штовхає стіл угору, фішки переможців
// злітають зі столу у свої гнізда, гніздо розкривається плитою їхнього кольору, лічильник перемог перегортається, «+1» вистрибує.
// Іскри й вібрація один раз і лише за мою перемогу. Годинник це порожні анімації: згортання вкладки, реванш чи вихід лишають кінцевий стан.
import { buzz } from '../shared/audio.ts';
import { grow, throwAt } from '../shared/flip.ts';
import { A, EIO, EO, SOFT, SPR, burst, off } from '../shared/motion.ts';
import type { UserId } from '../shared/protocol.ts';

const RISE = 420, FLY = 460, GAP = 80, OPEN = 340;
/** Прямокутник замість елемента: burst і throwAt питають лише його. */
const spot = (r: DOMRect) => ({ getBoundingClientRect: () => r }) as Element;
const box = (x: number, y: number, size: number) => new DOMRect(x - size / 2, y - size / 2, size, size);

/** res: аркуш, що рушає через at мс; ids: переможці за порядком плит. Повертає прибирання. */
export function victory(res: HTMLElement, ids: UserId[], me: UserId, at: number): () => void {
  if (off()) return () => {};
  const plates = [...res.querySelectorAll<HTMLElement>('.res__win > li')], slim = res.classList.contains('is-slim');
  const mine: Animation[] = [], air: HTMLElement[] = [];
  let over = false;
  const keep = (a: Animation | null | undefined) => { if (a) mine.push(a); return a; };
  /** За ms: порожня анімація, тож час той самий, що й у решти руху. */
  const after = (ms: number, f: () => void) => { keep(res.animate(null, { duration: Math.max(1, ms) }))!.onfinish = () => { if (!over) f(); }; };
  const end = () => {
    if (over) return;
    over = true;
    document.removeEventListener('visibilitychange', hide);
    delete res.dataset.wait;
    for (const li of plates) delete li.dataset.slot;
    for (const a of [...mine, ...air.flatMap((n) => n.getAnimations()), ...plates.flatMap((li) => li.getAnimations({ subtree: true }))]) a.cancel();   // скасований політ прибирає свою фішку сам
    res.querySelectorAll('.res__was').forEach((e) => e.remove());
  };
  const hide = () => { if (document.hidden) end(); };
  document.addEventListener('visibilitychange', hide);

  for (const li of plates) li.dataset.slot = '';
  if (!slim) res.dataset.wait = '';   // стіл лишається на весь зріст, доки смуга не рушила (results.css)
  after(at, () => push(res, keep));

  let left = plates.length;
  plates.forEach((li, i) => after(at + RISE * 0.45 + i * GAP, () => {
    const r = li.getBoundingClientRect(), fall = new DOMMatrix(getComputedStyle(res).transform).f;   // смуга ще доїжджає: цілимо туди, де вона стане
    const x = r.left + r.width / 2, y = r.top - fall + r.height / 2, size = Math.min(72, r.height * 0.6), chip = box(x, y, size);
    const src = [...document.querySelectorAll<HTMLElement>(`[data-who~="${CSS.escape(ids[i])}"]`)].find((e) => !res.contains(e) && e.getClientRects().length);
    const from = src?.getBoundingClientRect(), seen = from && from.bottom > 0 && from.top < Math.min(innerHeight, res.getBoundingClientRect().top - fall) && from.right > 0 && from.left < innerWidth;
    const land = () => {
      if (over) return;
      // спершу всі заміри, тоді всі записи: замір після запису змушує браузер рахувати стилі всього столу ще раз
      const b = li.getBoundingClientRect(), color = ids[i] === me ? getComputedStyle(li).getPropertyValue('--av') : '';
      void grow(li, box(b.left + b.width / 2, b.top + b.height / 2, size), OPEN);
      delete li.dataset.slot;
      keep(A(li, [{ translate: '0 0' }, { translate: '0 5px', offset: 0.25 }, { translate: '0 0' }], { duration: 300, easing: SOFT }));
      if (ids[i] === me) {
        keep(li.animate([{ opacity: 0 }, { opacity: 0, scale: '.94', offset: 0.7 }, { opacity: 1, scale: '1' }], { duration: OPEN * 1.4, easing: EO, pseudoElement: '::after' }));   // кільце «це я» обіймає вже розкриту плиту
        // іскри кольору моєї плити на ній самій не видно: з великої вони летять від верхніх кутів, з низької від середини
        const big = b.height > 120;
        for (const k of big ? [0.06, 0.94] : [0.5]) burst(spot(box(b.left + b.width * k, big ? b.top + 8 : b.top + b.height / 2, 1)), { n: big ? 6 : 12, color, reach: big ? 120 : 90 });
        buzz([14, 40, 14, 40, 30]);
      }
      if (!--left) after(OPEN * 0.6, () => count(plates, keep));
    };
    if (!src || !from || !seen) return land();   // фішки за столом не видно: плита розкривається на місці
    const node = document.createElement('i');
    node.className = 'av res__chip';
    for (const k of ['c', 'pat', 'shape'] as const) { const v = li.dataset[k] ?? li.querySelector<HTMLElement>('.sign')?.dataset[k]; if (v) node.dataset[k] = v; }
    node.style.setProperty('--size', `${size}px`);
    keep(src.animate([{ scale: '0' }, { scale: '0' }], { duration: FLY + OPEN }))!.onfinish = () => { keep(A(src, [{ scale: '0' }, { scale: '1' }], { duration: 320, easing: SPR })); };   // фішка полетіла: на столі порожньо, доки плита не розкрилась
    air.push(node);
    after(FLY, land);   // перед throwAt: плиту міряємо, поки політ ще не прибрав свій вузол
    void throwAt(node, from, spot(chip), { ms: FLY, lift: 60, spin: i % 2 ? 16 : -16 });
  }));
  return end;
}

/** Смуга рушила: стіл стає меншим у ту ж мить, а їде туди разом зі смугою (FLIP братів аркуша, сам аркуш fixed). */
function push(res: HTMLElement, keep: (a: Animation | null) => unknown) {
  if (!('wait' in res.dataset)) return;
  const sibs = [...(res.parentElement?.children ?? [])].filter((e) => e !== res && e.getBoundingClientRect().height > 0), was = sibs.map((e) => e.getBoundingClientRect());
  delete res.dataset.wait;
  const now = sibs.map((e) => e.getBoundingClientRect());
  sibs.forEach((e, i) => {
    const [a, b] = [was[i], now[i]];
    if (!b.height || (Math.abs(a.top - b.top) < 1 && Math.abs(a.height - b.height) < 1)) return;
    keep(A(e, [{ transformOrigin: '50% 0', transform: `translateY(${a.top - b.top}px) scaleY(${a.height / b.height})` }, { transformOrigin: '50% 0', transform: 'none' }], { duration: RISE, easing: EO }));
  });
}

/** Лічильник перемог перегортається, як механічна цифра (стара вгору, нова знизу), «+1» вистрибує. */
function count(plates: HTMLElement[], keep: (a: Animation | null) => unknown) {
  const cups = plates.map((li) => li.querySelector<HTMLElement>('.res__cn')).filter((e) => e?.getClientRects().length), t = { duration: 300, easing: EIO } as const;   // спершу заміри, тоді записи
  for (const cn of cups) {
    const now = cn!.firstElementChild!, was = document.createElement('i');
    was.className = 'res__was';
    was.textContent = String(Number(now.textContent) - 1);
    cn!.append(was);
    keep(A(now, [{ translate: '0 110%' }, { translate: '0 0' }], t));
    const a = A(was, [{ translate: '0 0' }, { translate: '0 -110%' }], { ...t, fill: 'both' });
    keep(a);
    if (a) a.onfinish = () => was.remove(); else was.remove();
  }
  for (const li of plates) keep(A(li.querySelector('.delta'), [{ scale: '1' }, { scale: '1.5', offset: 0.3 }, { scale: '1' }], { duration: 420, easing: SPR }));
}
