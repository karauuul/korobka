// Бал масок: лобі (це кімната) і підсумки (docs/spec-masks.md 6); стіл у Table.tsx. Порт мови agent/design/v6: фішки, кнопки, лице над гранню.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { GameProps } from '../../room/game-props.ts';
import { InviteMore, Live, Nick, roomShort } from '../../room/ui.tsx';
import { Fact, Hold, LobbyDock, LobbyTop, Me, PhoneDock, Seats, Seg } from '../../room/lobby.tsx';
import { pickup } from '../../shared/fly.ts';
import type { UserId } from '../../shared/protocol.ts';
import { S } from '../../shared/strings/index.ts';
import type { GameId } from '../meta.ts';
import { ART } from './art.ts';
import { FAN, MaskSvg } from './svg.tsx';
import { Av, Badged, Card, name, Purse, type Who } from './parts.tsx';
import { Table, type Act, type Ctx as TableCtx } from './Table.tsx';
import { CLOCKS, MAX_SEATS, MIN_SEATS, type Action, type View } from './types.ts';
import { Results } from '../../room/Results.tsx';
import './masks.css';

const media = (q: string) => (typeof matchMedia === 'function' ? matchMedia(q) : null);
const PHONE = media('(max-width: 767px)');
const onPhone = (f: () => void) => {
  PHONE?.addEventListener('change', f);
  return () => PHONE?.removeEventListener('change', f);
};
const usePhone = () => useSyncExternalStore(onPhone, () => PHONE?.matches ?? false);

type Ctx = TableCtx & { endSession: GameProps<View, Action>['endSession'] };

export default function Game({ view: v, room, me, send, endSession, sealed = false, notice = null, peek, pick, arrived, skew = 0 }: GameProps<View, Action>) {
  const phone = usePhone();
  const [err, setErr] = useState<string | null>(null);
  useLayoutEffect(() => pickup(document.querySelector<HTMLElement>('.seats__deck, .mk-stage')), []);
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
  const c: Ctx = { v, room, me, act, who, phone, err: err ?? notice, sealed, skew, endSession };
  // звідки роздавати маски: віяло лобі, яким воно було перед стартом (Table)
  const fan = useRef<DOMRect | null>(null);
  useLayoutEffect(() => { if (v.phase === 'setup') fan.current = document.querySelector('.mk-lobby .seats__deck>:nth-child(3)')?.getBoundingClientRect() ?? null; });
  return v.phase === 'setup' || peek ? <Lobby c={c} peek={peek} pick={pick} arrived={arrived} /> : <Table c={c} fan={fan} results={(live) => <MkResults c={c} live={live} next={c.endSession} />} />;
}

/* ---------- лобі: кімната з підготовкою ---------- */

const DECK = FAN.map((m) => <span key={m} className="mk-dk" style={{ background: ART[m].bg }}><MaskSvg m={m} /></span>);

function Lobby({ c, peek, pick, arrived }: { c: Ctx } & Pick<GameProps<View, Action>, 'peek' | 'pick' | 'arrived'>) {
  const { v, room, me, act, who, phone, err } = c;
  const ro = v.phase !== 'setup';
  const isHost = room.hostId === me, host = who(room.hostId);
  const live = v.seats.filter((p) => who(p)?.live);
  const watchers = room.members.filter((m) => m.online && !v.seats.includes(m.id)).length;
  const mine = v.seats.includes(me);
  const need = MIN_SEATS - live.length;
  const start = (
    <button className="btn btn--primary" type="button" disabled={need > 0} onClick={() => act({ type: 'start' })}>
      {need <= 0 && <i className="i i-play" />}{need > 0 ? S.mkNeed(need) : S.mkStart}
    </button>
  );
  const hold = host && <Hold av={<Badged m={host} host />} text={S.mkStarts} name={host.name} />;
  // людей у кімнаті бракує: головна дія кличе друзів, а не вимкнена кнопка
  const more = roomShort(room, MIN_SEATS), lead = more > 0 ? <InviteMore id={room.id} need={more} /> : isHost ? start : hold;
  // сісти можна лише з вільного місця «Сісти за стіл»: друге «Сісти» в доці дублювало його (скрін власника 06.12, Змовник)
  const seatBtn = !ro && mine && <button className="btn btn--quiet" type="button" onClick={() => act({ type: 'seat', sit: false })}>{S.mkStand}</button>;
  const setup = isHost && !ro;
  const clock = setup
    ? <Seg label={S.mkClock} icon="clock" items={CLOCKS} value={v.clock} text={(t) => `${t}:00`} onPick={(t) => act({ type: 'clock', start: t })} />
    : <Fact icon="clock" label={`${S.mkClock}: ${v.clock}:00`}>{v.clock}:00</Fact>;
  const me_ = who(me);
  return (
    <main className="lob mk-lobby" data-phase={ro ? 'peek' : 'setup'}>
      <LobbyTop game="masks" room={room} watchers={watchers} setup={setup} err={err} clock="timer" sets={clock}>{!setup && clock}</LobbyTop>
      <Seats room={room} seats={v.seats} me={me} host={room.hostId} min={MIN_SEATS} ro={ro} deck={DECK} arrived={arrived} onPick={pick}
        onSit={!ro && !mine && v.seats.length < MAX_SEATS ? () => act({ type: 'seat', sit: true }) : undefined} />
      <LobbyDock className="mk-ldock" phone={phone} acts={seatBtn}
        me={me_ && !phone && <Me av={<Av m={me_} />} head={mine ? S.mkPlayers : S.watchingMe} />}
        end={peek ? <Live status={peek.status} since={peek.since} until={peek.until} lg onClick={peek.ret} /> : lead} />
      {phone && <PhoneDock>{peek ? <Live status={peek.status} since={peek.since} until={peek.until} lg onClick={peek.ret} /> : lead}</PhoneDock>}
    </main>
  );
}

/* ---------- підсумки ---------- */

/** Підсумки спільним аркушем (room/Results.tsx): переможці з маскою й гаманцем, причина кінця, решта з дукатами.
 *  «До кімнати» повертає всіх на місця (toSetup). */
function MkResults({ c, live, next }: { c: Ctx; live: boolean; next: (game: GameId) => void }) {
  const { v, room, me, act, sealed, err } = c;
  const o = v.over;
  if (!o) return null;
  const rows = [...o.players].sort((a, b) => (o.coins[b] ?? 0) - (o.coins[a] ?? 0));
  const win = rows.filter((p) => o.winners.includes(p)), rest = rows.filter((p) => !o.winners.includes(p));
  const mask = (p: UserId) => v.faces?.[p];
  return (
    <Results id="mk-res" room={room} me={me} sealed={sealed} msg={err}
      title={win.length ? undefined : S.mkNoWinner} over={S.mkOver}
      sub={<>{o.reason === 'midnight' && <i className="i i-clock" />}{S.mkReason[o.reason]}</>} fact={S.mkReason[o.reason]}
      winners={win} rest={rest} of={(p) => ({ pts: <Purse n={o.coins[p] ?? 0} />, art: mask(p) && <span role="img" aria-label={name(mask(p)!)}><Card face={mask(p)!} /></span> })}
      back={{ label: S.mkToRoom, onClick: () => act({ type: 'toSetup' }) }} again={{ label: S.mkAgain, onClick: () => act({ type: 'rematch' }) }} next={next}
      live={live} rise={live} at={live ? 1500 : 0} fly={!live} />
  );
}


