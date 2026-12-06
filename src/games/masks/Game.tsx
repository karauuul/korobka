// Бал масок: лобі (це кімната), стіл, док дій і підсумки (docs/spec-masks.md 6). Порт мови agent/design/v6: фішки, кнопки, лице над гранню.
// Рух лише transform і opacity (shared/motion.ts). Події логу анімуються один раз, лише нові записи цього з’єднання.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import type { GameProps } from '../../room/game-props.ts';
import { GamePick } from '../../room/pick.tsx';
import { SOON } from '../../room/games.ts';
import { InviteMore, Live, Nick, SoonTile, anchorOf, menuable, roomShort, vtAv } from '../../room/ui.tsx';
import { pickup } from '../../shared/fly.ts';
import { openRules, plainClick } from '../../shared/rules.ts';
import { A, EO, SPR, still } from '../../shared/motion.ts';
import type { MemberView, RoomView, UserId } from '../../shared/protocol.ts';
import { S } from '../../shared/strings/index.ts';
import { GAMES } from '../meta.ts';
import { sfx } from './sfx.ts';
import { MaskFan, MaskSvg } from './svg.tsx';
import { ART } from './art.ts';
import { CLOCKS, MAX_SEATS, MIN_SEATS, type Action, type LogEntry, type Mask, type Move, type Spot, type View } from './types.ts';
import './masks.css';

const media = (q: string) => (typeof matchMedia === 'function' ? matchMedia(q) : null);
const PHONE = media('(max-width: 767px)');
const onPhone = (f: () => void) => {
  PHONE?.addEventListener('change', f);
  return () => PHONE?.removeEventListener('change', f);
};
const usePhone = () => useSyncExternalStore(onPhone, () => PHONE?.matches ?? false);
/** Планшет стоячи: стіл вужчий за висоту, тож місця діляться навпіл, як на телефоні, і картки ростуть з ширини (masks.css). */
const TALL = media('(min-width: 768px) and (max-width: 1023px) and (orientation: portrait)');
const onTall = (f: () => void) => {
  TALL?.addEventListener('change', f);
  return () => TALL?.removeEventListener('change', f);
};
const useTall = () => useSyncExternalStore(onTall, () => TALL?.matches ?? false);

type Act = (a: Action, quiet?: boolean) => Promise<string | null>;
type Who = (id: UserId | undefined | null) => MemberView | undefined;
type Ctx = { v: View; room: RoomView; me: UserId; act: Act; who: Who; phone: boolean; err: string | null; sealed: boolean; skew: number };

const isChair = (x: Spot) => x.startsWith('#');
/** Відкриття заявників: крок між переворотами й пауза перед вердиктом (мс). */
const REV_STEP = 450, REV_HOLD = 350;
const name = (m: Mask) => S.mkMask[m];

export default function Game({ view: v, room, me, send, sealed = false, notice = null, peek, pick, skew = 0 }: GameProps<View, Action>) {
  const phone = usePhone();
  const [err, setErr] = useState<string | null>(null);
  useLayoutEffect(() => pickup(document.querySelector<HTMLElement>('.mk-art') ?? document.querySelector<HTMLElement>('.mk-stage')), []);
  useEffect(() => {
    if (!err) return;
    const t = setTimeout(() => setErr(null), 3000);
    return () => clearTimeout(t);
  }, [err]);
  const act: Act = async (a, quiet) => {
    const r = await send(a);
    if (r.ok) return null;
    if (!quiet && r.code !== 'STALE' && r.code !== 'PHASE') setErr(S.mkErr[r.code] ?? S.mkFail);
    return r.code;
  };
  const who: Who = (id) => (id ? room.members.find((m) => m.id === id) : undefined);
  const c: Ctx = { v, room, me, act, who, phone, err: err ?? notice, sealed, skew };
  return v.phase === 'setup' || peek ? <Lobby c={c} peek={peek} pick={pick} /> : <Table c={c} />;
}

/* ---------- дрібне ---------- */

function Av({ m, me, vt }: { m: MemberView; me?: boolean; vt?: boolean }) {
  return <span className={`av${me ? ' is-me' : ''}${m.online ? '' : ' is-away'}`} data-c={m.avatar.c} data-shape={m.avatar.s}
    data-pat={m.avatar.p === 'solid' ? undefined : m.avatar.p} {...(vt ? vtAv(m.id) : {})} />;
}
function Badged({ m, me, host, vt }: { m: MemberView; me?: boolean; host?: boolean; vt?: boolean }) {
  return (
    <span className="av-wrap">
      <Av m={m} me={me} vt={vt} />
      {host && <span className="host" role="img" aria-label={S.hostTitle(m.name)}><i className="i i-crown" /></span>}
    </span>
  );
}
const Coin = () => <i className="mk-coin" aria-hidden="true" />;
function Purse({ n, cls = '' }: { n: number; cls?: string }) {
  return <span className={`mk-purse ${cls}`} role="img" aria-label={S.mkCoins(n)}><Coin /><b className="num">{n}</b></span>;
}
/** Картка маски: лицем донизу (back) чи догори. lift: піднята (справжній власник), x: самозванець. */
function Card({ face, cls = '', label }: { face: Mask | null; cls?: string; label?: string }) {
  // переворот в обидва боки: лицем угору його несе CSS (mk-flip на .is-face), назад сорочкою той самий оберт дзеркально
  const el = useRef<HTMLSpanElement>(null), was = useRef(face);
  useLayoutEffect(() => {
    if (was.current && !face) A(el.current?.firstElementChild, [{ transform: 'perspective(600px) rotateY(-90deg)' }, { transform: 'none' }], { duration: 380, easing: EO });
    was.current = face;
  }, [face]);
  return (
    <span ref={el} className={`mk-card${face ? ' is-face' : ''} ${cls}`} data-m={face ?? undefined} style={face ? { '--mk-bg': ART[face].bg, '--mk-edge': ART[face].edge } as CSSProperties : undefined}
      role={label ? 'img' : undefined} aria-label={label}>
      <span className="mk-card__f"><MaskSvg m={face ?? 'back'} /></span>
    </span>
  );
}
/** Відлік до deadline (годинник сервера + skew): «0:09». */
function useLeft(deadline: number | null, skew: number) {
  const left = () => (deadline === null ? 0 : Math.max(0, Math.ceil((deadline + skew - Date.now()) / 1000)));
  const [s, set] = useState(left);
  useEffect(() => {
    set(left());
    if (deadline === null) return;
    const t = setInterval(() => set(left()), 250);
    return () => clearInterval(t);
  }, [deadline, skew]);
  return s;
}
function Timer({ deadline, skew, total }: { deadline: number; skew: number; total: number }) {
  const s = useLeft(deadline, skew);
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
/** Годинник балу: від 20:00 чи 22:00 до півночі за limit ходів. */
const clockOf = (v: View) => {
  const start = v.clock * 60, len = (24 - v.clock) * 60, m = Math.min(len, Math.floor((v.step / Math.max(1, v.limit)) * len / 5) * 5) + start;
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
const Rules = () => (
  <a className="btn btn--secondary btn--sm" href="/rules/masks" aria-label={S.rulesAria('masks')}
    onClick={(e) => { if (!plainClick(e)) return; e.preventDefault(); openRules('masks', e.currentTarget); }}>
    <i className="i i-rules" />{S.rules}
  </a>
);

/* ---------- лобі: кімната з підготовкою ---------- */

function Lobby({ c, peek, pick }: { c: Ctx; peek: GameProps<View, Action>['peek']; pick?: (id: UserId, at: ReturnType<typeof anchorOf>) => void }) {
  const { v, room, me, act, who, phone, err } = c;
  const ro = v.phase !== 'setup';
  const isHost = room.hostId === me, host = who(room.hostId);
  const seated = v.seats.filter((p) => who(p));
  const live = seated.filter((p) => who(p)?.live);
  const watchers = room.members.filter((m) => m.online && !v.seats.includes(m.id));
  const mine = v.seats.includes(me);
  const need = MIN_SEATS - live.length;
  const canPick = (p: UserId) => !!pick && (!ro || menuable(room, me, p));
  const start = (
    <button className="btn btn--primary" type="button" disabled={need > 0} onClick={() => act({ type: 'start' })}>
      {need <= 0 && <i className="i i-play" />}{need > 0 ? S.mkNeed(need) : S.mkStart}
    </button>
  );
  const hold = host && <span className="hold"><Badged m={host} host /><span className="hold__t">{S.mkStarts} {host.name}</span></span>;
  // людей у кімнаті бракує: головна дія кличе друзів, а не вимкнена кнопка
  const more = roomShort(room, MIN_SEATS), lead = more > 0 ? <InviteMore id={room.id} need={more} /> : isHost ? start : hold;
  // сісти можна лише з вільного місця «Сісти за стіл»: друге «Сісти» в доці дублювало його (скрін власника 06.12, Змовник)
  const seatBtn = !ro && mine && <button className="btn btn--secondary" type="button" onClick={() => act({ type: 'seat', sit: false })}><i className="i i-eye" />{S.mkStand}</button>;
  const clock = isHost && !ro
    ? <span className="mk-seg" role="radiogroup" aria-label={S.mkClock}><i className="i i-clock" aria-hidden="true" />{CLOCKS.map((t) => (
        <button key={t} type="button" role="radio" aria-checked={v.clock === t} className={v.clock === t ? 'is-on' : undefined} onClick={() => act({ type: 'clock', start: t })}>{t}:00</button>
      ))}</span>
    : <span role="img" aria-label={`${S.mkClock}: ${v.clock}:00`}><i className="i i-clock" />{v.clock}:00</span>;
  const me_ = who(me);
  return (
    <main className="mk-lobby" data-phase={ro ? 'peek' : 'setup'}>
      <section className="mk-band" aria-labelledby="mk-title">
        <div className="gtitle"><h1 className="band__title" id="mk-title" tabIndex={-1}>{GAMES.masks.title}</h1><GamePick game="masks" host={isHost && !ro} /></div>
        <div className="meta">
          <span><i className="i i-users" />{S.gamePlayers('masks')}</span>
          <span><i className="i i-timer" />{S.cnMinutes(GAMES.masks.minutes)}</span>
          {watchers.length > 0 && <span><i className="i i-eye" />{S.watching(watchers.length)}</span>}
          <Rules />
          {clock}
        </div>
        {err && <p className="mk-err" role="status">{err}</p>}
      </section>
      {!phone && SOON.length > 0 && <div className="mk-soon">{SOON.map((id) => <SoonTile key={id} game={id} />)}</div>}
      <MaskFan className="mk-art" />
      <section className="mk-seats" aria-labelledby="mk-seats">
        <h2 className="mk-h2" id="mk-seats">{S.mkPlayers}<span className="num">{seated.length} / {MAX_SEATS}</span></h2>
        <ul className="mk-places">
          {seated.map((p) => {
            const m = who(p)!;
            const body = <>
              <Badged m={m} me={p === me} host={p === room.hostId} vt />
              <span className="mk-place__n"><span className="mk-nm"><Nick name={m.name} /></span>{p === me && <span className="pill-me">{S.you}</span>}</span>
              <span className="mk-place__s">{m.online ? <span className="mk-cup" role="img" aria-label={S.winsN(m.wins)}><i className="i i-cup" />{m.wins}</span> : S.away}</span>
            </>;
            return <li key={p}>{canPick(p)
              ? <button className="mk-place" type="button" aria-haspopup="dialog" aria-label={S.mkPlayerMenu(m.name)} onClick={(e) => pick!(p, anchorOf(e.currentTarget))}>{body}</button>
              : <div className="mk-place">{body}</div>}</li>;
          })}
          {!ro && !mine && v.seats.length < MAX_SEATS && (
            <li><button className="mk-place mk-place--free" type="button" onClick={() => act({ type: 'seat', sit: true })}>
              <span className="mk-slot"><i className="i i-plus" /></span><span className="mk-place__n">{S.mkJoin}</span>
            </button></li>
          )}
          {Array.from({ length: Math.max(0, MIN_SEATS - seated.length - (!ro && !mine ? 1 : 0)) }, (_, i) => (
            <li key={`e${i}`} aria-hidden="true"><div className="mk-place mk-place--free is-need"><span className="mk-slot" /></div></li>
          ))}
        </ul>
      </section>
      {watchers.length > 0 && (
        <section className="mk-watch" aria-label={S.mkStand}>
          <ul>{watchers.map((m) => <li key={m.id}>{pick && canPick(m.id)
            ? <button className="who" type="button" aria-haspopup="dialog" aria-label={S.mkPlayerMenu(m.name)} onClick={(e) => pick(m.id, anchorOf(e.currentTarget))}><Av m={m} me={m.id === me} vt /><span><Nick name={m.name} /></span></button>
            : <span className="who"><Av m={m} me={m.id === me} vt /><span><Nick name={m.name} /></span></span>}</li>)}</ul>
        </section>
      )}
      <footer className="mk-ldock">
        {me_ && <span className="mk-ldock__me"><Av m={me_} /><b>{mine ? S.mkPlayers : S.mkStand}</b></span>}
        {seatBtn}
        <span className="mk-sp" />
        {!phone && (peek ? <Live status={peek.status} since={peek.since} until={peek.until} lg onClick={peek.ret} /> : lead)}
      </footer>
      {phone && <div className="dock"><div className="dock__in">{peek ? <Live status={peek.status} since={peek.since} until={peek.until} lg onClick={peek.ret} /> : lead}</div></div>}
    </main>
  );
}

/* ---------- стіл ---------- */

type Pos = { x: number; y: number };
/** Місце: лівий верхній кут коробки місця; up: верхній ряд (підпис над карткою, картка до столу). */
type Seat = Pos & { up: boolean };
/** Розміри зі стилю (@property у masks.css віддає px): стіл, місце, картка. */
type Box = { w: number; h: number; sw: number; sh: number; cw: number; phone: boolean; half: boolean };

/** Місця за столом: стільці вплетені між гравцями (той самий порядок у всіх), далі коло повернуте так, що я внизу посередині. */
function spotsOf(v: View, me: UserId): Spot[] {
  const n = v.seats.length, k = v.chairs.length, out: Spot[] = [];
  v.seats.forEach((p, i) => {
    out.push(p);
    for (let j = 0; j < k; j++) if (Math.floor(((j + 1) * n) / (k + 1)) === i + 1) out.push(v.chairs[j]);
  });
  for (const ch of v.chairs) if (!out.includes(ch)) out.push(ch);
  const at = out.indexOf(me);
  return at > 0 ? [...out.slice(at), ...out.slice(0, at)] : out;
}
/** Ряд унизу: на десктопі завжди троє (я посередині), решта вгорі; на телефоні й планшеті стоячи навпіл. */
const lowOf = (n: number, half: boolean) => (half ? Math.ceil(n / 2) : Math.min(3, n));
/** Розкладка двома рядами над і під плитою столу, за годинниковою стрілкою від мене (внизу посередині). */
function layout(n: number, b: Box): Seat[] {
  const idx = Array.from({ length: n }, (_, i) => { const a = Math.PI / 2 + (2 * Math.PI * i) / n; return { i, x: Math.cos(a), y: Math.sin(a) }; });
  const byY = [...idx].sort((p, q) => q.y - p.y || p.i - q.i), low = lowOf(n, b.half);
  const bottom = byY.slice(0, low).sort((p, q) => p.x - q.x), top = byY.slice(low).sort((p, q) => p.x - q.x);
  const out: Seat[] = Array(n);
  const row = (r: typeof idx, y: number, up: boolean) => {
    const slot = b.w / r.length;
    r.forEach((p, j) => { out[p.i] = { x: slot * j + (slot - b.sw) / 2, y, up }; });
  };
  row(top, 0, !b.phone);
  row(bottom, b.h - b.sh, false);
  return out;
}
/** Центр картки місця: у верхньому ряду десктопа картка внизу коробки, біля столу. */
const cardAt = (p: Seat, b: Box): Pos => ({ x: p.x + b.sw / 2, y: p.up ? p.y + b.sh - (b.cw * 2) / 3 : p.y + (b.cw * 2) / 3 });

type Flash = Record<Spot, { mask: Mask; until: number }>;
type Fly = { id: number; from: Pos; to: Pos; delay: number };

function Table({ c }: { c: Ctx }) {
  const { v, room, me, act, who, phone, skew } = c;
  const tall = useTall();
  const stage = useRef<HTMLDivElement>(null), felt = useRef<HTMLDivElement>(null), potRef = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => {
      const cs = getComputedStyle(el), px = (k: string, d: number) => parseFloat(cs.getPropertyValue(k)) || d;
      const phone = PHONE?.matches ?? false;
      setBox({ w: el.clientWidth, h: el.clientHeight, sw: px('--sw', 108), sh: px('--sh', 166), cw: px('--cw', 72), phone, half: phone || (TALL?.matches ?? false) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const spots = useMemo(() => spotsOf(v, me), [v.seats.join(), v.chairs.join(), me]);
  const pos = useMemo(() => (box ? layout(spots.length, box) : []), [box, spots.length]);
  const at = (x: Spot): Seat | null => { const i = spots.indexOf(x); return i >= 0 && pos[i] ? pos[i] : null; };
  const center = (): Pos => (box ? { x: box.w / 2, y: box.h / 2 } : { x: 0, y: 0 });

  // вибір цілі: обмін (свій хід) чи сила (Лис, Заєць, Ворон, Сова)
  const [mode, setMode] = useState<null | 'swap' | 'claim' | 'guess'>(null);
  const [target, setTarget] = useState<Spot | null>(null);
  useEffect(() => { setMode(null); setTarget(null); }, [v.turn, v.phase]);
  const myTurn = v.phase === 'turn' && v.active === me;
  const myPower = v.phase === 'power' && v.power?.owner === me ? v.power : null;
  const choosing: 'spot' | 'player' | null = myTurn && mode === 'swap' ? 'spot' : myPower && !(myPower.need === 'guess' && target) ? (myPower.need === 'spot' ? 'spot' : 'player') : null;
  const choose = (x: Spot) => {
    if (myTurn && mode === 'swap') return void act({ type: 'under', turn: v.turn, target: x });
    if (!myPower) return;
    if (myPower.need === 'guess') { setTarget(x); setMode('guess'); return; }
    void act({ type: 'power', turn: v.turn, target: x, guess: null });
  };

  // події логу: лише нові записи цього з’єднання; перший знімок лише запам’ятовується
  const seen = useRef<number | null>(null);
  const [flash, setFlash] = useState<Flash>({});
  const [eyes, setEyes] = useState<Record<Spot, number>>({});
  const [flies, setFlies] = useState<Fly[]>([]);
  const [dance, setDance] = useState(0);
  // відкриття заявників наживо: по одній масці з кроком REV_STEP, тим, хто заперечив, спершу, тому, хто оголосив, останнім;
  // вердикт (обідки, «Справжній» / «Самозванець») лише після останнього перевороту й паузи. Перший знімок показує все одразу
  const [rev, setRev] = useState<{ step: number; judged: boolean }>({ step: Infinity, judged: true });
  const revT = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => revT.current.forEach(clearTimeout), []);
  const flyId = useRef(0);
  const purse = (p: Move['from']): Pos | null => {
    if (p === 'pot' || p === 'bank') {
      const s = stage.current?.getBoundingClientRect(), r = (p === 'pot' ? potRef.current : felt.current)?.getBoundingClientRect();
      if (!s || !r) return center();
      return p === 'pot' ? { x: r.left - s.left + r.width / 2, y: r.top - s.top + r.height / 2 } : { x: r.left - s.left + r.width / 2, y: r.top - s.top + 8 };
    }
    // гаманець місця з розмітки: де він у ряду, вирішує стиль
    const s = stage.current?.getBoundingClientRect(), r = stage.current?.querySelector(`.mk-spot[data-spot="${CSS.escape(p)}"] .mk-purse`)?.getBoundingClientRect();
    if (s && r) return { x: r.left - s.left + r.width / 2, y: r.top - s.top + r.height / 2 };
    const q = at(p);
    return q && box ? { x: q.x + box.sw / 2, y: q.up ? q.y + 12 : q.y + box.sh - 12 } : null;
  };
  useEffect(() => {
    const last = v.log.length ? v.log[v.log.length - 1].n : 0;
    if (seen.current === null || last < seen.current) { seen.current = last; return; }
    const fresh = v.log.filter((e) => e.n > seen.current!);
    seen.current = last;
    const now = Date.now();
    let wait = 0;
    for (const e of fresh) handle(e);
    function handle(e: LogEntry) {
      switch (e.kind) {
        case 'peek':
          if (e.by === me && v.mine) { setFlash((f) => ({ ...f, [me]: { mask: v.mine!, until: now + 2400 } })); }
          else setEyes((x) => ({ ...x, [e.by]: now }));
          return;
        case 'power':
          if (e.mask === 'fox' && e.by === me && v.peek) setFlash((f) => ({ ...f, [v.peek!.spot]: { mask: v.peek!.mask, until: now + 2600 } }));
          else if (e.mask === 'fox' && e.target) setEyes((x) => ({ ...x, [e.target!]: now }));
          return;
        case 'reveal': {
          const n = e.spots.length;
          revT.current.forEach(clearTimeout);
          if (still()) { sfx.reveal(); setRev({ step: Infinity, judged: true }); wait = 420; return; }
          setRev({ step: 0, judged: false });
          sfx.reveal();
          const judge = (n - 1) * REV_STEP + 380 + REV_HOLD;
          revT.current = [
            ...Array.from({ length: n - 1 }, (_, k) => setTimeout(() => setRev((r) => ({ ...r, step: k + 1 })), (k + 1) * REV_STEP)),
            setTimeout(() => { setRev({ step: Infinity, judged: true }); sfx.stamp(); }, judge),
          ];
          wait = judge + 300;   // дукати летять після печатки
          return;
        }
        case 'polonaise': setDance(now); return;
        case 'over': sfx.end(); return;
        case 'coins': {
          const fl: Fly[] = [];
          for (const m of e.moves) {
            const a = purse(m.from), b = purse(m.to);
            if (!a || !b) continue;
            for (let i = 0; i < Math.min(m.n, 4); i++) fl.push({ id: ++flyId.current, from: a, to: b, delay: wait + fl.length * 70 });
          }
          if (fl.length) setFlies((f) => [...f, ...fl]);
          return;
        }
        default:
      }
    }
  }, [v.log]);
  useEffect(() => {
    const keys = Object.keys(flash);
    if (!keys.length) return;
    const next = Math.min(...keys.map((k) => flash[k].until)) - Date.now();
    const t = setTimeout(() => setFlash((f) => Object.fromEntries(Object.entries(f).filter(([, x]) => x.until > Date.now() + 20))), Math.max(0, next));
    return () => clearTimeout(t);
  }, [flash]);

  // вікно заперечення й показ закриваються за часом дією будь-кого: спершу той, кого це стосується, за мить решта
  useEffect(() => {
    if (v.deadline === null || (v.phase !== 'claim' && v.phase !== 'show')) return;
    const first = v.phase === 'claim' ? v.claim?.by === me : room.hostId === me;
    const ms = v.deadline + skew - Date.now() + (first ? 150 : 1500 + Math.random() * 1000);
    // годинник клієнта трохи розійшовся з сервером: TOO_EARLY, тоді ще раз за мить (до п’яти спроб); STALE означає, що вже закрив хтось інший
    let t: ReturnType<typeof setTimeout>, tries = 0;
    const fire = () => void act(v.phase === 'claim' ? { type: 'close', turn: v.turn } : { type: 'flip', turn: v.turn }, true).then((code) => {
      if (code === 'TOO_EARLY' && ++tries < 5) t = setTimeout(fire, 700);
    });
    t = setTimeout(fire, Math.max(0, ms));
    return () => clearTimeout(t);
  }, [v.phase, v.turn, v.deadline, skew]);

  // черга відкриття: shown іде [той, хто оголосив, ...ті, хто заперечив]; відкриваємо заперечників спершу
  const revOrder = (x: Spot) => { const i = v.reveal?.shown.findIndex((r) => r.spot === x) ?? -1; return i < 0 ? -1 : i === 0 ? v.reveal!.shown.length - 1 : i - 1; };
  const waiting = (x: Spot) => { const k = revOrder(x); return k >= 0 && k > rev.step; };
  const faceOf = (x: Spot): Mask | null => waiting(x) ? null : v.faces?.[x] ?? v.reveal?.shown.find((r) => r.spot === x)?.mask ?? flash[x]?.mask ?? null;
  const under = v.under, cxy = center();
  const actorId = v.phase === 'under' ? under?.by : v.phase === 'power' ? v.power?.owner : v.phase === 'claim' ? v.claim?.by : v.active;
  const cardW = box?.cw ?? 60;

  return (
    <main className="mk" data-phase={v.phase}>
      <h1 className="sr-only" tabIndex={-1}>{GAMES.masks.title}</h1>
      <div className={`mk-stage${choosing ? ' is-choosing' : ''}`} ref={stage} data-n={spots.length} style={{ '--k': spots.length - lowOf(spots.length, tall) } as CSSProperties}>
        <div className="mk-felt" ref={felt}>
          <div className="mk-well">
            <div className="mk-felt__top">
              <span className="mk-clock" role="img" aria-label={S.mkClockAria(clockOf(v))}><i className="i i-clock" /><b className="num">{clockOf(v)}</b></span>
              <span className="mk-pot" ref={potRef} role="img" aria-label={`${S.mkPot}: ${S.mkCoins(v.pot)}`}><i className="mk-pot__g" /><b className="num">{v.pot}</b></span>
            </div>
            <Center c={c} pending={!rev.judged} />
          </div>
        </div>
        {box && spots.map((x, i) => {
          const p = pos[i];
          if (!p) return null;
          const m = isChair(x) ? null : who(x);
          const u = under && (under.by === x || under.target === x);
          // під стіл: обидві маски з’їжджають до центру столу й кружляють; рух однаковий у всіх, хоч би що вирішив той, хто міняє
          const cc = cardAt(p, box);
          const dx = u ? cxy.x + (under!.by === x ? -cardW * 0.55 : cardW * 0.55) - cc.x : 0;
          // телефон: нижче центру, годинник і скарбничка над ними; десктоп: посередині смуги між годинником і скарбничкою
          const dy = u ? cxy.y + (box.phone ? cardW * 1.25 : 0) - cc.y : 0;
          const r = rev.judged ? v.reveal?.shown.find((s) => s.spot === x) : undefined;
          const st: CSSProperties = { transform: `translate(${p.x}px,${p.y}px)`, '--ux': `${dx}px`, '--uy': `${dy}px` } as CSSProperties;
          const can = choosing === 'spot' ? x !== me : choosing === 'player' ? !isChair(x) && x !== me : false;
          const answered = v.phase === 'claim' && v.claim && !isChair(x) ? v.claim.answers[x] : undefined;
          const label = isChair(x) ? S.mkChair : m?.name ?? '';
          const inner = <>
            <span className={`mk-spot__card${u ? ' is-under' : ''}${u && under!.by === x ? ' is-by' : ''}`}>
              <Card face={faceOf(x)} cls={`${r ? (r.spot === v.reveal?.owner ? 'is-true' : 'is-false') : ''}`} />
              {x === me && v.mine && !faceOf(x) && <span className="mk-know" role="img" aria-label={`${S.mkMine}: ${name(v.mine)}`}><MaskSvg m={v.mine} /></span>}
              {eyes[x] && <i key={eyes[x]} className="i i-eye mk-eye" aria-hidden="true" />}
            </span>
            {m ? <span className="mk-spot__lab">
              <span className="mk-spot__who"><Av m={m} /><span className="mk-spot__n"><Nick name={m.name} /></span></span>
              <Purse n={v.coins[x] ?? 0} />
            </span> : isChair(x) && <span className="mk-spot__lab is-chair"><span className="mk-spot__chair" aria-hidden="true" /></span>}
            {answered !== undefined && <span className={`mk-said${answered ? ' is-yes' : ''}`}>{answered ? S.mkItsMe : S.mkPass}</span>}
            {v.phase === 'show' && v.ready.includes(x) && <i className="i i-check mk-ok" aria-hidden="true" />}
            {r && <span className={`mk-said ${r.spot === v.reveal?.owner ? 'is-true' : 'is-false'}`}>{r.spot === v.reveal?.owner ? S.mkTrue : S.mkImpostor}</span>}
          </>;
          const cls = `mk-spot${p.up ? ' is-up' : ''}${x === actorId ? ' is-active' : ''}${x === me ? ' is-me' : ''}${isChair(x) ? ' is-chair' : ''}${can ? ' is-can' : ''}${m && !m.online ? ' is-away' : ''}`;
          return can
            ? <button key={x} type="button" className={cls} style={st} data-spot={x} aria-label={label} onClick={() => choose(x)}>{inner}</button>
            : <div key={x} className={cls} style={st} data-spot={x} aria-label={label} role="group"><Dance at={dance} from={cardAt(pos[(i - 1 + spots.length) % spots.length], box)} to={cc} chair={isChair(x)}>{inner}</Dance></div>;
        })}
        <div className="mk-flies" aria-hidden="true">{flies.map((f) => <Flyer key={f.id} f={f} done={() => setFlies((xs) => xs.filter((y) => y.id !== f.id))} />)}</div>
      </div>
      <Dock c={c} mode={mode} setMode={setMode} target={target} setTarget={setTarget} />
      {v.phase === 'over' && <Results c={c} />}
    </main>
  );
}

/** Полонез: картка гравця прилітає з попереднього місця. Ключ at перезапускає рух. */
function Dance({ at, from, to, chair, children }: { at: number; from?: Pos; to: Pos; chair: boolean; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!at || chair || !from || Date.now() - at > 500) return;
    A(ref.current?.querySelector('.mk-card'), [{ transform: `translate(${from.x - to.x}px,${from.y - to.y}px) rotate(-8deg)` }, { transform: 'none' }], { duration: 300, easing: EO });
  }, [at]);
  return <span className="mk-dance" ref={ref}>{children}</span>;
}

function Flyer({ f, done }: { f: Fly; done: () => void }) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || still()) return done();
    const dx = f.to.x - f.from.x, dy = f.to.y - f.from.y;
    const a = el.animate([
      { transform: `translate(${f.from.x}px,${f.from.y}px) scale(.6)`, opacity: 0 },
      { transform: `translate(${f.from.x + dx * 0.5}px,${f.from.y + dy * 0.5 - 28}px) scale(1.05)`, opacity: 1, offset: 0.5 },
      { transform: `translate(${f.to.x}px,${f.to.y}px) scale(.8)`, opacity: 0.2 },
    ], { duration: 300 + Math.min(200, Math.hypot(dx, dy) / 3), delay: f.delay, easing: EO, fill: 'both' });
    a.finished.then(done, done);
    return () => a.cancel();
  }, []);
  return <i className="mk-coin mk-fly" ref={ref} />;
}

/** Центр столу: оголошення з таймером, відкриття, сила, підглянуте Лисом, показ. */
function Center({ c, pending }: { c: Ctx; pending: boolean }) {
  const { v, me, who, skew } = c;
  const nick = (id: UserId | null | undefined) => (id ? who(id)?.name ?? '' : '');
  if (v.phase === 'show') return <div className="mk-mid"><span className="mk-mid__t">{S.mkShow}</span>{v.deadline !== null && <Timer deadline={v.deadline} skew={skew} total={15_000} />}</div>;
  if (v.phase === 'claim' && v.claim) {
    const cl = v.claim, m = who(cl.by), yes = Object.keys(cl.answers).filter((p) => cl.answers[p]);
    return (
      <div className="mk-mid mk-mid--claim" key={`c${v.turn}`}>
        <Card face={cl.mask} cls="mk-mid__card" label={name(cl.mask)} />
        <div className="mk-mid__side">
          <span className="mk-mid__say">{m && <Av m={m} me={cl.by === me} />}<b>{name(cl.mask)}</b></span>
          {yes.length > 0 && <span className="mk-mid__yes">{yes.map((p) => { const w = who(p); return w && <Av key={p} m={w} me={p === me} />; })}</span>}
          <Timer deadline={cl.deadline} skew={skew} total={12_000} />
        </div>
      </div>
    );
  }
  if (v.phase === 'under' && v.under) {
    const m = who(v.under.by);
    return <div className="mk-mid mk-mid--under"><span className="mk-mid__t">{m && <Av m={m} me={v.under.by === me} />}{S.mkUnder}</span></div>;
  }
  // останнє оголошення цього ходу: відкриття (якщо заперечили) чи сила без відкриття
  const lastPower = [...v.log].reverse().find((e) => e.kind === 'power' || e.kind === 'turn');
  if (v.peek && lastPower?.kind === 'power') {
    return <div className="mk-mid mk-mid--peek"><Card face={v.peek.mask} cls="mk-mid__card" label={name(v.peek.mask)} /><div className="mk-mid__side"><span className="mk-mid__say"><i className="i i-eye" /><b>{name(v.peek.mask)}</b></span></div></div>;
  }
  if (v.reveal || v.power || lastPower?.kind === 'power') {
    const pw = v.power ?? (lastPower?.kind === 'power' ? lastPower : null);
    const claimed = v.reveal?.claimed ?? (pw && 'claimed' in pw ? pw.claimed : null);
    if (!claimed) return <div className="mk-mid" />;
    const owner = v.reveal ? v.reveal.owner : pw && ('owner' in pw ? pw.owner : pw.by);
    const o = owner ? who(owner) : undefined;
    const lp = lastPower?.kind === 'power' ? lastPower : null;
    // маски ще відкриваються: справжнього не називаємо раніше за обідки на столі
    if (v.reveal && pending) return (
      <div className="mk-mid mk-mid--done" key={`d${v.turn}`}>
        <Card face={claimed} cls="mk-mid__card" label={name(claimed)} />
        <div className="mk-mid__side"><i className="spark spark--load" aria-hidden="true" /></div>
      </div>
    );
    return (
      <div className="mk-mid mk-mid--done" key={`d${v.turn}`}>
        <Card face={claimed} cls="mk-mid__card" label={name(claimed)} />
        <div className="mk-mid__side">
          <span className="mk-mid__say">{o ? <Av m={o} me={owner === me} /> : <i className="i i-close" />}<b>{o ? nick(owner) : S.mkNobody}</b></span>
          {pw && pw.mask !== claimed && <span className="mk-mid__echo"><MaskSvg m={pw.mask} /><b>{name(pw.mask)}</b></span>}
          {lp?.mask === 'owl' && lp.guess && <span className={`mk-mid__echo ${lp.hit ? 'is-hit' : 'is-miss'}`}><MaskSvg m={lp.guess} /><b>{lp.hit ? S.mkHit : S.mkMiss}</b></span>}
        </div>
      </div>
    );
  }
  const a = who(v.active);
  return <div className="mk-mid">{a && <span className="mk-mid__t mk-mid__turn"><Av m={a} me={v.active === me} />{v.active === me ? S.mkMyTurn : <Nick name={a.name} />}</span>}</div>;
}

/* ---------- док дій ---------- */

function Dock({ c, mode, setMode, target, setTarget }: { c: Ctx; mode: null | 'swap' | 'claim' | 'guess'; setMode: (m: null | 'swap' | 'claim' | 'guess') => void;
  target: Spot | null; setTarget: (x: Spot | null) => void }) {
  const { v, me, act, who, err } = c;
  const seated = v.me;
  const turn = v.turn;
  let acts: ReactNode = null, fan: ReactNode = null;
  const cancel = <button className="btn btn--secondary btn--icon" type="button" aria-label={S.mkCancel} onClick={() => { setMode(null); setTarget(null); }}><i className="i i-close" /></button>;
  const holdOf = (id: UserId | null | undefined, text: ReactNode) => { const m = who(id); return <span className="hold mk-hold">{m && <Badged m={m} />}<span className="hold__t">{text}</span></span>; };
  const pickMask = (ms: Mask[], on: (m: Mask) => void) => (
    <div className="mk-fan" role="group">{ms.map((m) => (
      <button key={m} type="button" className="mk-fan__b" onClick={() => on(m)}><Card face={m} /><span>{name(m)}</span></button>
    ))}</div>
  );

  if (v.phase === 'show') {
    acts = seated && !v.ready.includes(me)
      ? <button className="btn btn--primary" type="button" onClick={() => act({ type: 'ready' })}><i className="i i-check" />{S.mkReady}</button>
      : <span className="hold mk-hold"><i className="i i-check" /><span className="hold__t num">{v.ready.length} / {v.seats.length}</span></span>;
  } else if (v.phase === 'turn' && v.active === me) {
    if (mode === 'claim') {
      fan = pickMask(v.masks, (m) => { setMode(null); void act({ type: 'claim', turn, mask: m }); });
      acts = <>{cancel}<span className="mk-dock__t">{S.mkClaim}</span></>;
    } else if (mode === 'swap') {
      acts = <>{cancel}<span className="mk-dock__t"><i className="i i-swap" />{S.mkSwap}</span></>;
    } else {
      acts = <>
        <button className="btn btn--secondary" type="button" onClick={() => act({ type: 'peek', turn })}><i className="i i-eye" />{S.mkPeek}</button>
        <button className="btn btn--secondary" type="button" onClick={() => setMode('swap')}><i className="i i-swap" />{S.mkSwap}</button>
        <button className="btn btn--primary" type="button" disabled={v.firstRound} onClick={() => setMode('claim')}>{S.mkClaim}</button>
      </>;
    }
  } else if (v.phase === 'turn') {
    acts = holdOf(v.active, <>{S.mkTurnOf('')}<b><Nick name={who(v.active)?.name ?? ''} /></b></>);
  } else if (v.phase === 'under' && v.under?.by === me) {
    acts = <>
      <button className="btn btn--secondary" type="button" onClick={() => act({ type: 'swap', turn, did: 0 })}>{S.mkKeep}</button>
      <button className="btn btn--primary" type="button" onClick={() => act({ type: 'swap', turn, did: 1 })}><i className="i i-swap" />{S.mkDoSwap}</button>
    </>;
  } else if (v.phase === 'under') {
    acts = holdOf(v.under?.by, S.mkUnder);
  } else if (v.phase === 'claim' && v.claim) {
    const cl = v.claim, mine = cl.answers[me];
    if (seated && cl.by !== me && mine === undefined) {
      acts = <>
        <button className="btn btn--secondary" type="button" onClick={() => act({ type: 'answer', turn, contest: false })}>{S.mkPass}</button>
        <button className="btn btn--primary" type="button" onClick={() => act({ type: 'answer', turn, contest: true })}>{S.mkItsMe}</button>
      </>;
    } else acts = holdOf(cl.by, S.mkSays(who(cl.by)?.name ?? '', name(cl.mask)));
  } else if (v.phase === 'power' && v.power) {
    const pw = v.power;
    if (pw.owner === me) {
      if (pw.need === 'guess' && target) {
        fan = pickMask(v.masks, (m) => { setMode(null); setTarget(null); void act({ type: 'power', turn, target, guess: m }); });
        acts = <>{cancel}<span className="mk-dock__t"><MaskSvg m={pw.mask} />{who(target)?.name}</span></>;
      } else acts = <span className="mk-dock__t mk-dock__power"><Card face={pw.mask} /><b>{name(pw.mask)}</b></span>;
    } else acts = holdOf(pw.owner, <><MaskSvg m={pw.mask} className="mk-ic" />{name(pw.mask)}</>);
  }
  return (
    <footer className={`mk-dock${fan ? ' has-fan' : ''}`}>
      <div className="mk-dock__in">
        <p className="mk-err" role="status">{err}</p>
        {fan}
        <div className="mk-dock__row"><div className="mk-acts">{acts}</div></div>
      </div>
    </footer>
  );
}

/* ---------- підсумки ---------- */

function Results({ c }: { c: Ctx }) {
  const { v, room, me, act, who, sealed, err } = c;
  const head = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => { head.current?.focus({ preventScroll: true }); }, []);
  const seen = useRef(new Map<UserId, MemberView>());
  for (const m of room.members) seen.current.set(m.id, m);
  const whom = (p: UserId) => who(p) ?? seen.current.get(p);
  const o = v.over;
  const box = useRef<HTMLElement>(null);
  useLayoutEffect(() => { A(box.current, [{ transform: 'translateY(24px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: SPR, delay: 500 }); }, []);
  if (!o) return null;
  const isHost = room.hostId === me, host = who(room.hostId);
  const rows = [...o.players].sort((a, b) => (o.coins[b] ?? 0) - (o.coins[a] ?? 0));
  const win = o.winners.map(whom).filter(Boolean) as MemberView[];
  return (
    <section className="mk-res glass" ref={box} inert={sealed} aria-labelledby="mk-res">
      <div className="mk-res__top">
        <span className="t-label">{o.winners.length ? S.mkWin : S.mkOver}</span>
        <h1 className="mk-res__t" id="mk-res" tabIndex={-1} ref={head}>{win.length ? win.map((m) => m.name).join(', ') : S.mkNoWinner}</h1>
        <span className="chip">{o.reason === 'midnight' && <i className="i i-clock" />}{S.mkReason[o.reason]}</span>
      </div>
      <ol className="mk-res__l">
        {rows.map((p, i) => {
          const m = whom(p), won = o.winners.includes(p), mask = v.faces?.[p];
          return m && (
            <li key={p} className={won ? 'is-win' : undefined} style={{ '--i': i } as CSSProperties}>
              <Av m={m} me={p === me} />
              <span className="mk-res__n"><Nick name={m.name} /></span>
              {won && <span className="mk-res__w" role="img" aria-label={`+1, ${S.winsN(m.wins)}`}><span className="delta">+1</span><i className="i i-cup" />{m.wins}</span>}
              {mask && <span className="mk-res__mask" role="img" aria-label={name(mask)}><Card face={mask} /></span>}
              <Purse n={o.coins[p] ?? 0} />
            </li>
          );
        })}
      </ol>
      <p className="mk-err" role="status">{err}</p>
      <div className="mk-res__cta">
        {isHost
          ? <>
              <button className="btn btn--secondary btn--lg" type="button" onClick={() => act({ type: 'toSetup' })}>{S.mkToRoom}</button>
              <button className="btn btn--primary btn--lg" type="button" onClick={() => act({ type: 'rematch' })}><i className="i i-play" />{S.mkAgain}</button>
            </>
          : host && <span className="hold"><Badged m={host} host /><span className="hold__t">{S.mkDecides(host.name)}</span></span>}
      </div>
    </section>
  );
}


