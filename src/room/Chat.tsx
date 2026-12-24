// Чат і реакції столу (decisions-log 2026-12-05): кнопка в шапці з лічильником непрочитаного, віконце над грою (від 1024, його
// можна перетягнути, гра під ним не рухається) чи шторка знизу (телефон, планшет), шар над столом: реакція злітає над фішкою того, хто її
// кинув, повідомлення коротко спливає бульбашкою біля неї. Текст лише вузлами React, жодного innerHTML.
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type MouseEvent, type PointerEvent as Press, type RefObject } from 'react';
import type { GameId } from '../games/meta.ts';
import { CHAT_RAW, REACTIONS, clipChat, type Status } from '../shared/chat.ts';
import { keyAction } from '../shared/keys.ts';
import { A, EIN, EO, SPR, shake, still } from '../shared/motion.ts';
import type { Avatar } from '../shared/avatar.ts';
import type { RoomView, UserId } from '../shared/protocol.ts';
import { S } from '../shared/strings/index.ts';
import { chatState, onFx, resay, say, sendReact, setMine, setOpen, useChat, useChatOpen, useStatuses, type Row } from './chat.ts';
import { watchingOf } from './games.ts';
import { Sticker } from './Sticker.tsx';
import { get } from './store.ts';
import { PRESS, hurl } from './Throw.tsx';
import { Av, Nick, cls, useMedia, whoEl } from './ui.tsx';
import './chat.css';

export const SIDE = '(min-width: 1024px)';

/** Кнопка чату в шапці: лічильник непрочитаного (до 9+), тап відкриває й закриває панель. */
export function ChatBtn() {
  const { unread, open } = useChat();
  return (
    <button className={cls('btn btn--quiet btn--icon btn--sm chat-btn', open && 'is-on')} type="button" aria-label={S.chatAria(unread)} title={S.chat}
      aria-expanded={open} aria-controls="chat" onClick={() => setOpen(!open)}>
      <i className="i i-chat" />
      {unread > 0 && <span key={Math.min(unread, 10)} className="chat-btn__n" aria-hidden="true">{unread > 9 ? '9+' : unread}</span>}
    </button>
  );
}

/** Висота клавіатури телефона й видима висота з visualViewport: шторка стоїть над клавіатурою, розкладка під нею не стрибає.
 *  Змінні на самій панелі: на html вони перераховували б стиль усієї гри на кожен кадр, поки клавіатура їде. */
function useViewport(ref: RefObject<HTMLElement | null>, on: boolean) {
  useEffect(() => {
    const vv = window.visualViewport, el = ref.current;
    if (!vv || !on || !el) return;
    let was = '';
    const f = () => {
      const kb = Math.max(0, Math.round(document.documentElement.clientHeight - vv.height - vv.offsetTop)), vh = Math.round(vv.height);
      if (was === (was = `${kb} ${vh}`)) return;
      el.style.setProperty('--chat-kb', `${kb}px`);
      el.style.setProperty('--chat-vh', `${vh}px`);
      el.classList.toggle('is-low', vh < 280);
      el.classList.toggle('is-kb', kb > 80);
    };
    vv.addEventListener('resize', f);
    vv.addEventListener('scroll', f);
    f();
    return () => {
      vv.removeEventListener('resize', f);
      vv.removeEventListener('scroll', f);
      el.style.removeProperty('--chat-kb');
      el.style.removeProperty('--chat-vh');
      el.classList.remove('is-low', 'is-kb');
    };
  }, [on]);
}

/** Віконце тягнеться за шапку й лишається цілим у вікні; місце тримається, поки жива сторінка. Рух лише властивістю translate. */
function useDrag(ref: RefObject<HTMLElement | null>, on: boolean) {
  const at = useRef({ x: 0, y: 0 });
  const put = (x: number, y: number) => {
    const el = ref.current;
    if (!el) return;
    // offset*: місце без зсуву й без масштабу анімації відкриття
    const l = el.offsetLeft, t = el.offsetTop, m = 8;
    at.current = { x: Math.max(m - l, Math.min(innerWidth - m - el.offsetWidth - l, x)), y: Math.max(m - t, Math.min(innerHeight - m - el.offsetHeight - t, y)) };
    el.style.setProperty('--dx', `${at.current.x}px`);
    el.style.setProperty('--dy', `${at.current.y}px`);
  };
  useLayoutEffect(() => {
    if (!on) return;
    const fit = () => { if (at.current.x || at.current.y) put(at.current.x, at.current.y); };
    fit();
    addEventListener('resize', fit);
    return () => removeEventListener('resize', fit);
  }, [on]);
  return (e: Press<HTMLElement>) => {
    if (e.button || (e.target as Element).closest('button')) return;
    const h = e.currentTarget, { x, y } = at.current, dx = x - e.clientX, dy = y - e.clientY;
    const move = (m: PointerEvent) => put(m.clientX + dx, m.clientY + dy);
    const end = () => {
      h.removeEventListener('pointermove', move);
      ref.current?.classList.remove('is-drag');
    };
    h.setPointerCapture(e.pointerId);
    ref.current?.classList.add('is-drag');
    h.addEventListener('pointermove', move);
    h.addEventListener('lostpointercapture', end, { once: true });
  };
}

type Session = { game: GameId; view: unknown } | null;
/** Кнопки біля поля не забирають у нього фокус: на телефоні клавіатура не ховається після кожного повідомлення чи наліпки. */
const keep = (e: MouseEvent) => e.preventDefault();

/** Панель чату: шапка з тим, хто пише, стрічка, наліпки, поле. Живе завжди (чернетка не губиться), закрита лише виїжджає й стає
 *  inert. Enter шле, Esc закриває. actor: на кого чекає стіл (Room.tsx), клавіші 1–8 кидають наліпку в нього. */
export function ChatPanel({ room, me, session, actor }: { room: RoomView; me: UserId; session: Session; actor: UserId | null }) {
  const open = useChatOpen(), side = useMedia(SIDE);
  const ref = useRef<HTMLElement>(null);
  useViewport(ref, open);

  const drag = useDrag(ref, open && side);

  // закрили: фокус на кнопку
  useEffect(() => {
    if (!open && ref.current?.contains(document.activeElement)) document.querySelector<HTMLElement>('.chat-btn')?.focus();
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

  // статус біля моєї фішки в інших: шторка правил відкрита (клас на html, rules-sheet.ts)
  useEffect(() => {
    const root = document.documentElement, f = () => setMine('rules', root.classList.contains('is-rules-open'));
    const mo = new MutationObserver(f);
    mo.observe(root, { attributes: true, attributeFilter: ['class'] });
    f();
    return () => { mo.disconnect(); setMine('rules', false); };
  }, []);

  const aim = useRef(actor);
  aim.current = actor === me ? null : actor;
  // клавіші 1–8 кидають реакцію, не відкриваючи чату: поза полями вводу, без модифікаторів і поки не відкрита інша шторка
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      const i = '12345678'.indexOf(e.key);
      if (i < 0 || e.key.length !== 1) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), dialog') || document.querySelector('dialog:modal')) return;
      const b = chatState().open ? ref.current?.querySelectorAll<HTMLElement>('.chat__e')[i] : undefined;
      if (!b) return void sendReact(i, aim.current);
      if (!sendReact(i, aim.current, b.firstElementChild!.getBoundingClientRect())) return void shake(b);
      A(b.firstElementChild, PRESS, { duration: 320, easing: 'ease-out' });
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);

  // рядком, а не масивом: стрічка перемальовується, коли змінились глядачі, а не на кожен знімок партії
  const watch = session ? room.members.filter((m) => watchingOf(session.game, session.view, m.id)).map((m) => m.id).join(' ') : '';

  return (
    <section id="chat" ref={ref} className={cls('chat', open && 'is-open', side ? 'chat--win' : 'chat--sheet')} role="dialog" aria-label={S.chat}
      inert={!open} aria-hidden={!open || undefined}
      onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); setOpen(false); } }}>
      <header className="chat__head" onPointerDown={side ? drag : undefined}>
        <b className="chat__h">{S.chat}</b>
        <Typing room={room} />
        <button className="btn btn--quiet btn--icon btn--sm chat__x" type="button" aria-label={S.close} onClick={() => setOpen(false)}><i className="i i-close" /></button>
      </header>
      <Log me={me} watch={watch} />
      <Reacts />
      <Compose open={open} />
    </section>
  );
}

/** Хто зараз пише: фішки й три крапки в шапці панелі, тож стрічка не стрибає. */
function Typing({ room }: { room: RoomView }) {
  const st = useStatuses(), who = room.members.filter((m) => st.get(m.id) === 'typing');
  return (
    <span className="chat__typ" role="img" aria-label={who.length ? `${S.stTyping}: ${who.map((m) => m.name).join(', ')}` : undefined} hidden={!who.length}>
      {who.slice(0, 3).map((m) => <Av key={m.id} a={m.avatar} />)}<i className="chat__dots"><b /><b /><b /></i>
    </span>
  );
}

const GROUP_MS = 120_000;   // той самий автор за дві хвилини: одна група з одним ніком і часом

const Log = memo(function Log({ me, watch }: { me: UserId; watch: string }) {
  const { lines, mine, open } = useChat();
  const ref = useRef<HTMLOListElement>(null), atEnd = useRef(true), had = useRef(0);
  const [below, setBelow] = useState(-1);   // -1: стрічка внизу; інакше скільки нових під краєм
  const all = mine.length ? [...lines, ...mine] : lines;
  const last = all.at(-1);

  // новий рядок: стрічка донизу, якщо людина й так була внизу, щойно відкрила чи написала сама; інакше число на кнопці «донизу»
  useLayoutEffect(() => {
    const l = ref.current, n = lines.at(-1)?.n ?? 0, fresh = lines.filter((x) => x.n > had.current && x.by !== me).length;
    had.current = Math.max(had.current, n);
    if (!l || !open) return;
    if (atEnd.current || last?.st === 'wait') { l.scrollTop = l.scrollHeight; setBelow(-1); }
    else if (fresh) setBelow((b) => Math.max(0, b) + fresh);
  }, [lines, mine, open]);
  // відкрита стрічка завжди починається з останнього; шторка стала нижчою (клавіатура): останнє лишається видно
  useEffect(() => {
    const l = ref.current;
    if (!open || !l) return void (atEnd.current = true);
    const ro = new ResizeObserver(() => { if (atEnd.current) l.scrollTop = l.scrollHeight; });
    ro.observe(l);
    return () => ro.disconnect();
  }, [open]);

  const down = () => { const l = ref.current; l?.scrollTo({ top: l.scrollHeight, behavior: still() ? 'auto' : 'smooth' }); };
  const ids = watch.split(' ');
  return (
    <div className="chat__mid">
      <ol className="chat__log" ref={ref} role="log" aria-label={S.chatLog}
        onScroll={(e) => {
          const l = e.currentTarget, end = l.scrollHeight - l.scrollTop - l.clientHeight < 24;
          if (end === atEnd.current) return;
          atEnd.current = end;
          setBelow(end ? -1 : 0);
        }}>
        {all.map((l, i) => {
          const p = all[i - 1], q = all[i + 1];
          return <Line key={l.k} l={l} cont={!!p && p.by === l.by && l.at - p.at < GROUP_MS} tail={!q || q.by !== l.by || q.at - l.at >= GROUP_MS} me={!!l.st || l.by === me} watch={ids.includes(l.by)} />;
        })}
      </ol>
      {!all.length && <div className="chat__none" aria-hidden="true"><Sticker i={1} /><Sticker i={0} /><Sticker i={7} /></div>}
      {below >= 0 && <button className="btn btn--secondary btn--sm chat__down" type="button" aria-label={S.chatDown(below)} onMouseDown={keep} onClick={down}>
        <i className="i i-down" />{below > 0 && <span className="num" aria-hidden="true">{below > 9 ? '9+' : below}</span>}
      </button>}
    </div>
  );
});

const clock = new Intl.DateTimeFormat('uk', { hour: '2-digit', minute: '2-digit' });
/** Лише знаки емодзі (до шести): без бульбашки, великі. */
const EMOJI = /^(?:[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{FE0F}]\s?){1,6}$/u;

/** Рядок бульбашкою кольору фішки автора: чужі ліворуч з фішкою, ніком і часом на початку групи, свої праворуч лише з часом. */
const Line = memo(function Line({ l, cont, tail, me, watch }: { l: Row; cont: boolean; tail: boolean; me: boolean; watch: boolean }) {
  const text = <p className="chat__t">{l.text}</p>;
  return (
    <li className={cls('chat__l', cont && 'is-cont', tail && 'is-tail', me && 'is-me', l.live && 'is-live', l.st && `is-${l.st}`, EMOJI.test(l.text) && 'is-emoji')} data-c={l.avatar.c}>
      {!cont && <span className="chat__who">
        {!me && <b className="chat__n"><Nick name={l.name} /></b>}
        {!me && watch && <span className="chat__w"><i className="i i-eye" />{S.chatWatcher}</span>}
        <time className="chat__at num">{clock.format(l.at)}</time>
      </span>}
      {!cont && !me && <Av a={l.avatar} className="chat__av" />}
      {l.st === 'fail'
        ? <button className="chat__bub" type="button" aria-label={`${l.text}. ${S.chatResend}`} title={S.chatResend} onMouseDown={keep} onClick={(e) => { if (!resay(l.k)) shake(e.currentTarget); }}>{text}<i className="i i-retry" /></button>
        : <div className="chat__bub">{text}</div>}
    </li>
  );
});

const Reacts = memo(function Reacts() {
  // натиск: наліпка в кнопці присідає й підстрибує; тротлінг: кнопка хитає головою
  const tap = (i: number, el: HTMLElement) => {
    if (!sendReact(i)) return void shake(el);
    A(el.firstElementChild, PRESS, { duration: 320, easing: 'ease-out' });
  };
  return (
    <div className="chat__react" role="group" aria-label={S.reactions}>
      {REACTIONS.map((r, i) => (
        <button key={r} type="button" className="chat__e" aria-label={S.reactAria(r)} aria-keyshortcuts={String(i + 1)} title={`${r} · ${i + 1}`} onMouseDown={keep} onClick={(e) => tap(i, e.currentTarget)}><Sticker i={i} /></button>
      ))}
    </div>
  );
});

/** Поле зі своїм станом: літера перемальовує лише його, а не стрічку. */
const Compose = memo(function Compose({ open }: { open: boolean }) {
  const [text, setText] = useState(''), [msg, setMsg] = useState('');
  const field = useRef<HTMLInputElement>(null), idle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const typing = useCallback((on: boolean) => {
    clearTimeout(idle.current);
    setMine('typing', on);
    if (on) idle.current = setTimeout(() => setMine('typing', false), 6000);   // замовк посеред фрази: не «пише» вічно
  }, []);
  useEffect(() => () => { clearTimeout(idle.current); setMine('typing', false); }, []);
  // відкрили: на десктопі одразу в поле (на телефоні клавіатура не вискакує сама, реакції під пальцем)
  useEffect(() => {
    if (!open) typing(false);
    else if (matchMedia('(hover: hover) and (pointer: fine)').matches) field.current?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(''), 2500);
    return () => clearTimeout(t);
  }, [msg]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    if (!say(text)) return setMsg(S.chatSlow);   // зачасто: текст лишається в полі
    setText('');
    setMsg('');
    typing(false);
    if (document.activeElement !== field.current && document.activeElement?.closest('.chat__form')) field.current?.focus();   // кнопка гасне й губить фокус
  };
  return (
    <form className="chat__form" onSubmit={submit}>
      <input ref={field} className="field chat__in" value={text} onChange={(e) => { const v = clipChat(e.target.value); setText(v); typing(!!v.trim()); }} onBlur={() => typing(false)} maxLength={CHAT_RAW} placeholder={S.chatPlaceholder}
        aria-label={S.chatPlaceholder} enterKeyHint="send" autoComplete="off" />
      <button className={cls('btn btn--icon chat__send', text.trim() ? 'btn--primary' : 'btn--quiet')} type="submit" aria-label={S.chatSend} disabled={!text.trim()} onMouseDown={keep}>
        <i className="i i-send" />
      </button>
      <p className="chat__msg" role="status">{msg}</p>
    </form>
  );
});

// ---------- шар над столом ----------

type Fly = { k: number; kind: 'react' | 'line'; by: UserId; x: number; y: number; yb: number; dx: number; under: boolean; e?: number; combo?: number; burst?: boolean;
  text?: string; av?: Avatar; c?: number };
const MAX_FLY = 24;          // на весь стіл: найстаріші йдуть першими
const PER_PERSON = 4;        // реакцій однієї людини в повітрі одночасно
const REACT_MS = 1700, BUBBLE_MS = 3200;
const SPREAD = [0, -18, 18, -9, 9];
const COMBO_MS = 2500, BURST_GAP = 1200;   // та сама наліпка від будь-кого за 2.5 с: комбо ×N; іскри не частіше раз на 1.2 с

const button = () => {
  const b = document.querySelector('.chat-btn')?.getBoundingClientRect();
  return b?.width ? b : null;
};

/** Реакції й бульбашки: окремий шар поза .play (той inert і тьмяніє без зв’язку), без натисків. Кілька реакцій однієї людини
 *  розходяться віялом (SPREAD) і не лягають одна на одну; без видимої фішки реакція з міні-фішкою злітає з кнопки чату.
 *  Комбо: ту саму наліпку кидають за COMBO_MS (кілька людей чи одна серією), наступна більша з жетоном ×N і віялом іскор. */
export const TableFx = memo(function TableFx() {
  const [fly, setFly] = useState<Fly[]>([]);
  const seq = useRef(0), combo = useRef(new Map<number, { at: number; n: number; burst: number }>());
  useEffect(() => onFx((x) => {
    if (document.hidden) return;   // згорнута вкладка: не копимо польоти, що вибухнуть усі разом при поверненні
    const by = x.t === 'react' ? x.by : x.line.by;
    if (x.t === 'line' && chatState().open) return;   // рядок і так видно в панелі
    if (x.t === 'react' && x.to && hurl(x)) return;   // кинута в людину: політ до її фішки (Throw.tsx)
    const r = whoEl(by)?.getBoundingClientRect() ?? null, b = r ?? (x.t === 'react' ? button() : null);
    if (!b) return;
    const av = x.t === 'line' ? x.line.avatar : get().room?.members.find((m) => m.id === by)?.avatar;
    let n = 1, burst = false;
    if (x.t === 'react') {
      const now = performance.now(), c = combo.current.get(x.e);
      n = c && now - c.at < COMBO_MS ? c.n + 1 : 1;
      burst = n >= 2 && (!c || now - c.burst >= BURST_GAP);
      combo.current.set(x.e, { at: now, n, burst: burst ? now : c?.burst ?? 0 });
    }
    setFly((all) => {
      let next = all;
      if (x.t === 'line') next = next.filter((f) => !(f.kind === 'line' && f.by === by));   // одна бульбашка на людину
      const mine = next.filter((f) => f.kind === 'react' && f.by === by);
      if (x.t === 'react' && mine.length >= PER_PERSON) next = next.filter((f) => f !== mine[0]);
      const f: Fly = { k: ++seq.current, kind: x.t, by, x: b.left + b.width / 2, y: r ? b.top : b.bottom + 8, yb: b.bottom, under: !r, dx: x.t === 'react' ? SPREAD[mine.length % SPREAD.length] : 0,
        ...(x.t === 'react' ? { e: x.e, av: r ? undefined : av, combo: n, burst } : { text: x.line.text, c: x.line.avatar.c }) };
      return [...next, f].slice(-MAX_FLY);
    });
  }), []);
  const done = (k: number) => setFly((all) => all.filter((f) => f.k !== k));
  return (
    <div className="tfx" aria-hidden="true">
      {fly.map((f) => (f.kind === 'react' ? <Pop key={f.k} f={f} done={done} /> : <Bubble key={f.k} f={f} done={done} />))}
    </div>
  );
});

/** Реакція: наліпка вистрибує з присіданням, летить угору дугою з похитуванням і тане за 1.7 с, лише transform і opacity.
 *  З кнопки чату летить униз із фішкою. Комбо: більша, з жетоном ×N; перша в серії ще й розкидає іскри. */
function Pop({ f, done }: { f: Fly; done: (k: number) => void }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    let dead = false;
    const end = () => { if (!dead) done(f.k); };
    if (still()) {   // без руху: наліпка з’являється, стоїть і гасне, а не блимає за 120 мс
      const el = ref.current, fade = (k: Keyframe[]) => el?.animate(k, { duration: 160, fill: 'forwards' });
      fade([{ opacity: 0 }, { opacity: 1 }]);
      const t = setTimeout(() => { const o = fade([{ opacity: 1 }, { opacity: 0 }]); if (o) o.finished.then(end, end); else end(); }, REACT_MS - 160);
      return () => { dead = true; clearTimeout(t); };
    }
    const up = f.under ? 60 : -70, dx = f.dx, z = 1 + Math.min((f.combo ?? 1) - 1, 3) * 0.12;
    const a = A(ref.current, [
      { transform: `translate(${dx * 0.2}px, ${up * -0.1}px) scale(${0.3 * z}) rotate(-24deg)`, opacity: 0 },
      { transform: `translate(${dx * 0.5}px, ${up * 0.22}px) scale(${1.24 * z},${0.84 * z}) rotate(9deg)`, opacity: 1, offset: 0.12 },
      { transform: `translate(${dx * 0.75}px, ${up * 0.42}px) scale(${0.92 * z},${1.1 * z}) rotate(-6deg)`, opacity: 1, offset: 0.26 },
      { transform: `translate(${dx}px, ${up * 0.55}px) scale(${1.03 * z},${0.98 * z}) rotate(3deg)`, opacity: 1, offset: 0.42 },
      { transform: `translate(${dx}px, ${up * 0.72}px) scale(${z}) rotate(-1deg)`, opacity: 1, offset: 0.74 },
      { transform: `translate(${dx * 1.15}px, ${up}px) scale(${0.72 * z}) rotate(8deg)`, opacity: 0 },
    ], { duration: REACT_MS, easing: 'cubic-bezier(.25,.6,.35,1)', fill: 'forwards' });
    if (a) { a.finished.then(end, end); return () => { dead = true; a.cancel(); }; }
    const t = setTimeout(end, REACT_MS);
    return () => { dead = true; clearTimeout(t); };
  }, []);
  return (
    <span className={cls('tfx__at', f.av && 'tfx__at--who')} style={{ left: f.x, top: f.y } as CSSProperties}>
      {f.burst && <Burst />}
      <span ref={ref} className={cls('tfx__r', f.av && 'tfx__r--who')} data-r={REACTIONS[f.e ?? 0]}>
        {f.av && <Av a={f.av} className="tfx__av" />}<Sticker i={f.e ?? 0} className="stk tfx__e" />
        {(f.combo ?? 1) > 1 && <b className="tfx__x num">×{f.combo}</b>}
      </span>
    </span>
  );
}

/** Віяло з шести іскор знака навколо наліпки комбо: розлітаються й гаснуть за 0.55 с. */
function Burst() {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (still()) return;
    [...(ref.current?.children ?? [])].forEach((el, i) => {
      const a = (i / 6) * Math.PI * 2 - Math.PI / 2, d = 38 + (i % 2) * 10;
      A(el, [
        { transform: 'translate(0,0) scale(.4) rotate(0deg)', opacity: 1 },
        { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d}px) scale(1) rotate(${i % 2 ? 90 : -90}deg)`, opacity: 1, offset: 0.6 },
        { transform: `translate(${Math.cos(a) * d * 1.2}px, ${Math.sin(a) * d * 1.2}px) scale(.2) rotate(${i % 2 ? 140 : -140}deg)`, opacity: 0 },
      ], { duration: 550, easing: EO });   // після кінця іскру ховає CSS (opacity 0)
    });
  }, []);
  return <span ref={ref} className="tfx__burst">{Array.from({ length: 6 }, (_, i) => <i key={i} />)}</span>;
}

/** Бульбашка повідомлення над фішкою (під нею, якщо згори немає місця) у кольорі фішки автора, хвостиком до неї, ціла у вікні;
 *  вскакує пружинкою, 3.2 с, вихід дзеркалить вхід. Відкрили чат: згортається одразу (рядок уже в панелі, а стіл посунувся). */
function Bubble({ f, done }: { f: Fly; done: (k: number) => void }) {
  const ref = useRef<HTMLSpanElement>(null), open = useChatOpen();
  const [pos, setPos] = useState<{ left: number; top: number; below: boolean; tail: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth, h = el.offsetHeight, below = f.y - h - 14 < 8;
    const left = Math.round(Math.min(Math.max(8, f.x - w / 2), innerWidth - w - 8));
    setPos({ left, top: Math.round(below ? f.yb + 14 : f.y - h - 14), below, tail: Math.round(Math.min(Math.max(14, f.x - left), w - 14)) });
  }, []);
  const out = useRef(false), dy = useRef(8);   // зсув у бік фішки: під нею бульбашка ховається вгору
  const leave = () => {
    if (out.current) return;
    out.current = true;
    const a = A(ref.current, [{ transform: 'none', opacity: 1 }, { transform: `translateY(${dy.current}px) scale(.6)`, opacity: 0 }], { duration: 180, easing: EIN, fill: 'forwards' });
    if (a) a.finished.then(() => done(f.k), () => done(f.k));
    else done(f.k);
  };
  // вхід до першого кадру з позицією: інакше бульбашка на мить видна цілою, а тоді стрибає в 0
  useLayoutEffect(() => {
    if (!pos) return;
    dy.current = pos.below ? -8 : 8;
    const a = A(ref.current, [{ transform: `translateY(${dy.current}px) scale(.6)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 320, easing: SPR });
    const t = setTimeout(leave, still() ? BUBBLE_MS : BUBBLE_MS - 180);
    return () => { clearTimeout(t); if (!out.current) a?.cancel(); };
  }, [pos]);
  useEffect(() => { if (open && pos) leave(); }, [open, pos]);
  return (
    <span ref={ref} className={cls('tfx__b', pos?.below && 'is-below')} data-c={f.c}
      style={pos ? { left: pos.left, top: pos.top, '--tail': `${pos.tail}px`, transformOrigin: `${pos.tail}px ${pos.below ? '0' : '100%'}` } as CSSProperties : { left: 0, top: 0, visibility: 'hidden' }}>
      <span className="tfx__bt">{f.text}</span>
    </span>
  );
}

// ---------- статуси біля фішок ----------

/** Наліпки «читає правила» й «пише» над правим верхнім кутом фішки (decisions-log 2026-12-06). Фішки в іграх різні (Av кімнати,
 *  свої аватари ігор, місця Змовника), спільне в них лише data-who, тож шар над столом стежить за ними кадрами, поки є хоч один статус. */
export const StatusFx = memo(function StatusFx() {
  const st = useStatuses();
  const [shown, setShown] = useState<[UserId, Status, boolean][]>([]);   // [хто, що, іде геть]
  // новий статус одразу; знятий ще 260 мс доживає дзеркальним виходом
  useEffect(() => {
    setShown((cur) => {
      const next: [UserId, Status, boolean][] = [...st].map(([u, s]) => [u, s, false]);
      for (const [u, s] of cur) if (!st.has(u)) next.push([u, s, true]);   // хто вже виходить, доходить до кінця
      return next.length || cur.length ? next : cur;
    });
  }, [st]);
  useEffect(() => {
    if (!shown.some((x) => x[2])) return;
    const t = setTimeout(() => setShown((cur) => cur.filter((x) => !x[2])), still() ? 0 : 260);
    return () => clearTimeout(t);
  }, [shown]);
  const els = useRef(new Map<UserId, HTMLElement>());
  const last = useRef(new WeakMap<HTMLElement, string>());
  // фішки їздять анімаціями ігор без жодної події, тож стежимо щокадру; але спершу всі читання, потім лише змінені записи:
  // кадр без руху не чіпає стилів і не змушує перераховувати розкладку
  useLayoutEffect(() => {
    if (!shown.length) return;   // новий бейдж стає на місце в тому ж кадрі, що й з’являється
    let raf = 0;
    const place = () => {
      const at = [...els.current].map(([u, el]) => [el, whoEl(u, true)?.getBoundingClientRect()] as const);
      for (const [el, r] of at) {
        const b = r && Math.round(Math.min(24, Math.max(18, r.width * 0.42)));
        const key = r && b ? `${b} ${Math.round(r.right - b * 0.6)} ${Math.round(r.top - b * 0.45)}` : 'h';
        if (last.current.get(el) === key) continue;
        last.current.set(el, key);
        if (key === 'h') { el.style.visibility = 'hidden'; continue; }
        const [bb, x, y] = key.split(' ');
        el.style.visibility = '';
        el.style.setProperty('--b', `${bb}px`);
        el.style.transform = `translate(${x}px, ${y}px)`;
      }
      raf = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(raf);
  }, [shown]);
  return (
    <div className="tfx tfx--st" aria-hidden="true">
      {shown.map(([u, s, gone]) => (
        <span key={u} className="st-at" ref={(el) => { if (el) els.current.set(u, el); else els.current.delete(u); }}>
          <i key={s} className={cls('av-st', `av-st--${s}`, gone && 'is-out')} title={s === 'rules' ? S.stRules : S.stTyping}>{s === 'typing' && <><b /><b /><b /></>}</i>
        </span>
      ))}
    </div>
  );
});
