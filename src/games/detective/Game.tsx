// Змовник, клієнт: лобі (кімната з підготовкою), стіл раунду, вердикт, фінал. Оболонка кімнати монтує це під шапкою.
// Мова Кодових імен: стіл на кольоровій плиті гри (GAMES.detective.paint), тактильні картки з гранню, живі картки гравців.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameProps } from '../../room/game-props.ts';
import type { UserId } from '../../shared/protocol.ts';
import { Cover, InviteMore, Live, PHONE, Nick, roomShort, useMedia } from '../../room/ui.tsx';
import { Fact, Hold, LobbyDock, LobbyTop, Me, PhoneDock, Seats, Seg } from '../../room/lobby.tsx';
import { S } from '../../shared/strings/index.ts';
import { GAMES, type GameId } from '../meta.ts';
import { Av, Card, Viewer, envelopeFont, preload, upper, type Act, type Ctx, type Zoom } from './bits.tsx';
import { blockers } from './blockers.ts';
import { Table } from './Table.tsx';
import type { Action, PlayView, View } from './types.ts';
import { cardsOf, standings } from './ui.ts';
import { Results } from '../../room/Results.tsx';
import './detective.css';

const MIN = GAMES.detective.min, MAX = GAMES.detective.max;

export default function Game({ view: v, room, me, send, endSession, sealed = false, notice = null, peek, pick, arrived }: GameProps<View, Action>) {
  const [err, setErr] = useState<string | null>(null);
  const [zoom, setZoom] = useState<Zoom | null>(null);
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
  const c: Ctx = { v, room, me, act, err, notice, sealed, who, peek, pick, arrived, open: setZoom };
  useEffect(() => { v.hand?.forEach(preload); }, [(v.hand ?? []).join()]);
  // обрана картка й слово чекають і під «← Кімната». Обране скидається, коли картки вже немає в руці
  const [sel, setSel] = useState<string | null>(null), [word, setWord] = useState('');
  useEffect(() => { if (sel && !v.hand?.includes(sel)) setSel(null); }, [v.hand?.join()]);
  useEffect(() => { if (v.phase !== 'word') setWord(''); }, [v.phase, v.ri]);
  const setup = useRef(false), began = setup.current && v.phase === 'word';   // партія почалась на цьому екрані
  useEffect(() => { setup.current = v.phase === 'setup'; }, [v.phase]);
  return <>
    {v.phase === 'setup' || peek ? <Lobby {...c} /> : <Table {...c} sel={sel} setSel={setSel} word={word} setWord={setWord} began={began} final={(live) => <Final {...c} endSession={endSession} live={live} />} />}
    {zoom && <Viewer z={zoom} sealed={sealed} onClose={() => setZoom(null)} />}
  </>;
}

/* ---------- лобі ---------- */

const LENGTHS = ['standard', 'short'] as const;
const DECK = [0, 1, 2, 3, 4].map((i) => <span key={i} className="dc-card is-back"><span className="dc-card__back" /></span>);

function Lobby(c: Ctx) {
  const { v, room, me, act, who, peek, pick, err } = c;
  const ro = v.phase !== 'setup';
  const isHost = room.hostId === me;
  const host = who(room.hostId);
  const seated = v.seats.includes(me);
  const watchers = room.members.filter((m) => m.online && !v.seats.includes(m.id)).length;
  const online = (p: UserId) => who(p)?.live === true;
  const [block] = blockers(v.seats, v.cards, online);
  const n = v.seats.filter(online).length;
  const label = !block ? S.dcStart : block === 'NEED_PLAYERS' ? S.dcNeedPlayers(MIN - n) : block === 'TOO_MANY' ? S.dcTooMany : S.dcDeckSmall(v.cards);
  const rounds = v.seats.length <= 5 && v.length === 'standard' ? 2 * Math.max(v.seats.length, MIN) : Math.max(v.seats.length, MIN);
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
    <main className="lob dc-lobby" data-game="detective" data-phase={ro ? 'peek' : 'setup'}>
      <LobbyTop game="detective" room={room} watchers={watchers} setup={isHost && !ro} err={err ?? c.notice}
        sets={<Seg label={S.dcLength} items={LENGTHS} value={v.length} text={(l) => (l === 'standard' ? S.dcStandard : S.dcShort)} onPick={(l) => act({ type: 'length', value: l })} />}>
        <Fact icon="retry"><span className="dc-len__n">{S.dcRounds(rounds)}</span></Fact>
      </LobbyTop>
      <Seats room={room} seats={v.seats} me={me} host={room.hostId} min={MIN} ro={ro} order deck={DECK} arrived={c.arrived} onPick={pick}
        onSit={sit ? () => act({ type: 'seat', on: true }) : undefined} />

      <LobbyDock className="dc-dock" phone={phone} acts={mine}
        me={me_ && !phone && <Me av={<Av m={me_} />} head={seated ? S.seated : S.watchingMe} />} end={lead} />
      {phone && <PhoneDock>{lead}</PhoneDock>}
    </main>
  );
}

/* ---------- фінал ---------- */

/** Підсумки спільним аркушем (room/Results.tsx): переможці за очками, останній раунд одним рядком, решта з очками. Галерея
 *  раундів лишається на сторінці під аркушем (ручка згортає аркуш). «До кімнати» закриває сесію для всіх. */
function DcResults({ v, room, me, act, who, sealed, err, notice, endSession, live }: Ctx & { endSession: (next?: GameId) => void; live: boolean }) {
  const rows = standings(v);
  const win = rows.filter((r) => r.win), rest = rows.filter((r) => !r.win);
  const pts = new Map(rows.map((r) => [r.id, r.score]));
  const h = v.history.at(-1);
  const few = v.over?.reason === 'few';
  const sub = [win.length ? S.dcPts(win[0].score) : null, h && S.dcRounds(v.history.length), few ? S.dcOverFew : null].filter(Boolean).join(' · ');
  return (
    <Results id="dc-res" room={room} me={me} sealed={sealed} msg={err ?? notice}
      title={win.length ? undefined : S.dcResults} sub={sub}
      last={h && { word: upper(h.word), text: `${who(h.conspirator)?.name ?? ''} · ${h.caught ? S.dcGot : S.dcMiss}` }}
      winners={win.map((r) => r.id)} rest={rest.map((r) => r.id)} of={(p) => (h ? { pts: S.dcPts(pts.get(p) ?? 0) } : {})}
      back={{ label: S.dcToRoom, onClick: () => endSession() }} again={{ label: S.dcAgain, onClick: () => act({ type: 'rematch' }) }} next={endSession}
      live={live} rise={live} at={live ? 600 : 0} fly={!live} />
  );
}

function Final(c: Ctx & { endSession: (next?: GameId) => void; live: boolean }) {
  const { v, who, open } = c;
  const name = (id: UserId) => who(id)?.name ?? '';
  return (
    <section className="dc-final" aria-label={S.dcRoundsLog}>
      {/* скінчили до першого вироку: розкривати нічого, тож на столі сама гра, а не порожнеча */}
      {!v.history.length && <div className="pp dc-none" aria-hidden="true"><span className="pp__cut"><Cover game="detective" /></span></div>}
      {v.history.length > 0 && <ol className="dc-gallery" aria-label={S.dcRoundsLog}>
        {v.history.map((h) => {
          const [a1, a2] = cardsOf(h.plays, h.ap), [x1, x2] = cardsOf(h.plays, h.conspirator);
          const n = Object.values(h.votes).filter((t) => t === h.conspirator).length;
          const zo = (pv: PlayView | undefined, by: UserId) => pv?.card ? <Card id={pv.card} className="dc-gallery__c" onOpen={(el) => open({ card: pv.card!, caption: S.dcCardOf(name(by), h.round + 1), from: el })} label={S.dcCardOf(name(by), h.round + 1)} /> : null;
          return (
            <li key={h.round} className={h.caught ? 'is-caught' : undefined}>
              <b className="dc-gallery__w" style={{ fontSize: `${envelopeFont(h.word, 20, 150)}px` }}>{upper(h.word)}</b>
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
