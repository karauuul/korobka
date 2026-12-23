// Стіл Балу масок (agent/design/v7/brief.md, макети masks-*.png): годинник до півночі посередині, місця двома рядами (plan.ts), оголошена
// маска й дуель поверх годинника, рядок ходу внизу. Рух лише transform і opacity; події логу анімуються один раз, лише нові записи цього
// з’єднання. Дії йдуть за живим знімком v, а показ за h: до вироку дуелі h стоїть на попередньому знімку (duel.ts, shared/hold.ts).
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Nick } from '../../room/ui.tsx';
import { Rail } from '../../room/Throw.tsx';
import { useEnding } from '../../room/Results.tsx';
import { epochNow, useCueHold } from '../../shared/attention.ts';
import { posterPx, wordEm } from '../../shared/fit.ts';
import { flyIn, throwAt } from '../../shared/flip.ts';
import { useHeld } from '../../shared/hold.ts';
import { A, burst, EO, hop, off, SOFT, still } from '../../shared/motion.ts';
import { holdDown } from '../../shared/press.ts';
import type { RoomView, UserId } from '../../shared/protocol.ts';
import { S } from '../../shared/strings/index.ts';
import { GAMES } from '../meta.ts';
import { homeMs, useDuel } from './duel.ts';
import { Av, Badged, Card, clockOf, Dial, name, Pot, Purse, Timer, type Who } from './parts.tsx';
import { duelSlots, duelTag, fanSlots, plan, type Plan, type Slot } from './plan.ts';
import { sfx } from './sfx.ts';
import { actor } from './signal.ts';
import { MaskSvg } from './svg.tsx';
import type { Action, LogEntry, Mask, Move, Spot, View } from './types.ts';

export type Act = (a: Action, quiet?: boolean) => Promise<string | null>;
export type Ctx = { v: View; room: RoomView; me: UserId; act: Act; who: Who; phone: boolean; err: string | null; sealed: boolean; skew: number };

const isChair = (x: Spot) => x.startsWith('#');
type Mode = null | 'swap' | 'claim' | 'guess';
type Pos = { x: number; y: number };
/** Монета в дорозі: n дукатів від одного гаманця до іншого; gone: вже вилетіла. */
type Coin = { id: number; from: Move['from']; to: Move['to']; n: number; gone: boolean };

/** Місця за столом: стільці вплетені між гравцями (той самий порядок у всіх), далі коло повернуте так, що я перший (внизу, plan.ts). */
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
const lastN = (v: View) => v.log.at(-1)?.n ?? 0;
const lastOf = (v: View, kind: LogEntry['kind']) => v.log.findLast((e) => e.kind === kind)?.n ?? 0;
/** Сила, застосована щойно, доки ніхто не почав свого ходу: хто й чим (підпис на його місці). */
function doneOf(v: View) {
  const e = v.log.findLast((x) => !['turn', 'coins', 'polonaise', 'left', 'over'].includes(x.kind));
  return e?.kind === 'power' && v.phase !== 'power' ? e : null;
}

/** Мій тап у тому ж кадрі: «Готово» і відповідь на оголошення видно одразу, доки знімок їх не принесе; відмова повертає. */
function useSoon(v: View, me: UserId, act: Act): [View, Act] {
  const [soon, set] = useState<{ turn: number; a: Action } | null>(null);
  const view = useMemo((): View => {
    if (soon?.turn !== v.turn) return v;
    if (soon.a.type === 'ready' && v.phase === 'show' && !v.ready.includes(me)) return { ...v, ready: [...v.ready, me] };
    if (soon.a.type === 'answer' && v.claim) return { ...v, claim: { ...v.claim, answers: { [me]: soon.a.contest, ...v.claim.answers } } };
    return v;
  }, [v, soon, me]);
  return [view, async (a, quiet) => {
    const mine = { turn: v.turn, a };
    if (a.type === 'ready' || a.type === 'answer') set(mine);
    const code = await act(a, quiet);
    if (code) set((s) => (s === mine ? null : s));
    return code;
  }];
}

/** fan: звідки роздавати (віяло масок лобі), results: аркуш підсумків, live: кінець прийшов на очах. */
export function Table({ c, fan, results }: { c: Ctx; fan: { current: DOMRect | null }; results: (live: boolean) => ReactNode }) {
  const { room, me, who, skew } = c;
  const [v, act] = useSoon(c.v, me, c.act);
  const sock = epochNow(), match = room.session?.match ?? 0;
  // що сталося до цього знімка, те не анімуємо: перший знімок сокета лише запам’ятовується
  const base = useRef<{ sock: number; n: number } | null>(null), first = base.current === null;
  if (base.current?.sock !== sock) base.current = { sock, n: lastN(v) };
  const news = (n: number) => n > base.current!.n;

  const revN = v.reveal ? lastOf(v, 'reveal') : 0, shown = v.reveal?.shown ?? [], k = shown.length;
  const duel = useDuel(revN, k, news(revN));
  const h = useHeld(v, duel.held, sock), last = h.phase === 'over' && !duel.out;   // last: остання мить, усі маски лицем, далі підсумки
  useCueHold(duel.out);   // стук «твій хід» і шапка після того, як картки пішли на місця: разом зі штампом один заглушив би другий
  const ending = useEnding(last);   // стежить стіл, що живе всю партію: підсумки монтуються вже з over і переходу не побачили б

  const stage = useRef<HTMLDivElement>(null), dial = useRef<HTMLDivElement>(null), pot = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = stage.current!, measure = () => setSize((s) => (s?.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    const ro = new ResizeObserver(() => flushSync(measure));   // ще до кадру: інакше один кадр місця стоять за старою міркою
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // стіл змінив розмір (вікно чи смуга підсумків): місця одразу на нових точках, інакше вони їхали б ще й усередині столу, що сам стискається
  const sizeWas = useRef(size), resized = sizeWas.current !== size;
  useLayoutEffect(() => { sizeWas.current = size; }, [size]);
  const spots = useMemo(() => spotsOf(v, me), [v.seats.join(), v.chairs.join(), me]);
  const em = Math.max(...v.seats.map((id) => wordEm(who(id)?.name ?? '')));
  const P = useMemo(() => (size ? plan(spots.length, size.w, size.h, em) : null), [size, spots.length, em]);
  const spotEl = (x: Spot) => stage.current?.querySelector<HTMLElement>(`.mk-spot[data-spot="${CSS.escape(x)}"]`) ?? null;
  const cardEl = (x: Spot) => spotEl(x)?.querySelector<HTMLElement>('.mk-spot__card') ?? null;

  // вибір цілі: обмін (свій хід) чи сила (Лис, Заєць, Ворон, Сова); віяло масок для оголошення й Сови
  const [mode, setMode] = useState<Mode>(null);
  const [target, setTarget] = useState<Spot | null>(null);
  useEffect(() => { setMode(null); setTarget(null); }, [v.turn, v.phase]);
  useEffect(() => {
    if (!mode) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('dialog:modal')) { setMode(null); setTarget(null); } };
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, [mode]);
  const picked = useRef<DOMRect | null>(null);   // маску віяла, яку я щойно оголосив: велика росте з неї
  const myTurn = h.phase === 'turn' && h.active === me;
  const myPower = h.phase === 'power' && h.power?.owner === me ? h.power : null;
  const choosing: 'spot' | 'player' | null = duel.out ? null : myTurn && mode === 'swap' ? 'spot' : myPower && !(myPower.need === 'guess' && target) ? (myPower.need === 'spot' ? 'spot' : 'player') : null;
  // кнопка, з якої почали вибір, зникла: клавіатура стає на першу ціль, а не на початок сторінки
  useEffect(() => { if (choosing && document.activeElement === document.body) stage.current!.querySelector<HTMLElement>('.mk-pick')?.focus({ preventScroll: true }); }, [choosing]);
  const choose = (x: Spot, el: HTMLElement) => {
    if (myTurn) return holdDown(el, act({ type: 'under', turn: v.turn, target: x }));
    if (!myPower) return;
    if (myPower.need === 'guess') { setTarget(x); setMode('guess'); return; }
    holdDown(el, act({ type: 'power', turn: v.turn, target: x, guess: null }));
  };
  const fanFor = myTurn && mode === 'claim' ? 'claim' : myPower?.need === 'guess' && target ? 'guess' : null;
  const pickMask = (m: Mask, el: HTMLElement) => {
    picked.current = el.querySelector('.mk-card')!.getBoundingClientRect();
    holdDown(el, act(fanFor === 'claim' ? { type: 'claim', turn: v.turn, mask: m } : { type: 'power', turn: v.turn, target, guess: m }).then((code) => { if (code) setMode(null); }));
  };

  /* ---------- події логу ---------- */
  const [flash, setFlash] = useState<Record<Spot, Mask>>({});
  const [eyes, setEyes] = useState<Record<Spot, number>>({});
  const [coins, setCoins] = useState<Coin[]>([]);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>()), coinT = useRef(new Set<ReturnType<typeof setTimeout>>()), ids = useRef(0);
  const later = (ms: number, f: () => void, set = timers.current) => { const t = setTimeout(() => { set.delete(t); f(); }, ms); set.add(t); };
  const drop = () => { coinT.current.forEach(clearTimeout); coinT.current.clear(); setCoins([]); };
  useEffect(() => () => { timers.current.forEach(clearTimeout); coinT.current.forEach(clearTimeout); }, []);
  const glimpse = (x: Spot, mask: Mask) => {
    setFlash((f) => ({ ...f, [x]: mask }));
    later(2400, () => setFlash(({ [x]: _, ...f }) => f));
  };
  const homeAt = useRef(0);   // коли картки дуелі йдуть на місця: монети летять не раніше
  // відкриття згасло (хтось уже ходить) чи нова партія: недокинуті монети одразу на місці
  useLayoutEffect(() => () => { homeAt.current = 0; drop(); }, [revN, match]);
  const done = useRef(base.current.n);
  useLayoutEffect(() => {
    const from = Math.max(done.current, base.current!.n), fresh = v.log.filter((e) => e.n > from);
    done.current = Math.max(from, lastN(v));
    if (lastN(v) < from) done.current = base.current!.n = lastN(v);
    let lane = 0;
    for (const e of fresh) {
      if (e.kind === 'peek') { if (e.by !== me) setEyes((x) => ({ ...x, [e.by]: e.n })); else if (v.mine) glimpse(me, v.mine); }
      else if (e.kind === 'power' && e.mask === 'fox' && e.target) { if (e.by !== me) setEyes((x) => ({ ...x, [e.target!]: e.n })); else if (v.peek) glimpse(v.peek.spot, v.peek.mask); }
      else if (e.kind === 'reveal') { homeAt.current = off() ? 0 : performance.now() + homeMs(e.spots.length); if (still()) sfx.open(0); }
      else if (e.kind === 'over') later(Math.max(0, homeAt.current - performance.now()), sfx.end);
      else if (e.kind === 'coins' && !off()) {
        const wait = Math.max(0, homeAt.current - performance.now()), out: Coin[] = [];
        for (const m of e.moves) for (let i = 0, c = Math.min(m.n, 4); i < c; i++) out.push({ id: ++ids.current, from: m.from, to: m.to, n: i < c - 1 ? 1 : m.n - c + 1, gone: false });
        setCoins((xs) => [...xs, ...out]);
        // зі стосу беруть, коли внесок уже ліг у нього
        const paid = out.some((o) => o.to === 'pot') ? 440 : 0;
        for (const o of out) later(wait + (o.from === 'pot' ? paid : 0) + 80 * lane++, () => toss(o), coinT.current);
      }
    }
  }, [v.log]);

  const purseAt = (p: Move['from']): Element | null => (p === 'pot' ? pot.current?.querySelector('.mk-stack') : p === 'bank' ? dial.current?.querySelector('.mk-hub') : spotEl(p)?.querySelector('.mk-coin')) ?? null;
  function toss(o: Coin) {
    const a = purseAt(o.from), b = purseAt(o.to), end = () => setCoins((xs) => xs.filter((x) => x.id !== o.id));
    if (!a || !b || off()) return end();
    setCoins((xs) => xs.map((x) => (x.id === o.id ? { ...x, gone: true } : x)));
    const el = document.createElement('i');
    el.className = 'mk-coin mk-coin--fly';
    const at = o.to === 'pot' ? b.lastElementChild ?? b : b;
    void throwAt(el, a.getBoundingClientRect(), at, { ms: 440, lift: 56, spin: 180 }).then(() => { end(); hop(b.closest('.mk-purse, .mk-pot'), 4); });
  }
  /** Гаманець на екрані: дукати, що ще летять, у нього не впали, а ті, що не вилетіли, лежать у того, хто платить. */
  const coinsOf = (p: Move['from'], n: number) => Math.max(0, coins.reduce((s, x) => s - (x.to === p ? x.n : 0) + (x.from === p && !x.gone ? x.n : 0), n));

  // Полонез Метелика: маска кожного гравця переїжджає до наступного за столом, і те, що про неї знали, їде з нею. Після відкриття він
  // починається, коли картки дуелі вже полежали на місцях; новий хід до того показує його підсумок одразу
  const danceN = lastOf(v, 'polonaise'), [danced, setDanced] = useState(danceN), waits = danceN > danced && news(danceN);
  const due = useRef(0);
  useLayoutEffect(() => {
    if (!waits) return;
    if (off() || due.current === danceN) return setDanced(danceN);
    due.current = danceN;
    const t = setTimeout(() => setDanced(danceN), Math.max(420, homeAt.current - performance.now() + 900));
    return () => clearTimeout(t);
  }, [waits, danceN, v.turn]);
  const mine = useHeld(h.mine, duel.held || waits, sock);
  const flown = useRef(danceN);
  useLayoutEffect(() => {
    if (flown.current === danced) return;
    flown.current = danced;
    if (off() || !news(danced)) return;
    const ring = v.seats.map((x) => cardEl(x)), at = ring.map((el) => el?.getBoundingClientRect());
    ring.forEach((el, i) => { const a = at[(i - 1 + ring.length) % ring.length]; if (a && el) void flyIn(el, a, { ms: 620, arc: 0, spin: -8 }); });
  }, [danced]);

  /* ---------- роздача, показ, остання мить ---------- */
  // нова партія на очах: віяло лобі (чи стос посеред столу на «Ще раз») сорочками летить на місця за годинниковою стрілкою, тоді всі
  // відкриваються тим самим колом. Показ скінчився: лягають по одній від сусіда після мене, моя остання. Порядок лише за місцями
  const dealKey = v.phase === 'show' ? match : null;
  const dealt = useRef(first && !fan.current ? dealKey : null), [closed, setClosed] = useState(false);
  const fresh = dealKey !== null && dealt.current !== dealKey && base.current.sock === sock && !off();
  const hide = fresh || closed;
  useLayoutEffect(() => {
    if (!P || dealKey === null || dealt.current === dealKey) return;
    dealt.current = dealKey;
    if (!fresh) return;
    setClosed(true);
    const r = fan.current, s = stage.current!.getBoundingClientRect(), w = P.cw * 0.8;
    fan.current = null;
    const from = r?.width ? new DOMRect(r.left + r.width / 2 - w / 2, r.top + r.height / 2 - w * 2 / 3, w, w * 4 / 3)
      : new DOMRect(s.left + P.dial.x - w / 2, s.top + P.dial.y - w * 2 / 3, w, w * 4 / 3);
    spots.forEach((x, i) => { const el = cardEl(x); if (el) void flyIn(el, from, { ms: 420, arc: 30, spin: (i % 2 ? 1 : -1) * 14, delay: 70 * i }); });
    later(70 * (spots.length - 1) + 460, () => setClosed(false));
  });
  useLayoutEffect(() => { if (v.phase !== 'show') setClosed(false); }, [v.phase]);
  const showing = useRef(false), wasShow = showing.current;
  useEffect(() => { showing.current = h.phase === 'show'; }, [h.phase]);
  const n = spots.length;
  const delayOf = (i: number) => (h.phase === 'show' || h.phase === 'over' ? 90 * i : wasShow ? 110 * ((i - 1 + n) % n) : 0);

  /* ---------- закрити вікно за часом ---------- */
  // вікно заперечення й показ закриваються за часом дією будь-кого: спершу той, кого це стосується, за мить решта
  useEffect(() => {
    if (v.deadline === null || (v.phase !== 'claim' && v.phase !== 'show')) return;
    const lead = v.phase === 'claim' ? v.claim?.by === me : room.hostId === me;
    const ms = v.deadline + skew - Date.now() + (lead ? 150 : 1500 + Math.random() * 1000);
    // годинник клієнта трохи розійшовся з сервером: TOO_EARLY, тоді ще раз за мить (до п’яти спроб); STALE означає, що вже закрив хтось інший
    let t: ReturnType<typeof setTimeout>, tries = 0;
    const fire = () => void act(v.phase === 'claim' ? { type: 'close', turn: v.turn } : { type: 'flip', turn: v.turn }, true).then((code) => {
      if (code === 'TOO_EARLY' && ++tries < 5) t = setTimeout(fire, 700);
    });
    t = setTimeout(fire, Math.max(0, ms));
    return () => clearTimeout(t);
  }, [v.phase, v.turn, v.deadline, skew, sock]);   // sock: час минув без мережі, тож після повернення ще раз

  /* ---------- що на столі ---------- */
  // черга відкриття: shown іде [той, хто оголосив, ...ті, хто заперечив]; відкриваємо заперечників спершу, зліва направо
  const orderOf = (x: Spot) => { const i = shown.findIndex((r) => r.spot === x); return i < 0 ? -1 : i === 0 ? k - 1 : i - 1; };
  const slots = useMemo(() => (P && duel.out ? duelSlots(P, k) : []), [P, duel.out, k]);
  // після полонезу відкрите лице лежить уже в наступного за столом, а печатки лишаються в минулому ході
  const moved = danceN > revN && !waits && revN > 0;
  const bare = (x: Spot) => { const i = v.seats.indexOf(x); return moved && i >= 0 ? v.seats[(i - 1 + v.seats.length) % v.seats.length] : x; };
  const faceOf = (x0: Spot): Mask | null => {
    const x = revN ? bare(x0) : x0, o = orderOf(x);
    if (o >= 0) return o < duel.step ? shown.find((r) => r.spot === x)!.mask : null;
    return (hide || h.phase === 'over' && !last ? null : h.faces?.[x0]) ?? flash[x0] ?? null;
  };
  const hadFace = useRef(false), myFace = !!faceOf(me);
  useEffect(() => { hadFace.current = myFace; }, [myFace]);
  const verdict = duel.held || moved ? null : v.reveal;
  const actorId = h.phase === 'under' ? h.under?.by : h.phase === 'power' ? h.power?.owner : h.phase === 'claim' ? h.claim?.by : h.active;
  const ring = P && actorId && h.phase !== 'over' ? P.seats[spots.indexOf(actorId)] : undefined;
  const lastRing = useRef<Pos | null>(null);
  if (ring) lastRing.current = ring;
  const did = doneOf(h), over = h.phase === 'over';

  // велика оголошена маска: посеред столу, ярликом над дуеллю, далі до справжнього власника, а нічия падає за край
  const claimed: Big | null = h.phase === 'claim' && h.claim ? { n: lastOf(v, 'claim'), mask: h.claim.mask, by: h.claim.by, at: duel.out ? 'tag' : 'mid' }
    : duel.out && v.reveal ? { n: lastOf(v, 'claim'), mask: v.reveal.claimed, by: v.reveal.owner, at: v.reveal.owner ? 'tag' : 'fall' }
    : h.phase === 'power' && h.power ? { n: lastOf(v, 'claim'), mask: h.power.claimed, use: h.power.mask, by: h.power.owner, at: 'mid' } : null;
  const cover = !!fanFor;

  const vars = P && { '--cw': `${P.cw}px`, '--sw': `${P.sw}px`, '--sh': `${P.sh}px`, '--lh': `${P.lh}px`, '--g': `${P.g}px`, '--rail': `${P.rail}px`, '--dd': `${P.dial.d}px`, '--bw': `${P.big}px`, '--lk': P.k };
  const at = (p: Pos): CSSProperties => ({ left: p.x, top: p.y });

  return (
    <main className="mk" data-phase={h.phase} data-end={!over ? undefined : !last ? 'duel' : ending ? 'last' : undefined}>
      <h1 className="sr-only" tabIndex={-1}>{GAMES.masks.title}</h1>
      <p className="sr-only" role="status">{sayOf(h, me, who, verdict)}</p>
      <div className={`mk-stage${P?.rows ? ' is-rows' : ''}${P?.tight ? ' is-tight' : ''}${choosing ? ' is-choosing' : ''}${resized ? ' is-resized' : ''}${cover ? ' is-cover' : ''}`} ref={stage} data-n={n} style={vars as CSSProperties | undefined}>
        <div className="mk-felt" aria-hidden="true" />
        {P && <>
          <div className="mk-dial" ref={dial} style={at(P.dial)} role="img" aria-label={S.mkClockAria(clockOf(h))}><Dial key={match} v={h} /></div>
          <span className="mk-pot" ref={pot} style={at(P.pot)} role="img" aria-label={`${S.mkPot}: ${S.mkCoins(h.pot)}`}><Pot n={coinsOf('pot', v.pot)} /></span>
          {lastRing.current && <i className={`mk-ring${ring ? ' is-on' : ''}`} style={{ translate: `${lastRing.current.x + (P.sw - P.cw) / 2}px ${lastRing.current.y}px` }} aria-hidden="true" />}
          {spots.map((x, i) => {
            const p = P.seats[i], m = isChair(x) ? undefined : who(x), cx = p.x + P.sw / 2, cy = p.y + P.cw * 2 / 3;
            const u = h.under && (h.under.by === x || h.under.target === x), o = duel.out ? orderOf(x) : -1, slot = o >= 0 ? slots[o] : undefined;
            // під стіл: обидві маски з’їжджають на годинник і кружляють; рух однаковий у всіх, хоч би що вирішив той, хто міняє
            const to = slot ?? (u ? { x: P.dial.x + (h.under!.by === x ? -0.55 : 0.55) * P.cw, y: P.dial.y, w: P.cw } : null);
            const r = verdict?.shown.find((s) => s.spot === x), real = !!r && x === verdict?.owner;
            const can = choosing === 'spot' ? x !== me : choosing === 'player' ? !isChair(x) && x !== me : false;
            const said = h.phase === 'claim' && !duel.out ? h.claim?.answers[x] : undefined;
            const label = isChair(x) ? S.mkChair : m?.name ?? '';
            const pose = to && { translate: `${to.x - cx}px ${to.y - cy}px`, scale: String(to.w / P.cw) };
            return (
              <div key={`${match}:${x}`} className={`mk-spot${x === actorId ? ' is-active' : ''}${x === me ? ' is-me' : ''}${isChair(x) ? ' is-chair' : ''}${can ? ' is-can' : ''}${m && !m.online ? ' is-away' : ''}${to ? ' is-out' : ''}`}
                style={{ translate: `${p.x}px ${p.y}px` }} data-spot={x} aria-label={label} role="group">
                <span className={`mk-spot__card${u ? ' is-under' : ''}${u && h.under!.by === x ? ' is-by' : ''}${slot ? ' is-duel' : ''}${r ? (real ? ' is-true' : ' is-false') : ''}${said === false ? ' is-pass' : ''}`} style={pose ?? undefined}>
                  <Card face={faceOf(x)} delay={delayOf(i)} ms={moved && flown.current !== danced ? 0 : undefined} />
                  {x === me && mine && !slot && h.phase !== 'show' && !faceOf(x) && <Know key={mine} mask={mine} big={P.cw} live={hadFace.current} wait={delayOf(i)} />}
                  {eyes[x] && <i key={eyes[x]} className="i i-eye mk-eye" aria-hidden="true" />}
                  {slot && m && <span className="mk-duel__av"><Av m={m} me={x === me} /></span>}
                  {r && <Stamp real={real} live={duel.out} />}
                </span>
                {m && <span className="mk-spot__lab">
                  <Av m={m} vt={!over} />
                  <span className="mk-spot__n" style={{ fontSize: nickPx(m.name, P) }}><Nick name={m.name} /></span>
                  <Purse n={coinsOf(x, v.coins[x] ?? 0)} />
                </span>}
                {said !== undefined && <span className={`mk-said${said ? ' is-yes' : ''}`}>{said ? S.mkItsMe : S.mkPass}</span>}
                {did && !r && <Did e={did} x={x} />}
                {h.phase === 'show' && h.ready.includes(x) && <i className="i i-check mk-ok" aria-hidden="true" />}
                {can && <button type="button" className="mk-pick" aria-label={label} onClick={(e) => choose(x, e.currentTarget)} />}
              </div>
            );
          })}
          <Claimed m={claimed} P={P} k={k} me={me} who={who} news={news(claimed?.n ?? 0)} answers={h.phase === 'claim' ? h.claim?.answers : undefined} seatOf={(id) => P.seats[spots.indexOf(id)]} owner={v.reveal ? v.reveal.owner : undefined} from={() => {
            const r = claimed?.by === me ? picked.current : null;
            picked.current = null;
            return r ?? (claimed?.by ? cardEl(claimed.by)?.getBoundingClientRect() ?? null : null);
          }} chipOf={(id) => spotEl(id)?.querySelector('.av')?.getBoundingClientRect() ?? null}
            timer={h.phase === 'claim' && h.claim ? <Timer deadline={h.claim.deadline} skew={skew} total={12_000} /> : null} />
          {fanFor && <Fan masks={v.masks} slots={fanSlots(P, v.masks.length)} pick={pickMask} />}
        </>}
      </div>
      <Dock c={{ ...c, v: h, act }} live={v} quiet={duel.held} last={last} mode={mode} setMode={setMode} target={target} setTarget={setTarget} />
      {last && results(ending)}
    </main>
  );
}

/** Кегль ніка (Onest 600): повний, а довгий рівно такий, щоб ліг у місце, не менший за 10. */
function nickPx(nick: string, P: Plan) {
  const wide = P.lh > 40, room = P.tight ? P.sw - 4 : (P.rows ? P.sw : (P.sw + P.cw) / 2) - (wide ? 48 * P.k : 40);
  return Math.max(10, Math.min(wide ? 17 * P.k : 14, Math.floor(room / (wordEm(nick) || 1) * 2) / 2));
}

/** Рядок для скрінрідера: що зараз за столом, до вироку без нього. */
function sayOf(v: View, me: UserId, who: Who, verdict: View['reveal']) {
  const nick = (id: UserId | null | undefined) => who(id)?.name ?? '';
  const told = verdict ? `${verdict.owner ? `${S.mkTrue}: ${isChair(verdict.owner) ? S.mkChair : nick(verdict.owner)}` : S.mkNobody}. ` : '';
  if (v.phase === 'show') return S.mkShow;
  if (v.phase === 'claim' && v.claim) return S.mkSays(nick(v.claim.by), name(v.claim.mask));
  if (v.phase === 'under') return `${nick(v.under?.by)}: ${S.mkUnder}`;
  if (v.phase === 'power' && v.power) return `${told}${nick(v.power.owner)}: ${name(v.power.mask)}`;
  if (v.phase === 'turn') return told + (v.active === me ? S.mkMyTurn : S.mkTurnOf(nick(v.active)));
  return told;
}

/** Моя маска в кутку картки. Щойно картка лягла, значок виходить з її лиця: останнє, що видно, це власна маска. */
function Know({ mask, big, live, wait }: { mask: Mask; big: number; live: boolean; wait: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!, p = el.parentElement!;
    if (!live || !el.offsetWidth) return;
    const dx = p.offsetWidth / 2 - el.offsetLeft - el.offsetWidth / 2, dy = p.offsetHeight / 2 - el.offsetTop - el.offsetHeight / 2, s = big * 0.9 / el.offsetWidth;
    A(el, [{ transform: `translate(${dx}px,${dy}px) scale(${s},${s})`, opacity: 0 }, { transform: `translate(${dx}px,${dy}px) scale(${s},${s})`, opacity: 1, offset: 0.01 }, { transform: 'none', opacity: 1 }],
      { duration: 340, delay: wait + 150, easing: EO });
  }, []);
  return <span ref={ref} className="mk-know" role="img" aria-label={`${S.mkMine}: ${name(mask)}`}><MaskSvg m={mask} /></span>;
}

/** Печатка вироку: падає в мить вироку, від справжньої іскри. */
function Stamp({ real, live }: { real: boolean; live: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!live) return;
    A(ref.current, [{ transform: 'scale(1.9)', opacity: 0 }, { opacity: 1, offset: 0.35 }, { transform: 'none', opacity: 1 }], { duration: 210, easing: 'cubic-bezier(.5,0,.8,.5)' });
    if (!real) return;
    const t = setTimeout(() => { if (ref.current) burst(ref.current.parentElement!, { n: 10, color: '#ffc24a', reach: ref.current.parentElement!.getBoundingClientRect().width * 0.85 }); }, 200);
    return () => clearTimeout(t);
  }, []);
  return <span ref={ref} className={`mk-stamp ${real ? 'is-true' : 'is-false'}`}>{real ? S.mkTrue : S.mkImpostor}</span>;
}

/** Щойно застосована сила: маска на місці того, хто нею скористався; для Сови на місці цілі ще й здогад. */
function Did({ e, x }: { e: Extract<LogEntry, { kind: 'power' }>; x: Spot }) {
  if (e.by === x) return <span className="mk-said mk-did" role="img" aria-label={name(e.mask)}>{e.claimed !== e.mask && <MaskSvg m={e.claimed} />}<MaskSvg m={e.mask} />{name(e.mask)}</span>;
  if (e.mask === 'owl' && e.guess && e.target === x) return <span className={`mk-said mk-did${e.hit ? ' is-hit' : ' is-miss'}`}><MaskSvg m={e.guess} />{e.hit ? S.mkHit : S.mkMiss}</span>;
  return null;
}

/* ---------- оголошена маска ---------- */

type Big = { n: number; mask: Mask; use?: Mask; by: UserId | null; at: 'mid' | 'tag' | 'fall' };
/** Велика картка поверх годинника. Прилітає від місця того, хто оголосив (моя з віяла), пів оберту з сорочки, для правди й блефу однаково.
 *  «Це я!» врізається фішкою в бік і нахиляє її. Зникає останньою дією: до власника, до того, хто оголосив, або за край столу. */
function Claimed({ m, P, k, me, who, news, answers, seatOf, owner, from, chipOf, timer }: { m: Big | null; P: Plan; k: number; me: UserId; who: Who; news: boolean; answers?: Record<UserId, boolean>; seatOf: (id: UserId) => Pos | undefined; owner?: UserId | null;
  from: () => DOMRect | null; chipOf: (id: UserId) => DOMRect | null; timer: ReactNode }) {
  const [, tick] = useState(0), last = useRef<Big | null>(null), t = useRef<ReturnType<typeof setTimeout>>(undefined);
  if (m) last.current = m;
  else if (off()) last.current = null;
  const b = last.current, gone = !m && !!b;
  useLayoutEffect(() => {
    if (!gone) return;
    t.current = setTimeout(() => { last.current = null; tick((x) => x + 1); }, 360);
    return () => clearTimeout(t.current);
  }, [gone, b?.n]);
  if (!b) return null;
  const caught = owner !== undefined, heir = caught ? owner : b.by, seat = heir ? seatOf(heir) : undefined, fall = b.at === 'fall' || (gone && !seat);
  // до справжнього власника лягає на його картку, без заперечень ховається в його фішку: стіл не каже, що то правда
  const x = seat ? seat.x + P.sw / 2 - P.dial.x : 0, y = seat ? seat.y + (caught ? P.cw * 2 / 3 : P.sh - P.lh / 2) - P.dial.y : 0;
  const tag = duelTag(P, k);
  const pose = fall ? { transform: `translate(0,${P.mid.y + P.mid.h - P.dial.y}px) rotate(14deg) scale(.4)`, opacity: 0 }
    : gone ? { transform: `translate(${x}px,${y}px) scale(${caught ? P.cw / P.big : 0.14})`, opacity: caught ? 1 : 0 }
    : b.at === 'tag' ? { transform: `translate(0,${tag.y - P.dial.y}px) scale(${tag.w / P.big})` } : undefined;
  return <BigCard key={b.n} b={b} P={P} me={me} who={who} news={news} answers={b.at === 'mid' && !gone ? answers : undefined} pose={pose} state={fall ? 'fall' : gone ? 'home' : b.at} from={from} chipOf={chipOf} timer={timer} />;
}

function BigCard({ b, P, me, who, news, answers, pose, state, from, chipOf, timer }: { b: Big; P: Plan; me: UserId; who: Who; news: boolean; answers?: Record<UserId, boolean>; pose?: CSSProperties; state: string;
  from: () => DOMRect | null; chipOf: (id: UserId) => DOMRect | null; timer: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), live = useRef(news && !off()), [open, setOpen] = useState(!live.current);
  useLayoutEffect(() => {
    if (!live.current) return;
    setOpen(true);
    const r = from();
    if (r) void flyIn(ref.current!, r, { ms: 420, arc: 26, spin: -6 });
    if (b.by) hop(document.querySelector(`.mk-spot[data-spot="${CSS.escape(b.by)}"] .mk-spot__card`), 8);
  }, []);
  const m = who(b.by), rivals = Object.entries(answers ?? {}).filter(([, yes]) => yes).map(([id]) => id);
  const lean = rivals.length % 2 ? 3 : 0;   // перший врізається зліва, другий справа вирівнює
  return (
    <div className="mk-big" ref={ref} data-at={state} style={{ left: P.dial.x, top: P.dial.y - (P.rows ? 6 : 4) }}>
      <div className="mk-big__p" style={pose}>
        <div className="mk-big__l" style={{ rotate: `${lean}deg` }}><Card face={open ? b.use ?? b.mask : null} label={name(b.use ?? b.mask)} named={P.big} /></div>
        {state === 'mid' && m && <span className="mk-big__by"><Av m={m} me={b.by === me} /></span>}
        {rivals.map((id, i) => { const r = who(id); return r && <Rival key={id} i={i} left={i % 2 === 0} live={live.current} from={() => chipOf(id)}><Av m={r} me={id === me} /></Rival>; })}
        {state === 'mid' && timer}
      </div>
    </div>
  );
}
/** Фішка того, хто заперечив: влітає в бік великої картки. */
function Rival({ i, left, live, from, children }: { i: number; left: boolean; live: boolean; from: () => DOMRect | null; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const r = live ? from() : null;
    if (r) void flyIn(ref.current!, r, { ms: 300, arc: 0 });
  }, []);
  return <span ref={ref} className={`mk-rival${left ? ' is-left' : ''}`} style={{ '--i': i >> 1 } as CSSProperties}>{children}</span>;
}

/** Віяло масок цієї партії посеред столу: яку оголосити (чи яку назвати Сові). Розкладається з середини. */
function Fan({ masks, slots, pick }: { masks: Mask[]; slots: Slot[]; pick: (m: Mask, el: HTMLElement) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!, cx = slots.reduce((s, x) => s + x.x, 0) / slots.length, cy = slots.reduce((s, x) => s + x.y, 0) / slots.length;
    [...el.children].forEach((b, i) => A(b, [{ transform: `translate(${cx - slots[i].x}px,${cy - slots[i].y}px) rotate(${(i - slots.length / 2) * 4}deg) scale(.7)` }, { transform: 'none' }], { duration: 340, delay: i * 14, easing: SOFT }));
    el.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="mk-fan" role="group" aria-label={S.mkClaim} ref={ref}>{masks.map((m, i) => (
      <button key={m} type="button" className="mk-fan__b" style={{ left: slots[i].x, top: slots[i].y, '--w': `${slots[i].w}px` } as CSSProperties} onClick={(e) => pick(m, e.currentTarget)}>
        <Card face={m} /><span>{name(m)}</span>
      </button>
    ))}</div>
  );
}

/* ---------- рядок ходу ---------- */

/** Хто зараз і що робить, мої дії, час балу. Висота стала: стіл ніколи не міняє розміру. quiet: дуель до вироку, без дій; last: остання мить партії. */
function Dock({ c, live, quiet, last, mode, setMode, target, setTarget }: { c: Ctx; live: View; quiet: boolean; last: boolean; mode: Mode; setMode: (m: Mode) => void; target: Spot | null; setTarget: (x: Spot | null) => void }) {
  const { v, me, act, who, err, phone, skew } = c;
  const turn = live.turn;
  type On = { currentTarget: HTMLElement };
  const go = (a: Action) => (e: On) => holdDown(e.currentTarget, act(a));
  const btn = (kind: 'primary' | 'secondary', text: string, on: (e: On) => void, icon?: string, off = false) =>
    <button className={`btn btn--${kind}`} type="button" disabled={off} onClick={on}>{icon && <i className={`i i-${icon}`} />}{text}</button>;
  const cancel = <button className="btn btn--secondary btn--icon" type="button" aria-label={S.mkCancel} onClick={() => { setMode(null); setTarget(null); }}><i className="i i-close" /></button>;
  /** Плакат рядка: фішка чи маска, велике ім’я, дрібніше, що він робить. key: інший рядок це новий вузол, а не зсув старого. */
  const line = (icon: ReactNode, big: string, note?: ReactNode) => (
    <span className="mk-hold" key={`${big}${!!note}`}>{icon}<b className="mk-hold__n" style={{ '--em': posterPx(big, 1000, 400) / 1000 } as CSSProperties}><Nick name={big} /></b>{note && <span className="mk-hold__s">{note}</span>}</span>
  );
  const person = (id: UserId | null | undefined, note?: ReactNode) => { const m = who(id); return m && line(<Badged m={m} />, id === me && v.phase === 'turn' ? S.mkMyTurn : m.name, note); };
  const mask = (m: Mask) => <><MaskSvg m={m} />{name(m)}</>;
  let left: ReactNode = null, acts: ReactNode = null;

  if (v.phase === 'show') {
    left = line(null, S.mkShow, v.deadline !== null && <Timer deadline={v.deadline} skew={skew} total={15_000} />);
    if (v.me && !v.ready.includes(me)) acts = btn('primary', S.mkReady, go({ type: 'ready' }), 'check');
  } else if (v.phase === 'turn') {
    left = person(v.active);
    if (v.active === me) {
      if (mode === 'claim') { left = line(cancel, S.mkClaim); }
      else if (mode === 'swap') { left = line(cancel, S.mkSwap); }
      else acts = <>
        {btn('secondary', S.mkPeek, go({ type: 'peek', turn }), 'eye')}
        {btn('secondary', S.mkSwap, () => setMode('swap'), 'swap')}
        {btn('primary', S.mkClaim, () => setMode('claim'), undefined, v.firstRound)}
      </>;
    }
  } else if (v.phase === 'under') {
    left = person(v.under?.by, S.mkUnder);
    if (v.under?.by === me) acts = <>{btn('secondary', S.mkKeep, go({ type: 'swap', turn, did: 0 }))}{btn('primary', S.mkDoSwap, go({ type: 'swap', turn, did: 1 }), 'swap')}</>;
  } else if (v.phase === 'claim' && v.claim) {
    const cl = v.claim;
    left = person(cl.by, mask(cl.mask));
    if (!quiet && v.me && cl.by !== me && cl.answers[me] === undefined) acts = <>
      {btn('secondary', S.mkPass, go({ type: 'answer', turn, contest: false }))}
      {btn('primary', S.mkItsMe, go({ type: 'answer', turn, contest: true }))}
    </>;
  } else if (v.phase === 'power' && v.power) {
    const pw = v.power;
    left = pw.owner !== me ? person(pw.owner, mask(pw.mask)) : pw.need === 'guess' && target ? line(cancel, who(target)?.name ?? '', mask(pw.mask)) : line(<Card face={pw.mask} />, name(pw.mask));
  } else if (v.phase === 'over' && v.over) {
    left = last || !v.reveal?.owner || isChair(v.reveal.owner) ? line(null, S.mkReason[v.over.reason]) : person(v.reveal.owner, mask(v.reveal.claimed));
  }
  const rail = !acts && v.phase !== 'over' && <Rail actor={quiet ? v.claim?.by ?? null : actor(v)} />;
  return (
    <footer className={`mk-dock${acts ? ' has-acts' : ''}`} data-n={v.phase === 'turn' && acts ? 3 : undefined}>
      <p className="mk-err" role="status">{err}</p>
      {left}
      {(acts || rail) && <div className="mk-acts" key={acts ? v.phase : 'rail'}>{acts || rail}</div>}
      {!phone && <b className="mk-dock__t num" aria-hidden="true">{clockOf(v)}</b>}
    </footer>
  );
}
