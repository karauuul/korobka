// Наліпка, кинута в людину: п’ять наліпок там, де чекають на чужий хід (Rail), і політ до фішки того, на кого чекають (hurl). Наліпка
// лягає лише на фішку людини (ui.tsx who), ніколи на дошку чи поле; той самий ліміт, що й у реакцій чату.
import { useEffect, useRef, useState } from 'react';
import { play } from '../shared/audio.ts';
import { REACTIONS } from '../shared/chat.ts';
import { restBox, throwAt } from '../shared/flip.ts';
import { A, SOFT, shake, still } from '../shared/motion.ts';
import type { UserId } from '../shared/protocol.ts';
import { stickerSvg } from '../shared/stickers.ts';
import { S } from '../shared/strings/index.ts';
import { sendReact, type Thrown } from './chat.ts';
import { Sticker } from './Sticker.tsx';
import { get } from './store.ts';
import { cls, whoEl } from './ui.tsx';

/** Натиск: наліпка в кнопці присідає й підстрибує (і в панелі чату). */
export const PRESS: Keyframe[] = [{ transform: 'none' }, { transform: 'scale(1.22,.8)', offset: 0.25 }, { transform: 'scale(.9,1.14) translateY(-12%)', offset: 0.55 }, { transform: 'none' }];
const RAIL = [1, 2, 3, 5, 6];   // регіт, ого, вогонь, ой, хм (REACTIONS); решта в чаті
const STICK = 1600, MAX_STUCK = 3;
const SPOT = ['0,0,8', '-36%,16%,-14', '34%,-20%,24'];   // зсув і нахил: троє на одній фішці видно всі

/** Наліпки того, хто чекає. actor: на кого чекають (games.ts actorOf); null: ні на кого одного, тоді звичайна реакція від моєї фішки;
 *  я сам: рейки немає. compact: одна кнопка, рейка з п’ятьох виїжджає ліворуч поверх сусідів (фон --rail-bg) і ховається після кидка чи за 3 с. */
export function Rail({ actor, compact }: { actor: UserId | null; compact?: boolean }) {
  const [open, setOpen] = useState(false), btn = useRef<HTMLButtonElement>(null), row = useRef<HTMLSpanElement>(null);
  const close = () => { if (row.current?.contains(document.activeElement)) btn.current?.focus(); setOpen(false); };
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(close, 3000);
    return () => clearTimeout(t);
  }, [open]);
  if (actor && actor === get()?.me?.id) return null;   // фікстури гри живуть без сховища кімнати
  const hit = (i: number, el: Element) => {
    const s = el.firstElementChild!;
    if (!sendReact(i, actor, s.getBoundingClientRect())) return void shake(el);
    A(s, PRESS, { duration: 320, easing: 'ease-out' });
    if (compact) close();
  };
  const all = RAIL.map((i) => <button key={i} type="button" className="rail__e" aria-label={S.reactAria(REACTIONS[i])} onClick={(e) => hit(i, e.currentTarget)}><Sticker i={i} /></button>);
  if (!compact) return <span className="rail" role="group" aria-label={S.reactions}>{all}</span>;
  return (
    <span className={cls('rail rail--c', open && 'is-open')} role="group" aria-label={S.reactions}>
      <button ref={btn} type="button" className="rail__e" aria-label={S.reactions} aria-expanded={open} onClick={() => setOpen(true)}><Sticker i={RAIL[0]} /></button>
      <span className="rail__w" inert={!open}><span ref={row} className="rail__in">{all}</span></span>
    </span>
  );
}

const stuck = new Map<UserId, HTMLElement[]>();
let tuk = 0;
/** Поштовх фішки на px у бік [x, y] і назад пружиною: замах того, хто кинув, і удар у того, в кого. */
const push = (el: Element | null | undefined, x: number, y: number, px: number, deg: number, duration: number) => {
  const d = px / (Math.hypot(x, y) || 1);
  A(el, [{ translate: '0 0', rotate: '0deg' }, { translate: `${x * d}px ${y * d}px`, rotate: `${Math.sign(x) * deg}deg`, offset: 0.2 }, { translate: '0 0', rotate: '0deg' }], { duration, easing: SOFT, composite: 'add' });   // знак плаката має свій translate
};
/** Кинуту наліпку видно всім: летить від того, хто кинув (моя від пальця), до фішки того, в кого, посередині ближче до ока; удар
 *  збиває фішку за напрямком польоту, наліпка плющиться, висить 1.6 с і відклеюється; на людині не більше трьох, кожна на своєму
 *  місці. false: фішки не видно, тоді реакція звичайна. */
export function hurl({ by, e, to, from }: Thrown): boolean {
  const el = to ? whoEl(to) : null, hand = whoEl(by), src = from ?? (hand ?? document.querySelector('.chat-btn'))?.getBoundingClientRect();
  if (!to || !el || !src?.width) return false;
  const b = restBox(el), node = document.createElement('i'), size = Math.round(Math.min(88, Math.max(40, b.width * 1.2)));
  // місце займає вже в польоті: троє, що летять разом, сядуть поруч, а не одна на одну
  const all = (stuck.get(to) ?? []).filter((x) => x.isConnected);
  const spot = [0, 1, 2].find((i) => !all.some((x) => x.dataset.spot === `${i}`)) ?? Number(all[0].dataset.spot);
  const [x, y, tilt] = SPOT[spot].split(',');
  node.className = 'thr';
  node.dataset.to = to;
  node.dataset.spot = `${spot}`;
  node.style.setProperty('--sz', `${size}px`);
  node.innerHTML = stickerSvg(e);
  const art = node.firstElementChild as SVGElement;
  art.style.transform = `translate(${x},${y}) rotate(${tilt}deg)`;
  // знак плаката зрізаний краєм плити: троє лягають усі на плиту, а не на сусідню кнопку
  const plate = el.closest('.res__win li'), edge = plate?.getBoundingClientRect(), cx = b.left + b.width / 2;
  const shift = edge ? Math.max(edge.left + size, Math.min(edge.right - size, cx)) - cx : 0;
  art.style.translate = `${shift}px 0`;
  // швидкість на старті й у мить удару: дуга вгору, тож замах угору, удар згори
  const lift = 90, dx = b.left + b.width / 2 - src.left - src.width / 2, dy = b.top + b.height / 2 - src.top - src.height / 2;
  const ms = Math.min(480, 340 + Math.hypot(dx, dy) * 0.12);
  const hit = throwAt(node, src, { getBoundingClientRect: () => b } as Element, { ms, lift, spin: -200, stick: STICK });
  stuck.set(to, [...all, node]);
  if (!still()) {
    node.getAnimations()[0]?.effect?.updateTiming({ easing: 'linear' });   // кинуте не гальмує перед ціллю
    A(art, [{ scale: '1', translate: '0 0' }, { scale: '1.6', offset: 0.5 }, { scale: '1', translate: `${shift}px 0` }], { duration: ms, easing: 'ease-in-out' });
    if (hand !== el) push(hand, dx, dy - 4 * lift, 4, 5, 260);
  }
  void hit.then(() => {
    if (!node.isConnected) return;   // шар очищено посеред польоту
    const on = (stuck.get(to) ?? []).filter((x) => x.isConnected);
    // четверта збиває найстарішу: та падає одразу, не доживши своїх 1.6 с
    for (const x of on.slice(0, -MAX_STUCK)) for (const a of x.getAnimations()) if (a.effect?.getTiming().delay) a.currentTime = Math.max(Number(a.currentTime), STICK);
    if (still()) return void A(art, [{ opacity: 0 }, { opacity: 1 }], 120);
    A(node, [{ scale: '1.3 .66' }, { scale: '.94 1.08', offset: 0.55 }, { scale: '1' }], { duration: 220, easing: 'ease-out' });
    A(art, [{ rotate: '0deg' }, { rotate: '-9deg' }], { duration: 140, delay: STICK - 140, easing: 'ease-out', fill: 'forwards' });   // край відстає, далі падає
    push(plate ?? el, dx, dy + 4 * lift, plate ? 7 : 5, plate ? 1 : 6, 260);   // на плакаті відлітає вся плита
    for (const x of on) if (x !== node) A(x.firstElementChild, [{ rotate: '0deg' }, { rotate: '7deg', offset: 0.25 }, { rotate: '-4deg', offset: 0.6 }, { rotate: '0deg' }], { duration: 260 });   // сусідні наліпки здригаються
    if (performance.now() - tuk > 400) { tuk = performance.now(); play('tuk'); }
  });
  return true;
}
