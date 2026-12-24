// Морський бій, клієнт (docs/spec-battleship.md): лобі з двома командами, розстановка, бій, підсумки.
// Одне дерево на телефон і десктоп: на десктопі два поля поруч, на телефоні в бою одне з перемикачем (battleship.css).
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import type { GameProps } from '../../room/game-props.ts';
import { Free, Hold, LobbyDock, LobbyTop, Fact, Me, PhoneDock, Seat, Seg, Watchers, nickEm } from '../../room/lobby.tsx';
import { Results, useEnding } from '../../room/Results.tsx';
import { useSeatsFx } from '../../room/seats-fx.ts';
import { Rail } from '../../room/Throw.tsx';
import { Av, InviteMore, Live, Nick, PHONE, Who, cls, useMedia } from '../../room/ui.tsx';
import { A, EO, SPR } from '../../shared/motion.ts';
import type { MemberView, RoomView, UserId } from '../../shared/protocol.ts';
import { S } from '../../shared/strings/index.ts';
import { GAMES } from '../meta.ts';
import * as sfx from './sfx.ts';
import { actor } from './signal.ts';
import { COLS, SIZE, TEAMS, cellName, other, type Action, type BoardView, type Ship, type Team, type View } from './types.ts';
import './battleship.css';

const MIN = GAMES.battleship.min, MAX = GAMES.battleship.max, TEAM_MAX = MAX / 2;
type Props = GameProps<View, Action>;
type Ctx = { v: View; room: RoomView; me: UserId; act: (a: Action) => void; err: string | null; sealed: boolean; phone: boolean; who: (id: UserId | null | undefined) => MemberView | undefined };

export default function Game({ view: v, room, me, send, endSession, sealed = false, notice = null, peek, pick, arrived }: Props) {
  const [err, setErr] = useState<string | null>(null), phone = useMedia(PHONE);
  useEffect(() => {
    if (!err) return;
    const t = setTimeout(() => setErr(null), 3000);
    return () => clearTimeout(t);
  }, [err]);
  const act: Ctx['act'] = async (a) => {
    const r = await send(a);
    if (!r.ok && r.code !== 'STALE' && r.code !== 'PHASE') setErr(S.bsErr[r.code] ?? S.bsFail);
  };
  // хто вийшов після кінця, лишається в підсумках з тим, що було видно
  const seen = useRef(new Map<UserId, MemberView>());
  for (const m of room.members) seen.current.set(m.id, m);
  const who: Ctx['who'] = (id) => (id ? room.members.find((m) => m.id === id) ?? seen.current.get(id) : undefined);
  const c: Ctx = { v, room, me, act, err: err ?? notice, sealed, phone, who };
  return v.phase === 'setup' || peek ? <Lobby {...c} peek={peek} pick={pick} arrived={arrived} />
    : <Battle key={room.session ? `${room.session.id}:${room.session.match}` : ''} {...c} endSession={endSession} />;
}

const teamOf = (v: View, t: Team) => Object.keys(v.teams).filter((p) => v.teams[p] === t);
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/* ---------- лобі: це кімната ---------- */

/** Аркуш у клітинку з кораблями: лице карток, що виглядають з-за місць. */
const MINI: Ship[][] = [[[0, 1, 2], [9, 13], [16]], [[1], [4, 8, 12], [10, 11]], [[0, 4], [2, 3], [13, 14, 15]]];
const DECK = MINI.map((ships, i) => <span className="bs-mini" key={i}><Fleet ships={ships} size={4} /></span>);

function Lobby({ v, room, me, act, err, who, phone, peek, pick, arrived }: Ctx & Pick<Props, 'peek' | 'pick' | 'arrived'>) {
  const ref = useRef<HTMLElement>(null);
  useSeatsFx(ref, arrived);
  const ro = v.phase !== 'setup', isHost = room.hostId === me, setup = isHost && !ro;
  const host = who(room.hostId), me_ = who(me), mine = v.teams[me] as Team | undefined;
  const watch = room.members.filter((m) => m.online && !v.teams[m.id]);
  // так само рахує сервер (begin): двоє на зв’язку і в кожній команді хтось є
  const live = (p: UserId) => who(p)?.live === true;
  const short = Math.max(0, MIN - room.members.filter((m) => m.live).length), empty = TEAMS.some((t) => !teamOf(v, t).some(live));
  const sides = TEAMS.map((t) => teamOf(v, t).flatMap((p) => room.members.find((m) => m.id === p) ?? []));
  const rows = Math.max(...sides.map((x) => x.length), 1), longest = Math.max(4, ...sides.flat().map((m) => nickEm(m.name)));
  const p = { room, me, host: room.hostId, ro, onPick: pick }, room4 = (t: Team) => teamOf(v, t).length < TEAM_MAX;

  const mix = <button className={cls('btn btn--quiet', phone && 'btn--icon')} type="button" aria-label={S.bsMix} onClick={() => act({ type: 'mix' })}><i className="i i-shuffle" />{!phone && S.bsMix}</button>;
  const side = peek ? <Live status={peek.status} since={peek.since} until={peek.until} lg onClick={peek.ret} />
    : short > 0 ? <InviteMore id={room.id} need={short} />
      : isHost ? <>{mix}<button className="btn btn--primary" type="button" disabled={empty} onClick={() => act({ type: 'start' })}>{!empty && <i className="i i-play" />}{empty ? S.bsNeedTeam : S.bsStart}</button></>
        : host ? <Hold av={<Who a={host.avatar} host name={host.name} />} text={S.bsStarts} name={host.name} /> : null;
  const swap = !ro && mine && room4(other(mine)) && <button className="btn btn--quiet" type="button" onClick={() => act({ type: 'team', team: other(mine) })}><i className="i i-swap" />{S.bsSwitch}</button>;
  return (
    <main className="lob bs-lobby" data-game="battleship" data-phase={ro ? 'peek' : 'setup'}>
      <LobbyTop game="battleship" room={room} watchers={watch.length} setup={setup} err={err}
        sets={<Seg label={S.bsFirst} icon="flame" items={TEAMS} value={v.first} text={(t) => S.bsTeam[t]} onPick={(t) => act({ type: 'first', team: t })} />}>
        {!setup && <Fact icon="flame" label={`${S.bsFirst}: ${S.bsTeam[v.first]}`}>{S.bsTeam[v.first]}</Fact>}
      </LobbyTop>
      <section className="seats bs-sides" ref={ref} aria-label={S.seated} style={{ '--n': rows, '--rows': phone ? rows : Math.ceil(rows / 2), '--l': longest, '--ix': 0, '--fan': '19deg' } as CSSProperties}>
        <div className="seats__deck" aria-hidden="true">{DECK.map((x, i) => <span key={i} style={{ '--i': i - 1 } as CSSProperties}>{x}</span>)}</div>
        <div className="bs-sides__l">
          {TEAMS.map((t, i) => (
            <section key={t} className={cls('bs-side', `is-${t}`)} aria-labelledby={`bs-t-${t}`}>
              <h2 className="bs-side__h" id={`bs-t-${t}`}>{S.bsTeam[t]}</h2>
              <ol className="seats__l">
                {sides[i].map((m) => <Seat key={m.id} m={m} {...p} />)}
                {!ro && !mine && room4(t) ? <li><button className="seat seat--free" type="button" aria-label={S.cnMoveTo[t]} onClick={() => act({ type: 'team', team: t })}><i className="i i-plus" />{S.dcSeat}</button></li>
                  : !sides[i].length && <li><Free k={i} /></li>}
              </ol>
            </section>
          ))}
        </div>
        <Watchers list={watch} {...p} />
      </section>
      <LobbyDock phone={phone} acts={swap} me={me_ && (!phone || swap) && <Me av={<Av a={me_.avatar} />} head={mine ? S.bsTeam[mine] : S.watchingMe} />} end={side} />
      {phone && <PhoneDock>{side}</PhoneDock>}
    </main>
  );
}

/* ---------- поле ---------- */

/** Кораблі цілими корпусами поверх клітинок. hits: палуби, у які влучили; sunk: корпуси на дні. */
function Fleet({ ships, sunk = [], hits = [], size = SIZE, last }: { ships: Ship[]; sunk?: Ship[]; hits?: number[]; size?: number; last?: number | null }) {
  const down = new Set(sunk.map((s) => s.join()));
  return (
    <div className="bs-fleet" aria-hidden="true">
      {[...ships.filter((s) => !down.has(s.join())), ...sunk].map((s) => {
        const [a, z] = [Math.min(...s), Math.max(...s)], tall = z - a >= size;
        return <i key={s.join()} className={cls('bs-ship', tall && 'is-tall', down.has(s.join()) && 'is-sunk')} data-len={s.length} data-at={a}
          style={{ gridArea: `${Math.floor(a / size) + 1}/${a % size + 1}/${Math.floor(z / size) + 2}/${z % size + 2}` }} />;
      })}
      {hits.map((i) => <i key={i} className={cls('bs-hit', last === i && 'is-last', sunk.some((s) => s.includes(i)) && 'is-sunk')} data-hit={i} style={{ gridArea: `${Math.floor(i / size) + 1}/${i % size + 1}` }} />)}
    </div>
  );
}

const Crew = ({ ids, who, me }: { ids: UserId[]; who: Ctx['who']; me: UserId }) => (
  <span className="bs-crew">{ids.map((p) => { const m = who(p); return m && <Av key={p} a={m.avatar} me={p === me} vt={p} className={m.online ? undefined : 'is-away'} />; })}</span>
);

/** Поле 10 × 10 з літерами й цифрами. aim: обрана ціль; onAim: клітинки, куди ще не стріляли, натискаються. */
function Sea({ t, b, title, crew, aim, onAim, last }: { t: Team; b: BoardView; title: string; crew?: { ids: UserId[]; who: Ctx['who']; me: UserId }; aim?: number | null; onAim?: (i: number) => void; last: number | null }) {
  const at = (xs: readonly number[]) => new Set(xs);
  const hits = at(b.hits), miss = at(b.shots), auto = at(b.auto), sunk = at(b.sunk.flat()), deck = at(b.ships?.flat() ?? []);
  const label = (i: number) => S.bsCell(cellName(i), sunk.has(i) ? S.bsSunk : hits.has(i) ? S.bsHit : miss.has(i) || auto.has(i) ? S.bsMiss : deck.has(i) ? S.bsDeck : S.bsWater);
  const afloat = range(b.afloat.length).filter((len) => len > 0).reverse();
  return (
    <section className={cls('bs-sea', `is-${t}`, onAim && 'is-target')} data-team={t} aria-labelledby={`bs-s-${t}`}>
      <header className="bs-sea__h"><h2 id={`bs-s-${t}`}>{title}</h2>{crew && <Crew {...crew} />}</header>
      <div className="bs-grid">
        <div className="bs-cols" aria-hidden="true">{COLS.map((c) => <span key={c}>{c}</span>)}</div>
        <div className="bs-rows" aria-hidden="true">{range(SIZE).map((r) => <span key={r}>{r + 1}</span>)}</div>
        <div className="bs-cells" role="grid" aria-labelledby={`bs-s-${t}`}>
          {range(SIZE).map((r) => (
            <div key={r} className="bs-row" role="row">
              {range(SIZE).map((k) => {
                const i = r * SIZE + k, shot = miss.has(i) || auto.has(i);
                const p = { role: 'gridcell', className: cls('bs-c', !hits.has(i) && (miss.has(i) ? 'is-miss' : auto.has(i) && 'is-auto'), aim === i && 'is-aim', last === i && 'is-last'), 'data-i': i, 'aria-label': label(i) };
                return onAim && !shot ? <button key={i} type="button" {...p} aria-selected={aim === i} onClick={() => onAim(i)} /> : <span key={i} {...p} />;
              })}
            </div>
          ))}
        </div>
        <Fleet ships={b.ships ?? []} sunk={b.sunk} hits={b.hits} last={last} />
      </div>
      <p className="bs-afloat" role="img" aria-label={S.bsShips(b.afloat.reduce((a, x) => a + x, 0))}>
        {afloat.map((len) => <span key={len} className={cls('bs-fl', !b.afloat[len] && 'is-gone')}><i className="bs-ship" style={{ '--len': len } as CSSProperties} /><b className="num">{b.afloat[len]}</b></span>)}
      </p>
    </section>
  );
}

/** Рух і звук нового: постріл з логу, інша розстановка. Перший знімок лише ставить флот на воду. */
function useFx(v: View, root: RefObject<HTMLElement | null>) {
  const seen = useRef(v.log.at(-1)?.n ?? 0), fleet = JSON.stringify(v.me && v.phase === 'place' ? v.boards[v.me].ships : null), was = useRef('');
  useLayoutEffect(() => {
    if (fleet === was.current) return;
    was.current = fleet;
    if (fleet === 'null') return;
    sfx.deal();
    root.current?.querySelectorAll('.bs-fleet>.bs-ship').forEach((x, i) => A(x, [{ transform: 'translateY(-40px)', opacity: 0 }, { opacity: 1, offset: 0.3 }, { transform: 'none', opacity: 1 }], { duration: 420, delay: i * 25, easing: SPR }));
  }, [fleet]);
  useLayoutEffect(() => {
    const from = seen.current;
    seen.current = v.log.at(-1)?.n ?? 0;
    for (const e of v.log) {
      if (e.n <= from || e.kind !== 'shot') continue;
      if (e.sunk) sfx.sunk(); else if (e.hit) sfx.hit(); else sfx.miss();
      const sea = root.current?.querySelector(`.bs-sea[data-team="${other(e.team)}"]`);
      A(sea?.querySelector(e.hit ? `[data-hit="${e.cell}"]` : `[data-i="${e.cell}"]`), [{ transform: 'scale(.3)' }, { transform: 'none' }], { duration: 360, easing: SPR });
      if (e.sunk) A(sea?.querySelector(`.bs-fleet>.bs-ship[data-at="${Math.min(...e.sunk)}"]`), [{ transform: 'translateY(-5px)' }, { transform: 'translateY(4px) rotate(-3deg)', offset: 0.45 }, { transform: 'none' }], { duration: 520, easing: EO, delay: 120 });
    }
  }, [v.log]);
}

/* ---------- розстановка, бій, підсумки ---------- */

function Battle(c: Ctx & Pick<Props, 'endSession'>) {
  const { v, room, me, act, err, who, phone, sealed, endSession } = c;
  const root = useRef<HTMLElement>(null);
  useFx(v, root);
  const over = v.phase === 'over', live = useEnding(over), mine = v.me, ours = mine ?? 'a', theirs = other(ours);
  useEffect(() => { if (live) { scrollTo(0, 0); return sfx.end(300); } }, [live]);
  const fire = v.phase === 'fire', myTurn = fire && v.turn === mine;
  const [aim, setAim] = useState<number | null>(null), [n, setN] = useState(v.n);
  if (n !== v.n) { setN(v.n); setAim(null); }
  // телефон: одне поле, те, по якому стріляють. Після промаху ще мить видно, куди влетіло
  const target = other(v.turn), [tab, setTab] = useState<Team>(target);
  useEffect(() => {
    if (!fire || tab === target) return;
    const t = setTimeout(() => setTab(target), v.last ? 1100 : 0);
    return () => clearTimeout(t);
  }, [v.turn, fire]);

  const titleOf = (t: Team) => (mine && !over ? (t === mine ? S.bsOurs : S.bsTheirs) : S.bsFleet[t]);
  const order: Team[] = [ours, theirs], one = phone && !over && v.phase !== 'place';
  const seas = v.phase === 'place' && mine ? [mine] : one ? [tab] : order;
  const { last } = v, a = actor(v);
  // на кого чекаємо, поіменно: сам хід уже в рядку згори
  const wait = (t: Team | null) => <><span className="bs-dock__w">{(t ? teamOf(v, t) : Object.keys(v.teams)).map((p) => { const m = who(p); return m && <span key={p}><Av a={m.avatar} /><Nick name={m.name} /></span>; })}</span><Rail actor={a} compact /></>;
  const ready = mine && v.boards[mine].ready;
  const dock = over ? null
    : v.phase === 'place' ? (!mine ? wait(null)
      : ready ? <>{wait(theirs)}<button className="btn btn--secondary" type="button" onClick={() => act({ type: 'ready', on: false })}>{S.bsUnready}</button></>
        : <><button className="btn btn--secondary" type="button" onClick={() => act({ type: 'shuffle' })}><i className="i i-shuffle" />{S.bsShuffle}</button>
            <button className="btn btn--primary bs-go" type="button" disabled={sealed} onClick={() => act({ type: 'ready', on: true })}><i className="i i-check" />{S.bsReady}</button></>)
      : !myTurn ? wait(v.turn)
        : <button className="btn btn--primary bs-go" type="button" disabled={aim === null || sealed} onClick={() => aim !== null && act({ type: 'fire', n: v.n, cell: aim })}>
            {aim === null ? S.bsAim : <><i className="i i-flame" />{S.bsFire}<b className="num">{cellName(aim)}</b></>}</button>;
  const head = fire ? (mine ? (myTurn ? S.bsOurTurn : S.bsTheirTurn) : S.bsTurn[v.turn]) : mine && v.boards[theirs].ready ? S.bsFoeReady : ready ? S.bsWaitFoe : S.bsPlacing;
  const o = v.over, w = o?.winner ?? null, winners = o && w ? o.players.filter((p) => o.teams[p] === w) : [];
  const sunk = (t: Team) => v.boards[other(t)].sunk.length, score = S.bsScore(sunk(w ?? 'a'), sunk(other(w ?? 'a')));
  return (
    <main className="bs" data-game="battleship" data-phase={v.phase} data-over={over ? '' : undefined} data-mine={myTurn || undefined} ref={root}>
      <h1 className="sr-only" tabIndex={-1}>{GAMES.battleship.title}</h1>
      {!over && <p className="bs-head" role="status">
        <b className={cls('bs-head__t', fire && `is-${v.turn}`)}>{head}</b>
        {last && <span className={cls('bs-shot', last.hit && 'is-hit')}><b className="num">{cellName(last.cell)}</b>{last.sunk ? S.bsSunk : last.hit ? S.bsHit : S.bsMiss}</span>}
      </p>}
      {one && <div className="bs-tabs" role="tablist" aria-label={GAMES.battleship.title}>{order.map((t) => (
        <button key={t} type="button" role="tab" aria-selected={tab === t} className={`is-${t}`} onClick={() => setTab(t)}><b>{titleOf(t)}</b><Crew ids={teamOf(v, t)} who={who} me={me} /></button>))}</div>}
      <div className="bs-seas" data-n={seas.length}>{seas.map((t) => (
        <Sea key={t} t={t} b={v.boards[t]} title={titleOf(t)} crew={one ? undefined : { ids: o ? o.players.filter((p) => o.teams[p] === t) : teamOf(v, t), who, me }}
          last={last && other(last.team) === t && !over ? last.cell : null} {...(myTurn && t === theirs ? { aim, onAim: setAim } : {})} />))}</div>
      {v.phase === 'place' && mine && <p className="bs-foe"><Crew ids={teamOf(v, theirs)} who={who} me={me} />{v.boards[theirs].ready && <i className="i i-check" />}</p>}
      {dock && <footer className="bs-dock">{err && <span className="bs-err" role="alert">{err}</span>}{dock}</footer>}
      {o && <Results id="bs-res" room={room} me={me} sealed={sealed} msg={err} winners={winners} rest={o.players.filter((p) => !winners.includes(p))}
        title={w ? S.bsTeam[w] : S.bsNobody} tone={w ?? undefined} sub={score}
        back={{ label: S.bsToRoom, onClick: () => endSession() }} again={{ label: S.bsAgain, onClick: () => act({ type: 'rematch' }) }} next={endSession}
        live={live} rise={live} at={live ? 1100 : 0} fly={false} />}
    </main>
  );
}
