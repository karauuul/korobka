// Змовник, клієнт: дрібне, спільне для лобі, столу й фіналу. Фішка, картка, конверт, картка на весь екран.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { GameProps } from '../../room/game-props.ts';
import type { MemberView, RoomView, UserId } from '../../shared/protocol.ts';
import { vtAv, type Anchor } from '../../room/ui.tsx';
import { upperEm } from '../../shared/fit.ts';
import { calm, cssVar } from '../../shared/flip.ts';
import { A, EIN } from '../../shared/motion.ts';
import { S } from '../../shared/strings/index.ts';
import { useTurn } from '../../shared/turn.ts';
import type { Action, View } from './types.ts';
import { cardUrl } from './ui.ts';

export type Act = (a: Action, quiet?: boolean) => Promise<string | null>;
export type Ctx = {
  v: View; room: RoomView; me: UserId; act: Act; err: string | null; notice: string | null; sealed: boolean;
  who: (id: UserId | undefined | null) => MemberView | undefined; peek?: GameProps<View, Action>['peek']; pick?: (id: UserId, at: Anchor) => void; arrived?: readonly UserId[];
  open: (o: Zoom) => void;
};
/** Картка на весь екран: що показати й чий підпис. */
export type Zoom = { card: string; caption: string; from: Element | null };

export const upper = (w: string) => w.toLocaleUpperCase('uk');

/** at: єдина фішка людини на екрані, її якір і ім’я переходу (room/ui.tsx vtAv): знак з плити лобі летить у неї. */
export function Av({ m, me, sm, at, k }: { m: MemberView; me?: boolean; sm?: boolean; at?: boolean; k?: string }) {
  return <span className={`av${me ? ' is-me' : ''}${m.online ? '' : ' is-away'}${sm ? ' av--sm' : ''}`} data-c={m.avatar.c} data-shape={m.avatar.s}
    data-pat={m.avatar.p === 'solid' ? undefined : m.avatar.p} data-k={k} aria-hidden="true" {...(at ? vtAv(m.id) : {})} />;
}

/* ---------- картка ---------- */

/** Малюнки, вже декодовані на цій сторінці: та сама картка на новому місці (з руки на стіл) стоїть лицем з першого кадру. */
const seen = new Set<string>();
/** Малюнок наперед: картка в руці не з’являється порожньою (spec 6.7 «Префетч»). */
export function preload(id: string) {
  if (seen.has(id)) return;
  const img = new Image();
  img.src = cardUrl(id);
  img.decode?.().then(() => { seen.add(id); }, () => {});
}

/**
 * Картка: лице WebP 2:3 або сорочка (вино з бурштиновим колом і паперовим обідком). Щойно картка стає відомою (id був null), вона
 * перевертається (shared/turn.ts) через delay і лише з декодованим малюнком, тож порожньої картки немає. Не вийшло за 2 с: лице з
 * «Торкнись, щоб завантажити» (spec 6.7). still: без перевороту. Ключ у React це місце на столі, а не id: інакше перевертати нічого.
 */
export function Card({ id, className, onOpen, label, delay = 0, still, k }: {
  id: string | null | undefined; className?: string; onOpen?: (el: Element) => void; label?: string; delay?: number; still?: boolean; k?: string;
}) {
  const [state, setState] = useState<{ id: string | null | undefined; ok: boolean; fail: boolean }>({ id, ok: !!id && seen.has(id), fail: false });
  const [tries, setTries] = useState(0);
  const img = useRef<HTMLImageElement>(null);
  const gate = useMemo(() => { let resolve = () => {}; const promise = new Promise<void>((r) => { resolve = r; }); return { promise, resolve }; }, [id]);   // withResolvers ще немає в iOS 17.3
  const now = state.id === id ? state : { ok: !!id && seen.has(id), fail: false };
  useLayoutEffect(() => {
    if (!id) return;
    let live = true;
    const end = (ok: boolean) => { if (ok) seen.add(id); if (live) { setState({ id, ok, fail: !ok }); gate.resolve(); } };
    const t = setTimeout(end, 2000, false);
    img.current?.decode().then(() => { clearTimeout(t); end(true); }, () => { clearTimeout(t); end(false); });
    return () => { live = false; clearTimeout(t); };
  }, [id, tries]);
  const { shown, ref } = useTurn(id ?? null, { delay, ready: gate.promise, ms: still ? 0 : undefined });
  const face = !!shown, fail = face && now.fail, name = label ?? (face ? S.dcCard : undefined);
  return (
    <span ref={ref} className={`dc-card${face ? ' is-face' : ' is-back'}${face && now.ok ? ' is-ready' : ''}${className ? ` ${className}` : ''}`} data-k={k} data-card={k && id || undefined}
      role={name && !fail && !(onOpen && face) ? 'img' : undefined} aria-label={name && !fail && !(onOpen && face) ? name : undefined}>
      <span className="dc-card__back" aria-hidden="true" />
      {id && <img key={tries} ref={img} className="dc-card__img" src={cardUrl(id)} alt="" decoding={seen.has(id) ? 'sync' : 'async'} draggable={false} />}
      {fail && <span className="dc-card__fail" aria-hidden="true">{S.dcTapLoad}</span>}
      {fail
        ? <button type="button" className="dc-card__open" aria-label={S.dcTapLoad} onClick={() => setTries((n) => n + 1)} />
        : onOpen && face && <button type="button" className="dc-card__open" aria-label={name} onClick={(e) => onOpen(e.currentTarget.parentElement!)} />}
    </span>
  );
}

/** Картка на весь екран (spec 6.6): до 80vh з підписом власника й раунду; тап, Esc чи свайп униз закривають. */
export function Viewer({ z, sealed, onClose }: { z: Zoom; sealed: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const start = useRef<number | null>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    // картка виростає з тієї, на яку тапнули
    const card = d.querySelector('.dc-zoom__card'), from = z.from?.getBoundingClientRect();
    if (card && from && !calm()) {
      const to = card.getBoundingClientRect();
      card.animate([{ transform: `translate(${from.left + from.width / 2 - (to.left + to.width / 2)}px,${from.top + from.height / 2 - (to.top + to.height / 2)}px) scale(${from.width / to.width})` }, { transform: 'none' }],
        { duration: 260, easing: cssVar('--ease-out') });
      d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: cssVar('--ease-out'), pseudoElement: '::backdrop' });
    } else card?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120 });
    return () => { if (d.open) d.close(); };
  }, []);
  const close = () => {
    const d = ref.current, card = d?.querySelector('.dc-zoom__card'), from = z.from?.getBoundingClientRect();
    if (!d || !card || calm() || !from || !z.from?.isConnected) return onClose();
    const to = card.getBoundingClientRect();
    // вихід дзеркалить вхід: картка летить назад з прискоренням, тло гасне
    d.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: EIN, pseudoElement: '::backdrop', fill: 'forwards' });
    card.animate([{ transform: 'none' }, { transform: `translate(${from.left + from.width / 2 - (to.left + to.width / 2)}px,${from.top + from.height / 2 - (to.top + to.height / 2)}px) scale(${from.width / to.width})` }],
      { duration: 180, easing: EIN, fill: 'forwards' }).finished.then(onClose, onClose);
  };
  return (
    <dialog ref={ref} className="dc-zoom" inert={sealed} aria-label={z.caption} onCancel={(e) => { e.preventDefault(); close(); }} onClick={close}
      onPointerDown={(e) => { start.current = e.clientY; }} onPointerUp={(e) => { if (start.current !== null && e.clientY - start.current > 60) close(); start.current = null; }}>
      <figure className="dc-zoom__fig">
        <span className="dc-zoom__card"><img src={cardUrl(z.card)} alt="" decoding="async" draggable={false} /></span>
        <figcaption>{z.caption}</figcaption>
      </figure>
      <button type="button" className="btn btn--secondary btn--icon dc-zoom__x" aria-label={S.dcClose}><i className="i i-close" /></button>
    </dialog>
  );
}

/* ---------- конверт (spec 6.5, v2 2.10) ---------- */

/** Кегль слова в конверті: min(40px, 260px / найширший токен у Unbounded 600); слово не розривається, фраза до 2 рядків. */
export const envelopeFont = (word: string, max = 40, width = 260) =>
  Math.min(max, width / Math.max(...upper(word).split(/\s+/u).map((t) => upperEm(t)), 0.01));

/** Конверт людини: крейда, клапан, печатка її фішкою. Знає лише, чий він: ролі сюди не передаємо, тож усі однакові. */
export function Letter({ m, at, k, i = 0 }: { m: MemberView | undefined; at?: boolean; k?: string; i?: number }) {
  return (
    <span className="dc-let" data-k={k} style={{ '--i': i } as CSSProperties} aria-hidden="true">
      <svg className="dc-let__flap" viewBox="0 0 250 160" preserveAspectRatio="none"><path d="M4 5 125 92 246 5" /></svg>
      {m && <Av m={m} at={at} />}
    </span>
  );
}

/**
 * Мій конверт, один для всіх ролей: закритий однаковий (розмір, текст, тривалості), вміст однакової форми (рядок слова й рядок ролі).
 * Утримання: pointerdown, утримання Space чи Enter, для допоміжних технологій click з detail 0 на 3 с.
 */
export function Envelope({ v, k }: { v: View; k?: string }) {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // картка зі словом виходить дзеркально входу (160 мс), а не зникає за кадр; слово лишається в DOM лише на час виходу
  const [card, setCard] = useState(false);
  const cardEl = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (open) { setCard(true); return; }
    if (!card) return;
    const a = A(cardEl.current, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-8px) scale(.96)' }], { duration: 160, easing: EIN, fill: 'forwards' });
    if (!a) return void setCard(false);
    let live = true;
    a.finished.then(() => { if (live) setCard(false); }, () => {});
    return () => { live = false; a.cancel(); };
  }, [open]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const ready = v.phase === 'play' && v.role !== 'spectator';
  const label = ready ? S.dcHold : S.dcSealed;
  const show = (on: boolean) => { if (ready) setOpen(on); };
  const word = v.word, role = v.role === 'ap' || v.role === 'detective' || v.role === 'conspirator' ? S.dcRole[v.role] : S.dcRole.player;
  return (
    <span className={`dc-env${open ? ' is-open' : ''}${ready ? '' : ' is-sealed'}`} data-k={k}>
      <button type="button" className="dc-env__btn" aria-disabled={!ready || undefined} aria-expanded={ready ? open : undefined} aria-controls="dc-env-card"
        onPointerDown={(e) => { if (!ready) return; e.currentTarget.setPointerCapture?.(e.pointerId); show(true); }}
        onPointerUp={() => show(false)} onPointerCancel={() => show(false)} onLostPointerCapture={() => show(false)}
        onKeyDown={(e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); show(true); } }}
        onKeyUp={(e) => { if (e.key === ' ' || e.key === 'Enter') show(false); }}
        onClick={(e) => {
          if (e.detail !== 0 || !ready) return;
          show(true);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => show(false), 3000);
        }}
        onContextMenu={(e) => e.preventDefault()}>
        <svg className="dc-env__flap" viewBox="0 0 132 44" preserveAspectRatio="none" aria-hidden="true"><path d="M2 3 66 27 130 3" /></svg>
        <i className="dc-env__seal" aria-hidden="true" />
        <span className="dc-env__t">{label}</span>
      </button>
      <span ref={cardEl} className={`dc-env__card${card ? ' is-on' : ''}`} id="dc-env-card" role="status" aria-live="polite">
        {card && <>
          <b className="dc-env__w" style={{ fontSize: `${word ? envelopeFont(word) : 26}px` }}>{word ? upper(word) : S.dcNoWord}</b>
          <span className="dc-env__r">{role}</span>
        </>}
      </span>
    </span>
  );
}
