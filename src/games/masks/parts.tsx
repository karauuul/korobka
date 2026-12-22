// Дрібне Балу масок: фішка, гаманець, двобічна картка, годинник до півночі, стос скарбнички, відлік.
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { who as whoAt, vtAv } from '../../room/ui.tsx';
import { posterPx } from '../../shared/fit.ts';
import type { MemberView, UserId } from '../../shared/protocol.ts';
import { S } from '../../shared/strings/index.ts';
import { useTurn } from '../../shared/turn.ts';
import { ART } from './art.ts';
import { MaskSvg } from './svg.tsx';
import type { Mask, View } from './types.ts';

export type Who = (id: UserId | undefined | null) => MemberView | undefined;
export const name = (m: Mask) => S.mkMask[m];

/** vt: єдина фішка людини на екрані; true дає й ім’я переходу, false лише якір (room/ui.tsx who). */
export function Av({ m, me, vt }: { m: MemberView; me?: boolean; vt?: boolean }) {
  return <span className={`av${me ? ' is-me' : ''}${m.online ? '' : ' is-away'}`} data-c={m.avatar.c} data-shape={m.avatar.s}
    data-pat={m.avatar.p === 'solid' ? undefined : m.avatar.p} {...(vt ? vtAv(m.id) : vt === false ? whoAt(m.id) : {})} />;
}
export function Badged({ m, me, host, vt }: { m: MemberView; me?: boolean; host?: boolean; vt?: boolean }) {
  return (
    <span className="av-wrap">
      <Av m={m} me={me} vt={vt} />
      {host && <span className="host" role="img" aria-label={S.hostTitle(m.name)}><i className="i i-crown" /></span>}
    </span>
  );
}
export function Purse({ n, cls = '' }: { n: number; cls?: string }) {
  return <span className={`mk-purse ${cls}`} role="img" aria-label={S.mkCoins(n)}><i className="mk-coin" aria-hidden="true" /><b className="num">{n}</b></span>;
}

/** Картка маски, справжня двобічна: face null це сорочка. Нова сторона приходить переворотом (shared/turn.ts), тож усе, що видає маску
 *  (малюнок, тло, data-m), малюється з shown, а не з face. delay: коли їй перевертатись; named: ширина картки, тоді на лиці ще й ім’я. */
export function Card({ face, cls = '', label, delay = 0, named = 0, ms }: { face: Mask | null; cls?: string; label?: string; delay?: number; named?: number; ms?: number }) {
  const { shown, ref } = useTurn(face, { delay, ms });
  return (
    <span ref={ref} className={`mk-card${shown ? ' is-face' : ''}${named ? ' is-named' : ''} ${cls}`} data-m={shown ?? undefined}
      style={shown ? { '--mk-bg': ART[shown].bg, '--mk-edge': ART[shown].edge } as CSSProperties : undefined} role={label ? 'img' : undefined} aria-label={label}>
      <span className="mk-card__f">
        <MaskSvg m={shown ?? 'back'} />
        {named > 0 && shown && <b className="mk-card__n" data-ink={shown === 'raven' || undefined} style={{ fontSize: posterPx(name(shown), named * 0.84, named * 0.17) }}>{name(shown)}</b>}
      </span>
    </span>
  );
}

/** Відлік до deadline (годинник сервера + skew): «0:09». */
function useLeft(deadline: number, skew: number, total: number) {
  const left = () => Math.max(0, Math.ceil(Math.min(total, deadline + skew - Date.now()) / 1000));
  const [s, set] = useState(left);
  useEffect(() => {
    set(left());
    const t = setInterval(() => set(left()), 250);
    return () => clearInterval(t);
  }, [deadline, skew]);
  return s;
}
export function Timer({ deadline, skew, total }: { deadline: number; skew: number; total: number }) {
  const s = useLeft(deadline, skew, total);
  const bar = useRef<HTMLElement>(null);
  // смужка тане від залишку до нуля одним рухом (transform), без щосекундних стрибків
  useLayoutEffect(() => {
    const ms = Math.max(0, deadline + skew - Date.now());
    const from = Math.min(1, ms / total);
    const a = bar.current?.animate([{ transform: `scaleX(${from})` }, { transform: 'scaleX(0)' }], { duration: ms, easing: 'linear', fill: 'forwards' });
    return () => a?.cancel();
  }, [deadline, skew, total]);
  return <span className="mk-timer" role="timer"><span className="mk-timer__bar"><i ref={bar} /></span><b className="num">0:{String(s).padStart(2, '0')}</b></span>;
}

/* ---------- годинник ---------- */

type Clocked = Pick<View, 'clock' | 'step' | 'limit'>;
/** Хвилини балу від півночі до півночі: від 20:00 чи 22:00 до 24:00 за limit ходів, кроком 5. */
export const minutesOf = (v: Clocked) => {
  const start = v.clock * 60, len = (24 - v.clock) * 60;
  return start + Math.min(len, Math.floor((v.step / Math.max(1, v.limit)) * len / 5) * 5);
};
export const clockOf = (v: Clocked) => {
  const m = minutesOf(v);
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
const TICKS = Array.from({ length: 12 }, (_, i) => i);

/** Циферблат: стрілки й сектор до дванадцятої лише обертаються (transform). Сектор це півколо від годинної стрілки, обрізане лівою
 *  половиною: від восьмої вечора до півночі він завжди вужчий за пів циферблата. Остання чверть балу помаранчева. */
export function Dial({ v }: { v: Clocked }) {
  const m = minutesOf(v), id = useId(), left = (1440 - m) / ((24 - v.clock) * 60);
  const turn = (deg: number): CSSProperties => ({ transform: `rotate(${deg}deg)` });
  return (
    <svg className="mk-dial__svg" viewBox="0 0 200 204" aria-hidden="true">
      <clipPath id={id}><rect x="0" y="0" width="100" height="200" /></clipPath>
      <circle cx="100" cy="104" r="100" fill="#150e29" />
      <circle cx="100" cy="100" r="100" fill="#3b2a63" />
      <circle cx="100" cy="100" r="92" fill="#2a1d4b" />
      <g className="mk-dial__in">
        <g clipPath={`url(#${id})`}><path className={`mk-hand mk-sector${left <= 0.25 ? ' is-late' : ''}`} style={turn(m / 2)} d="M100 100V12A88 88 0 0 1 100 188Z" /></g>
        {TICKS.map((i) => <path key={i} d={i % 3 ? 'M100 20V14' : 'M100 26V14'} transform={`rotate(${i * 30} 100 100)`} stroke={i ? '#8b78bd' : '#fff'} strokeWidth={i % 3 ? 1.6 : 3.2} strokeLinecap="round" />)}
        <path className="mk-hand" style={turn(m / 2)} d="M100 100V52" stroke="#f3f1ec" strokeWidth="10" strokeLinecap="round" />
        <path className="mk-hand" style={turn(m * 6)} d="M100 100V26" stroke="#f3f1ec" strokeWidth="6" strokeLinecap="round" />
        <circle className="mk-hub" cx="100" cy="100" r="9" fill="#ff6b3d" />
      </g>
    </svg>
  );
}

/** Скарбничка: стос монет до восьми й число. */
export function Pot({ n }: { n: number }) {
  return (
    <>
      <span className="mk-stack" aria-hidden="true">{Array.from({ length: Math.min(8, n) }, (_, i) => <i key={i} style={{ '--i': i } as CSSProperties} />)}</span>
      {n > 0 && <b className="num mk-pot__n">{n}</b>}
    </>
  );
}
