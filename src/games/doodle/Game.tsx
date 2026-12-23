// «Каляки», клієнт (docs/spec-doodle.md 3): лобі, аркуш у руках (написати, намалювати, описати), показ ланцюжків, книжка з підсумками.
// Одне дерево на телефон і десктоп: розкладку міняє CSS (doodle.css).
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { GameProps } from '../../room/game-props.ts';
import { Results, useEnding } from '../../room/Results.tsx';
import { Rail } from '../../room/Throw.tsx';
import { Av, InviteMore, Live, Nick, PHONE, Who, cls, useMedia } from '../../room/ui.tsx';
import { Fact, Hold, LobbyDock, LobbyTop, Me, PhoneDock, Seats, Seg, nickEm } from '../../room/lobby.tsx';
import { buzz } from '../../shared/audio.ts';
import { flyIn } from '../../shared/flip.ts';
import { A, EO, SPR, burst, hop, off, shake } from '../../shared/motion.ts';
import type { MemberView, RoomView, UserId } from '../../shared/protocol.ts';
import { useFresh, useSure } from '../../shared/sure.ts';
import { S } from '../../shared/strings/index.ts';
import { GAMES } from '../meta.ts';
import { COLORS, ERASER, INK_MAX, SIZES, pack, unpack, type Stroke } from './ink.ts';
import { Canvas, Drawing, Phrase, phraseSize, wordEms } from './paper.tsx';
import * as sfx from './sfx.ts';
import { actor } from './signal.ts';
import { GRACE_MS, TEXT_MAX, TEXT_MS, TIMES, type Action, type Item, type View } from './types.ts';
import './doodle.css';

const MIN = GAMES.doodle.min, MAX = GAMES.doodle.max;
type Act = (a: Action, quiet?: boolean) => Promise<string | null>;
type Ctx = { v: View; room: RoomView; me: UserId; act: Act; err: string | null; sealed: boolean; skew: number; match: string; who: (id: UserId | null | undefined) => MemberView | undefined };

export default function Game({ view: v, room, me, send, endSession, sealed = false, notice = null, skew = 0, peek, pick, arrived }: GameProps<View, Action>) {
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!err) return;
    const t = setTimeout(() => setErr(null), 3000);
    return () => clearTimeout(t);
  }, [err]);
  const act: Act = async (a, quiet) => {
    const r = await send(a);
    if (r.ok) return null;
    if (!quiet && r.code !== 'STALE' && r.code !== 'PHASE') setErr(S.dlErr[r.code] ?? S.dlFail);
    return r.code;
  };
  // хто вийшов посеред показу, лишається на своїх аркушах з тим, що було видно
  const seen = useRef(new Map<UserId, MemberView>());
  for (const m of room.members) seen.current.set(m.id, m);
  const who = (id: UserId | null | undefined) => (id ? room.members.find((m) => m.id === id) ?? seen.current.get(id) : undefined);
  const match = room.session ? `${room.session.id}:${room.session.match}` : '';
  const live = useEnding(v.phase === 'over');   // тут, а не в книжці: вона монтується вже з кінцем
  const c: Ctx = { v, room, me, act, err: err ?? notice, sealed, skew, match, who };
  const lobby = v.phase === 'setup' || !!peek;
  // аркуш у руках живе й під «← Кімната»: час скінчиться, і те, що на ньому є, здасться
  return (<>
    {lobby && <Lobby {...c} peek={peek} pick={pick} arrived={arrived} />}
    {v.phase === 'play' ? <Play key={`${match}:${v.turn}`} {...c} hide={lobby} />
      : lobby ? null
        : v.phase === 'show' ? <Show key={match} {...c} />
          : <Book {...c} live={live} endSession={endSession} />}
  </>);
}

const Err = ({ text }: { text: string | null }) => <p className="dl-err" role="status">{text}</p>;

/* ---------- лобі ---------- */

/** Аркуші з-за місць: каракулі трьох рук. */
const DECK = [
  <span className="dl-card"><svg viewBox="0 0 100 130"><path d="M50 24v18M50 88v18M9 65h18M73 65h18M21 36l13 13M66 81l13 13M79 36 66 49M34 81 21 94" /><circle cx="50" cy="65" r="19" /></svg></span>,
  <span className="dl-card"><svg viewBox="0 0 100 130"><path d="M24 62V28l18 14h16l18-14v34q0 26-26 26T24 62z" /><path d="M39 58v5M61 58v5M50 68v4M45 77q5 4 10 0M12 62l12 3M12 76l13-3M88 62l-12 3M88 76l-13-3" /></svg></span>,
  <span className="dl-card"><svg viewBox="0 0 100 130"><path d="M22 58 50 30l28 28v38H22zM12 66 50 26l38 40M43 96V74h15v22M64 38V26h9v20" /></svg></span>,
];

function Lobby({ v, room, me, act, err, who, peek, pick, arrived }: Ctx & Pick<GameProps<View, Action>, 'peek' | 'pick' | 'arrived'>) {
  const ro = v.phase !== 'setup', isHost = room.hostId === me, host = who(room.hostId), me_ = who(me), setup = isHost && !ro;
  const phone = useMedia(PHONE);
  // стіл на старті: усі, хто справді на зв’язку, до MAX; так само рахує сервер (begin)
  const short = MIN - Math.min(MAX, room.members.filter((m) => m.live).length);
  const side = peek ? <Live status={peek.status} since={peek.since} until={peek.until} lg onClick={peek.ret} />
    : short > 0 ? <InviteMore id={room.id} need={short} />
      : isHost ? <button className="btn btn--primary" type="button" onClick={() => act({ type: 'start' })}><i className="i i-play" />{S.dlStart}</button>
        : host ? <Hold av={<Who a={host.avatar} host name={host.name} />} text={S.dlStarts} name={host.name} /> : null;
  return (
    <main className="lob dl-lobby" data-game="doodle" data-phase={ro ? 'peek' : 'setup'}>
      <LobbyTop game="doodle" room={room} watchers={room.members.filter((m) => m.online && !v.seats.includes(m.id)).length} setup={setup} err={err}
        sets={<Seg label={S.dlTime} icon="edit" items={TIMES} value={v.time} text={S.dlSec} onPick={(time) => act({ type: 'pace', time })} />}>
        {!setup && <Fact icon="edit" label={`${S.dlTime}: ${S.dlSec(v.time)}`}>{S.dlSec(v.time)}</Fact>}
      </LobbyTop>
      <Seats room={room} seats={v.seats} me={me} host={room.hostId} min={MIN} ro={ro} deck={DECK} arrived={arrived} onPick={pick} />
      <LobbyDock phone={phone} me={me_ && !phone && <Me av={<Av a={me_.avatar} />} head={v.seats.includes(me) ? S.seated : S.watchingMe} />} end={side} />
      {phone && <PhoneDock>{side}</PhoneDock>}
    </main>
  );
}

/* ---------- аркуш у руках ---------- */

/** Скільки лишилось, мс (годинник сервера зведено до клієнта); перерахунок чотири рази на секунду. */
function useLeft(until: number | null, skew: number) {
  const left = () => (until ?? 0) + skew - Date.now(), [ms, set] = useState(left);
  useEffect(() => {
    const t = setInterval(() => set(left()), 250);
    return () => clearInterval(t);
  }, [until, skew]);
  return ms;
}

const store = {
  get(k: string) { try { return sessionStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { sessionStorage.setItem(k, v); } catch { /* приватний режим: чернетка живе лише в пам’яті */ } },
};
const tidy = (s: string) => s.replace(/['`ʼ‘]/g, '’').replace(/\s+/g, ' ').trim();

function Play(c: Ctx & { hide: boolean }) {
  const { v, me, act, err, sealed, skew, match, who, room, hide } = c;
  const task = v.task, kind = task?.kind ?? null, done = v.ready.includes(me);
  const key = `kb_dl:${match}:${v.turn}`;
  const [first] = useState(() => store.get(key) ?? task?.mine ?? '');
  const [strokes, setStrokes] = useState<readonly Stroke[]>(() => (kind === 'ink' ? unpack(first) : []));
  const [text, setText] = useState(kind === 'text' ? first : '');
  const [color, setColor] = useState(0), [size, setSize] = useState(1), [idea, setIdea] = useState(0), [busy, setBusy] = useState(false);
  const value = kind === 'ink' ? pack(strokes) : tidy(text), good = kind === 'ink' ? strokes.length > 0 : /[\p{L}\d]/u.test(value) && [...value].length <= TEXT_MAX;
  useEffect(() => { if (kind) store.set(key, value); }, [value]);

  const left = useLeft(v.until, skew), low = left < 10_500;
  const submit = async (open?: true) => {
    if (!good || busy || sealed) return;
    setBusy(true);
    await act({ type: 'submit', turn: v.turn, v: value, open });
    setBusy(false);
  };
  // щойно на зв’язку (і після перезавантаження): решта столу ще повертається, на їхні чернетки той самий запас
  const since = useRef(Date.now()), back = () => Date.now() - since.current < GRACE_MS;
  if (sealed) since.current = Date.now();   // у рендері: перший же знімок після обриву мусить уже знати, що зв’язок щойно повернувся
  // час скінчився: здаємо, що є; потім, як чернетки всіх долетіли, крок закриває перший, хто встиг (решті відповідь STALE)
  // (на такт пізніше за край: недомальований штрих ще лягає на аркуш). Хто щойно повернувся, здає чернетку й кроку не закриває:
  // інакше аркуші тих, хто повернеться за мить, пропали б
  useEffect(() => { if (left <= -150 && !done) void submit(back() || undefined); }, [left <= -150, Math.floor(left / 1000), done, sealed]);
  const turnToClose = left < -GRACE_MS - 200 - 350 * Math.max(0, v.seats.indexOf(me)) && !back();
  useEffect(() => { if (turnToClose && !sealed) void act({ type: 'time', turn: v.turn }, true); }, [turnToClose, turnToClose && Math.floor(left / 2000), sealed]);
  // сторінку сховали (дзвінок, інша програма): телефон може її приспати, тож те, що на аркуші, вже на сервері
  useEffect(() => {
    const f = () => { if (document.hidden && good && !done && !busy && !sealed) void act({ type: 'submit', turn: v.turn, v: value, open: true }, true); };
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  });
  useEffect(() => { if (low && left > 5000 && kind && !done) sfx.hurry(); }, [low]);

  const root = useRef<HTMLElement>(null), sheet = useRef<HTMLDivElement>(null);
  // аркуш від сусіда приїздить праворуч і лягає (і коли повернулись із кімнати)
  useLayoutEffect(() => {
    if (hide) return;
    v.step === 0 ? sfx.deal() : sfx.sheet();
    A(sheet.current, [{ transform: 'translateX(70vw) rotate(9deg)' }, { transform: 'none' }], { duration: 620, easing: SPR });
    A(root.current?.querySelector('.dl-head'), [{ opacity: 0, transform: 'translateY(-10px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: 180 });
    if (matchMedia('(hover:hover)').matches) root.current?.querySelector<HTMLElement>('.dl-field')?.focus();
  }, [hide]);
  // здано: печатка й підскок
  const was = useRef(done);
  useLayoutEffect(() => {
    if (was.current === done) return;
    was.current = done;
    if (!done) return;
    buzz(12);
    A(sheet.current, [{ transform: 'none' }, { transform: 'scale(.97)', offset: 0.3 }, { transform: 'none' }], { duration: 320, easing: EO });
    A(sheet.current?.querySelector('.dl-stamp'), [{ scale: 1.6, opacity: 0 }, { scale: 1, opacity: 1 }], { duration: 180 });
  }, [done]);

  const add = (s: Stroke) => {
    const next = [...strokes, s];
    if (pack(next).length > INK_MAX) { shake(sheet.current); setStrokes([...strokes]); return; }
    setStrokes(next);
  };
  const [sure, tapClear] = useSure(strokes.length);
  const undo = () => setStrokes(strokes.slice(0, -1));
  useEffect(() => {
    if (kind !== 'ink' || done || hide) return;
    const f = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { e.preventDefault(); undo(); } };
    addEventListener('keydown', f);
    return () => removeEventListener('keydown', f);
  });

  const label = !kind ? (v.step % 2 ? S.dlPainting : S.dlWriting) : kind === 'ink' ? S.dlDraw : task!.from === null ? S.dlWrite : S.dlGuess;
  const field = kind === 'text' && !done && (<>
    <span className="dl-mirror" aria-hidden="true">{text || S.dlField}</span>
    <textarea className="dl-field" value={text} rows={1} maxLength={TEXT_MAX} autoFocus={matchMedia('(hover:hover)').matches} enterKeyHint="done" autoComplete="off" placeholder={S.dlField} aria-label={label}
      onChange={(e) => setText(e.target.value.replace(/\n/g, ' '))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void submit(); } }} />
  </>);
  const total = v.step % 2 ? v.time * 1000 : TEXT_MS;
  const ready = <button className="btn btn--primary dl-done" type="button" disabled={!good || busy} onClick={() => submit()}><i className="i i-check" />{S.dlDone}</button>;
  const crew = (
    <ul className="dl-crew" aria-label={S.dlReady}>
      {v.seats.map((p) => { const m = who(p), ok = v.ready.includes(p); return m && (
        <li key={p} className={cls(ok && 'is-ok', !m.online && 'is-away')} aria-label={ok ? `${m.name}: ${S.dlDone}` : m.name}><Av a={m.avatar} me={p === me} vt={p} />
          <span className="dl-crew__n"><Nick name={m.name} /></span>{ok && <i className="i i-check" aria-hidden="true" />}</li>); })}
    </ul>
  );
  return (
    <main className="dl dl-play" hidden={hide} data-game={hide ? undefined : 'doodle'} data-phase={hide ? undefined : 'play'} data-kind={kind ?? 'none'} data-first={task?.from === null || undefined} data-done={done || undefined} ref={root}>
      <h1 className="sr-only" tabIndex={-1}>{GAMES.doodle.title}</h1>
      <header className="dl-head">
        <p className="dl-step num">{S.dlOf(v.step + 1, v.steps)}</p>
        <h2 className="dl-label">{label}</h2>
        {kind === 'ink' && <p className="dl-brief" style={{ '--n': task!.from!.length, '--wd': Math.max(1, ...wordEms(task!.from!)).toFixed(2) } as CSSProperties}>{task!.from}</p>}
        <span className={cls('dl-clock', low && 'is-low')} role="timer"><b className="num">{clock(left)}</b><i style={{ '--ms': `${total}ms`, '--at': `${Math.round(Math.max(0, left) - total)}ms` } as CSSProperties} key={v.until} /></span>
      </header>
      <div className={cls('dl-sheet', kind === null && 'is-none')} ref={sheet}>
        {kind === 'ink' && (done ? <Drawing ink={value} label={S.dlSheet} /> : <Canvas strokes={strokes} color={color} size={size} disabled={left <= 0} label={S.dlSheet} onStroke={add} />)}
        {kind === 'text' && task!.from !== null && <Drawing ink={task!.from} label={S.dlGuess} />}
        {kind === 'text' && task!.from === null && (
          <span className="dl-write" style={{ '--k': phraseSize(text || S.dlField, 0.7).toFixed(4) } as CSSProperties}>{done ? <Phrase text={value} h={0.7} /> : field}</span>
        )}
        {done && <b className="dl-stamp" aria-hidden="true"><span>{S.dlDone}</span></b>}
      </div>
      <div className="dl-side">
        {kind === 'ink' && !done && <div className="dl-tray">
          <span className="dl-crayons" role="radiogroup" aria-label={S.dlColor}>{COLORS.map((x, i) => (
            <button key={x} type="button" role="radio" aria-checked={color === i} aria-label={S.dlColors[i]} className={cls('dl-cr', i === ERASER && 'is-eraser')} style={{ '--c': i === ERASER ? '#ff9ab0' : x } as CSSProperties} onClick={() => setColor(i)}><i /></button>))}</span>
          <span className="dl-sizes" role="radiogroup" aria-label={S.dlSize}>{SIZES.map((_, i) => (
            <button key={i} type="button" role="radio" aria-checked={size === i} aria-label={S.dlSizes[i]} onClick={() => setSize(i)}><i style={{ '--d': `${[7, 14, 24][i]}px` } as CSSProperties} /></button>))}</span>
          <span className="dl-undo">
            <button type="button" aria-label={S.dlUndo} disabled={!strokes.length} onClick={undo}><i className="i i-undo" /></button>
            <button type="button" aria-label={sure ? S.dlClearSure : S.dlClear} className={cls(sure && 'is-sure')} disabled={!strokes.length} onClick={() => tapClear(() => setStrokes([]))}><i className="i i-trash" /></button>
          </span>
        </div>}
        {kind === 'text' && task!.from !== null && (done ? <p className="dl-said"><Phrase text={value} h={0.45} /></p> : <span className="dl-answer">{field}</span>)}
        <span className="dl-go">
          {kind === 'text' && task!.from === null && !done && <button className="btn btn--secondary" type="button" onClick={() => { setText(task!.ideas[idea % task!.ideas.length]); setIdea(idea + 1); }}><i className="i i-dice" />{S.dlIdea}</button>}
          {kind && !done && ready}
          {done && left > 1000 && <button className="btn btn--secondary" type="button" onClick={() => act({ type: 'edit', turn: v.turn })}><i className="i i-edit" />{S.dlEdit}</button>}
          {(done || !kind) && <Rail actor={actor(v)} compact />}
          <Err text={err} />
        </span>
      </div>
      {crew}
      <p className="sr-only" role="status">{label}</p>
    </main>
  );
}
const clock = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/* ---------- показ ---------- */

/** Аркуш ланцюжка: малюнок на папері або фраза на плиті кольору того, хто її написав. */
function Sheet({ x, m, big, replay, votes = 0, children }: { x: Item; m: MemberView | undefined; big?: boolean; replay?: boolean; votes?: number; children?: ReactNode }) {
  return (
    <span className={cls('dl-page', big && 'is-big', x.kind === 'text' && 'is-text')} data-c={m?.avatar.c}>
      {x.kind === 'ink' ? <Drawing ink={x.v} label={S.dlDrawing(m?.name ?? '')} replay={replay} px={big ? 1200 : 420} /> : <Phrase text={x.v} />}
      {votes > 0 && !big && <span className="dl-votes num"><i className="i i-heart" />{votes}</span>}
      {children}
    </span>
  );
}

function Show({ v, room, me, act, err, who }: Ctx) {
  const s = v.show!, last = s.items.length - 1, at = `${s.c}:${last}`;
  const [look, setLook] = useState({ at, i: last });
  if (look.at !== at) setLook({ at, i: last });   // відкрили новий аркуш: дивимось на нього
  const i = look.at === at ? look.i : last, x = s.items[i], m = who(x.by), author = who(s.by);
  const mine = s.votes[me] === i, own = x.by === me, votes = Object.keys(s.votes).filter((p) => s.votes[p] === i);
  const stage = useRef<HTMLDivElement>(null), strip = useRef<HTMLOListElement>(null), was = useRef({ at, r: null as DOMRect | null, c: s.c });
  const seen = useRef(new Set<string>());   // малюнок оживає лише вперше
  const fresh = !seen.current.has(at) && i === last;
  useLayoutEffect(() => {
    const b = was.current, big = stage.current?.querySelector('.dl-page');
    seen.current.add(at);
    if (b.at !== at) {
      sfx.sheet();
      A(big, [{ transform: 'translateX(60vw) rotate(8deg)' }, { transform: 'none' }], { duration: 560, easing: SPR });
      // попередній великий аркуш лягає у стрічку
      const thumb = b.c === s.c && b.r && strip.current?.children[last - 1]?.querySelector<HTMLElement>('.dl-page');
      if (thumb && !off()) void flyIn(thumb, b.r!, { ms: 420, arc: 24 });
    }
    was.current = { at, r: big?.getBoundingClientRect() ?? null, c: s.c };
  }, [at]);
  const heart = async (e: { currentTarget: HTMLElement }) => {
    const el = e.currentTarget;
    if (!mine) { sfx.heart(); buzz(10); hop(el, 6); burst(el, { n: 8, color: '#ff5d73', reach: 70 }); }
    if (await act({ type: 'heart', c: s.c, n: i })) shake(el);
  };
  const early = useFresh(v.turn);
  const lead = s.by === me, isHost = room.hostId === me, end = s.items.length === s.len, over = end && s.c + 1 === v.order.length;
  const next = <button className={cls('btn', lead || !author?.online ? 'btn--primary' : 'btn--secondary')} type="button" onClick={() => { if (!early()) void act({ type: 'next', turn: v.turn }); }}>{over ? S.dlFinish : end && lead ? S.dlNextChain : S.dlNext}<i className="i i-right" /></button>;
  return (
    <main className="dl dl-show" data-game="doodle" data-phase="show">
      <h1 className="sr-only" tabIndex={-1}>{GAMES.doodle.title}</h1>
      <header className="dl-head">
        <p className="dl-step num">{S.dlOf(s.c + 1, v.order.length)}</p>
        {author && <span className="dl-by" style={{ '--l': Math.max(4, nickEm(author.name)).toFixed(2) } as CSSProperties}><Av a={author.avatar} vt={author.id} /><b><Nick name={author.name} /></b></span>}
      </header>
      <ol className="dl-strip" ref={strip} style={{ '--n': s.len, '--cols': s.len < 6 ? s.len : Math.ceil(s.len / 2) } as CSSProperties}>
        {Array.from({ length: s.len }, (_, k) => { const y = s.items[k]; return <li key={`${s.c}:${k}`}>{y
          ? <button type="button" className={cls(k === i && 'is-on')} aria-pressed={k === i} aria-label={`${S.dlOf(k + 1, s.len)}: ${y.kind === 'text' ? y.v : S.dlDrawing(who(y.by)?.name ?? '')}`} onClick={() => setLook({ at, i: k })}>
              <Sheet x={y} m={who(y.by)} votes={Object.values(s.votes).filter((n) => n === k).length} /></button>
          : <i className="dl-slot" />}</li>; })}
      </ol>
      <div className="dl-stage" ref={stage}>
        <Sheet key={`${s.c}:${i}`} x={x} m={m} big replay={fresh}>
          {votes.length > 0 && <span className="dl-fans" aria-hidden="true">{votes.map((p) => { const f = who(p); return f && <Av key={p} a={f.avatar} />; })}</span>}
        </Sheet>
        <footer className="dl-sign">
          {m && <span className="dl-by"><Av a={m.avatar} /><b><Nick name={m.name} /></b></span>}
          <button className={cls('dl-heart', mine && 'is-on')} type="button" aria-pressed={mine} aria-label={`${S.dlHeart}: ${votes.length}`} disabled={own || !v.you} onClick={heart}><i className="i i-heart" /><b className="num">{votes.length}</b></button>
        </footer>
      </div>
      <footer className="dl-dock">
        {!lead && author && <Hold av={<Av a={author.avatar} />} text={S.dlShows} name={author.name} />}
        <Rail actor={x.by} compact />
        {(lead || isHost) && next}
        <Err text={err} />
      </footer>
    </main>
  );
}

/* ---------- книжка й підсумки ---------- */

function Book({ v, room, me, act, err, sealed, who, live, endSession }: Ctx & Pick<GameProps<View, Action>, 'endSession'> & { live: boolean }) {
  const o = v.over!;
  useEffect(() => { if (live) return sfx.end(300); }, [live]);
  const hearts = (p: UserId) => <span className="dl-pts num"><i className="i i-heart" />{o.hearts[p] ?? 0}</span>;
  return (
    <main className="dl dl-book" data-game="doodle" data-phase="over" data-over="">
      <h1 className="sr-only">{GAMES.doodle.title}</h1>
      <ul className="dl-chains">
        {o.book.map((chain, c) => { const a = who(v.order[c]); return chain.length > 0 && (
          <li key={c}>
            {a && <span className="dl-by"><Av a={a.avatar} /><b><Nick name={a.name} /></b></span>}
            <ol>{chain.map((x, i) => <li key={i}><Sheet x={x} m={who(x.by)} votes={Object.values(o.votes[c]).filter((n) => n === i).length} /></li>)}</ol>
          </li>); })}
      </ul>
      <Results id="dl-res" room={room} me={me} sealed={sealed} msg={err} winners={o.winners} rest={o.players.filter((p) => !o.winners.includes(p))}
        title={o.winners.length ? undefined : S.dlNobody} sub={o.winners.length ? S.dlHearts(o.hearts[o.winners[0]]) : undefined}
        of={(p) => (o.winners.length ? { pts: hearts(p) } : {})}
        back={{ label: S.dlToRoom, onClick: () => endSession() }} again={{ label: S.dlAgain, onClick: () => act({ type: 'rematch' }) }} next={endSession}
        live={live} rise={live} at={live ? 900 : 0} fly={!live} />
    </main>
  );
}
