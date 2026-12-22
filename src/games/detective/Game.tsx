// Змовник, клієнт: лобі (кімната з підготовкою), стіл раунду, вердикт, фінал. Оболонка кімнати монтує це під шапкою.
// Мова Кодових імен: стіл на кольоровій плиті гри (GAMES.detective.paint), тактильні картки з гранню, живі картки гравців.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { GameProps } from '../../room/game-props.ts';
import type { MemberView, RoomView, UserId } from '../../shared/protocol.ts';
import { GamePick } from '../../room/pick.tsx';
import { Rail } from '../../room/Throw.tsx';
import { InviteMore, Live, Nick, PHONE, anchorOf, menuable, roomShort, useMedia, vtAv, who as whoAt, type Anchor } from '../../room/ui.tsx';
import { Fact, Facts, Hold, LobbyDock, Me, PhoneDock, Seg, Setup } from '../../room/lobby.tsx';
import { useGlow } from '../../shared/attention.ts';
import { upperEm } from '../../shared/fit.ts';
import { calm, cssVar, motion } from '../../shared/flip.ts';
import { pickup } from '../../shared/fly.ts';
import { A, EIN } from '../../shared/motion.ts';
import { S } from '../../shared/strings/index.ts';
import { GAMES, type GameId } from '../meta.ts';
import { blockers } from './blockers.ts';
import { actor, waitingOnMe } from './signal.ts';
import { sound } from './sound.ts';
import type { Action, PlayView, Recap, View } from './types.ts';
import { cardUrl, cardsOf, current, shown, standings, tally, verdictBeat, type Shown } from './ui.ts';
import { cleanWord } from './word.ts';
import { Results, useEnding } from '../../room/Results.tsx';
import './detective.css';

type Act = (a: Action, quiet?: boolean) => Promise<string | null>;
type Ctx = {
  v: View; room: RoomView; me: UserId; act: Act; err: string | null; notice: string | null; sealed: boolean;
  who: (id: UserId | undefined | null) => MemberView | undefined; peek?: GameProps<View, Action>['peek']; pick?: (id: UserId, at: Anchor) => void;
  open: (o: Zoom) => void;
};
/** Картка на весь екран: що показати й чий підпис. */
type Zoom = { card: string; caption: string; from: Element | null };

const MIN = GAMES.detective.min, MAX = GAMES.detective.max;
const upper = (w: string) => w.toLocaleUpperCase('uk');

export default function Game({ view: v, room, me, send, endSession, sealed = false, notice = null, peek, pick }: GameProps<View, Action>) {
  const [err, setErr] = useState<string | null>(null);
  const [zoom, setZoom] = useState<Zoom | null>(null);
  // щойно з головної: плита гри летить з плити на головній (shared/fly.ts)
  useLayoutEffect(() => pickup(document.querySelector<HTMLElement>('.dc-plate')), []);
  useEffect(() => {
    if (!err) return;
    const t = setTimeout(() => setErr(null), 3000);
    return () => clearTimeout(t);
  }, [err]);
  const act: Act = async (a, quiet) => {
    const r = await send(a);
    if (r.ok) return null;
    if (!quiet && r.code !== 'STALE' && r.code !== 'PHASE') setErr(S.dcErr[r.code] ?? S.dcFail);
    return r.code;
  };
  const who = (id: UserId | undefined | null) => (id ? room.members.find((m) => m.id === id) : undefined);
  const c: Ctx = { v, room, me, act, err, notice, sealed, who, peek, pick, open: setZoom };
  // своя рука вантажиться наперед: картка в руці не з’являється порожньою (spec 6.7 «Префетч»)
  useEffect(() => {
    for (const id of v.hand ?? []) {
      const img = new Image();
      img.src = cardUrl(id);
      img.decode?.().catch(() => {});
    }
  }, [(v.hand ?? []).join()]);
  return <>
    {v.phase === 'setup' || peek ? <Lobby {...c} /> : <Table {...c} endSession={endSession} />}
    {zoom && <Viewer z={zoom} sealed={sealed} onClose={() => setZoom(null)} />}
  </>;
}

/* ---------- дрібне ---------- */

/** at: єдина фішка людини на екрані, її якір (room/ui.tsx who). */
function Av({ m, me, sm, at }: { m: MemberView; me?: boolean; sm?: boolean; at?: boolean }) {
  return <span className={`av${me ? ' is-me' : ''}${m.online ? '' : ' is-away'}${sm ? ' av--sm' : ''}`} data-c={m.avatar.c} data-shape={m.avatar.s}
    data-pat={m.avatar.p === 'solid' ? undefined : m.avatar.p} aria-hidden="true" {...(at ? whoAt(m.id) : {})} />;
}


/**
 * Картка: лице WebP 2:3 або сорочка (вино з бурштиновим колом і паперовим обідком). Лице показується лише після decode(),
 * тож порожньої картки немає: до того сорочка; не вийшло за 2 с, сорочка з «Торкнись, щоб завантажити» (spec 6.7).
 */
function Card({ id, className, onOpen, label, style }: { id: string | null | undefined; className?: string; onOpen?: (el: Element) => void; label?: string; style?: CSSProperties }) {
  const [state, setState] = useState<'wait' | 'ok' | 'fail'>('wait');
  const [tries, setTries] = useState(0);
  const img = useRef<HTMLImageElement>(null);
  useEffect(() => {
    setState('wait');
    if (!id) return;
    const el = img.current;
    let live = true;
    const t = setTimeout(() => live && setState((s) => (s === 'ok' ? s : 'fail')), 2000);
    const done = () => { if (live) setState('ok'); };
    if (el?.complete && el.naturalWidth) done();
    else el?.decode?.().then(done, () => { if (live) setState('fail'); });
    return () => { live = false; clearTimeout(t); };
  }, [id, tries]);
  const face = !!id;
  const body = <>
    <span className="dc-card__back" aria-hidden="true" />
    {face && <img key={tries} ref={img} className="dc-card__img" src={cardUrl(id!)} alt="" decoding="async" draggable={false}
      onLoad={() => setState('ok')} onError={() => setState('fail')} />}
    {face && state === 'fail' && <span className="dc-card__fail">{S.dcTapLoad}</span>}
  </>;
  const cl = `dc-card${face ? ' is-face' : ' is-back'}${state === 'ok' ? ' is-ready' : ''}${className ? ` ${className}` : ''}`;
  if (face && state === 'fail') return <button type="button" className={cl} style={style} aria-label={S.dcTapLoad} onClick={() => setTries((n) => n + 1)}>{body}</button>;
  if (onOpen && face) return <button type="button" className={cl} style={style} aria-label={label ?? S.dcCard} onClick={(e) => onOpen(e.currentTarget)}>{body}</button>;
  return <span className={cl} style={style} role={label ? 'img' : undefined} aria-label={label}>{body}</span>;
}

/** Переліт картки з руки на її місце: зсув і масштаб від прямокутника в руці, тож перший кадр розміром і місцем як у руці.
 *  Лише зсув ставив би велику картку плити на місце руки, і вона на мить вилазила за низ вікна (скрол на десктопі). */
function fly(el: HTMLElement, a: DOMRect) {
  const b = el.getBoundingClientRect();
  if (!el.offsetWidth) return;
  el.animate([{ translate: `${a.left + a.width / 2 - (b.left + b.width / 2)}px ${a.top + a.height / 2 - (b.top + b.height / 2)}px`, scale: `${a.width / el.offsetWidth}` },
    { translate: '0 0', scale: '1' }], { duration: motion(320), easing: cssVar('--ease-out') });
}

/** Порожнє місце під картку: ще не покладено. */
const Slot = ({ className }: { className?: string }) => <span className={`dc-card dc-card--slot${className ? ` ${className}` : ''}`} aria-hidden="true" />;

/** Картка на весь екран (spec 6.6): до 80vh з підписом власника й раунду; тап, Esc чи свайп униз закривають. */
function Viewer({ z, sealed, onClose }: { z: Zoom; sealed: boolean; onClose: () => void }) {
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

/**
 * Один конверт для всіх ролей: закритий однаковий (розмір, текст, тривалості), вміст однакової форми (рядок слова й рядок ролі).
 * Утримання: pointerdown, утримання Space чи Enter, для допоміжних технологій click з detail 0 на 3 с.
 */
function Envelope({ v }: { v: View }) {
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
  // обговорення й далі: слово знають усі, відкрита фішка замість конверта
  const known = v.phase === 'discuss' || v.phase === 'vote' ? v.word : v.phase === 'word' && v.last && !v.plays.length ? v.last.word : null;
  if (known) {
    return <span className="dc-word" role="status" aria-label={`${S.dcWord}: ${known}`}>
      <span className="dc-word__l">{S.dcWord}</span>
      <b className="dc-word__w" style={{ fontSize: `${envelopeFont(known, 20, 150)}px` }}>{upper(known)}</b>
    </span>;
  }
  const seated = v.role !== 'spectator';
  const ready = v.phase === 'play' && seated;
  // ведучий у фазі слова сам і думає: «Ведучий думає» йому ж читалося як чужий хід
  const label = !ready ? (v.phase === 'word' ? (v.role === 'ap' ? S.dcYours : S.dcThinks) : S.dcSealed) : S.dcHold;
  const show = (on: boolean) => { if (ready) setOpen(on); };
  const word = v.word, role = v.role === 'ap' || v.role === 'detective' || v.role === 'conspirator' ? S.dcRole[v.role] : S.dcRole.player;
  return (
    <span className={`dc-env${open ? ' is-open' : ''}${ready ? '' : ' is-sealed'}`}>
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

/* ---------- лобі ---------- */

const LENGTHS = ['standard', 'short'] as const;

function Lobby(c: Ctx) {
  const { v, room, me, act, who, peek, pick, err } = c;
  const ro = v.phase !== 'setup';
  const isHost = room.hostId === me;
  const host = who(room.hostId);
  const seated = v.seats.includes(me);
  const watchers = room.members.filter((m) => m.online && !v.seats.includes(m.id));
  const online = (p: UserId) => who(p)?.live === true;
  const [block] = blockers(v.seats, v.cards, online);
  const n = v.seats.filter(online).length;
  const label = !block ? S.dcStart : block === 'NEED_PLAYERS' ? S.dcNeedPlayers(MIN - n) : block === 'TOO_MANY' ? S.dcTooMany : S.dcDeckSmall(v.cards);
  const rounds = v.seats.length <= 5 && v.length === 'standard' ? 2 * Math.max(v.seats.length, MIN) : Math.max(v.seats.length, MIN);
  const canPick = (p: UserId) => !!pick && (!ro || menuable(room, me, p));
  const free = Math.max(0, MIN - v.seats.length);
  const more = roomShort(room, MIN);   // людей у кімнаті бракує: головна дія кличе друзів

  const start = <button className="btn btn--primary" type="button" disabled={!!block} onClick={() => act({ type: 'start' })}>{!block && <i className="i i-play" />}{label}</button>;
  const phone = useMedia(PHONE);
  // як у Кодових іменах: на десктопі з підписом, у доці телефона лише знак поруч із «Почати»
  const shuffle = <button className={`btn btn--quiet${phone ? ' btn--icon' : ''}`} type="button" aria-label={S.dcShuffle} onClick={() => act({ type: 'shuffleSeats' })}><i className="i i-shuffle" />{!phone && S.dcShuffle}</button>;
  // «Сісти» живе лише на вільному місці за столом (скрін власника 06.12: те саме «Сісти» стояло і в плитці, і в доці); у доці лише «Дивитися»
  const sit = !seated && !ro && v.seats.length < MAX;
  const mine = !ro && seated && <button className="btn btn--quiet" type="button" onClick={() => act({ type: 'seat', on: false })}>{S.dcWatch}</button>;
  const me_ = who(me);
  const lead = peek ? <Live status={peek.status} since={peek.since} until={peek.until} lg onClick={peek.ret} />
    : more > 0 ? <InviteMore id={room.id} need={more} /> : isHost ? <>{shuffle}{start}</> : host && <Hold av={<Av m={host} sm />} text={S.dcStarts} name={host.name} />;

  return (
    <main className="dc dc-lobby" data-game="detective" data-phase={ro ? 'peek' : 'setup'}>
      <section className="dc-band" aria-labelledby="dc-title">
        <div className="gtitle"><h1 className="dc-band__t" id="dc-title" tabIndex={-1}>{GAMES.detective.title}</h1><GamePick game="detective" host={isHost && !ro} /></div>
        <Facts game="detective" room={room} watchers={watchers.length}>
          <Fact icon="retry"><span className="dc-len__n">{S.dcRounds(rounds)}</span></Fact>
        </Facts>
        {isHost && !ro && <Setup>
          <Seg label={S.dcLength} items={LENGTHS} value={v.length} text={(l) => (l === 'standard' ? S.dcStandard : S.dcShort)} onPick={(l) => act({ type: 'length', value: l })} />
        </Setup>}
        {(err ?? c.notice) && <p className="dc-err" role="status">{err ?? c.notice}</p>}
      </section>

      <div className="dc-plate dc-plate--lobby" aria-hidden="true">
        <div className="dc-fan">{[0, 1, 2, 3, 4].map((i) => <span key={i} className="dc-card is-back" style={{ '--i': i - 2 } as CSSProperties}><span className="dc-card__back" /></span>)}</div>
      </div>

      <section className="dc-seats" aria-labelledby="dc-seats-t">
        <h2 className="dc-h" id="dc-seats-t">{S.dcSeats} <span className="num">{v.seats.length}</span></h2>
        <ol className="dc-places">
          {v.seats.map((p, i) => {
            const m = who(p);
            if (!m) return null;
            const body = <>
              <span className="dc-place__i num">{i + 1}</span>
              <span className="av-wrap"><Av m={m} me={p === me} />{p === room.hostId && <span className="host" role="img" aria-label={S.hostTitle(m.name)}><i className="i i-crown" /></span>}</span>
              <span className="dc-place__n"><span className="dc-nm"><Nick name={m.name} /></span></span>
              <span className="dc-place__s">{m.online ? <><i className="i i-cup" />{m.wins}</> : S.away}{p === me && <span className="pill-me">{S.you}</span>}</span>
            </>;
            return (
              <li key={p} data-me={p === me || undefined} data-c={m.avatar.c} data-pat={m.avatar.p === 'solid' ? undefined : m.avatar.p} {...vtAv(m.id)}>
                {canPick(p)
                  ? <button className="dc-place" type="button" aria-haspopup="dialog" aria-label={S.dcPlayerMenu(m.name)} onClick={(e) => pick!(p, anchorOf(e.currentTarget))}>{body}</button>
                  : <div className="dc-place">{body}</div>}
              </li>
            );
          })}
          {Array.from({ length: Math.max(free, sit ? 1 : 0) }, (_, i) => (
            <li key={`free${i}`} className="is-free">
              {sit && i === 0
                ? <button className="dc-place dc-place--free" type="button" onClick={() => act({ type: 'seat', on: true })}><span className="dc-place__i num">{v.seats.length + i + 1}</span><span className="dc-place__slot"><i className="i i-plus" /></span><span className="dc-place__n">{S.dcSeat}</span></button>
                : <div className="dc-place dc-place--free"><span className="dc-place__i num">{v.seats.length + i + 1}</span><span className="dc-place__slot" /><span className="dc-place__n">{S.dcFree}</span></div>}
            </li>
          ))}
        </ol>
        {watchers.length > 0 && (
          <ul className="dc-watch" aria-label={S.cnWatchers}>
            {watchers.map((m) => <li key={m.id}>{canPick(m.id)
              ? <button className="who" type="button" aria-haspopup="dialog" aria-label={S.dcPlayerMenu(m.name)} onClick={(e) => pick!(m.id, anchorOf(e.currentTarget))}><Av m={m} me={m.id === me} sm /><span><Nick name={m.name} /></span></button>
              : <span className="who"><Av m={m} me={m.id === me} sm /><span><Nick name={m.name} /></span></span>}</li>)}
          </ul>
        )}
      </section>

      <LobbyDock className="dc-dock" phone={phone} acts={mine}
        me={me_ && !phone && <Me av={<Av m={me_} />} head={seated ? S.seated : S.watchingMe} />} end={lead} />
      {phone && <PhoneDock>{lead}</PhoneDock>}
    </main>
  );
}

/* ---------- стіл ---------- */

/** Нова подія зі знімків одного сокета: ключ змінився після першого рендеру (перший знімок не анімується). */
/** Вердикт щойно прийшов: on, поки йде дріб жетонів і штамп (at + 1 с), stamped з миті штампа. Перший знімок і reduced motion
 *  нічого не відкладають: вердикт уже стоїть. */
function useVerdict(key: string | number | null, at: number) {
  const seen = useRef(key);
  const [st, setSt] = useState({ on: false, stamped: true });
  useLayoutEffect(() => {
    if (seen.current === key) return;
    seen.current = key;
    if (key === null || calm()) return setSt({ on: false, stamped: true });
    setSt({ on: true, stamped: false });
    const t1 = setTimeout(() => setSt({ on: true, stamped: true }), at);
    const t2 = setTimeout(() => setSt({ on: false, stamped: true }), at + 1000);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [key]);
  return st;
}

function Table(c: Ctx & { endSession: (next?: GameId) => void }) {
  const { v, room, me, act, who, err } = c;
  const glow = useGlow();
  // кінець наживо стежить стіл, що живе всю партію: Final з аркушем монтується вже з over і переходу не побачив би
  const ending = useEnding(v.phase === 'over');
  const isHost = room.hostId === me;
  const sh = shown(v);
  const recap = sh?.recap ?? null;
  const cur = current(v);
  const myTurn = cur === me && (v.phase === 'word' || v.phase === 'play');
  const voting = v.phase === 'vote' && v.voters.includes(me);
  const [sel, setSel] = useState<string | null>(null);
  const [target, setTarget] = useState<UserId | null>(null);
  const [word, setWord] = useState('');
  const handRef = useRef<HTMLDivElement>(null);
  const flight = useRef<{ card: string; r: DOMRect } | null>(null);

  // обране скидається, коли картки вже немає в руці чи хід минув
  useEffect(() => { if (sel && !v.hand?.includes(sel)) setSel(null); }, [v.hand?.join()]);
  useEffect(() => { setTarget(v.myVote); }, [v.turn, v.myVote]);
  useEffect(() => { if (v.phase !== 'word') setWord(''); }, [v.phase]);

  // звуки подій (spec 6.7, audio.ts): усі картки перевернулись, вердикт, кінець; окремі картки й голоси мовчать, твій хід стукає оболонка
  const plays = v.plays.length, votes = v.voted.length;
  const stampT = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(stampT.current), []);
  const prev = useRef({ plays, votes, phase: v.phase, round: v.last?.round ?? -1, turn: v.turn });
  useEffect(() => {
    const p = prev.current;
    prev.current = { plays, votes, phase: v.phase, round: v.last?.round ?? -1, turn: v.turn };
    if (v.turn <= p.turn && plays === p.plays && votes === p.votes && v.phase === p.phase) return;
    if (v.phase === 'over' && p.phase !== 'over') return sound('end');
    // штамп звучить разом із картинкою, після дробу жетонів (verdictBeat), а не в мить знімка
    if ((v.last?.round ?? -1) > p.round && v.last) {
      const at = calm() ? 0 : verdictBeat(v.last, v.seats).at;
      stampT.current = setTimeout(() => sound('stamp'), at);
      return;
    }
    if (v.phase === 'discuss' && p.phase === 'play') return sound('snap');
  }, [v.turn, plays, votes, v.phase]);

  // телефон: на своєму ході рука виїжджає в поле зору над доком (scroll-margin у detective.css)
  useEffect(() => {
    if (!myTurn || !matchMedia('(max-width: 1023px)').matches) return;
    handRef.current?.scrollIntoView({ block: 'end', behavior: calm() ? 'auto' : 'smooth' });
  }, [myTurn, v.turn]);

  // своя картка летить з руки на своє місце (FLIP): прямокутник у руці береться перед відправкою
  useLayoutEffect(() => {
    const f = flight.current;
    if (!f) return;
    const el = document.querySelector(`[data-card="${CSS.escape(f.card)}"]:not(.is-hand)`);
    if (!el) return;
    flight.current = null;
    if (!calm()) fly(el as HTMLElement, f.r);
  });

  const send = async (a: Action) => {
    const code = await act(a);
    if (code) flight.current = null;
    return code;
  };
  const playSel = () => {
    if (!sel) return;
    const el = handRef.current?.querySelector(`[data-card="${CSS.escape(sel)}"]`);
    if (el) flight.current = { card: sel, r: el.getBoundingClientRect() };
    void send({ type: 'playCard', card: sel, turn: v.turn });
  };
  const clean = cleanWord(word);
  const deal = () => {
    if (!sel || !clean) return;
    const el = handRef.current?.querySelector(`[data-card="${CSS.escape(sel)}"]`);
    if (el) flight.current = { card: sel, r: el.getBoundingClientRect() };
    void send({ type: 'chooseWord', card: sel, word: clean });
  };

  const beat = recap ? verdictBeat(recap, v.seats) : null;
  const { on: verdict, stamped } = useVerdict(recap ? recap.round : null, beat?.at ?? 0);
  const name = (id: UserId | null | undefined) => who(id)?.name ?? '';

  // рядок статусу: коротко, без пояснень
  const status = (() => {
    if (v.phase === 'over') return v.over?.reason === 'few' ? S.dcOverFew : S.dcResults;
    if (recap && v.phase === 'word' && !myTurn && !stamped) return S.dcVotes;
    if (recap && v.phase === 'word' && !myTurn) return recap.caught ? S.dcCaught(name(recap.conspirator)) : S.dcMissed(name(recap.conspirator));
    if (v.phase === 'word') return myTurn ? S.dcYourWord : S.dcSeeks(name(v.ap));
    if (v.phase === 'play') return myTurn ? S.dcYourTurn : S.dcPlays(name(cur));
    if (v.phase === 'discuss') return S.dcExplains(name(cur));
    if (v.phase === 'vote') return voting && !v.voted.includes(me) ? S.dcWhom : `${S.dcVoting} · ${S.dcVotedN(v.voted.length, v.voters.length)}`;
    return '';
  })();
  const pass = v.phase === 'play' ? (v.qi < (v.queue.length - 1) / 2 ? 1 : 2) : null;
  const away = cur && cur !== me && who(cur) && !who(cur)!.online ? ` · ${S.dcAway}` : '';

  const zoomOf = (card: string, by: UserId, round: number) => (el: Element) => c.open({ card, caption: S.dcCardOf(name(by), round + 1), from: el });
  const round = recap ? recap.round : v.ri;

  // дія під рукою
  let action: ReactNode = null;
  if (v.phase === 'word' && myTurn) {
    action = <form className="dc-compose" onSubmit={(e) => { e.preventDefault(); deal(); }}>
      {sel && <Card id={sel} className="dc-compose__pick" />}
      <input className="field dc-compose__f" value={word} onChange={(e) => setWord(e.target.value)} placeholder={S.dcWordField} aria-label={S.dcWordField}
        maxLength={64} autoComplete="off" spellCheck={false} enterKeyHint="send" />
      <button className="btn btn--primary" type="submit" disabled={!sel || !clean}>{S.dcDeal}</button>
    </form>;
  } else if (v.phase === 'play' && myTurn) {
    action = <button className="btn btn--primary" type="button" disabled={!sel} onClick={playSel}>{sel ? S.dcPlay : S.dcPick}</button>;
  } else if (v.phase === 'discuss') {
    const canSpeak = me === v.ap || isHost || me === cur;
    const next = v.speakers[v.speaker + 1];
    if (canSpeak && next || me === v.ap || isHost) action = <>
      {canSpeak && next && <button className="btn btn--secondary" type="button" onClick={() => act({ type: 'speak', index: v.speaker + 1 }, true)}>{S.dcNext(name(next))}</button>}
      {(me === v.ap || isHost) && <button className="btn btn--primary" type="button" onClick={() => act({ type: 'toVote' })}>{S.dcToVote}</button>}
    </>;
  } else if (voting) {
    const t = target ? who(target) : undefined;
    const same = !!target && target === v.myVote;
    action = <button className="btn btn--primary" type="button" disabled={!t || same} onClick={() => target && send({ type: 'vote', target, turn: v.turn })}>
      {t ? (same ? S.dcAccused(t.name) : S.dcAccuse(t.name)) : S.dcWhom}
    </button>;
  }
  // чекаю на когось: кого саме й наліпки в нього (room/Throw.tsx); зі своєю дією поруч лише одна кнопка наліпок
  const on = actor(v), onM = who(on), idle = !!onM && !waitingOnMe(v);

  return (
    <main className={`dc dc-play${verdict ? ' is-verdict' : ''}${glow ? ' is-glow' : ''}`} data-game="detective" data-phase={v.phase} data-role={v.role}
      style={beat ? { '--dc-step': `${beat.step}ms`, '--dc-at': `${beat.at}ms` } as CSSProperties : undefined}>
      <h1 className="sr-only" tabIndex={-1}>{GAMES.detective.title}</h1>
      <header className="dc-strip">
        <div className="dc-strip__l">
          <b className="dc-strip__r">{v.phase === 'over' ? S.dcRounds(v.history.length) : S.dcRound(Math.min(round + 1, v.rounds), v.rounds)}{pass && <span className="dc-strip__p"> · {S.dcPass(pass)}</span>}</b>
          <span className="dc-strip__s" role="status">{err ?? c.notice ?? `${status}${away}`}</span>
        </div>
        {v.phase !== 'over' && <Envelope v={v} />}
      </header>

      {v.phase === 'over' ? <Final {...c} endSession={c.endSession} live={ending} /> : sh && <>
        <section className={`dc-plate dc-plate--table${recap ? ' is-recap' : ''}`} aria-label={S.dcApCards}>
          <ApSeat {...c} sh={sh} zoomOf={zoomOf} round={round} />
        </section>
        <ol className="dc-dossier" aria-label={S.dcTable} style={{ '--cols': sh.others.length <= 4 ? 2 : sh.others.length <= 6 ? 3 : 4 } as CSSProperties}>
          {sh.others.map((p) => <Dossier key={p} {...c} p={p} sh={sh} cur={cur} round={round} zoomOf={zoomOf}
            pick={voting && p !== me && p !== v.ap && v.seats.includes(p) ? () => setTarget(p) : undefined} chosen={target === p} />)}
        </ol>
      </>}

      {v.hand && v.phase !== 'over' && (
        <section className={`dc-hand${myTurn ? ' is-mine' : ''}`} aria-label={S.dcHand} ref={handRef}>
          <div className="dc-hand__row">
            {v.hand.map((id, i) => {
              const can = myTurn;
              const on = sel === id;
              return (
                <span key={id} className={`dc-hand__c${on ? ' is-sel' : ''}`} style={{ '--i': i - (v.hand!.length - 1) / 2 } as CSSProperties}>
                  {can
                    ? <button type="button" className="dc-hand__pick" aria-pressed={on} aria-label={`${S.dcCard} ${i + 1}`} onClick={() => setSel(on ? null : id)} data-card={id}>
                        <Card id={id} className="is-hand" />
                      </button>
                    : <span data-card={id} className="dc-hand__pick"><Card id={id} className="is-hand" onOpen={(el) => c.open({ card: id, caption: S.dcHand, from: el })} label={`${S.dcCard} ${i + 1}`} /></span>}
                  {on && <button type="button" className="dc-hand__zoom" aria-label={S.dcCard} onClick={(e) => c.open({ card: id, caption: S.dcHand, from: e.currentTarget.previousElementSibling })}><i className="i i-eye" /></button>}
                </span>
              );
            })}
          </div>
        </section>
      )}

      {(action || idle) && <footer className={`dock dc-act${action ? '' : ' is-wait'}`}><div className="dock__in">
        {action || <span className="hold"><Av m={onM!} sm /><b className="hold__t"><Nick name={onM!.name} /></b></span>}
        {idle && <Rail actor={on} compact={!!action} />}
      </div></footer>}
    </main>
  );
}

/** Справа ведучого: дві його картки на плиті (картка слова й друга), фішка й ім’я. */
function ApSeat({ v, me, who, sh, zoomOf, round }: Ctx & { sh: Shown; zoomOf: (card: string, by: UserId, round: number) => (el: Element) => void; round: number }) {
  const m = who(sh.ap);
  const [a, b] = cardsOf(sh.plays, sh.ap);
  const d = sh.recap?.deltas[sh.ap];
  const one = (x: PlayView | undefined, k: number) => (x
    ? <Card key={`${k}${x.card}`} id={x.card} className="dc-plate__c" onOpen={x.card ? zoomOf(x.card, sh.ap, round) : undefined} label={x.card ? `${S.dcCard} ${k}` : S.dcFaceDown} />
    : <Slot key={`s${k}`} className="dc-plate__c" />);
  return <>
    <div className="dc-plate__cards" data-ap={sh.ap}>
      {a ? <span data-card={a.card ?? undefined} className="dc-plate__slot">{one(a, 1)}</span> : <span className="dc-plate__slot">{one(undefined, 1)}</span>}
      {b ? <span data-card={b.card ?? undefined} className="dc-plate__slot">{one(b, 2)}</span> : <span className="dc-plate__slot">{one(undefined, 2)}</span>}
    </div>
    {m && <div className="dc-plate__who">
      <Av m={m} me={sh.ap === me} sm at />
      <span><span className="dc-plate__role">{S.dcRole.ap}</span> <b><Nick name={m.name} /></b></span>
      {d !== undefined && d > 0 && <span className="dc-delta">+{d}</span>}
      {v.phase === 'word' && !sh.recap && <i className="spark spark--load" aria-hidden="true" />}
    </div>}
  </>;
}

/** Досьє гравця: фішка, ім’я, дві картки за колами, голоси (після вердикту), дельта очок, штамп «У змові». */
function Dossier({ v, me, who, p, sh, cur, round, zoomOf, pick, chosen }: Ctx & {
  p: UserId; sh: Shown; cur: UserId | null; round: number; zoomOf: (card: string, by: UserId, round: number) => (el: Element) => void; pick?: () => void; chosen: boolean;
}) {
  const m = who(p);
  const r: Recap | null = sh.recap;
  const [a, b] = cardsOf(sh.plays, p);
  const x = r?.conspirator === p;
  const votes = r ? (tally(r)[p] ?? []) : [];
  const order = r ? verdictBeat(r, v.seats).order : [];
  const d = r?.deltas[p];
  const voted = v.phase === 'vote' && v.voted.includes(p);
  const mine = v.phase === 'vote' && v.myVote === p;
  const left = !v.seats.includes(p);
  const card = (pv: PlayView | undefined, k: number) => (pv
    ? <span key={k} data-card={pv.card ?? undefined} className="dc-dos__slot"><Card id={pv.card} className="dc-dos__c" onOpen={pv.card && (!pick || chosen) ? zoomOf(pv.card, p, round) : undefined} label={pv.card ? `${S.dcCard} ${k}` : S.dcFaceDown} /></span>
    : <span key={k} className="dc-dos__slot"><Slot className="dc-dos__c" /></span>);
  const body = <>
    <span className="dc-dos__h">
      {m ? <Av m={m} me={p === me} sm at /> : <span className="av av--sm is-away" />}
      <span className="dc-dos__n">{m ? <Nick name={m.name} /> : ''}</span>
      {voted && <i className="i i-check dc-dos__voted" role="img" aria-label={S.dcVoting} />}
      {d !== undefined && d > 0 && <span className="dc-delta">+{d}</span>}
    </span>
    <span className="dc-dos__cards">{card(a, 1)}{card(b, 2)}</span>
    {(votes.length > 0 || mine) && <span className="dc-dos__tokens" aria-label={`${S.dcVotes}: ${votes.length || 1}`}>
      {(mine ? [me] : votes).map((by) => { const vm = who(by); return <i key={by} className="dc-token" data-c={vm?.avatar.c} style={r ? { '--i': order.indexOf(by) } as CSSProperties : undefined} />; })}
    </span>}
    {x && <span className="dc-stamp" aria-label={S.dcStamp}>{S.dcStamp}</span>}
  </>;
  return (
    <li className={`dc-dos${p === cur ? ' is-cur' : ''}${x ? ' is-x' : ''}${chosen ? ' is-chosen' : ''}${left ? ' is-left' : ''}`} data-me={p === me || undefined}>
      {/* голосування: вибір це окрема кнопка поверх досьє (не обгортка: картки самі кнопки перегляду). Перший тап обирає,
          в обраному досьє кнопка йде під картки, і тап по картці відкриває її на весь екран */}
      <div className="dc-dos__in">{pick && <button type="button" className="dc-dos__pick" aria-pressed={chosen} aria-label={m?.name} onClick={pick} />}{body}</div>
    </li>
  );
}

/* ---------- фінал ---------- */

/** Підсумки спільним аркушем (room/Results.tsx): переможці за очками, останній раунд одним рядком, решта з очками. Галерея
 *  раундів лишається на сторінці під аркушем (ручка згортає аркуш). «До кімнати» закриває сесію для всіх. */
function DcResults({ v, room, me, act, who, sealed, err, notice, endSession, live }: Ctx & { endSession: (next?: GameId) => void; live: boolean }) {
  const rows = standings(v);
  const win = rows.filter((r) => r.win), rest = rows.filter((r) => !r.win);
  const pts = new Map(rows.map((r) => [r.id, r.score]));
  const names = win.map((r) => who(r.id)?.name).filter(Boolean).join(', ');
  const one = win.length === 1 ? who(win[0].id) : undefined;
  const h = v.history.at(-1);
  const few = v.over?.reason === 'few';
  const sub = [win.length ? S.dcPts(win[0].score) : null, S.dcRounds(v.history.length), few ? S.dcOverFew : null].filter(Boolean).join(' · ');
  return (
    <Results id="dc-res" room={room} me={me} who={who} sealed={sealed} msg={err ?? notice}
      label={win.length ? S.resWin : S.resOver} title={win.length ? names : S.dcResults}
      color={one ? { color: `var(--av-${one.avatar.c})` } : undefined} sub={sub}
      line={win.length ? `${S.resWin} · ${names} · ${S.dcPts(win[0].score)}` : `${S.resOver} · ${S.dcRounds(v.history.length)}`}
      move={h && <p className="res__fact"><b className="res__fact-w">{upper(h.word)}</b><span className="nw">{who(h.conspirator)?.name ?? ''} · {h.caught ? S.dcGot : S.dcMiss}</span></p>}
      winners={win.map((r) => r.id)} winTail={(p) => <span className="res__word">{S.dcPts(pts.get(p) ?? 0)}</span>}
      rest={rest.map((r) => r.id)} restTail={(p) => <span className="res__pts num">{pts.get(p) ?? 0}</span>}
      back={{ label: S.dcToRoom, onClick: () => endSession() }} again={{ label: S.dcAgain, onClick: () => act({ type: 'rematch' }) }} next={endSession}
      live={live} rise={live} at={live ? 600 : 0} fly={!live} />
  );
}

function Final(c: Ctx & { endSession: (next?: GameId) => void; live: boolean }) {
  const { v, who, open } = c;
  const name = (id: UserId) => who(id)?.name ?? '';
  return (
    <section className="dc-final" aria-label={S.dcRoundsLog}>
      {v.history.length > 0 && <ol className="dc-gallery" aria-label={S.dcRoundsLog}>
        {v.history.map((h) => {
          const [a1, a2] = cardsOf(h.plays, h.ap), [x1, x2] = cardsOf(h.plays, h.conspirator);
          const n = Object.values(h.votes).filter((t) => t === h.conspirator).length;
          const zo = (pv: PlayView | undefined, by: UserId) => pv?.card ? <Card id={pv.card} className="dc-gallery__c" onOpen={(el) => open({ card: pv.card!, caption: S.dcCardOf(name(by), h.round + 1), from: el })} label={S.dcCardOf(name(by), h.round + 1)} /> : <Slot className="dc-gallery__c" />;
          return (
            <li key={h.round} className={h.caught ? 'is-caught' : undefined}>
              <b className="dc-gallery__w" style={{ fontSize: `${envelopeFont(h.word, 18, 150)}px` }}>{upper(h.word)}</b>
              <span className="dc-gallery__set">{zo(a1, h.ap)}{zo(a2, h.ap)}<span className="dc-gallery__by">{name(h.ap)}</span></span>
              <span className="dc-gallery__set is-x">{zo(x1, h.conspirator)}{zo(x2, h.conspirator)}<span className="dc-gallery__by">{name(h.conspirator)}</span></span>
              <span className="dc-gallery__v"><span className="num">{S.dcVotedN(n, Object.keys(h.votes).length)}</span> · <span className="dc-gallery__res">{h.caught ? S.dcGot : S.dcMiss}</span></span>
            </li>
          );
        })}
      </ol>}
      <DcResults {...c} />
    </section>
  );
}
