// Змовник, рух столу. React завжди малює кінцевий стан кроку, рух іде зі старих прямокутників вузлів з data-k (одна річ, один ключ:
// p плита, d:<id> досьє, n:<id> його шапка, e:<id> конверт, c:<id>:<i> картка на столі, h:<картка> у руці, t:<id> голос).
// useScene рахує кроки розкриття й вироку, Stage знімає прямокутники перед комітом, travel() пускає рух після нього.
import { Component, useLayoutEffect, useRef, useState } from 'react';
import type { UserId } from '../../shared/protocol.ts';
import { whoEl } from '../../room/ui.tsx';
import { clearFlights, flyIn } from '../../shared/flip.ts';
import { A, EIN, EO, hop, off } from '../../shared/motion.ts';

/** Сцена скінчилась (або її й не було): усе на місці. */
export const DONE = 99;
export type Scene = { kind: string | null; epoch: unknown; step: number; live: boolean };
/** Чистий крок сцени: нова kind починається з 0, лише коли попередня їй передує (runs) на тому самому сокеті й у тій самій партії і рух
 *  увімкнено; інакше одразу кінець. live: подія сталась на очах, навіть якщо без руху (тоді звук усе одно лунає). */
export function sceneStep(was: Scene | null, kind: string | null, epoch: unknown, runs: (prev: string | null) => boolean, still: boolean): Scene {
  if (was && was.kind === kind && was.epoch === epoch) return was;
  const live = !!was && was.epoch === epoch && kind !== null && runs(was.kind);
  return { kind, epoch, live, step: live && !still ? 0 : DONE };
}

/** Крок сцени в тому самому рендері, що й зміна kind. at: мс від початку, коли настає наступний крок (останній: кінець). Схована
 *  вкладка закінчує сцену одразу. */
export function useScene(kind: string | null, epoch: unknown, at: number[], runs: (prev: string | null) => boolean): Scene {
  const ref = useRef<Scene | null>(null), [, draw] = useState(0);
  const s = (ref.current = sceneStep(ref.current, kind, epoch, runs, off()));
  useLayoutEffect(() => {
    if (s.step === DONE) return;
    const go = (step: number) => { ref.current = { ...ref.current!, step }; draw((n) => n + 1); };
    const ts = at.map((t, i) => setTimeout(go, t, i + 1 === at.length ? DONE : i + 1));
    const hide = () => { if (!document.hidden) return; ts.forEach(clearTimeout); clearFlights(); go(DONE); };
    document.addEventListener('visibilitychange', hide);
    return () => { ts.forEach(clearTimeout); document.removeEventListener('visibilitychange', hide); };
  }, [kind, epoch]);
  return s;
}

export type Rects = Map<string, DOMRect>;
const keyed = (root: Element) => new Map([...root.querySelectorAll<HTMLElement>('[data-k]')].map((e) => [e.dataset.k!, e]));
const measure = (m: Map<string, HTMLElement>): Rects => new Map([...m].map(([k, e]) => [k, e.getBoundingClientRect()]));

/** Де все лежало перед комітом, у якому змінився sig; після нього кличе move. Новий сокет: без руху. Партія почалась на очах (began чи
 *  «Ще раз»): старих місць немає, усе прилітає від ведучого й знизу. */
export class Stage extends Component<{ sig: string; epoch: number; match: number; began: boolean; root: React.RefObject<HTMLElement | null>; move: (old: Rects, root: HTMLElement) => void }> {
  getSnapshotBeforeUpdate(p: Stage['props']) {
    const { sig, epoch, match, root } = this.props;
    return p.sig === sig || p.epoch !== epoch || !root.current || off() ? null : p.match === match ? measure(keyed(root.current)) : new Map();
  }
  componentDidMount() { if (this.props.began && this.props.root.current && !off()) this.props.move(new Map(), this.props.root.current); }
  componentDidUpdate(_: unknown, __: unknown, old: Rects | null) { if (old && this.props.root.current) this.props.move(old, this.props.root.current); }
  componentWillUnmount() { clearFlights(); }
  render() { return null; }
}

/** Плита чи досьє міняє розмір: тягнеться лише тло (::before), вміст стоїть уже на місці. */
function stretch(el: HTMLElement, a: DOMRect, b: DOMRect, ms: number) {
  el.animate([{ transformOrigin: '0 0', transform: `translate(${a.left - b.left}px,${a.top - b.top}px) scale(${a.width / b.width},${a.height / b.height})` }, { transformOrigin: '0 0', transform: 'none' }],
    { duration: ms, easing: EO, pseudoElement: '::before' });
}
/** Плита росте з a (плакат вироку з досьє, стіл з плити слова): тло тягнеться, вміст проступає слідом. */
function rise(el: HTMLElement, a: DOMRect, b: DOMRect, ms: number) {
  stretch(el, a, b, ms);
  for (const c of el.children) if (!c.matches('.dc-v__cards')) c.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms * 0.5, delay: ms * 0.3, easing: EO, fill: 'backwards' });
}

/** Крок, з яким людям за столом летять конверти й фішки голосів. */
export const DEAL = 70, FLIP = 170;
/** Голоси: перший летить через 200 мс, далі з кроком (від шести коротшим), політ 360 мс, потім тиша. */
export const voteStep = (n: number) => (n > 5 ? 170 : 240);

export type Move = {
  me: UserId; ap: UserId | null; order: UserId[];   // order: люди за столом після ведучого
  stage: string; was: string; from: UserId | null;  // from: з чийого досьє росте плакат вироку
  voters: UserId[] | null;                          // вирок: у якому порядку падають голоси; null: це мій власний голос
};

/** Рух між двома кадрами столу: що було і що є, кожній речі своя дорога. */
export function travel(old: Rects, root: HTMLElement, o: Move) {
  const turn = o.stage !== o.was;
  if (turn) clearFlights();
  const els = keyed(root), now = measure(els), chips = new Map<UserId, DOMRect | undefined>();
  const chip = (id: UserId) => { if (!chips.has(id)) chips.set(id, whoEl(id)?.getBoundingClientRect()); return chips.get(id); };
  // усі заміри до першого animate(): інакше браузер рахує розкладку щоразу
  for (const k of els.keys()) if (!old.has(k)) { const [t, id] = k.split(':'); if (t === 'c' || t === 't') chip(id); if (t === 'e' && o.ap) chip(o.ap); }
  let fresh = 0;
  for (const [k, el] of els) {
    const [t, id] = k.split(':'), b = now.get(k)!, a = old.get(k), i = o.order.indexOf(id);
    if (!b.width) continue;
    const moved = !!a && Math.abs(a.left - b.left) + Math.abs(a.top - b.top) + Math.abs(a.width - b.width) + Math.abs(a.height - b.height) > 1;
    if (t === 'p') {
      const f = o.from ? old.get(`d:${o.from}`) ?? a : a;
      if (f && turn) (o.was === 'play' && o.stage === 'talk' ? stretch : rise)(el, f, b, 440);
    } else if (t === 'd') {
      if (moved) stretch(el, a, b, turn ? 420 : 220);
      else if (!a && turn) A(el, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 280, delay: 30 * i });
    } else if (t === 'n') {
      if (moved) void flyIn(el, a, { to: b, arc: 0, ms: turn ? 420 : 220 });
    } else if (t === 'e') {
      const f = turn ? a ?? chip(o.ap!) : undefined;
      // мій конверт лягає на плиту останнім, і лише він летить копією в шарі: досьє в розмітці далі за плиту, решті шар не потрібен
      if (f) void flyIn(el, f, { to: b, layer: id === o.me, ms: 420, arc: 36, spin: a ? 0 : -8, delay: DEAL * (id === o.me ? o.order.length - 1 : i < 0 ? 0 : i) });
      else if (moved) void flyIn(el, a, { to: b, arc: 0, ms: 220 });
    } else if (t === 'c') {
      if (a) { if (moved) void flyIn(el, a, { to: b, arc: o.stage === 'verdict' ? 24 : 0, ms: turn ? 440 : 220 }); }
      else if (o.stage === 'play') {
        const mine = id === o.me ? old.get(`h:${el.dataset.card}`) : undefined, f = mine ?? chip(id);
        if (f) void flyIn(el, f, { to: b, layer: true, ms: 340, arc: 44, spin: mine ? -4 : 12 }).then(() => { if (!off()) land(el); });
      } else if (turn) A(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay: 160 });
    } else if (t === 'h') {
      if (moved) void flyIn(el, a, { to: b, arc: 0, ms: 240, layer: Math.abs(a.width - b.width) > 8 && !turn });
      // знизу, та в межах поля під рукою: інакше сторінка на мить дістає вертикальний скрол
      else if (!a) A(el, [{ opacity: 0, transform: 'translateY(24px) scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 280, delay: 100 + 34 * fresh++ });
    } else if (t === 't') {
      if (a || o.was === 'verdict') { if (a && moved) void flyIn(el, a, { to: b, arc: 0, ms: 220 }); continue; }
      const f = chip(id), n = o.voters?.indexOf(id) ?? 0;
      if (f) void flyIn(el, f, { to: b, ms: 360, arc: 36, spin: -10, delay: o.voters ? 200 + voteStep(o.voters.length) * Math.max(0, n) : 0 }).then(() => { if (!off()) thud(el); });
    }
  }
}

/** Картка лягла: місце під нею просідає на піксель-два й вертається. */
function land(el: Element) {
  A(el, [{ transform: 'scale(1.05)' }, { transform: 'none' }], { duration: 180 });
  dip(el.closest('.dc-dos__in'));
}
const dip = (el: Element | null, px = 3) => A(el, [{ transform: `translateY(${px}px)` }, { transform: 'none' }], { duration: 240 });
/** Голос упав: фішка плющиться, досьє просідає. */
function thud(el: Element) {
  A(el, [{ transform: 'scale(1.14,.86)' }, { transform: 'none' }], { duration: 200 });
  dip(el.closest('.dc-dos__in'), 4);
}

/** Слово лягає штампом, коли останню картку відкрито. */
export const press = (el: Element | null, done: () => void) => slam(el, 1.6, 240, done);
/** Штамп: летить згори, лягає за ms; done у мить удару, стіл під ним здригається. */
export function slam(el: Element | null, k: number, ms: number, done: () => void) {
  const a = off() ? null : A(el, [{ opacity: 0, scale: String(k) }, { opacity: 1, offset: 0.35 }, { opacity: 1, scale: '1' }], { duration: ms, easing: EIN });
  if (a) a.onfinish = done; else if (!document.hidden) done();
}
/** Удар штампа: плита просідає, картки руки підскакують від середини до країв. */
export function shock(root: HTMLElement | null) {
  if (!root || off()) return;
  dip(root.querySelector('.dc-v'), 5);
  const hand = [...root.querySelectorAll('.dc-hand__c')], mid = (hand.length - 1) / 2;
  hand.forEach((e, i) => hop(e, 4, 24 * Math.abs(i - mid)));
}
