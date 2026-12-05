// Чат і реакції столу (decisions-log 2026-12-05): кнопка в шапці з лічильником непрочитаного, панель праворуч (від 1024, гра
// посувається й дошку не закрито) чи шторка знизу (телефон, планшет), шар над столом: реакція злітає над фішкою того, хто її
// кинув, повідомлення коротко спливає бульбашкою біля неї. Текст лише вузлами React, жодного innerHTML.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import type { GameId } from '../games/meta.ts';
import { CHAT_RAW, REACTIONS, clipChat } from '../shared/chat.ts';
import { keyAction } from '../shared/keys.ts';
import { A, EO, shake, still } from '../shared/motion.ts';
import type { Avatar } from '../shared/avatar.ts';
import type { ChatLine, RoomView, UserId } from '../shared/protocol.ts';
import { S } from '../shared/strings/index.ts';
import { onFx, say, sendReact, setOpen, useChat, chatState } from './chat.ts';
import { watchingOf } from './games.ts';
import { Av, Nick, cls, useMedia } from './ui.tsx';
import './chat.css';

export const SIDE = '(min-width: 1024px)';

/** Кнопка чату в шапці: лічильник непрочитаного (до 9+), тап відкриває й закриває панель. */
export function ChatBtn() {
  const { unread, open } = useChat();
  return (
    <button className={cls('btn btn--secondary btn--icon btn--sm chat-btn', open && 'is-on')} type="button" aria-label={S.chatAria(unread)} title={S.chat}
      aria-expanded={open} aria-controls="chat" onClick={() => setOpen(!open)}>
      <i className="i i-chat" />
      {unread > 0 && <span className="chat-btn__n" aria-hidden="true">{unread > 9 ? '9+' : unread}</span>}
    </button>
  );
}

/** Висота клавіатури телефона й видима висота з visualViewport: шторка стоїть над клавіатурою, розкладка під нею не стрибає. */
function useViewport(on: boolean) {
  useEffect(() => {
    const vv = window.visualViewport, root = document.documentElement.style;
    if (!vv || !on) return;
    const f = () => {
      root.setProperty('--chat-kb', `${Math.max(0, Math.round(document.documentElement.clientHeight - vv.height - vv.offsetTop))}px`);
      root.setProperty('--chat-vh', `${Math.round(vv.height)}px`);
    };
    vv.addEventListener('resize', f);
    vv.addEventListener('scroll', f);
    f();
    return () => {
      vv.removeEventListener('resize', f);
      vv.removeEventListener('scroll', f);
      root.removeProperty('--chat-kb');
      root.removeProperty('--chat-vh');
    };
  }, [on]);
}

type Session = { game: GameId; view: unknown } | null;

/** Панель чату: реакції, лог, поле. Живе завжди (чернетка не губиться), закрита лише виїжджає й стає inert. Enter шле, Esc закриває. */
export function ChatPanel({ room, me, session }: { room: RoomView; me: UserId; session: Session }) {
  const { lines, open } = useChat();
  const side = useMedia(SIDE);
  const [text, setText] = useState(''), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false);
  const ref = useRef<HTMLElement>(null), log = useRef<HTMLOListElement>(null), field = useRef<HTMLInputElement>(null);
  useViewport(open && !side);

  // від 1024 гра посувається вліво на ширину панелі: дошка не під панеллю
  // Ширина гри змінилась без зміни вікна: те, що гра міряє на resize (пігулка ходу, кегль плиток), міряє наново
  useLayoutEffect(() => {
    const root = document.documentElement, was = root.classList.contains('chat-side');
    root.classList.toggle('chat-side', open && side);
    if (was !== (open && side)) dispatchEvent(new Event('resize'));
    return () => root.classList.remove('chat-side');
  }, [open, side]);

  // відкрили: на десктопі одразу в поле (на телефоні клавіатура не вискакує сама, реакції під пальцем); закрили: фокус на кнопку
  useEffect(() => {
    if (open) {
      if (matchMedia('(hover: hover) and (pointer: fine)').matches) field.current?.focus({ preventScroll: true });
      return;
    }
    if (ref.current?.contains(document.activeElement)) document.querySelector<HTMLElement>('.chat-btn')?.focus();
  }, [open]);

  // Esc закриває й поза полем, якщо поверх немає модального dialog (той закривається сам)
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => {
      if (e.defaultPrevented || keyAction(e) !== 'close' || document.querySelector('dialog:modal')) return;
      setOpen(false);
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [open]);

  // новий рядок: лог донизу, якщо людина й так була внизу (чи це щойно відкрите)
  const atEnd = useRef(true);
  useLayoutEffect(() => {
    const l = log.current;
    if (l && (atEnd.current || lines.at(-1)?.by === me)) l.scrollTop = l.scrollHeight;
  }, [lines, open]);

  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(''), 2500);
    return () => clearTimeout(t);
  }, [msg]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    const r = await say(t);
    setBusy(false);
    // поки чекали відповіді, людина могла писати далі: чистимо лише те, що пішло
    if (r === 'ok') setText((cur) => (cur.trim() === t ? '' : cur));
    else setMsg(r === 'slow' ? S.chatSlow : navigator.onLine === false ? S.offline : S.tryAgain);
  };
  const tapReact = (i: number, el: HTMLElement) => { if (!sendReact(i)) shake(el); };
  const watcher = (id: UserId) => !!session && room.members.some((m) => m.id === id) && watchingOf(session.game, session.view, id);

  return (
    <section id="chat" ref={ref} className={cls('chat', open && 'is-open', side ? 'chat--side' : 'chat--sheet')} role="dialog" aria-label={S.chat}
      inert={!open} aria-hidden={!open || undefined}
      onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); setOpen(false); } }}>
      <header className="chat__head">
        <div className="chat__react" role="group" aria-label={S.reactions}>
          {REACTIONS.map((r, i) => (
            <button key={r} type="button" className="chat__e" aria-label={S.reactAria(r)} onClick={(e) => tapReact(i, e.currentTarget)}>{r}</button>
          ))}
        </div>
        <button className="btn btn--secondary btn--icon btn--sm chat__x" type="button" aria-label={S.close} onClick={() => setOpen(false)}><i className="i i-close" /></button>
      </header>
      <ol className="chat__log" ref={log} role="log" aria-label={S.chatLog}
        onScroll={(e) => { const l = e.currentTarget; atEnd.current = l.scrollHeight - l.scrollTop - l.clientHeight < 24; }}>
        {lines.map((l, i) => <Line key={l.n} l={l} cont={lines[i - 1]?.by === l.by && l.at - lines[i - 1].at < 120_000} me={l.by === me} watch={watcher(l.by)} />)}
      </ol>
      <form className="chat__form" onSubmit={submit}>
        <input ref={field} className="field chat__in" value={text} onChange={(e) => setText(clipChat(e.target.value))} maxLength={CHAT_RAW} placeholder={S.chatPlaceholder}
          aria-label={S.chatPlaceholder} enterKeyHint="send" autoComplete="off" />
        <button className="btn btn--secondary btn--icon chat__send" type="submit" aria-label={S.chatSend} disabled={!text.trim()} aria-busy={busy || undefined}>
          <i className="i i-send" />
        </button>
        <p className="chat__msg" role="status">{msg}</p>
      </form>
    </section>
  );
}

function Line({ l, cont, me, watch }: { l: ChatLine; cont: boolean; me: boolean; watch: boolean }) {
  return (
    <li className={cls('chat__l', cont && 'is-cont', me && 'is-me')}>
      {!cont && <span className="chat__who">
        <Av a={l.avatar} className="chat__av" />
        <b className="chat__n"><Nick name={l.name} /></b>
        {watch && <span className="chat__w"><i className="i i-eye" />{S.chatWatcher}</span>}
      </span>}
      <p className="chat__t">{l.text}</p>
    </li>
  );
}

// ---------- шар над столом ----------

type Fly = { k: number; kind: 'react' | 'line'; by: UserId; x: number; y: number; yb: number; dx: number; under: boolean; emoji?: string; text?: string; av?: Avatar; at?: boolean };
const MAX_FLY = 24;          // на весь стіл: найстаріші йдуть першими
const PER_PERSON = 4;        // реакцій однієї людини в повітрі одночасно
const REACT_MS = 1500, BUBBLE_MS = 3200;
const SPREAD = [0, -18, 18, -9, 9];

/** Де зараз фішка людини: її єдиний аватар на екрані (vtAv, data-who), видимий і не під панеллю чату чи аркушем. */
function anchorOf(id: UserId): DOMRect | null {
  for (const el of document.querySelectorAll<HTMLElement>(`[data-who="${CSS.escape(id)}"]`)) {
    const r = el.getBoundingClientRect();
    if (!r.width || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (top && top.closest('.chat, dialog, .res')) continue;
    return r;
  }
  return null;
}
const button = () => {
  const b = document.querySelector('.chat-btn')?.getBoundingClientRect();
  return b?.width ? b : null;
};

/** Реакції й бульбашки: окремий шар поза .play (той inert і тьмяніє без зв’язку), без натисків. Кілька реакцій однієї людини
 *  розходяться віялом (SPREAD) і не лягають одна на одну; без видимої фішки реакція з міні-фішкою злітає з кнопки чату. */
export function TableFx({ room }: { room: RoomView }) {
  const [fly, setFly] = useState<Fly[]>([]);
  const seq = useRef(0), members = useRef(room.members);
  members.current = room.members;
  useEffect(() => onFx((x) => {
    const by = x.t === 'react' ? x.by : x.line.by;
    if (x.t === 'line' && chatState().open) return;   // рядок і так видно в панелі
    const r = anchorOf(by), b = r ?? (x.t === 'react' ? button() : null);
    if (!b) return;
    const av = x.t === 'line' ? x.line.avatar : members.current.find((m) => m.id === by)?.avatar;
    setFly((all) => {
      let next = all;
      if (x.t === 'line') next = next.filter((f) => !(f.kind === 'line' && f.by === by));   // одна бульбашка на людину
      const mine = next.filter((f) => f.kind === 'react' && f.by === by);
      if (x.t === 'react' && mine.length >= PER_PERSON) next = next.filter((f) => f !== mine[0]);
      const f: Fly = { k: ++seq.current, kind: x.t, by, x: b.left + b.width / 2, y: r ? b.top : b.bottom + 8, yb: b.bottom, under: !r, dx: x.t === 'react' ? SPREAD[mine.length % SPREAD.length] : 0,
        ...(x.t === 'react' ? { emoji: REACTIONS[x.e], av: r ? undefined : av } : { text: x.line.text }) };
      return [...next, f].slice(-MAX_FLY);
    });
  }), []);
  const done = (k: number) => setFly((all) => all.filter((f) => f.k !== k));
  return (
    <div className="tfx" aria-hidden="true">
      {fly.map((f) => (f.kind === 'react' ? <Pop key={f.k} f={f} done={done} /> : <Bubble key={f.k} f={f} done={done} />))}
    </div>
  );
}

/** Реакція: вискакує, підноситься й тане за 1.5 с, лише transform і opacity. З кнопки чату летить униз-ліворуч із фішкою. */
function Pop({ f, done }: { f: Fly; done: (k: number) => void }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const up = f.under ? 56 : -64, dx = f.dx;
    const a = A(ref.current, [
      { transform: `translate(${dx * 0.3}px, 0) scale(.4)`, opacity: 0 },
      { transform: `translate(${dx * 0.7}px, ${up * 0.3}px) scale(1.12)`, opacity: 1, offset: 0.16 },
      { transform: `translate(${dx}px, ${up * 0.55}px) scale(1)`, opacity: 1, offset: 0.6 },
      { transform: `translate(${dx}px, ${up}px) scale(.92)`, opacity: 0 },
    ], { duration: REACT_MS, easing: EO, fill: 'forwards' });
    const end = () => done(f.k);
    if (a) a.finished.then(end, end);
    else { const t = setTimeout(end, REACT_MS); return () => clearTimeout(t); }
  }, []);
  return (
    <span ref={ref} className={cls('tfx__r', f.av && 'tfx__r--who')} style={{ left: f.x, top: f.y } as CSSProperties}>
      {f.av && <Av a={f.av} className="tfx__av" />}<span className="tfx__e">{f.emoji}</span>
    </span>
  );
}

/** Бульбашка повідомлення над фішкою (під нею, якщо згори немає місця), ціла у вікні; 3.2 с, вихід дзеркалить вхід. */
function Bubble({ f, done }: { f: Fly; done: (k: number) => void }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; below: boolean } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth, h = el.offsetHeight, below = f.y - h - 10 < 8;
    setPos({ left: Math.round(Math.min(Math.max(8, f.x - w / 2), innerWidth - w - 8)), top: Math.round(below ? f.yb + 10 : f.y - h - 10), below });
  }, []);
  useEffect(() => {
    if (!pos) return;
    const el = ref.current, from = `translateY(${pos.below ? -6 : 6}px) scale(.92)`;
    const kf = [{ transform: from, opacity: 0 }, { transform: 'none', opacity: 1 }];
    A(el, kf, { duration: 200, easing: EO });
    const t = setTimeout(() => {
      const a = A(el, [...kf].reverse(), { duration: 200, easing: EO, fill: 'forwards' });
      if (a) a.finished.then(() => done(f.k), () => done(f.k));
      else done(f.k);
    }, still() ? BUBBLE_MS : BUBBLE_MS - 200);
    return () => clearTimeout(t);
  }, [pos]);
  return (
    <span ref={ref} className={cls('tfx__b', pos?.below && 'is-below')} style={pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, visibility: 'hidden' }}>
      {f.text}
    </span>
  );
}
