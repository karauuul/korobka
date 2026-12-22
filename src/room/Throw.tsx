// Наліпка, кинута в людину: п’ять наліпок там, де чекають на чужий хід (Rail), і політ до фішки того, на кого чекають (hurl). Наліпка
// лягає лише на фішку людини (ui.tsx who), ніколи на дошку чи поле; той самий ліміт, що й у реакцій чату.
import { useEffect, useRef, useState } from 'react';
import { play } from '../shared/audio.ts';
import { REACTIONS } from '../shared/chat.ts';
import { throwAt } from '../shared/flip.ts';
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
const SPOT = ['0,0', '-22%,12%', '22%,-10%'];   // троє на одній фішці видно всі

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
let n = 0, tuk = 0;
/** Кинуту наліпку видно всім: летить від того, хто кинув (моя від пальця), до фішки того, в кого; удар, фішку відкидає на 5 px, наліпка
 *  висить 1.6 с, не більше трьох на людині. false: фішки не видно, тоді реакція звичайна. */
export function hurl({ by, e, to, from }: Thrown): boolean {
  const el = to ? whoEl(to) : null, src = from ?? (whoEl(by) ?? document.querySelector('.chat-btn'))?.getBoundingClientRect();
  if (!to || !el || !src?.width) return false;
  const b = el.getBoundingClientRect(), node = document.createElement('i');
  node.className = 'thr';
  node.dataset.to = to;
  node.style.setProperty('--sz', `${Math.round(Math.min(36, Math.max(24, b.width)))}px`);
  node.innerHTML = stickerSvg(e);
  (node.firstElementChild as SVGElement).style.transform = `translate(${SPOT[n++ % SPOT.length]}) rotate(8deg)`;
  void throwAt(node, src, el, { lift: 90, spin: -200, stick: STICK }).then(() => {
    if (!node.isConnected) return;   // шар очищено посеред польоту
    const all = [...(stuck.get(to) ?? []).filter((x) => x.isConnected), node];
    stuck.set(to, all.slice(-MAX_STUCK));
    // четверта збиває найстарішу: та падає одразу, не доживши своїх 1.6 с
    for (const x of all.slice(0, -MAX_STUCK)) for (const a of x.getAnimations()) if (a.effect?.getTiming().delay) a.currentTime = Math.max(Number(a.currentTime), STICK);
    if (still()) return void A(node.firstElementChild, [{ opacity: 0 }, { opacity: 1 }], 120);
    A(node, [{ scale: '1.25 .72' }, { scale: '1' }], { duration: 180 });
    const dx = b.left + b.width / 2 - src.left - src.width / 2, dy = b.top + b.height / 2 - src.top - src.height / 2, d = Math.hypot(dx, dy) || 1;
    A(el, [{ translate: '0 0' }, { translate: `${(5 * dx) / d}px ${(5 * dy) / d}px`, offset: 0.2 }, { translate: '0 0' }], { duration: 260, easing: SOFT });
    if (performance.now() - tuk > 400) { tuk = performance.now(); play('tuk'); }
  });
  return true;
}
