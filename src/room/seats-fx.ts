// Рух місць лобі (agent/design/v7/brief.md «Лобі»): новачок це подія. Фішка падає згори, б’є об стіл, стіл відповідає (сусіди
// підскакують і лише тепер посуваються), фішка розкривається в плиту. Хто пішов, хилиться й зісковзує; «Почати» опускає плити завісою.
// Плита тягнеться своєю шириною й висотою (як люди на головній): li має container-type:size, тож розкладка рахується лише в ній, а
// вміст не спотворено. Останній ключовий кадр без розмірів: плита сідає на своє живе місце, навіть якщо стіл за цей час змінився.
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { A, EIN, EIO, EO, SOFT, SPR, flights, hop, off } from '../shared/motion.ts';
import { flyIn, scanVars } from '../shared/flip.ts';
import { busy } from '../shared/vt.ts';
import type { UserId } from '../shared/protocol.ts';
import { get, screen } from './store.ts';
import { whoEl } from './ui.tsx';

/** Падіння до удару, мить удару, розкриття плити. */
export const LAND = 320;
const HIT = 60, OPEN = 340;
type Box = { x: number; y: number; w: number; h: number; sz: number; fs: number; row: boolean };
type Seat = { li: HTMLLIElement; box: Box };
const seatOf = (li: Element) => li.firstElementChild as HTMLElement;
const idOf = (li: Element) => li.querySelector<HTMLElement>('[data-who]')?.dataset.who;

/** Місце в розкладці, розмір знака, кегль ніка, картка телефона чи колонка. */
function boxOf(li: HTMLElement): Box {
  const r = li.getBoundingClientRect(), s = li.querySelector<HTMLElement>('.sign'), n = li.querySelector<HTMLElement>('.seat__n');
  return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height, sz: s?.offsetWidth ?? 1, fs: n ? parseFloat(getComputedStyle(n).fontSize) : 1, row: getComputedStyle(seatOf(li)).textAlign !== 'center' };
}

/** Фішка, з якої розкривається плита: знак при цьому стоїть там, де стоятиме. Колонка: квадрат посередині; картка телефона: лівий край. */
function chipOf(b: Box) {
  if (b.row) return { dx: 0, dy: 0, w: Math.min(b.h, b.w * 0.6), h: b.h };
  const c = Math.min(b.w, b.h, b.sz / 0.6);
  return { dx: (b.w - c) / 2, dy: (b.h - c) / 2, w: c, h: c };
}

const texts = (li: Element) => li.querySelectorAll('.seat__n,.seat__w');
/** Нік і перемоги вискакують, щойно плита розкрилась. */
const say = (li: Element, delay: number) => texts(li).forEach((x) => A(x, [{ transform: 'scale(0)' }, { transform: 'none' }], { duration: 300, easing: SPR, delay }));

/** Фішка падає з-за верхнього краю вікна на своє місце (wait: черга кількох новачків) і розкривається. */
function fall(sec: HTMLElement, li: HTMLLIElement, b: Box, wait: number, hole: boolean) {
  const s = seatOf(li), c = chipOf(b), ms = LAND + HIT + OPEN, at = LAND / ms, go = (LAND + HIT) / ms;
  const size = { width: `${c.w}px`, height: `${c.h}px` };
  const drop = s.animate([
    { ...size, translate: `${c.dx}px ${-(b.y - scrollY + c.dy + c.h)}px`, easing: EIN },
    { ...size, translate: `${c.dx}px ${c.dy}px`, offset: at },
    { ...size, translate: `${c.dx}px ${c.dy}px`, offset: go, easing: SOFT },
    { translate: '0 0', offset: 1 },
  ], { duration: ms, delay: wait, fill: 'backwards', id: 'fall' });
  slides.set(li, drop);
  s.animate([{ scale: '.96 1.05' }, { scale: '.96 1.05', offset: 0.45 }, { scale: '1.12 .84', offset: 0.55, easing: EO }, { scale: '.98 1.03', offset: 0.8 }, { scale: '1 1' }],
    { duration: LAND / 0.5, delay: wait, fill: 'backwards' });
  A(li.querySelector('.sign'), [{ transform: 'scale(.86)' }, { transform: 'none' }], { duration: OPEN, easing: SPR, delay: wait + LAND + HIT });
  say(li, wait + LAND + HIT + 60);
  // над сусідами й над назвою гри, доки летить; під ним до удару видно заглибину, куди він сяде
  const over = { duration: ms, delay: wait, fill: 'backwards' } as const;
  li.animate([{ zIndex: 2 }, { zIndex: 2 }], over);
  sec.animate([{ zIndex: 2 }, { zIndex: 2 }], { duration: wait + ms });
  if (hole) li.animate([{ background: '#101015', borderRadius: '36px' }, { background: '#101015', borderRadius: '36px' }], over);
}

/** Рух, що ще триває: наступний стартує з того, що видно. Не getAnimations(): воно щоразу змушує рахувати розкладку. */
const slides = new WeakMap<Element, Animation>();
/** Плита переїжджає з місця a на своє b (ширина, висота, знак і нік ростуть чи меншають разом). */
function slide(li: HTMLLIElement, a: Box, b: Box, delay: number, ms: number, easing: string, lift = 0) {
  const s = seatOf(li), dx = a.x - b.x, dy = a.y - b.y;
  if (Math.abs(dx) + Math.abs(dy) + Math.abs(a.w - b.w) + Math.abs(a.h - b.h) < 2) return;
  const t = { duration: ms, delay, easing, fill: 'backwards' } as const;
  slides.set(li, s.animate([{ width: `${a.w}px`, height: `${a.h}px`, translate: `${dx}px ${dy}px` }, { translate: '0 0' }], t));
  if (lift) s.animate([{ transform: 'none' }, { transform: `translateY(${-lift}px) rotate(${dx > 0 ? -2 : 2}deg)`, offset: 0.5 }, { transform: 'none' }], { ...t, easing: 'ease-in-out' });
  if (Math.abs(a.sz - b.sz) > 1) A(li.querySelector('.seat__s'), [{ transform: `scale(${a.sz / b.sz})` }, { transform: 'none' }], t);
  if (Math.abs(a.fs - b.fs) > 0.4) A(li.querySelector('.seat__n'), [{ transform: `scale(${a.fs / b.fs})` }, { transform: 'none' }], t);
}

/** Місця, що лишились від лобі, яке щойно зникло: копія списку в шарі польотів на тому самому місці. */
function ghost(sec: HTMLElement, lis: Seat[]) {
  const r = sec.getBoundingClientRect(), box = sec.cloneNode(false) as HTMLElement, ol = document.createElement('ol');
  box.removeAttribute('aria-label');
  Object.assign(box.style, { position: 'absolute', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, zIndex: '0' });
  ol.className = 'seats__l';
  ol.style.display = 'block';
  box.append(ol);
  const out = lis.map(({ li, box: b }) => {
    const c = li.cloneNode(true) as HTMLLIElement;
    for (const n of c.querySelectorAll('[data-who],[data-vt]')) for (const at of ['data-who', 'data-vt']) n.removeAttribute(at);
    Object.assign(c.style, { position: 'absolute', left: `${b.x - scrollX - r.left}px`, top: `${b.y - scrollY - r.top}px`, width: `${b.w}px`, height: `${b.h}px`, fontSize: `${b.fs}px` });
    ol.append(c);
    return c;
  });
  return { out, show: () => flights().append(box), end: () => box.remove() };
}

/** Старт гри: плити падають завісою за нижній край, стіл уже накрито під ними. Порядок лише за місцями, тож нічого не видає. */
function curtain(sec: HTMLElement, all: Seat[]) {
  const g = ghost(sec, all), step = Math.min(40, 220 / all.length);
  const signs = g.out.map((c) => c.querySelector<HTMLElement>('.seat__s')!), hide = (x: HTMLElement) => { x.style.visibility = 'hidden'; };
  // фішки вже летять на свої місця за столом (shared/vt.ts): других на плитах немає
  const fly = busy();
  if (fly) signs.forEach(hide);
  // після коміту: оболонка кімнати саме прибирає шар польотів перед новою партією (Room.tsx Sweep)
  queueMicrotask(() => {
    g.show();
    // без переходу між екранами летять самі: фішка столу зі знака на плиті. Немає її ще (картку не роздали), знак їде з плитою
    const to = fly ? [] : all.map(({ li }) => { const id = idOf(li), el = id && whoEl(id, true); return el && el.matches('[data-vt]') ? el : null; });
    // знак на фішці займає 5/8 її ширини, тож фішка рушає більшою за знак плити рівно настільки
    const wide = (r: DOMRect) => new DOMRect(r.left - r.width * 0.3, r.top - r.height * 0.3, r.width * 1.6, r.height * 1.6);
    const ways = to.map((el, i) => el && [wide(signs[i].getBoundingClientRect()), el.getBoundingClientRect()]);
    // кожна зривається, коли рушає її плита: копія робиться в ту мить, а не всі в одному кадрі
    to.forEach((el, i) => {
      if (!el) return;
      el.animate([{ opacity: 0 }, { opacity: 0 }], i * step + 40);
      setTimeout(() => { hide(signs[i]); if (el.isConnected) void flyIn(el, ways[i]![0], { to: ways[i]![1], layer: true, arc: 0, ms: 320 }); }, i * step);
    });
    const as = g.out.map((c, i) => c.animate([{ translate: '0 0' }, { translate: `0 ${innerHeight}px` }], { duration: 300, delay: i * step, easing: EIN, fill: 'both' }));
    as.at(-1)!.onfinish = as.at(-1)!.oncancel = g.end;
  });
}
/** Хто пішов: плита хилиться на 12° і зісковзує вниз. */
function slip(sec: HTMLElement, gone: Seat[]) {
  const g = ghost(sec, gone);
  g.show();
  const as = g.out.map((c) => { c.style.transformOrigin = '100% 100%'; return c.animate([{ transform: 'none' }, { transform: `translateY(${innerHeight}px) rotate(12deg)` }], { duration: 300, easing: EIN, fill: 'both' }); });
  as.at(-1)!.onfinish = as.at(-1)!.oncancel = g.end;
}

/** Лобі іншої гри на місці попереднього: ті самі люди стоять, де стояли, тож плити переїжджають, а не з’являються. */
let left: { at: number; seats: Map<UserId, Box> } | null = null;

export function useSeatsFx(ref: RefObject<HTMLElement | null>, arrived: readonly UserId[] = []) {
  const was = useRef<{ seats: Map<UserId, Seat>; free: number } | null>(null), fell = useRef(new Set<UserId>()), next = useRef(0);
  useLayoutEffect(() => {
    const sec = ref.current!, lis = [...sec.querySelectorAll<HTMLLIElement>('.seats__l>li')], prev = was.current;
    const now = new Map<UserId, Seat>();
    for (const li of lis) { const id = idOf(li); if (id) now.set(id, { li, box: boxOf(li) }); }
    was.current = { seats: now, free: lis.length - now.size };
    const fresh = arrived.filter((id) => !fell.current.has(id));
    fell.current = new Set(arrived);
    if (off()) return;
    const seat = (id: UserId) => now.get(id)!;
    const order = [...now.keys()];

    if (!prev) {   // лобі щойно з’явилось
      const old = left && performance.now() - left.at < 400 ? left.seats : null;
      left = null;
      if (old) order.forEach((id) => old.has(id) && slide(seat(id).li, old.get(id)!, seat(id).box, 0, OPEN, EO));
      else if (busy()) queueMicrotask(() => unfold(order.map(seat)));   // після замірів решти лобі й самого переходу: розкладка рахується раз
      else if (document.querySelector('.fly-ghost')) lis.forEach((li, i) => rise(li, i));
      return;
    }
    // хто впав зараз; хто був за столом і лише повернувся на зв’язок, оживає підскоком на місці
    const came = fresh.filter((id) => now.has(id) && !prev.seats.has(id)), back = fresh.filter((id) => now.has(id) && prev.seats.has(id));
    // усі заміри до першої анімації: посеред попереднього руху плита стартує з того місця, де її видно зараз
    const from = new Map<UserId, Box | null>(order.filter((id) => prev.seats.has(id)).map((id) => {
      const p = prev.seats.get(id)!.box, { li, box: b } = seat(id);
      if (slides.get(li)?.playState !== 'running') return [id, p];
      if (slides.get(li)!.id === 'fall' || Math.abs(p.x - b.x) + Math.abs(p.y - b.y) + Math.abs(p.w - b.w) + Math.abs(p.h - b.h) < 2) return [id, null];   // ще падає чи їде туди ж: не чіпати
      const r = seatOf(li).getBoundingClientRect(), l = li.getBoundingClientRect();
      return [id, { ...p, x: p.x + r.left - l.left, y: p.y + r.top - l.top, w: r.width, h: r.height }];
    }));
    for (const [id, p] of from) if (p) slides.get(seat(id).li)?.cancel();
    const t = performance.now();
    let hit = 0;
    for (const id of came) {
      const { li, box } = seat(id), wait = Math.max(0, next.current - t), at = lis.indexOf(li);
      next.current = t + wait + 90;
      hit ||= wait + LAND;
      fall(sec, li, box, wait, lis.length <= prev.seats.size + prev.free);
      lis.forEach((x, i) => x !== li && !came.includes(idOf(x) ?? '') && hop(seatOf(x), Math.max(3, 9 - 2 * Math.abs(i - at)), wait + LAND + Math.abs(i - at) * 25));
    }
    for (const id of back) hop(seatOf(seat(id).li), 10);
    for (const id of fresh) if (!now.has(id)) hop(sec.querySelector(`.seats__w [data-who="${CSS.escape(id)}"]`)?.closest('li'), 10);   // за столом повно: дивиться

    const gone = [...prev.seats].filter(([id]) => !now.has(id)).map(([, s]) => s);
    if (gone.length) slip(sec, gone);
    // решта посувається: після удару новачка, слідом за тим, хто пішов, а перемішані міняються місцями дугою
    const mixed = !came.length && !gone.length && [...prev.seats.keys()].join() !== order.join();
    order.forEach((id, i) => {
      const p = from.get(id), { li, box } = seat(id);
      if (p) slide(li, p, box, mixed ? i * 35 : hit || (gone.length ? 120 : 0), mixed ? 460 : OPEN, mixed ? EIO : EO, mixed ? 18 : 0);
    });
  });
  useEffect(() => { const t = setTimeout(scanVars, 1000); return () => clearTimeout(t); }, []);   // перший політ старту не чекатиме
  // вікно чи чат змінили розмір стола між знімками: місця запам’ятовуються заново, тож наступний рух стартує звідси
  useLayoutEffect(() => {
    const ro = new ResizeObserver(() => was.current?.seats.forEach((s) => { s.box = boxOf(s.li); }));
    ro.observe(ref.current!);
    return () => ro.disconnect();
  }, []);
  useLayoutEffect(() => () => {
    const w = was.current, sec = ref.current, all = w ? [...w.seats.values()].filter((s) => s.li.isConnected) : [];
    if (!w || !sec || !all.length || off()) return;
    const to = screen(get());
    if (to === 'play') curtain(sec, all);
    else if (to === 'setup') left = { at: performance.now(), seats: new Map([...w.seats].map(([id, s]) => [id, s.box])) };
  }, []);
}

/** Фішка щойно прилетіла переходом (shared/vt.ts, 300 мс): до того плити під нею немає, далі розкривається з неї. */
function unfold(all: Seat[]) {
  // анімація псевдоелемента змушує рахувати розкладку: спершу всі такі, поки ще нічого не змінено, тоді решта
  for (const { li } of all) seatOf(li).animate([{ opacity: 0 }, { opacity: 0 }], { duration: FLIGHT, pseudoElement: '::before' });
  for (const { li, box: b } of all) {
    const s = seatOf(li), c = chipOf(b), size = { width: `${c.w}px`, height: `${c.h}px` };
    s.animate([{ ...size, translate: `${c.dx}px ${c.dy}px`, easing: SOFT }, { translate: '0 0' }], { duration: OPEN, delay: FLIGHT, fill: 'backwards' });
    s.animate([{ outlineColor: 'transparent' }, { outlineColor: 'transparent' }], FLIGHT);
    say(li, FLIGHT + 60);
  }
}
const FLIGHT = 280;
/** З головної: плити виходять з-за нижнього краю хвилею. */
function rise(li: Element, i: number) {
  A(li, [{ translate: `0 ${innerHeight}px` }, { translate: '0 0' }], { duration: 460, delay: i * 40, easing: EO });
}
