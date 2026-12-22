// Роздача (agent/design/v7/brief.md «стіл підводиться і роздає слова»). «Почати»: плита гри встає з поля лобі, плитки порожні, далі
// діагональною хвилею перевертаються словом догори (у того, хто підказує, одразу ключем). «Ще раз»: стіл стоїть, старі слова лягають
// тією самою хвилею, за ними встають нові. Порядок хвилі це лише рядок + стовпчик, про ключ він не каже. Усе лише вигляд: дошка,
// мітки плиток для скрінрідера й дії живі з першого кадру. Рух лише від живого знімка на тому самому сокеті.
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { EO, off, standUp } from '../../shared/motion.ts';
import './deal.css';

const UP = 380, STEP = 38, TURN = 360, DOWN = 220, TILT = 51.65;   // TILT: нахил поля лобі (room-kit.css .board)
const P = 'perspective(600px) ', EDGE = 0.45;

let lobby: { r: DOMRect; sock: number } | null = null;
/** Лобі: зі знімком початку партії запам’ятовує, де на екрані лежало поле. Живе один коміт: далі це вже не той самий рух. */
export function useLobbyTable(setup: boolean, sock: number) {
  useLayoutEffect(() => () => {
    const r = setup && document.querySelector('.launch .band__art .board')?.getBoundingClientRect();
    if (!r || !r.width) return;
    lobby = { r, sock };
    queueMicrotask(() => { lobby = null; });
  }, [setup, sock]);
}

/** Чверть оберту до ребра, там лице міняється (swap), і далі на стіл із присіданням. */
function turn(el: HTMLElement, o: { delay: number; ms: number; hop: number; add: (a: Animation) => void; swap: () => void; end?: () => void }) {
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

/** Лице плитки до роздачі: класи (як у tileClass) і слово. */
export type Face = [cls: string, word: string];
/** Роздача на дошці b. from: поле лобі (стіл встає); was: лиця минулої партії (лягають). Повертає stop: одразу кінцевий стан. */
export function deal(b: HTMLElement, o: { from?: DOMRect; was?: Face[] }): (() => void) | null {
  if (off() || typeof b.animate !== 'function') return null;
  const tiles = [...b.querySelectorAll<HTMLElement>('.tile')], as: Animation[] = [], back: (() => void)[] = [];
  const add = (a: Animation) => { as.push(a); };
  let left = tiles.length;
  const stop = () => {
    for (const a of as) { a.onfinish = null; a.cancel(); }
    for (const f of back) f();
    for (const t of tiles) t.removeAttribute('data-blank');
    b.removeAttribute('data-deal');
    document.removeEventListener('visibilitychange', hide);
  };
  const hide = () => { if (document.hidden) stop(); };
  document.addEventListener('visibilitychange', hide);
  b.setAttribute('data-deal', '');
  if (o.from) {
    const up = standUp(b.closest<HTMLElement>('.table') ?? b, { r: o.from, deg: TILT }, { deg: 0 });
    if (up) add(up);
  }
  tiles.forEach((el, i) => {
    const d = Math.floor(i / 5) + (i % 5), was = o.was?.[i];
    const face = { delay: UP + d * STEP, ms: TURN, hop: 8, add, swap: () => el.removeAttribute('data-blank'), end: () => { if (!--left) stop(); } };
    el.setAttribute('data-blank', '');
    if (!was) return turn(el, face);
    // лице минулої партії накладкою: слово й класи плитки лишаються за React, а розкладка рахується раз, а не на кожній плитці
    const old = document.createElement('span');
    old.className = `tile__o ${was[0]}`;
    old.textContent = was[1];
    el.append(old);
    back.push(() => old.remove());
    turn(el, { delay: d * STEP, ms: DOWN, hop: 4, add, swap: () => { old.style.visibility = 'hidden'; }, end: () => turn(el, { ...face, delay: UP - DOWN }) });
  });
  return stop;
}

/** Рамка дошки на її місці в main, хоч би як її саме нахилила роздача: вимір рядка телефона інакше ганявся б за рухом. */
export function restRect(b: HTMLElement, main: HTMLElement) {
  const m = main.getBoundingClientRect(), o = b.offsetParent === main;
  return new DOMRect(m.left + b.offsetLeft - (o ? 0 : main.offsetLeft), m.top + b.offsetTop - (o ? 0 : main.offsetTop), b.offsetWidth, b.offsetHeight);
}

/** Екран партії: роздає з лобі або після «Ще раз». match і sock кажуть, чи це той самий вечір за столом; face: лиця зараз; cut: на дошці
 *  нова подія (відкриття), роздача одразу скінчена; tree: дерево екрана (телефон чи широкий), зі зміною дошка нова. */
export function useDeal(board: RefObject<HTMLElement | null>, o: { match: string; sock: number; tree: unknown; cut: boolean; face: () => Face[] }) {
  const seen = useRef<{ match: string; sock: number } | null>(null), face = useRef(o.face), stop = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    const was = seen.current, b = board.current;
    seen.current = { match: o.match, sock: o.sock };
    if (b && !was && lobby?.sock === o.sock) stop.current = deal(b, { from: lobby.r });
    else if (b && was && was.sock === o.sock && was.match !== o.match) stop.current = deal(b, { was: face.current() });
    return () => { stop.current?.(); stop.current = null; };
  }, [o.match, o.sock, o.tree]);
  useLayoutEffect(() => { face.current = o.face; });
  useEffect(() => { if (o.cut) stop.current?.(); }, [o.cut]);
}
