// «Свідки», клієнт (docs/spec-witness.md 4): лобі, стіл зі стійками карток, мій нотатник під трьома закритими картками, питання в доці, підсумки.
// Одне дерево на телефон і десктоп: розкладку міняє CSS (witness.css).
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameProps } from '../../room/game-props.ts';
import { Results, useEnding } from '../../room/Results.tsx';
import { Rail } from '../../room/Throw.tsx';
import { Av, InviteMore, Live, Nick, PHONE, Who, cls, useMedia } from '../../room/ui.tsx';
import { Hold, LobbyDock, LobbyTop, Me, PhoneDock, Seats, Seg } from '../../room/lobby.tsx';
import { buzz } from '../../shared/audio.ts';
import { A, SPR, hop } from '../../shared/motion.ts';
import type { MemberView, RoomView, UserId } from '../../shared/protocol.ts';
import { useSure } from '../../shared/sure.ts';
import { S } from '../../shared/strings/index.ts';
import { GAMES } from '../meta.ts';
import { mark, picture } from './art.ts';
import { notMine } from './clues.ts';
import * as sfx from './sfx.ts';
import { actor } from './signal.ts';
import { CARD, CATS, COLORS, DECK, TRAITS, type Action, type Cat, type Trait, type View, type ViewEntry } from './types.ts';
import './witness.css';

const MIN = GAMES.witness.min, MAX = GAMES.witness.max;
type Ctx = { v: View; room: RoomView; me: UserId; act: (a: Action) => Promise<string | null>; err: string | null; sealed: boolean; match: string; who: (id: UserId | null | undefined) => MemberView | undefined };

export default function Game({ view: v, room, me, send, endSession, sealed = false, notice = null, peek, pick, arrived }: GameProps<View, Action>) {
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!err) return;
    const t = setTimeout(() => setErr(null), 3000);
    return () => clearTimeout(t);
  }, [err]);
  const act: Ctx['act'] = async (a) => {
    const r = await send(a);
    if (r.ok) return null;
    if (r.code !== 'STALE' && r.code !== 'PHASE') setErr(S.wtErr[r.code] ?? S.wtFail);
    return r.code;
  };
  // хто вийшов посеред партії, лишається у відповідях з тим, що було видно
  const seen = useRef(new Map<UserId, MemberView>());
  for (const m of room.members) seen.current.set(m.id, m);
  const who = (id: UserId | null | undefined) => (id ? room.members.find((m) => m.id === id) ?? seen.current.get(id) : undefined);
  const match = room.session ? `${room.session.id}:${room.session.match}` : '';
  const c: Ctx = { v, room, me, act, err: err ?? notice, sealed, match, who };
  return v.phase === 'setup' || peek ? <Lobby {...c} peek={peek} pick={pick} arrived={arrived} /> : <Table key={match} {...c} endSession={endSession} />;
}

const Err = ({ text }: { text: string | null }) => <p className="wt-err" role="status">{text}</p>;
/** Малюнок зі сталих рядків art.ts (як сцени в room/box.ts); текст людей сюди не потрапляє. */
function Svg({ s, className }: { s: string; className?: string }) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => { ref.current!.innerHTML = s; }, [s]);
  return <i className={className} aria-hidden="true" ref={ref} />;
}
const full = (id: string) => `${CARD[id].name}, ${S.wtOne[CARD[id].color]}, ${S.wtOne[CARD[id].time]}`;

/** Картка лицем: колір рамкою, день чи ніч небом. */
const Card = ({ id }: { id: string }) => (
  <span className="wt-card" data-k={CARD[id].color} data-time={CARD[id].time} role="img" aria-label={full(id)}><Svg className="wt-card__p" s={picture(id)} /><b className="wt-card__n">{CARD[id].name}</b></span>
);

/* ---------- лобі ---------- */

const FAN = ['where:5', 'who:2', 'what:4', 'who:3'].map((id) => <Card key={id} id={id} />);

function Lobby({ v, room, me, act, err, who, peek, pick, arrived }: Ctx & Pick<GameProps<View, Action>, 'peek' | 'pick' | 'arrived'>) {
  const ro = v.phase !== 'setup', isHost = room.hostId === me, host = who(room.hostId), me_ = who(me);
  const phone = useMedia(PHONE);
  // стіл на старті: усі, хто справді на зв’язку, до MAX; так само рахує сервер (begin)
  const short = MIN - Math.min(MAX, room.members.filter((m) => m.live).length);
  const side = peek ? <Live status={peek.status} since={peek.since} until={peek.until} lg onClick={peek.ret} />
    : short > 0 ? <InviteMore id={room.id} need={short} />
      : isHost ? <button className="btn btn--primary" type="button" onClick={() => act({ type: 'start' })}><i className="i i-play" />{S.wtStart}</button>
        : host ? <Hold av={<Who a={host.avatar} host name={host.name} />} text={S.wtStarts} name={host.name} /> : null;
  return (
    <main className="lob wt-lobby" data-game="witness" data-phase={ro ? 'peek' : 'setup'}>
      <LobbyTop game="witness" room={room} watchers={room.members.filter((m) => m.online && !v.seats.includes(m.id)).length} setup={isHost && !ro} err={err} />
      <Seats room={room} seats={v.seats} me={me} host={room.hostId} min={MIN} ro={ro} deck={FAN} arrived={arrived} onPick={pick} />
      <LobbyDock phone={phone} me={me_ && !phone && <Me av={<Av a={me_.avatar} />} head={v.seats.includes(me) ? S.seated : S.watchingMe} />} end={side} />
      {phone && <PhoneDock>{side}</PhoneDock>}
    </main>
  );
}

/* ---------- мій нотатник ---------- */

/** Що закреслено руками: лише в цьому браузері, ключ від партії. */
function useCrossed(key: string) {
  const [ids, set] = useState<string[]>(() => { try { return JSON.parse(sessionStorage.getItem(key) ?? '[]'); } catch { return []; } });
  const toggle = (id: string) => {
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
    set(next);
    try { sessionStorage.setItem(key, JSON.stringify(next)); } catch { /* приватний режим: лише в пам’яті */ }
  };
  return [ids, toggle] as const;
}

/** Скільки в мене карток з ознакою в усіх групах разом: остання пряма відповідь, інакше null. */
const total = (v: View, is: Trait) => v.log.reduce<number | null>((n, e) => (e.kind === 'ask' && e.cat === null && e.is === is ? e.self ?? n : n), null);

/** Моя закрита картка: що про неї вже відомо напевно (рамка кольору, значок часу), а коли лишилась одна, вона сама. */
function Back({ cat, left, pick }: { cat: Cat; left: string[]; pick: string | null }) {
  const id = pick ?? (left.length === 1 ? left[0] : null), one = <T,>(xs: T[]) => (new Set(xs).size === 1 ? xs[0] : undefined);
  const color = one(left.map((x) => CARD[x].color)), time = one(left.map((x) => CARD[x].time));
  if (id) return <span className="wt-back is-known"><Card id={id} /></span>;
  return (
    <span className="wt-back" data-k={color} role="img" aria-label={[S.wtCat[cat], color && S.wtOne[color], time && S.wtOne[time]].filter(Boolean).join(', ')}>
      <b>{S.wtCat[cat]}</b><span className="wt-back__q">?</span>{time && <Svg className="wt-back__t" s={mark(time === 'night')} />}
    </span>
  );
}

function Notes({ v, me, no, crossed, naming, picks, onTap }: { v: View; me: UserId; no: Set<string>; crossed: readonly string[]; naming: boolean; picks: (string | null)[]; onTap: (id: string) => void }) {
  const day = total(v, 'day'), nights = total(v, 'night') ?? (day === null ? null : CATS.length - day);
  return (
    <div className={cls('wt-notes', naming && 'is-naming')} role="group" aria-label={S.wtMine}>
      <span className="wt-sum is-night" aria-label={nights === null ? undefined : `${S.wtIs.night}: ${nights}`} data-on={nights !== null || undefined}>{nights !== null && <><Svg s={mark(true)} /><b className="num">{nights}</b></>}</span>
      {CATS.map((cat, i) => <Back key={cat} cat={cat} pick={naming ? picks[i] : null} left={DECK.filter((d) => d.cat === cat && !no.has(d.id) && !crossed.includes(d.id)).map((d) => d.id)} />)}
      {COLORS.map((color) => {
        const n = total(v, color);
        return [
          <span key={color} className="wt-sum" data-k={color} aria-label={n === null ? undefined : `${S.wtIs[color]}: ${n}`}>{n !== null && <b className="num">{n}</b>}</span>,
          ...CATS.map((cat) => (
            <span key={color + cat} className="wt-cell">
              {DECK.filter((d) => d.cat === cat && d.color === color).sort((a, b) => a.time.localeCompare(b.time)).map((d) => {
                const auto = no.has(d.id), x = crossed.includes(d.id), on = naming && picks.includes(d.id);
                return (
                  <button key={d.id} type="button" className={cls('wt-n', (auto || x) && 'is-x', on && 'is-on')} data-k={color} data-time={d.time} data-id={d.id} disabled={auto}
                    aria-pressed={naming ? on : x} aria-label={`${full(d.id)}${auto || x ? `, ${v.alibi.includes(d.id) ? S.wtAlibi : S.wtNot}` : ''}`} onClick={() => onTap(d.id)}>
                    {v.alibi.includes(d.id) ? <i className="i i-eye" /> : <Svg className="wt-n__p" s={picture(d.id)} />}<span className="wt-n__t">{d.name}</span>
                  </button>
                );
              })}
            </span>
          )),
        ];
      })}
    </div>
  );
}

/* ---------- стіл ---------- */

const What = ({ is, cat }: { is: Trait; cat: Cat | null }) => (
  <span className="wt-q" data-k={is}>{(is === 'day' || is === 'night') && <Svg s={mark(is === 'night')} />}{S.wtIs[is]}{cat && <b>{S.wtCat[cat]}</b>}</span>
);

function Line({ e, who, big }: { e: ViewEntry; who: Ctx['who']; big?: boolean }) {
  if (e.kind === 'over') return null;
  const av = (p: UserId) => { const m = who(p); return m && <Av a={m.avatar} />; }, nick = (p: UserId) => who(p)?.name ?? '';
  const cards = 'cards' in e && <span className="wt-l__c">{e.cards.map((x) => CARD[x].name).join(', ')}</span>;
  return (
    <span className={cls('wt-l', big && 'is-big')} data-kind={e.kind}>
      {av(e.by)}
      {e.kind === 'ask' && <><i className="i i-right" aria-hidden="true" />{av(e.to)}<span className="sr-only">{nick(e.by)}, {nick(e.to)}: </span><What is={e.is} cat={e.cat} />
        <span className="wt-l__a">{S.wtSees} <b className="num">{e.answer}</b></span>{typeof e.self === 'number' && <b className="wt-self num">{S.wtSelf(e.self)}</b>}</>}
      {e.kind === 'name' && <><span className="sr-only">{nick(e.by)}: </span>{cards}<b className="wt-l__v">{e.ok ? S.wtRight : S.wtWrong}</b></>}
      {e.kind === 'gone' && <><span className="wt-l__nick"><Nick name={nick(e.by)} /></span>{cards}<b className="wt-l__v">{S.wtGone}</b></>}
    </span>
  );
}

function Table({ v, room, me, act, err, sealed, match, who, endSession }: Ctx & Pick<GameProps<View, Action>, 'endSession'>) {
  const over = v.phase === 'over', live = useEnding(over), mine = v.turn === me && !over, out = v.out.includes(me);
  const [crossed, cross] = useCrossed(`kb_wt:${match}`);
  const no = notMine(v, me);
  const [to, setTo] = useState<UserId | null>(null), [is, setIs] = useState<Trait | null>(null), [cat, setCat] = useState<Cat | 'all'>('all');
  const [naming, setNaming] = useState(false), [picks, setPicks] = useState<(string | null)[]>([null, null, null]);
  const [sure, tapName] = useSure(`${v.turns}:${picks}`);
  const [turn, setTurn] = useState(v.turns);
  if (turn !== v.turns) { setTurn(v.turns); setTo(null); setIs(null); setCat('all'); setNaming(false); }
  const target = to && v.seats.includes(to) ? to : null;
  const root = useRef<HTMLElement>(null), last = v.log.findLast((e) => e.kind !== 'over'), was = useRef(last?.n ?? 0);

  // роздача: картки падають у стійки по черзі
  useLayoutEffect(() => {
    if (v.log.length || over) return;
    sfx.deal();
    root.current?.querySelectorAll('.wt-rack .wt-card,.wt-back').forEach((x, i) => A(x, [{ transform: 'translateY(-60vh) rotate(-14deg)', opacity: 0 }, { opacity: 1, offset: 0.4 }, { transform: 'none', opacity: 1 }], { duration: 520, delay: i * 45, easing: SPR }));
  }, []);
  // нова відповідь: рядок прилітає, число вискакує над стійкою того, кого питали, а закриті картки, про які щось дізнались, підскакують
  const known = [...no].join();
  const wasKnown = useRef(known);
  useLayoutEffect(() => {
    const learnt = wasKnown.current !== known;
    wasKnown.current = known;
    if (!last || last.n <= was.current) return;
    was.current = last.n;
    if (last.kind === 'name' && !last.ok) sfx.wrong(); else sfx.said();
    if (last.kind === 'name' && last.by === me) buzz(30);
    A(root.current?.querySelector('.wt-l.is-big'), [{ transform: 'translateY(-14px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 320 });
    A(root.current?.querySelector('.wt-bub'), [{ scale: 0 }, { scale: 1 }], { duration: 380, delay: 120, easing: SPR });
    if (learnt) root.current?.querySelectorAll('.wt-back').forEach((x, i) => hop(x, 5, 260 + i * 60));
  });
  useEffect(() => { if (live) { scrollTo(0, 0); return sfx.end(300); } }, [live]);

  const others = v.seats.filter((p) => p !== me || !v.me || over || out), n = others.length, cols = over && n === 4 ? 4 : Math.min(n, over || n > 4 ? 3 : 2);
  const racks = (
    <ul className="wt-racks" data-n={n} style={{ '--cols': cols, '--rows': Math.ceil(n / cols) } as CSSProperties} aria-label={S.wtOthers}>
      {others.map((p) => {
        const m = who(p), r = (over ? v.over!.racks : v.racks)[p], can = mine && !naming && p !== me, on = target === p;
        const body = <>
          <span className="wt-rack__c">{r?.map((id) => <Card key={id} id={id} />)}</span>
          <span className="wt-rack__l" data-c={m?.avatar.c}>{m && <Av a={m.avatar} me={p === me} vt={p} />}<b><Nick name={m?.name ?? ''} /></b>
            {v.out.includes(p) ? <small>{S.wtOut}</small> : m && !m.online && <small>{S.away}</small>}{on && <i className="i i-check" aria-hidden="true" />}</span>
          {last?.kind === 'ask' && last.to === p && !over && <span className="wt-bub num" data-k={last.is} aria-hidden="true">{last.answer}</span>}
        </>;
        const c = cls('wt-rack', on && 'is-on', v.turn === p && 'is-turn', v.out.includes(p) && 'is-out');
        return <li key={p} data-id={p}>{can
          ? <button type="button" className={c} aria-pressed={on} aria-label={S.wtCardsOf(m?.name ?? '')} onClick={() => setTo(on ? null : p)}>{body}</button>
          : <div className={c} role="group" aria-label={S.wtCardsOf(m?.name ?? '')}>{body}</div>}</li>;
      })}
    </ul>
  );

  const start = () => {   // уже вирахувані стають одразу
    setPicks(CATS.map((k) => { const left = DECK.filter((d) => d.cat === k && !no.has(d.id) && !crossed.includes(d.id)); return left.length === 1 ? left[0].id : null; }));
    setNaming(true);
    root.current?.querySelector('.wt-notes')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  const tap = (id: string) => (naming ? setPicks(picks.map((x, i) => (CATS[i] !== CARD[id].cat ? x : x === id ? null : id))) : cross(id));
  const turnM = who(v.turn), narrow = useMedia('(max-width: 1023px)');
  const name = mine && !naming && <button className="btn btn--secondary wt-name" type="button" onClick={start}>{S.wtName}</button>;
  const dock = over ? null : mine && naming ? <>
    <button className="btn btn--secondary" type="button" onClick={() => setNaming(false)}><i className="i i-back" />{S.wtCancel}</button>
    <button className="btn btn--primary wt-go" type="button" disabled={picks.includes(null) || sealed} onClick={() => tapName(() => void act({ type: 'name', turns: v.turns, cards: picks as string[] }))}>{sure ? S.wtNameSure : S.wtThese}</button>
  </> : mine ? <>
    {!narrow && name}
    <span className="wt-traits" role="radiogroup" aria-label={S.wtWhat}>{TRAITS.map((t) => (
      <button key={t} type="button" role="radio" aria-checked={is === t} aria-label={S.wtIs[t]} data-k={t} onClick={() => setIs(t)}>{(t === 'day' || t === 'night') && <Svg s={mark(t === 'night')} />}</button>))}</span>
    <Seg label={S.wtWhere} items={['all', ...CATS] as const} value={cat} text={(k) => (k === 'all' ? S.wtAll : S.wtCat[k])} onPick={setCat} />
    <button className="btn btn--primary wt-go" type="button" disabled={!target || !is || sealed} onClick={() => target && is && void act({ type: 'ask', turns: v.turns, to: target, is, cat: cat === 'all' ? null : cat })}>
      {!target ? S.wtWho : !is ? S.wtPickIs : <><Av a={who(target)!.avatar} />{S.wtAsk}</>}</button>
  </> : turnM && <><Hold av={<Av a={turnM.avatar} />} text={S.wtTurn} name={turnM.name} /><Rail actor={actor(v)} compact /></>;

  const older = v.log.filter((e) => e !== last && e.kind !== 'over').reverse();
  return (
    <main className="wt" data-game="witness" data-phase={v.phase} data-over={over ? '' : undefined} data-mine={mine || undefined} ref={root}>
      <h1 className="sr-only" tabIndex={-1}>{GAMES.witness.title}</h1>
      <div className="wt-in">
        <section className="wt-table">
          <p className="wt-said" role="status">{last ? <Line key={last.n} e={last} who={who} big /> : mine && <b>{S.wtMyTurn}</b>}</p>
          {racks}
          {older.length > 0 && <ol className="wt-log" aria-label={S.wtLog}>{older.map((e) => <li key={e.n}><Line e={e} who={who} /></li>)}</ol>}
        </section>
        {v.me && !out && !over && <section className="wt-me">
          {narrow && name}
          <Notes v={v} me={me} no={no} crossed={crossed} naming={naming} picks={picks} onTap={tap} />
        </section>}
      </div>
      {dock && <footer className="wt-dock" data-mode={mine ? (naming ? 'name' : 'ask') : 'wait'}><Err text={err} />{dock}</footer>}
      {over && <Results id="wt-res" room={room} me={me} sealed={sealed} msg={err} winners={v.over!.winner ? [v.over!.winner] : []} rest={v.over!.players.filter((p) => p !== v.over!.winner)}
        title={v.over!.winner ? undefined : S.wtNobody} sub={v.over!.winner ? v.over!.racks[v.over!.winner].map((c) => CARD[c].name).join(', ') : undefined}
        back={{ label: S.wtToRoom, onClick: () => endSession() }} again={{ label: S.wtAgain, onClick: () => act({ type: 'rematch' }) }} next={endSession}
        live={live} rise={live} at={live ? 900 : 0} fly={!live} />}
    </main>
  );
}
