// Роздача (agent/design/v7/brief.md «стіл підводиться і роздає слова»). «Почати»: плита гри встає з поля лобі, плитки порожні, далі
// діагональною хвилею перевертаються словом догори (у того, хто підказує, одразу ключем). «Ще раз»: стіл стоїть, старі слова лягають
// тією самою хвилею, за ними встають нові. Порядок хвилі це лише рядок + стовпчик, про ключ він не каже. Усе лише вигляд: дошка,
// мітки плиток для скрінрідера й дії живі з першого кадру. Рух лише від живого знімка на тому самому сокеті.
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { play } from '../../shared/audio.ts';
import { EIO, EO, burst, hop, off, standUp } from '../../shared/motion.ts';
import './deal.css';

const UP = 380, STEP = 38, TURN = 360, DOWN = 220, TILT = 51.65;   // TILT: нахил поля лобі (room-kit.css .board)
const P = 'perspective(600px) ', EDGE = 0.45;

type Spot = { card: DOMRect | null; av: DOMRect };
/** Звідки все починається: r поле лобі (null: «Ще раз», стіл уже стоїть), at де сиділи люди. */
type From = { r: DOMRect | null; sock: number; at: Map<string, Spot> };
let from: From | null = null;
/** Людина на екрані: картка (місце лобі, рейка) і фішка в ній. */
const spots = (q: string) => [...document.querySelectorAll<HTMLElement>(`${q} [data-who]`)].map((x) => ({ id: x.dataset.who!, card: x.closest<HTMLElement>('li[data-c]'), av: x.closest<HTMLElement>('.av-wrap') ?? x }));
/** Зі знімком початку партії запам’ятовує, де на екрані лежало поле лобі й сиділи люди (у лобі чи в підсумках). Читає в рендері, доки React
 *  ще не чіпав сторінку: замір після перших правок рахував би розкладку всього екрана зайвий раз. Живе один коміт: далі це вже не той рух. */
export function useStartFrom(screen: string, sock: number) {
  const was = useRef(screen);
  if (was.current !== screen && screen === 'play' && was.current !== 'peek') {
    const r = document.querySelector('.launch .band__art .board')?.getBoundingClientRect() ?? null;
    from = { r: r?.width ? r : null, sock, at: new Map(spots(':is(.launch,.res)').map((x) => [x.id, { card: x.card?.getBoundingClientRect() ?? null, av: x.av.getBoundingClientRect() }])) };
    queueMicrotask(() => { from = null; });
  }
  was.current = screen;
}

/** Люди переходять за стіл: картка карткою, а де картки однакової ширини немає, фішка фішкою. Кожен зі свого місця на своє, про ролі й
 *  ключ рух не каже. Повертає пуск: спершу всі заміри, потім усі рухи. */
function seat(at: From['at'], add: (a: Animation) => void): () => void {
  const all = spots('main:is(.cn,.cn-m)').flatMap((x) => { const f = at.get(x.id); return f ? [{ ...x, f, b: x.card?.getBoundingClientRect(), a: x.av.getBoundingClientRect() }] : []; });
  return () => all.forEach(({ card, av, f, b, a }) => {
    const whole = card && b && f.card && Math.abs(f.card.width / b.width - 1) < 0.4, [el, u, w] = whole ? [card, f.card!, b] : [av, f.av, a];
    if (!w.width || !u.width || Math.hypot(u.left - w.left, u.top - w.top) < 2) return;
    const k = whole ? 1 : u.height / w.height;
    add(el.animate([{ transformOrigin: '0 0', transform: `translate(${u.left - w.left}px,${u.top - w.top}px) scale(${k})` }, { transformOrigin: '0 0', transform: 'none' }], { duration: 420, easing: EIO, fill: 'backwards' }));
  });
}

/** Чверть оберту до ребра, там лице міняється (swap), і далі на стіл із присіданням. */
export function turn(el: HTMLElement, o: { delay: number; ms: number; hop: number; add: (a: Animation) => void; swap: () => void; end?: () => void }) {
  const a = el.animate([{ transform: `${P}translateY(0) rotateX(0)` }, { transform: `${P}translateY(${-o.hop}px) rotateX(90deg)` }],
    { duration: o.ms * EDGE, delay: o.delay, easing: 'cubic-bezier(.4,0,.8,.6)', fill: 'forwards' });
  o.add(a);
  a.onfinish = () => {
    o.swap();
    const b = el.animate([
      { transform: `${P}translateY(${-o.hop}px) rotateX(-90deg)`, easing: 'cubic-bezier(.2,.4,.6,1)' },
      { transform: `${P}translateY(1px) rotateX(0) scale(1.03,.97)`, offset: 0.67, easing: EO },
      { transform: `${P}translateY(0) rotateX(0)` },
    ], { duration: o.ms * (1 - EDGE) });
    o.add(b);
    a.cancel();
    if (o.end) b.onfinish = o.end;
  };
}

/** Лице плитки до роздачі: класи (як у tileClass), слово і чия вона в мозаїці двох (колір фішки, Duo.tsx). */
export type Face = [cls: string, word: string, c?: number];
/** Роздача на дошці b. from: лобі (стіл встає, люди сідають); was: лиця минулої партії (лягають). Повертає stop: одразу кінцевий стан.
 *  Порожні плитки й перша поза столу стоять уже в кадрі монтування, самі перевороти ставимо кадром пізніше: перший і так важкий. */
export function deal(b: HTMLElement, o: { from?: From | null; was?: Face[] }): (() => void) | null {
  if (off() || typeof b.animate !== 'function') return null;
  const tiles = [...b.querySelectorAll<HTMLElement>('.tile')], as: Animation[] = [], back: (() => void)[] = [];
  const add = (a: Animation) => { as.push(a); };
  let left = tiles.length, raf = 0;
  const stop = () => {
    cancelAnimationFrame(raf);
    for (const a of as) { a.onfinish = null; a.cancel(); }
    for (const f of back) f();
    for (const t of tiles) t.removeAttribute('data-blank');
    b.removeAttribute('data-deal');
    document.removeEventListener('visibilitychange', hide);
  };
  const hide = () => { if (document.hidden) stop(); };
  document.addEventListener('visibilitychange', hide);
  // заміри до правок: плитки вже порожні (useBlank), тож розкладка тут без слів і лише раз
  const sit = o.from && seat(o.from.at, add);
  const up = o.from?.r && standUp(b.closest<HTMLElement>('.table') ?? b, { r: o.from.r, deg: TILT }, { deg: 0 });
  if (up) add(up);
  sit?.();
  b.setAttribute('data-deal', '');
  const olds = tiles.map((el, i) => {
    const was = o.was?.[i];
    el.setAttribute('data-blank', '');
    if (!was) return null;
    // лице минулої партії накладкою: слово й класи плитки лишаються за React, а розкладка рахується раз, а не на кожній плитці
    const old = document.createElement('span');
    old.className = `tile__o ${was[0]}`;
    old.textContent = was[1];
    if (was[2]) old.dataset.c = String(was[2]);
    el.append(old);
    back.push(() => old.remove());
    return old;
  });
  const go = () => tiles.forEach((el, i) => {
    const d = Math.floor(i / 5) + (i % 5), old = olds[i];
    const face = { delay: UP + d * STEP, ms: TURN, hop: 8, add, swap: () => el.removeAttribute('data-blank'), end: () => { if (!--left) stop(); } };
    if (!old) return turn(el, face);
    turn(el, { delay: d * STEP, ms: DOWN, hop: 4, add, swap: () => { old.style.visibility = 'hidden'; }, end: () => turn(el, { ...face, delay: UP - DOWN }) });
  });
  raf = requestAnimationFrame(() => { raf = requestAnimationFrame(go); });
  return stop;
}

/** Мозаїка двох (Duo.tsx): знайдені плитки по черзі перевертаються кольором того, хто їх знайшов, далі всі разом підстрибують. Кінцевий
 *  вигляд уже в розмітці, data-plain лише тримає колишній до свого оберту. Повертає stop. */
export function mosaic(tiles: HTMLElement[]): (() => void) | null {
  if (off() || !tiles.length) return null;
  const as: Animation[] = [], add = (a: Animation) => { as.push(a); };
  let left = tiles.length;
  const stop = () => {
    for (const a of as) { a.onfinish = null; a.cancel(); }
    for (const t of tiles) t.removeAttribute('data-plain');
  };
  for (const t of tiles) t.setAttribute('data-plain', '');
  tiles.forEach((el, i) => turn(el, { delay: 120 + i * 52, ms: TURN, hop: 10, add,
    swap: () => { el.removeAttribute('data-plain'); if (i % 3 === 0) play('snap', 0.45, 1 + i * 0.03); },
    end: () => {
      if (--left) return;
      for (const t of tiles) { const a = hop(t, 6); if (a) add(a); }
      for (const t of new Map(tiles.map((x) => [x.dataset.c, x])).values()) burst(t, { n: 8, color: `var(--av-${t.dataset.c})`, reach: 120 });
    } }));
  return stop;
}

/** Рамка дошки на її місці в main, хоч би як її саме нахилила роздача: вимір рядка телефона інакше ганявся б за рухом. */
export function restRect(b: HTMLElement, main: HTMLElement) {
  const m = main.getBoundingClientRect(), o = b.offsetParent === main;
  return new DOMRect(m.left + b.offsetLeft - (o ? 0 : main.offsetLeft), m.top + b.offsetTop - (o ? 0 : main.offsetTop), b.offsetWidth, b.offsetHeight);
}

type Seen = { match: string; sock: number } | null;
const starts = (was: Seen, o: { match: string; sock: number }) => (was ? was.sock === o.sock && was.match !== o.match : !!from?.r && from.sock === o.sock);
/** Стоїть перед усіма замірами екрана: плитки порожніють наперед, і слова (25 нових форм) заходять у розкладку не всі в кадрі монтування,
 *  а кожне зі своїм обертом. */
export function useBlank(board: RefObject<HTMLElement | null>, o: { match: string; sock: number; tree: unknown }) {
  const seen = useRef<Seen>(null);
  useLayoutEffect(() => {
    if (!off() && starts(seen.current, o)) for (const t of board.current?.querySelectorAll('.tile') ?? []) t.setAttribute('data-blank', '');
    seen.current = { match: o.match, sock: o.sock };
  }, [o.match, o.sock, o.tree]);
}

/** Екран партії: роздає з лобі або після «Ще раз». match і sock кажуть, чи це той самий вечір за столом; face: лиця зараз; cut: на дошці
 *  нова подія (відкриття), роздача одразу скінчена; tree: дерево екрана (телефон чи широкий), зі зміною дошка нова. */
export function useDeal(board: RefObject<HTMLElement | null>, o: { match: string; sock: number; tree: unknown; cut: boolean; face: () => Face[] }) {
  const seen = useRef<Seen>(null), face = useRef(o.face), stop = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    const was = seen.current, b = board.current;
    seen.current = { match: o.match, sock: o.sock };
    if (b && starts(was, o)) stop.current = deal(b, { from, was: was ? face.current() : undefined });
    return () => { stop.current?.(); stop.current = null; };
  }, [o.match, o.sock, o.tree]);
  useLayoutEffect(() => { face.current = o.face; });
  useEffect(() => { if (o.cut) stop.current?.(); }, [o.cut]);
}
