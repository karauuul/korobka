// Морський бій, клієнт (docs/spec-battleship.md): лобі з двома командами, розстановка, бій, підсумки.
// Одне дерево на телефон і десктоп: на десктопі два поля поруч, на телефоні одне з перемикачем (battleship.css).
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { GameProps } from '../../room/game-props.ts';
import { GamePick } from '../../room/pick.tsx';
import { Av, InviteMore, Live, Nick, PHONE, Who, anchorOf, cls, useMedia } from '../../room/ui.tsx';
import { Fact, Facts, Hold, LobbyDock, Me, PhoneDock, Seg, Setup } from '../../room/lobby.tsx';
import { Results, useEnding } from '../../room/Results.tsx';
import { pickup } from '../../shared/fly.ts';
import { A, EO, SPR } from '../../shared/motion.ts';
import type { MemberView, RoomView, UserId } from '../../shared/protocol.ts';
import { S } from '../../shared/strings/index.ts';
import { GAMES } from '../meta.ts';
import { COLS, SIZE, TEAMS, cellName, other, type Action, type BoardView, type Team, type View } from './types.ts';
import './battleship.css';

const MIN = GAMES.battleship.min, MAX = GAMES.battleship.max, TEAM_MAX = MAX / 2;
type Act = (a: Action) => Promise<string | null>;
type Ctx = { v: View; room: RoomView; me: UserId; act: Act; err: string | null; sealed: boolean; phone: boolean; who: (id: UserId | null | undefined) => MemberView | undefined };

export default function Game({ view: v, room, me, send, endSession, sealed = false, notice = null, peek, pick }: GameProps<View, Action>) {
  const [err, setErr] = useState<string | null>(null);
  const phone = useMedia(PHONE);
  useLayoutEffect(() => pickup(document.querySelector<HTMLElement>('.bs-stage, .bs-seas')), []);
  useEffect(() => {
    if (!err) return;
    const t = setTimeout(() => setErr(null), 3000);
    return () => clearTimeout(t);
  }, [err]);
  const act: Act = async (a) => {
    const r = await send(a);
    if (r.ok) return null;
    if (r.code !== 'STALE' && r.code !== 'PHASE') setErr(S.bsErr[r.code] ?? S.bsFail);
    return r.code;
  };
  const who = (id: UserId | null | undefined) => (id ? room.members.find((m) => m.id === id) : undefined);
  const c: Ctx = { v, room, me, act, err: err ?? notice, sealed, phone, who };
  if (v.phase === 'setup' || peek) return <Lobby {...c} peek={peek} pick={pick} />;
  return <Battle {...c} endSession={endSession} />;
}

const Err = ({ text }: { text: string | null }) => <p className="bs-err" role="status">{text}</p>;
const teamOf = (v: View, t: Team) => Object.keys(v.teams).filter((p) => v.teams[p] === t);

/* ---------- лобі: це кімната ---------- */

function Player({ m, me, host, onPick }: { m: MemberView; me: boolean; host: boolean; onPick?: (el: Element) => void }) {
  const body = <>
    <Who a={m.avatar} host={host} name={m.name} />
    <span className="bs-pc__n"><Nick name={m.name} /></span>
    {me && <span className="pill-me">{S.you}</span>}
    {!m.online && <span className="bs-pc__s">{S.away}</span>}
  </>;
  return (
    <li className={cls('bs-pl', !m.online && 'is-away')} data-me={me || undefined} data-id={m.id}>
      {onPick
        ? <button className="bs-pc" type="button" aria-haspopup="dialog" aria-label={S.cnPlayerMenu(m.name)} onClick={(e) => onPick(e.currentTarget)}>{body}</button>
        : <div className="bs-pc">{body}</div>}
    </li>
  );
}

function Lobby({ v, room, me, act, err, who, phone, peek, pick }: Ctx & { peek?: GameProps<View, Action>['peek']; pick?: GameProps<View, Action>['pick'] }) {
  const ro = v.phase !== 'setup';
  const isHost = room.hostId === me;
  const host = who(room.hostId);
  const watchers = room.members.filter((m) => m.online && !v.teams[m.id]);
  const mine = v.teams[me] as Team | undefined;
  const me_ = who(me);
  const live = (p: UserId) => who(p)?.live === true;
  const seated = Object.keys(v.teams).filter(live).length;
  const empty = TEAMS.some((t) => !teamOf(v, t).some(live));
  const short = Math.max(0, MIN - room.members.filter((m) => m.live).length);
  const block = seated < MIN ? S.bsErr.NEED_PLAYERS : empty ? S.bsNeedTeam : null;
  const start = (
    <button className="btn btn--primary" type="button" disabled={!!block} aria-label={block ?? undefined} onClick={() => act({ type: 'start' })}>
      {!block && <i className="i i-play" />}{block ? S.bsNeedTeam : S.bsStart}
    </button>
  );
  const mix = (
    <button className={cls('btn btn--quiet', phone && 'btn--icon')} type="button" aria-label={S.bsMix} onClick={() => act({ type: 'mix' })}>
      <i className="i i-shuffle" />{!phone && S.bsMix}
    </button>
  );
  const wait = host && <Hold av={<Who a={host.avatar} host name={host.name} />} text={S.bsStarts} name={host.name} />;
  const side = peek ? <Live status={peek.status} since={peek.since} until={peek.until} lg onClick={peek.ret} />
    : short > 0 ? <InviteMore id={room.id} need={short} /> : isHost ? <>{!phone && mix}{start}</> : wait;
  const setup = isHost && !ro;
  const first = setup
    ? <Seg label={S.bsFirst} icon="flame" items={TEAMS} value={v.first} text={(t) => S.bsTeam[t]} onPick={(t) => act({ type: 'first', team: t })} />
    : <Fact icon="flame" label={`${S.bsFirst}: ${S.bsTeam[v.first]}`}>{S.bsTeam[v.first]}</Fact>;
  const o = mine && other(mine);
  const acts = !ro && <>
    {mine && o && teamOf(v, o).length < TEAM_MAX && <button className="btn btn--quiet" type="button" onClick={() => act({ type: 'team', team: o })}><i className="i i-swap" />{S.bsSwitch}</button>}
    {!mine && TEAMS.map((t) => teamOf(v, t).length < TEAM_MAX && <button key={t} className="btn btn--quiet" type="button" onClick={() => act({ type: 'team', team: t })}>{S.cnMoveTo[t]}</button>)}
    {phone && isHost && mix}
  </>;
  return (
    <main className="bs bs-lobby" data-game="battleship" data-phase={ro ? 'peek' : 'setup'}>
      <section className="bs-band" aria-labelledby="bs-title">
        <div className="gtitle"><h1 className="bs-title" id="bs-title" tabIndex={-1}>{GAMES.battleship.title}</h1><GamePick game="battleship" host={isHost && !ro} /></div>
        <Facts game="battleship" watchers={watchers.length}>{!setup && first}</Facts>
        {setup && <Setup>{first}</Setup>}
        <Err text={err} />
      </section>
      <div className="bs-stage">
        {TEAMS.map((t) => (
          <section key={t} className={cls('bs-team', `is-${t}`)} aria-labelledby={`bs-t-${t}`}>
            <h2 className="bs-team__h" id={`bs-t-${t}`}>{S.bsTeam[t]}<span className="num">{teamOf(v, t).length}</span></h2>
            <ul className="bs-pls">
              {teamOf(v, t).map((p) => who(p)).filter((m) => !!m).map((m) => (
                <Player key={m.id} m={m} me={m.id === me} host={m.id === room.hostId} onPick={pick ? (el) => pick(m.id, anchorOf(el)) : undefined} />
              ))}
            </ul>
          </section>
        ))}
      </div>
      {watchers.length > 0 && (
        <ul className="bs-watch" aria-label={S.bsWatchers}>
          {watchers.map((m) => <li key={m.id}><Av a={m.avatar} me={m.id === me} /><span><Nick name={m.name} /></span></li>)}
        </ul>
      )}
      <LobbyDock className="bs-ldock" phone={phone} acts={acts}
        me={me_ && <Me className={cls('bs-me', mine && `is-${mine}`)} av={<Av a={me_.avatar} />} head={mine ? S.bsTeam[mine] : S.watchingMe} />} end={side} />
      {phone && <PhoneDock>{side}</PhoneDock>}
    </main>
  );
}

/* ---------- поле ---------- */

type CellKind = 'water' | 'ship' | 'hit' | 'sunk' | 'miss' | 'auto';
function kinds(b: BoardView): CellKind[] {
  const out: CellKind[] = Array(SIZE * SIZE).fill('water');
  for (const sh of b.ships ?? []) for (const i of sh) out[i] = 'ship';
  for (const i of b.auto) out[i] = 'auto';
  for (const i of b.shots) out[i] = 'miss';
  for (const i of b.hits) out[i] = 'hit';
  for (const sh of b.sunk) for (const i of sh) out[i] = 'sunk';
  return out;
}
const CELL_LABEL: Record<CellKind, string> = { water: S.bsWater, ship: S.bsDeck, hit: S.bsHitCell, sunk: S.bsSunk, miss: S.bsShot, auto: S.bsShot };

/** Поле 10 × 10 з літерами й цифрами. aim: обрана ціль; onAim: клітинки, куди ще не стріляли, натискаються. */
function Sea({ t, b, title, aim, onAim, last }: { t: Team; b: BoardView; title: ReactNode; aim?: number | null; onAim?: (i: number) => void; last?: number | null }) {
  const k = kinds(b);
  const afloat = b.afloat.map((n, size) => ({ n, size })).filter((x) => x.size > 0).reverse();
  return (
    <section className={cls('bs-sea', `is-${t}`, onAim && 'is-target')} data-team={t} aria-label={typeof title === 'string' ? title : undefined}>
      <h2 className="bs-sea__h">{title}</h2>
      <div className="bs-grid" role="grid">
        <span className="bs-corner" aria-hidden="true" />
        {COLS.map((c) => <span key={c} className="bs-lab" aria-hidden="true">{c}</span>)}
        {Array.from({ length: SIZE }, (_, r) => (
          <div key={r} className="bs-row" role="row">
            <span className="bs-lab" aria-hidden="true">{r + 1}</span>
            {Array.from({ length: SIZE }, (_, cc) => {
              const i = r * SIZE + cc, kind = k[i];
              const free = kind === 'water' || kind === 'ship';
              const cn = cls('bs-c', `is-${kind}`, aim === i && 'is-aim', last === i && 'is-last');
              const label = S.bsCell(cellName(i), CELL_LABEL[kind]);
              return onAim && free
                ? <button key={i} type="button" role="gridcell" className={cn} data-i={i} aria-label={label} aria-pressed={aim === i} onClick={() => onAim(i)} />
                : <span key={i} role="gridcell" className={cn} data-i={i} aria-label={label} />;
            })}
          </div>
        ))}
      </div>
      <p className="bs-afloat" aria-label={S.bsShips(b.afloat.reduce((a, x) => a + x, 0))}>
        {afloat.map(({ n, size }) => (
          <span key={size} className={cls('bs-fl', !n && 'is-gone')}><i style={{ width: `${size * 0.75}em` }} aria-hidden="true" /><b className="num">{n}</b></span>
        ))}
      </p>
    </section>
  );
}

/** Новий постріл з логу: клітинка підстрибує, потоплений корабель здригається. Перший знімок нічого не грає. */
function useShots(v: View, root: RefObject<HTMLElement | null>) {
  const seen = useRef<number | null>(null);
  useLayoutEffect(() => {
    const last = v.log.at(-1)?.n ?? 0;
    const from = seen.current;
    seen.current = last;
    if (from === null) return;
    for (const e of v.log) {
      if (e.n <= from || e.kind !== 'shot') continue;
      const sea = root.current?.querySelector(`.bs-sea[data-team="${other(e.team)}"]`);
      const cell = sea?.querySelector<HTMLElement>(`.bs-c[data-i="${e.cell}"]`);
      A(cell, [{ transform: 'scale(.4)' }, { transform: 'none' }], { duration: 320, easing: SPR });
      if (e.sunk) for (const i of e.sunk) A(sea?.querySelector(`.bs-c[data-i="${i}"]`), [{ transform: 'none' }, { transform: 'translateY(3px)', offset: 0.4 }, { transform: 'none' }], { duration: 420, easing: EO, delay: 120 });
    }
  }, [v.log]);
}

/* ---------- розстановка, бій, підсумки ---------- */

function Battle(c: Ctx & { endSession: () => void }) {
  const { v, room, me, act, err, who, phone } = c;
  const root = useRef<HTMLElement>(null);
  useShots(v, root);
  const over = v.phase === 'over';
  const ending = useEnding(over);
  const mine = v.me;
  const ours = mine ?? 'a', theirs = other(ours);
  const myTurn = v.phase === 'fire' && !!mine && v.turn === mine;
  const [aim, setAim] = useState<number | null>(null);
  useEffect(() => setAim(null), [v.n]);
  // телефон: одне поле; у свій хід поле суперників, у чужий своє
  const [tab, setTab] = useState<Team>(myTurn ? theirs : ours);
  useEffect(() => { if (v.phase === 'fire' && mine) setTab(v.turn === mine ? theirs : ours); }, [v.turn, v.phase]);
  const last = v.last;

  const titleOf = (t: Team) => (mine ? (t === mine ? S.bsOurs : S.bsTheirs) : S.bsFleet[t]);
  const sea = (t: Team) => (
    <Sea key={t} t={t} b={v.boards[t]} title={titleOf(t)} last={last && other(last.team) === t ? last.cell : null}
      aim={myTurn && t === theirs ? aim : null} onAim={myTurn && t === theirs ? setAim : undefined} />
  );
  const order: Team[] = mine ? [ours, theirs] : ['a', 'b'];

  let head: ReactNode = null;
  if (v.phase === 'place') {
    const foe = mine ? v.boards[other(mine)].ready : v.boards.a.ready && v.boards.b.ready;
    head = <><span className="bs-head__t">{S.bsPlacing}</span>{mine && <span className={cls('bs-head__shot', foe && 'is-ok')}>{foe ? S.bsFoeReady : S.bsWaitFoe}</span>}</>;
  }
  else if (v.phase === 'fire') {
    const shot = last && <span className={cls('bs-head__shot', last.hit && 'is-hit')}>{cellName(last.cell)} · {last.sunk ? S.bsSunk : last.hit ? S.bsHit : S.bsMiss}</span>;
    head = <><span className={cls('bs-head__t', `is-${v.turn}`)}>{mine ? (myTurn ? S.bsOurTurn : S.bsTheirTurn) : S.bsTurn[v.turn]}</span>{shot}</>;
  }

  let dock: ReactNode = null;
  if (v.phase === 'place' && mine) {
    const ready = v.boards[mine].ready;
    dock = <>
      {ready
        ? <button className="btn btn--secondary" type="button" onClick={() => act({ type: 'ready', on: false })}>{S.bsUnready}</button>
        : <>
            <button className="btn btn--secondary" type="button" onClick={() => act({ type: 'shuffle' })}><i className="i i-shuffle" />{S.bsShuffle}</button>
            <button className="btn btn--primary" type="button" onClick={() => act({ type: 'ready', on: true })}><i className="i i-check" />{S.bsReady}</button>
          </>}
    </>;
  } else if (myTurn) {
    dock = <>
      <span className="bs-dock__t">{aim !== null ? <><span>{S.bsAim}</span> <b className="num">{cellName(aim)}</b></> : S.bsOurTurn}</span>
      <button className="btn btn--primary" type="button" disabled={aim === null} onClick={() => aim !== null && act({ type: 'fire', n: v.n, cell: aim })}>
        <i className="i i-flame" />{S.bsFire}</button>
    </>;
  }

  const seas = v.phase === 'place' && mine ? [sea(mine)] : phone && !over ? [sea(tab)] : order.map(sea);
  return (
    <main className={cls('bs bs-play', over && 'is-over')} data-game="battleship" data-phase={v.phase} ref={root}>
      <h1 className="sr-only" tabIndex={-1}>{GAMES.battleship.title}</h1>
      {head && <div className="bs-head" role="status">{head}</div>}
      <Err text={err} />
      {phone && v.phase === 'fire' && (
        <Seg className="bs-tabs" label={S.bsFire} items={order} value={tab} text={titleOf} onPick={setTab} />
      )}
      <div className={cls('bs-seas', seas.length === 1 && 'is-one')}>{seas}</div>
      {!over && dock && <footer className="bs-dock"><div className="bs-dock__in">{dock}</div></footer>}
      {over && <BsResults {...c} live={ending} />}
    </main>
  );
}

function BsResults({ v, room, me, act, err, sealed, who, endSession, live }: Ctx & { endSession: () => void; live: boolean }) {
  const o = v.over;
  if (!o) return null;
  const w = o.winner;
  const players = o.players;
  const winners = w ? players.filter((p) => o.teams[p] === w) : [];
  const rest = players.filter((p) => !winners.includes(p));
  const sunk = (t: Team) => v.boards[other(t)].sunk.length;
  const score = w ? S.bsScore(sunk(w), sunk(other(w))) : S.bsScore(sunk('a'), sunk('b'));
  return (
    <Results id="bs-res" room={room} me={me} who={who} sealed={sealed} msg={err}
      label={w ? S.resWin : S.resOver} title={w ? S.bsTeam[w] : S.bsNobody} tone={w ? `is-${w}` : undefined}
      sub={<span className="num">{score}</span>} line={w ? `${S.resWin} · ${S.bsTeam[w]} · ${score}` : `${S.resOver} · ${S.bsNobody}`}
      winners={winners} winTone={w ? `is-${w}` : undefined} rest={rest}
      back={{ label: S.bsToRoom, onClick: endSession }} again={{ label: S.bsAgain, onClick: () => act({ type: 'rematch' }) }}
      live={live} rise={live} at={live ? 900 : 0} fly={!live} />
  );
}

