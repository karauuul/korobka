// Свідки, клієнт (docs/spec-witness.md): лобі, стіл з картками всіх (свої сорочкою), питання, нотатки, звинувачення, підсумки.
// Одне дерево на телефон і десктоп: на десктопі стіл і нотатки поруч, на телефоні одне під одним (witness.css).
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { GameProps } from '../../room/game-props.ts';
import { GamePick } from '../../room/pick.tsx';
import { Av, InviteMore, Live, Nick, PHONE, Who, anchorOf, cls, useMedia } from '../../room/ui.tsx';
import { Fact, Facts, Hold, LobbyDock, Me, PhoneDock, Seg, Setup } from '../../room/lobby.tsx';
import { Results, useEnding } from '../../room/Results.tsx';
import { pickup } from '../../shared/fly.ts';
import { A, EO } from '../../shared/motion.ts';
import type { MemberView, RoomView, UserId } from '../../shared/protocol.ts';
import { useSure } from '../../shared/sure.ts';
import { S } from '../../shared/strings/index.ts';
import { GAMES } from '../meta.ts';
import { CARD, CATS, COLORS, DECK, MODES, type Action, type Cat, type Color, type View, type ViewEntry } from './types.ts';
import './witness.css';

const MIN = GAMES.witness.min, MAX = GAMES.witness.max;
type Act = (a: Action) => Promise<string | null>;
type Ctx = { v: View; room: RoomView; me: UserId; act: Act; err: string | null; sealed: boolean; phone: boolean; who: (id: UserId | null | undefined) => MemberView | undefined };

export default function Game({ view: v, room, me, send, endSession, sealed = false, notice = null, peek, pick }: GameProps<View, Action>) {
  const [err, setErr] = useState<string | null>(null);
  const phone = useMedia(PHONE);
  useLayoutEffect(() => pickup(document.querySelector<HTMLElement>('.wt-stage, .wt-table')), []);
  useEffect(() => {
    if (!err) return;
    const t = setTimeout(() => setErr(null), 3000);
    return () => clearTimeout(t);
  }, [err]);
  const act: Act = async (a) => {
    const r = await send(a);
    if (r.ok) return null;
    if (r.code !== 'STALE' && r.code !== 'PHASE') setErr(S.wtErr[r.code] ?? S.wtFail);
    return r.code;
  };
  const who = (id: UserId | null | undefined) => (id ? room.members.find((m) => m.id === id) : undefined);
  const c: Ctx = { v, room, me, act, err: err ?? notice, sealed, phone, who };
  if (v.phase === 'setup' || peek) return <Lobby {...c} peek={peek} pick={pick} />;
  return <Table {...c} endSession={endSession} />;
}

const Err = ({ text }: { text: string | null }) => <p className="wt-err" role="status">{text}</p>;

/** Картка: лице свого кольору з групою й назвою, або сорочка «?» (своя, поки йде партія). */
function Card({ id, cat, back, pick, small }: { id: string | null; cat: Cat; back?: boolean; pick?: string | null; small?: boolean }) {
  const c = id ? CARD[id] : null, p = pick ? CARD[pick] : null;
  if (back || !c) {
    return (
      <span className={cls('wt-card is-back', small && 'is-sm', p && 'has-pick')} data-color={p?.color} aria-label={p ? `${S.wtCat[cat]}: ${p.name}` : S.wtCat[cat]}>
        <span className="wt-card__g">{S.wtCat[cat]}</span><b className="wt-card__n">{p ? p.name : '?'}</b>
      </span>
    );
  }
  return (
    <span className={cls('wt-card', small && 'is-sm')} data-color={c.color} aria-label={`${S.wtCat[cat]}: ${c.name}, ${S.wtColorOne[c.color]}`}>
      <span className="wt-card__g">{S.wtCat[cat]}</span><b className="wt-card__n">{c.name}</b>
    </span>
  );
}

/* ---------- лобі: це кімната ---------- */

function Player({ m, me, host, onPick }: { m: MemberView; me: boolean; host: boolean; onPick?: (el: Element) => void }) {
  const body = <>
    <Who a={m.avatar} host={host} name={m.name} />
    <span className="wt-pc__n"><Nick name={m.name} /></span>
    {me && <span className="pill-me">{S.you}</span>}
    {m.online
      ? <span className="wt-pc__w" role="img" aria-label={S.winsN(m.wins)}><i className="i i-cup" />{m.wins}</span>
      : <span className="wt-pc__w">{S.away}</span>}
  </>;
  return (
    <li className={cls('wt-pl', !m.online && 'is-away')} data-c={m.avatar.c} data-me={me || undefined} data-id={m.id}>
      {onPick
        ? <button className="wt-pc" type="button" aria-haspopup="dialog" aria-label={S.cnPlayerMenu(m.name)} onClick={(e) => onPick(e.currentTarget)}>{body}</button>
        : <div className="wt-pc">{body}</div>}
    </li>
  );
}

function Lobby({ v, room, me, act, err, who, phone, peek, pick }: Ctx & { peek?: GameProps<View, Action>['peek']; pick?: GameProps<View, Action>['pick'] }) {
  const ro = v.phase !== 'setup';
  const isHost = room.hostId === me;
  const host = who(room.hostId);
  const seats = v.seats.map((p) => who(p)).filter((m) => !!m);
  const watchers = room.members.filter((m) => m.online && !v.seats.includes(m.id));
  const me_ = who(me);
  const ready = Math.min(MAX, room.members.filter((m) => m.live).length);
  const short = MIN - ready;
  const start = <button className="btn btn--primary" type="button" onClick={() => act({ type: 'start' })}><i className="i i-play" />{S.wtStart}</button>;
  const wait = host && <Hold av={<Who a={host.avatar} host name={host.name} />} text={S.wtStarts} name={host.name} />;
  const side = peek ? <Live status={peek.status} since={peek.since} until={peek.until} lg onClick={peek.ret} />
    : short > 0 ? <InviteMore id={room.id} need={short} /> : isHost ? start : wait;
  const setup = isHost && !ro;
  return (
    <main className="wt wt-lobby" data-game="witness" data-phase={ro ? 'peek' : 'setup'}>
      <section className="wt-band" aria-labelledby="wt-title">
        <div className="gtitle"><h1 className="wt-title" id="wt-title" tabIndex={-1}>{GAMES.witness.title}</h1><GamePick game="witness" host={isHost && !ro} /></div>
        <Facts game="witness" watchers={watchers.length}>{!setup && <Fact icon="search" label={`${S.wtModes}: ${S.wtMode[v.mode]}`}>{S.wtMode[v.mode]}</Fact>}</Facts>
        {setup && <Setup><Seg label={S.wtModes} icon="search" items={MODES} value={v.mode} text={(m) => S.wtMode[m]} onPick={(m) => act({ type: 'mode', mode: m })} /></Setup>}
        <Err text={err} />
      </section>
      <div className="wt-stage">
        <div className="wt-art" aria-hidden="true">
          <Card id="where:5" cat="where" /><Card id={null} cat="who" back /><Card id="what:1" cat="what" />
        </div>
        <ul className="wt-pls">{seats.map((m) => <Player key={m.id} m={m} me={m.id === me} host={m.id === room.hostId} onPick={pick ? (el) => pick(m.id, anchorOf(el)) : undefined} />)}</ul>
      </div>
      {watchers.length > 0 && (
        <ul className="wt-watch" aria-label={S.cnWatchers}>
          {watchers.map((m) => <li key={m.id}><Av a={m.avatar} me={m.id === me} /><span><Nick name={m.name} /></span></li>)}
        </ul>
      )}
      <LobbyDock className="wt-ldock" phone={phone} me={me_ && !phone && <Me av={<Av a={me_.avatar} />} head={v.seats.includes(me) ? S.seated : S.watchingMe} />} end={side} />
      {phone && <PhoneDock>{side}</PhoneDock>}
    </main>
  );
}

/* ---------- нотатки ---------- */

type Mark = 'x' | 'o';
/** Нотатки лише в цьому браузері: позначки гравця на картках, ключ від роздачі (мої підказки й стіл). */
function useNotes(key: string) {
  const [marks, setMarks] = useState<Record<string, Mark>>(() => {
    try { return JSON.parse(localStorage.getItem(key) ?? '{}'); } catch { return {}; }
  });
  useEffect(() => {
    try { setMarks(JSON.parse(localStorage.getItem(key) ?? '{}')); } catch { setMarks({}); }
  }, [key]);
  const cycle = (id: string) => setMarks((m) => {
    const next = { ...m };
    if (!m[id]) next[id] = 'x';
    else if (m[id] === 'x') next[id] = 'o';
    else delete next[id];
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* приватний режим */ }
    return next;
  });
  return { marks, cycle };
}

/** Чиї картки я бачу: id картки → власник (за столом, у підказках, у того, хто пішов). */
function known(v: View, me: UserId) {
  const out = new Map<string, 'alibi' | 'gone' | UserId>();
  for (const [p, r] of Object.entries(v.racks)) if (r && p !== me) for (const c of r) out.set(c, p);
  for (const c of v.alibi) out.set(c, 'alibi');
  for (const c of v.gone) out.set(c, 'gone');
  return out;
}

function Notes({ v, me, who, notes, accuse, picks, onPick }: {
  v: View; me: UserId; who: Ctx['who']; notes: ReturnType<typeof useNotes>; accuse: boolean; picks: (string | null)[]; onPick: (cat: Cat, id: string) => void;
}) {
  const seen = known(v, me);
  return (
    <section className={cls('wt-notes', accuse && 'is-accuse')} aria-labelledby="wt-notes-h">
      <h2 className="wt-h" id="wt-notes-h">{accuse ? S.wtPick : S.wtNotes}</h2>
      {!accuse && v.alibi.length > 0 && (
        <div className="wt-alibi" role="group" aria-label={S.wtAlibi}>
          <i className="i i-eye" aria-hidden="true" />{v.alibi.map((id) => <Card key={id} id={id} cat={CARD[id].cat} small />)}
        </div>
      )}
      <div className="wt-cols">
        {CATS.map((cat, ci) => (
          <ul key={cat} className="wt-col" aria-label={S.wtCat[cat]}>
            <li className="wt-col__h">{S.wtCat[cat]}</li>
            {DECK.filter((d) => d.cat === cat).map((d) => {
              const s = seen.get(d.id), m = notes.marks[d.id];
              const owner = s && s !== 'alibi' && s !== 'gone' ? who(s) : undefined;
              const crossed = !!s || m === 'x';
              const on = picks[ci] === d.id;
              return (
                <li key={d.id}>
                  <button type="button" className={cls('wt-n', crossed && 'is-x', m === 'o' && !s && 'is-o', on && 'is-on')} data-color={d.color}
                    aria-pressed={accuse ? on : undefined} aria-label={`${d.name}, ${S.wtColorOne[d.color]}${s ? `, ${owner?.name ?? (s === 'alibi' ? S.wtAlibi : S.wtGone)}` : ''}`}
                    onClick={() => (accuse ? onPick(cat, d.id) : !s && notes.cycle(d.id))}>
                    <i className="wt-dot" aria-hidden="true" />
                    <span className="wt-n__t">{d.name}</span>
                    {owner ? <Av a={owner.avatar} className="wt-n__av" /> : s === 'alibi' ? <i className="i i-eye wt-n__i" aria-hidden="true" /> : m === 'o' && !s ? <i className="i i-check wt-n__i" aria-hidden="true" /> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        ))}
      </div>
    </section>
  );
}

/* ---------- журнал ---------- */

function Line({ e, who, me }: { e: ViewEntry; who: Ctx['who']; me: UserId }) {
  const nm = (p: UserId) => who(p)?.name ?? '';
  const av = (p: UserId) => { const m = who(p); return m && <Av a={m.avatar} me={p === me} className="wt-l__av" />; };
  if (e.kind === 'ask') return (
    <li className="wt-l">
      {av(e.by)}<i className="i i-right wt-l__to" aria-hidden="true" />{av(e.to)}
      <span className="wt-l__t"><span className="sr-only">{nm(e.by)}, {nm(e.to)}: </span>
        <span className="wt-q" data-color={e.color}>{S.wtQ(S.wtColor[e.color], e.cat && S.wtCat[e.cat])}</span>
        <span className="wt-l__s">{S.wtSees(e.answer)}</span></span>
      {e.self !== null && e.self !== undefined && <b className="wt-self num">{S.wtSelf(e.self)}</b>}
    </li>
  );
  if (e.kind === 'accuse') return (
    <li className={cls('wt-l', e.ok ? 'is-ok' : 'is-no')}>
      {av(e.by)}<span className="wt-l__t"><span className="sr-only">{nm(e.by)}: </span>{e.cards.map((c) => CARD[c]?.name).join(' · ')}</span>
      <b className="wt-verdict">{e.ok ? S.wtRight : S.wtWrong}</b>
    </li>
  );
  if (e.kind === 'gone') return <li className="wt-l is-gone">{av(e.by)}<span className="wt-l__t">{e.cards.map((c) => CARD[c]?.name).join(' · ')}</span><b className="wt-verdict">{S.wtGone}</b></li>;
  return null;
}

/* ---------- стіл: гра й підсумки ---------- */

function Table(c: Ctx & { endSession: () => void }) {
  const { v, room, me, act, err, who, phone } = c;
  const over = v.phase === 'over';
  const ending = useEnding(over);
  const root = useRef<HTMLElement>(null);
  const mine = v.phase === 'play' && v.me && v.turn === me;
  const out = v.out.includes(me);
  const notes = useNotes(`wt-notes:${room.id}:${v.seats.join()}:${v.alibi.join()}`);
  const [to, setTo] = useState<UserId | null>(null);
  const [color, setColor] = useState<Color | null>(null);
  const [cat, setCat] = useState<Cat | 'all'>('all');
  const [accuse, setAccuse] = useState(false);
  const [picks, setPicks] = useState<(string | null)[]>([null, null, null]);
  const [armed, tapAccuse] = useSure(v.turns);
  useEffect(() => { setTo(null); setColor(null); setAccuse(false); setPicks([null, null, null]); }, [v.turns]);
  // новий запис журналу: рядок вилітає згори
  const seenN = useRef<number | null>(null);
  useLayoutEffect(() => {
    const last = v.log.at(-1)?.n ?? 0;
    if (seenN.current !== null && last > seenN.current) A(root.current?.querySelector('.wt-log li'), [{ transform: 'translateY(-8px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: EO });
    seenN.current = last;
  }, [v.log]);

  const turnM = who(v.turn);
  const head = over ? null : (
    <div className="wt-head" role="status">
      {turnM && <><Av a={turnM.avatar} me={mine} />{mine ? <b className="wt-head__t">{S.wtMyTurn}</b> : <span className="wt-head__t">{S.wtTurn} <b><Nick name={turnM.name} /></b></span>}</>}
    </div>
  );
  const racks = over && v.over ? v.over.racks : v.racks;

  const seats = (
    <ul className="wt-table" aria-label={S.wtMine}>
      {v.seats.map((p) => {
        const m = who(p), r = racks[p];
        if (!m) return null;
        const self = p === me;
        return (
          <li key={p} className={cls('wt-seat', v.turn === p && 'is-turn', self && 'is-me', v.out.includes(p) && 'is-out', !m.online && 'is-away')} data-id={p} aria-label={S.wtCardsOf(m.name)}>
            <span className="wt-seat__who"><Av a={m.avatar} me={self} /><span className="wt-seat__n"><Nick name={m.name} /></span>
              {v.out.includes(p) && <span className="wt-seat__out">{S.wtOut}</span>}{!m.online && <span className="wt-seat__out">{S.away}</span>}</span>
            <span className="wt-rack">
              {CATS.map((k, i) => <Card key={k} cat={k} id={r ? r[i] : null} back={!r} pick={self && accuse ? picks[i] : null} />)}
            </span>
          </li>
        );
      })}
    </ul>
  );

  const ask = mine && !accuse && (
    <section className="wt-ask" aria-label={S.wtAsk}>
      <div className="wt-ask__row" role="radiogroup" aria-label={S.wtAskWho}>
        {v.seats.filter((p) => p !== me).map((p) => {
          const m = who(p);
          return m && <button key={p} type="button" role="radio" aria-checked={to === p} className={cls('wt-to', to === p && 'is-on')} onClick={() => setTo(p)}>
            <Av a={m.avatar} /><span><Nick name={m.name} /></span></button>;
        })}
      </div>
      <div className="wt-ask__row" role="radiogroup" aria-label={S.wtAskWhat}>
        {COLORS.map((k) => <button key={k} type="button" role="radio" aria-checked={color === k} data-color={k} className={cls('wt-color', color === k && 'is-on')} onClick={() => setColor(k)}>{S.wtColor[k]}</button>)}
      </div>
      {v.mode === 'both' && <Seg className="wt-cats" label={S.wtCats} items={['all', ...CATS] as const} value={cat} text={(k) => (k === 'all' ? S.wtCats : S.wtCat[k])} onPick={setCat} />}
    </section>
  );

  let dock: ReactNode = null;
  if (mine && !accuse) dock = <>
    <button className="btn btn--secondary" type="button" onClick={() => setAccuse(true)}>{S.wtAccuse}</button>
    <button className="btn btn--primary" type="button" disabled={!to || !color} onClick={() => to && color && act({ type: 'ask', turns: v.turns, to, color, cat: cat === 'all' ? null : cat })}>
      <i className="i i-search" />{S.wtAsk}</button>
  </>;
  else if (mine && accuse) dock = <>
    <button className="btn btn--secondary" type="button" onClick={() => { setAccuse(false); setPicks([null, null, null]); }}>{S.wtCancel}</button>
    <button className={cls('btn btn--primary', armed && 'is-armed')} type="button" disabled={picks.some((p) => !p)}
      onClick={() => tapAccuse(() => act({ type: 'accuse', turns: v.turns, cards: picks as string[] }))}>{armed ? S.wtAccuseSure : S.wtAccuse}</button>
  </>;

  const log = [...v.log].reverse().filter((e) => e.kind !== 'over');
  return (
    <main className={cls('wt wt-play', over && 'is-over')} data-game="witness" data-phase={v.phase} ref={root}>
      <h1 className="sr-only" tabIndex={-1}>{GAMES.witness.title}</h1>
      {head}
      <Err text={err} />
      <div className="wt-grid">
        {seats}
        {ask}
        {v.me && !out && !over && <Notes v={v} me={me} who={who} notes={notes} accuse={accuse}
          picks={picks} onPick={(k, id) => setPicks((ps) => ps.map((x, i) => (CATS[i] === k ? (x === id ? null : id) : x)))} />}
        {log.length > 0 && (
          <section className="wt-logs" aria-labelledby="wt-log-h">
            <h2 className="wt-h" id="wt-log-h">{S.wtLog}</h2>
            <ol className="wt-log">{log.map((e) => <Line key={e.n} e={e} who={who} me={me} />)}</ol>
          </section>
        )}
      </div>
      {dock && <footer className="wt-dock"><div className="wt-dock__in">{dock}</div></footer>}
      {over && <WtResults {...c} live={ending} phone={phone} />}
    </main>
  );
}

function WtResults({ v, room, me, act, err, sealed, who, endSession, live }: Ctx & { endSession: () => void; live: boolean }) {
  const o = v.over;
  if (!o) return null;
  const w = o.winner, wm = who(w);
  const rest = o.players.filter((p) => p !== w);
  const cards = (p: UserId) => <span className="res__word">{(o.racks[p] ?? []).map((c) => CARD[c]?.name).join(' · ')}</span>;
  return (
    <Results id="wt-res" room={room} me={me} who={who} sealed={sealed} msg={err}
      label={w ? S.resWin : S.resOver} title={w ? wm?.name ?? '' : S.wtNobody}
      color={wm ? { color: `var(--av-${wm.avatar.c})` } : undefined}
      line={w ? `${S.resWin} · ${wm?.name ?? ''}` : `${S.resOver} · ${S.wtNobody}`}
      winners={w ? [w] : []} rest={rest} restTail={(p) => cards(p)}
      back={{ label: S.wtToRoom, onClick: endSession }} again={{ label: S.wtAgain, onClick: () => act({ type: 'rematch' }) }}
      live={live} rise={live} at={live ? 900 : 0} fly={!live} />
  );
}
