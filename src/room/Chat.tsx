// Чат і реакції столу (decisions-log 2026-12-05): кнопка в шапці з лічильником непрочитаного, панель праворуч (від 1024, гра
// посувається й дошку не закрито) чи шторка знизу (телефон, планшет), шар над столом: реакція злітає над фішкою того, хто її
// кинув, повідомлення коротко спливає бульбашкою біля неї. Текст лише вузлами React, жодного innerHTML.
import { memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import type { GameId } from '../games/meta.ts';
import { CHAT_RAW, REACTIONS, clipChat, type Status } from '../shared/chat.ts';
import { keyAction } from '../shared/keys.ts';
import { A, EIN, EO, SPR, shake, still } from '../shared/motion.ts';
import type { Avatar } from '../shared/avatar.ts';
import type { ChatLine, RoomView, UserId } from '../shared/protocol.ts';
import { S } from '../shared/strings/index.ts';
import { onFx, say, sendReact, setMine, setOpen, useChat, useChatOpen, useStatuses, chatState } from './chat.ts';
import { watchingOf } from './games.ts';
import { Sticker } from './Sticker.tsx';
import { get } from './store.ts';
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
      {unread > 0 && <span key={Math.min(unread, 10)} className="chat-btn__n" aria-hidden="true">{unread > 9 ? '9+' : unread}</span>}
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
const PRESS: Keyframe[] = [{ transform: 'none' }, { transform: 'scale(1.22,.8)', offset: 0.25 }, { transform: 'scale(.9,1.14) translateY(-12%)', offset: 0.55 }, { transform: 'none' }];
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

  // статус біля моєї фішки в інших: шторка правил відкрита (клас на html, rules-sheet.ts) чи пишу в поле
  useEffect(() => {
    const root = document.documentElement, f = () => setMine('rules', root.classList.contains('is-rules-open'));
    const mo = new MutationObserver(f);
    mo.observe(root, { attributes: true, attributeFilter: ['class'] });
    f();
    return () => { mo.disconnect(); setMine('rules', false); };
  }, []);
  const idle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const typing = (on: boolean) => {
    clearTimeout(idle.current);
    setMine('typing', on);
    if (on) idle.current = setTimeout(() => setMine('typing', false), 6000);   // замовк посеред фрази: не «пише» вічно
  };
  useEffect(() => () => { clearTimeout(idle.current); setMine('typing', false); }, []);
  useEffect(() => { if (!open) typing(false); }, [open]);
  // клавіші 1–8 кидають реакцію, не відкриваючи чату: поза полями вводу, без модифікаторів і поки не відкрита інша шторка
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      const i = '12345678'.indexOf(e.key);
      if (i < 0 || e.key.length !== 1) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), dialog') || document.querySelector('dialog:modal')) return;
      const b = chatState().open ? ref.current?.querySelectorAll<HTMLElement>('.chat__e')[i] : undefined;
      if (!b) return void sendReact(i);
      if (!sendReact(i)) return void shake(b);
      A(b.firstElementChild, PRESS, { duration: 320, easing: 'ease-out' });
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);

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
    if (r === 'ok') { setText((cur) => (cur.trim() === t ? '' : cur)); typing(false); }   // дописує далі: наступна літера знову «пише»
    else setMsg(r === 'slow' ? S.chatSlow : navigator.onLine === false ? S.offline : S.tryAgain);
  };
  // натиск: наліпка в кнопці присідає й підстрибує; тротлінг: кнопка хитає головою
  const tapReact = (i: number, el: HTMLElement) => {
    if (!sendReact(i)) return void shake(el);
    A(el.firstElementChild, PRESS, { duration: 320, easing: 'ease-out' });
  };
  const watcher = (id: UserId) => !!session && room.members.some((m) => m.id === id) && watchingOf(session.game, session.view, id);

  return (
    <section id="chat" ref={ref} className={cls('chat', open && 'is-open', side ? 'chat--side' : 'chat--sheet')} role="dialog" aria-label={S.chat}
      inert={!open} aria-hidden={!open || undefined}
      onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); setOpen(false); } }}>
      <header className="chat__head">
        <div className="chat__react" role="group" aria-label={S.reactions}>
          {REACTIONS.map((r, i) => (
            <button key={r} type="button" className="chat__e" aria-label={S.reactAria(r)} aria-keyshortcuts={String(i + 1)} title={`${r} · ${i + 1}`} onClick={(e) => tapReact(i, e.currentTarget)}><Sticker i={i} /></button>
          ))}
        </div>
        <button className="btn btn--secondary btn--icon btn--sm chat__x" type="button" aria-label={S.close} onClick={() => setOpen(false)}><i className="i i-close" /></button>
      </header>
      <ol className="chat__log" ref={log} role="log" aria-label={S.chatLog}
        onScroll={(e) => { const l = e.currentTarget; atEnd.current = l.scrollHeight - l.scrollTop - l.clientHeight < 24; }}>
        {lines.map((l, i) => <Line key={l.n} l={l} cont={lines[i - 1]?.by === l.by && l.at - lines[i - 1].at < 120_000} me={l.by === me} watch={watcher(l.by)} />)}
      </ol>
      <form className="chat__form" onSubmit={submit}>
        <input ref={field} className="field chat__in" value={text} onChange={(e) => { const v = clipChat(e.target.value); setText(v); typing(!!v.trim()); }} onBlur={() => typing(false)} maxLength={CHAT_RAW} placeholder={S.chatPlaceholder}
          aria-label={S.chatPlaceholder} enterKeyHint="send" autoComplete="off" />
        <button className="btn btn--secondary btn--icon chat__send" type="submit" aria-label={S.chatSend} disabled={!text.trim()} aria-busy={busy || undefined}>
          <i className="i i-send" />
        </button>
        <p className="chat__msg" role="status">{msg}</p>
      </form>
    </section>
  );
}

/** Рядок бульбашкою в кольорі фішки автора: чужі ліворуч з фішкою й ніком на початку групи, свої праворуч без них. */
function Line({ l, cont, me, watch }: { l: ChatLine; cont: boolean; me: boolean; watch: boolean }) {
  return (
    <li className={cls('chat__l', cont && 'is-cont', me && 'is-me')} data-c={l.avatar.c}>
      {!me && (cont ? <i className="chat__gap" /> : <Av a={l.avatar} className="chat__av" />)}
      <div className="chat__bub">
        {!cont && !me && <span className="chat__who">
          <b className="chat__n"><Nick name={l.name} /></b>
          {watch && <span className="chat__w"><i className="i i-eye" />{S.chatWatcher}</span>}
        </span>}
        <p className="chat__t">{l.text}</p>
      </div>
    </li>
  );
}

// ---------- шар над столом ----------

type Fly = { k: number; kind: 'react' | 'line'; by: UserId; x: number; y: number; yb: number; dx: number; under: boolean; e?: number; combo?: number; burst?: boolean;
  text?: string; av?: Avatar; c?: number };
const MAX_FLY = 24;          // на весь стіл: найстаріші йдуть першими
const PER_PERSON = 4;        // реакцій однієї людини в повітрі одночасно
const REACT_MS = 1700, BUBBLE_MS = 3200;
const SPREAD = [0, -18, 18, -9, 9];
const COMBO_MS = 2500, BURST_GAP = 1200;   // та сама наліпка від будь-кого за 2.5 с: комбо ×N; іскри не частіше раз на 1.2 с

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
 *  розходяться віялом (SPREAD) і не лягають одна на одну; без видимої фішки реакція з міні-фішкою злітає з кнопки чату.
 *  Комбо: ту саму наліпку кидають за COMBO_MS (кілька людей чи одна серією), наступна більша з жетоном ×N і віялом іскор. */
export const TableFx = memo(function TableFx() {
  const [fly, setFly] = useState<Fly[]>([]);
  const seq = useRef(0), combo = useRef(new Map<number, { at: number; n: number; burst: number }>());
  useEffect(() => onFx((x) => {
    if (document.hidden) return;   // згорнута вкладка: не копимо польоти, що вибухнуть усі разом при поверненні
    const by = x.t === 'react' ? x.by : x.line.by;
    if (x.t === 'line' && chatState().open) return;   // рядок і так видно в панелі
    const r = anchorOf(by), b = r ?? (x.t === 'react' ? button() : null);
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

/** Перша видима фішка людини на екрані (data-who), будь-якого розміру; під панеллю чату не ховаємо: наліпка над нею й так видна. */
function chipOf(id: UserId): DOMRect | null {
  for (const el of document.querySelectorAll<HTMLElement>(`[data-who="${CSS.escape(id)}"]`)) {
    const r = el.getBoundingClientRect();
    if (r.width && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth) return r;
  }
  return null;
}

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
      const at = [...els.current].map(([u, el]) => [el, chipOf(u)] as const);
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
