// «Хто я?», клієнт (docs/spec-whoami.md 4): підготовка (вона ж кімната), написання своїх карток, стіл з картками на лобі, підсумки.
// Одне дерево на телефон і десктоп: розкладку міняє CSS (whoami.css), док на телефоні прилипає знизу.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import type { GameProps } from '../../room/game-props.ts';
import { GamePick } from '../../room/pick.tsx';
import { Av, InviteMore, Live, Nick, PHONE, Who, anchorOf, cls, useMedia } from '../../room/ui.tsx';
import { Fact, Facts, Hold, LobbyDock, Me, PhoneDock, Seg, Setup } from '../../room/lobby.tsx';
import { upperEm } from '../../shared/fit.ts';
import { pickup } from '../../shared/fly.ts';
import { A, EO, SOFT, still } from '../../shared/motion.ts';
import type { MemberView, RoomView, UserId } from '../../shared/protocol.ts';
import { useSure } from '../../shared/sure.ts';
import { S } from '../../shared/strings/index.ts';
import { GAMES, type GameId } from '../meta.ts';
import { fresh, lastN } from './events.ts';
import * as sfx from './sfx.ts';
import { ANSWERS, DECKS, OWN_MAX, OWN_RE, type Action, type Answer, type CardView, type Deck, type Out, type View } from './types.ts';
import { Results, useEnding } from '../../room/Results.tsx';
import { answered, load, save, type Notes } from './notes.ts';
import './whoami.css';

const MIN = GAMES.whoami.min, MAX = GAMES.whoami.max;
type Act = (a: Action) => Promise<string | null>;
type Ctx = { v: View; room: RoomView; me: UserId; act: Act; err: string | null; sealed: boolean; who: (id: UserId | null | undefined) => MemberView | undefined };

export default function Game({ view: v, room, me, send, endSession, sealed = false, notice = null, peek, pick }: GameProps<View, Action>) {
  const [err, setErr] = useState<string | null>(null);
  // щойно з головної: стіл летить з плити гри (shared/fly.ts)
  useLayoutEffect(() => pickup(document.querySelector<HTMLElement>('.wh-stage, .wh-table')), []);
  useEffect(() => {
    if (!err) return;
    const t = setTimeout(() => setErr(null), 3000);
    return () => clearTimeout(t);
  }, [err]);
  const act: Act = async (a) => {
    const r = await send(a);
    if (r.ok) return null;
    if (r.code !== 'STALE' && r.code !== 'PHASE') setErr(S.whErr[r.code] ?? S.whFail);
    return r.code;
  };
  const who = (id: UserId | null | undefined) => (id ? room.members.find((m) => m.id === id) : undefined);
  const c: Ctx = { v, room, me, act, err: err ?? notice, sealed, who };
  if (v.phase === 'setup' || peek) return <Lobby {...c} peek={peek} pick={pick} />;
  if (v.phase === 'write') return <Write {...c} />;
  return <Table {...c} endSession={endSession} />;
}

/* ---------- дрібне ---------- */

const up = (w: string) => w.toLocaleUpperCase('uk');
/** Знак голосу на фішці гравця: колір каже відповідь, знак лишає її читною без кольору. */
const VOTE_MARK: Record<Answer, ReactNode> = { yes: <i className="i i-check" />, no: <i className="i i-close" />, idk: '?', got: '!' };
/** Ширина найдовшого рядка картки в em (Unbounded 600 великими): слова переносяться лише на пробілах і після дефіса. */
const emOf = (w: string) => Math.max(...up(w).split(/ |(?<=-)/).map((t) => upperEm(t)), 2);

function Card({ c, word, back, stamp, children }: { c: CardView | null; word: string | null; back?: boolean; stamp?: { out: Out; n: number } | null; children?: ReactNode }) {
  const open = !!c && c.status !== 'in';
  return (
    <div className={cls('wh-card', back && 'is-back', open && `st-${c.status}`)}>
      <div className="wh-card__f">
        {word && !back ? <span className="wh-word" style={{ '--em': emOf(word) } as CSSProperties}>{up(word)}</span> : <span className="wh-q" aria-hidden="true">?</span>}
        {children}
      </div>
      {/* вгадана: печатка лягає на верхню грань після перевороту й лишається до кінця партії; слово під нею чисте */}
      {c?.status === 'got' && <b className="wh-got is-got">{S.whOut.got}<span className="wh-got__n num">{`\u00a0·\u00a0${c.asked}`}</span></b>}
      {(c?.status === 'out' || c?.status === 'gave') && <span className="wh-miss">{S.whMissed}</span>}
      {stamp && <b key={stamp.n} className={`wh-stamp is-${stamp.out}`} aria-hidden="true">{S.whOut[stamp.out]}</b>}
    </div>
  );
}

/** Нотатки на своїй сорочці: кожне моє питання з «Так» чи «Ні» це рядок зі знаком відповіді й полем на слово-два; нові зверху.
 *  Лише на цьому пристрої (notes.ts): на сервер і до інших не йдуть. id: партія («сесія:партія»). */
function MyNotes({ id, v, me }: { id: string; v: View; me: UserId }) {
  const [notes, setNotes] = useState<Notes>(() => load(id));
  const rows = answered(v.log, me);
  if (!rows.length) return null;
  const write = (n: number, text: string) => { const next = { ...notes, [n]: text }; setNotes(next); save(id, next); };
  return (
    <ul className="wh-notes" aria-label={S.whNotes}>
      {rows.map(({ n, out }) => (
        <li key={n} className={`is-${out}`}>
          <i className={`i ${out === 'yes' ? 'i-check' : 'i-close'}`} aria-hidden="true" />
          <input value={notes[n] ?? ''} maxLength={40} placeholder={S.whNote} aria-label={`${S.whAnswer[out]}, ${S.whNote}`} autoComplete="off" enterKeyHint="done"
            onChange={(e) => write(n, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        </li>
      ))}
    </ul>
  );
}

/** Місце за столом: картка на лобі, під нею фішка, нік і лічильник питань. */
function Seat({ p, c, word, back, m, me, host, asker, stamp, vote, place, limit, onPick, notes }: {
  p: UserId; c: CardView | null; word: string | null; back?: boolean; m: MemberView; me: boolean; host: boolean; asker?: boolean;
  stamp?: { out: Out; n: number } | null; vote?: Answer; place?: number; limit?: number; onPick?: (el: Element) => void; notes?: ReactNode;
}) {
  const label = me && back ? S.whMyCard : S.whCardOf(m.name, back ? null : word);
  const body = <>
    <Card c={c} word={word} back={back} stamp={stamp}>{notes}</Card>
    <span className="wh-who">
      {vote
        ? <span className="av-wrap"><Av a={m.avatar} me={me} /><span className={`wh-vb is-${vote}`} role="img" aria-label={S.whAnswer[vote]}>{VOTE_MARK[vote]}</span></span>
        : <Who a={m.avatar} host={host} me={me} name={m.name} />}
      <span className="wh-nick"><Nick name={m.name} /></span>
      {/* підсумки: місце замість лічильника (питання вже на печатці); на картці воно лягало б на слово */}
      {place !== undefined ? <span className="wh-place num">{place}</span> : !m.online ? <span className="wh-n">{S.away}</span> : c && limit && <span className="wh-n num">{S.whOf(c.asked, limit)}</span>}
    </span>
  </>;
  return (
    <li className={cls('wh-seat', asker && 'is-asker', me && 'is-me', !m.online && 'is-away')} data-c={m.avatar.c} data-id={p} aria-label={label}>
      {onPick ? <button className="wh-seat__b" type="button" aria-haspopup="dialog" onClick={(e) => onPick(e.currentTarget)}>{body}</button> : <div className="wh-seat__b">{body}</div>}
    </li>
  );
}

/** Слова на віялі з обраного набору; свої слова: олівець на картках, бо слова ще ніхто не написав. */
const FAN: Record<Deck, [string, string] | null> = { world: ['ЙОДА', 'ФРОДО'], ua: ['МАВКА', 'ЕНЕЙ'], animals: ['КІТ', 'ЛЕВ'], things: ['ЧАЙНИК', 'ЛОЖКА'], own: null };
/** Обкладинка: віяло з трьох карток, середня сорочкою (моя). Новий набір: бічні картки перевертаються з новими словами. */
const Art = ({ deck }: { deck: Deck }) => {
  const w = FAN[deck];
  return (
    <div className="wh-art" aria-hidden="true">
      <span key={`a-${deck}`} className="wh-fan" data-c="6"><b>{w ? w[0] : <i className="i i-edit" />}</b></span>
      <span key={`b-${deck}`} className="wh-fan" data-c="2"><b>{w ? w[1] : <i className="i i-edit" />}</b></span>
      <span className="wh-fan is-back"><b>?</b></span>
    </div>
  );
};

const Err = ({ text }: { text: string | null }) => <p className="wh-err" role="status">{text}</p>;

/** Хто вирішує: фішка того, хто керує, і підпис. */
const Wait = ({ m, text }: { m: MemberView | undefined; text: string }) => m ? <Hold av={<Who a={m.avatar} host name={m.name} />} text={text} name={m.name} /> : null;

/* ---------- підготовка: це кімната ---------- */

/** Гравець у підготовці: картка його кольору з візерунком і знаком, як картки друзів у кімнаті й місця Кодових імен. */
function Player({ m, me, host, onPick }: { m: MemberView; me: boolean; host: boolean; onPick?: (el: Element) => void }) {
  const body = <>
    <Who a={m.avatar} host={host} name={m.name} />
    <span className="wh-pc__h"><span className="wh-pc__n"><Nick name={m.name} /></span>{me && <span className="pill-me">{S.you}</span>}</span>
    <span className="wh-pc__s">{m.online
      ? <span className="wh-pc__w" role="img" aria-label={S.winsN(m.wins)}><i className="i i-cup" />{m.wins}</span>
      : <span>{S.away}</span>}</span>
  </>;
  return (
    <li className={cls('wh-pl', !m.online && 'is-away')} data-c={m.avatar.c} data-pat={m.avatar.p === 'solid' ? undefined : m.avatar.p} data-me={me || undefined} data-id={m.id}>
      {onPick
        ? <button className="wh-pc" type="button" aria-haspopup="dialog" aria-label={S.cnPlayerMenu(m.name)} onClick={(e) => onPick(e.currentTarget)}>{body}</button>
        : <div className="wh-pc">{body}</div>}
    </li>
  );
}

function Lobby({ v, room, me, act, err, who, peek, pick }: Ctx & { peek?: GameProps<View, Action>['peek']; pick?: GameProps<View, Action>['pick'] }) {
  const ro = v.phase !== 'setup';
  const isHost = room.hostId === me;
  const host = who(room.hostId);
  const seats = v.seats.map((p) => who(p)).filter((m) => !!m);
  const watchers = room.members.filter((m) => m.online && !v.seats.includes(m.id));
  const me_ = who(me);
  // стіл на старті: усі, хто справді на зв’язку (сидять, далі глядачі), до MAX; так само рахує сервер (begin)
  const ready = Math.min(MAX, room.members.filter((m) => m.live).length);
  const short = MIN - ready;
  const start = (
    <button className="btn btn--primary" type="button" disabled={short > 0} onClick={() => act({ type: 'start' })}>
      {short <= 0 && <i className="i i-play" />}{short > 0 ? S.whNeed(short) : S.whStart}
    </button>
  );
  const side = peek ? <Live status={peek.status} since={peek.since} until={peek.until} lg onClick={peek.ret} />
    : short > 0 ? <InviteMore id={room.id} need={short} /> : isHost ? start : <Wait m={host} text={S.whStarts} />;
  const phone = useMedia(PHONE);
  // набір слів: той, хто керує, обирає в рядку налаштувань; решта бачить обраний серед фактів
  const setup = isHost && !ro;
  const deckText = (d: Deck) => <>{d === 'own' && <i className="i i-edit" />}{S.whDeck[d]}</>;
  const player = (m: MemberView) => <Player key={m.id} m={m} me={m.id === me} host={m.id === room.hostId} onPick={pick ? (el) => pick(m.id, anchorOf(el)) : undefined} />;
  // десктоп: гравці з обох боків віяла, як команди навколо поля Кодових імен; телефон: двома колонками під віялом
  const half = Math.ceil(seats.length / 2);
  return (
    <main className="wh wh-lobby" data-game="whoami" data-phase={ro ? 'peek' : 'setup'} data-n={seats.length}>
      <section className="wh-band" aria-labelledby="wh-title">
        <div className="gtitle"><h1 className="wh-title" id="wh-title" tabIndex={-1}>{GAMES.whoami.title}</h1><GamePick game="whoami" host={isHost && !ro} /></div>
        <Facts game="whoami" room={room} watchers={watchers.length}>{!setup && <Fact icon="words" label={`${S.whDecks}: ${S.whDeck[v.deck]}`}>{S.whDeck[v.deck]}</Fact>}</Facts>
        {setup && <Setup><Seg className="wh-decks" label={S.whDecks} items={DECKS} value={v.deck} text={deckText} onPick={(d) => act({ type: 'deck', deck: d })} /></Setup>}
        <Err text={err} />
      </section>
      <div className="wh-stage">
        {phone
          ? <><Art deck={v.deck} /><ul className="wh-pls">{seats.map(player)}</ul></>
          : <><ul className="wh-pls is-l">{seats.slice(0, half).map(player)}</ul><Art deck={v.deck} /><ul className="wh-pls is-r">{seats.slice(half).map(player)}</ul></>}
      </div>
      {watchers.length > 0 && (
        <ul className="wh-watch" aria-label={S.cnWatchers}>
          {watchers.map((m) => <li key={m.id}><Av a={m.avatar} me={m.id === me} /><span><Nick name={m.name} /></span></li>)}
        </ul>
      )}
      <LobbyDock className="wh-ldock" phone={phone} me={me_ && !phone && <Me av={<Av a={me_.avatar} />} head={v.seats.includes(me) ? S.seated : S.watchingMe} />} end={side} />
      {phone && <PhoneDock>{side}</PhoneDock>}
    </main>
  );
}

/* ---------- свої картки ---------- */

function Write({ v, room, me, act, err, sealed, who }: Ctx) {
  const w = v.write!;
  const to = who(w.to);
  const [text, setText] = useState(w.word ?? '');
  const [busy, setBusy] = useState(false);
  const clean = text.replace(/['`ʼ‘]/g, '’').replace(/\s+/g, ' ').trim();
  const valid = clean.length > 0 && [...clean].length <= OWN_MAX && OWN_RE.test(clean);
  const isHost = room.hostId === me;
  const submit = async () => {
    if (!valid || busy || sealed) return;
    setBusy(true);
    await act({ type: 'write', word: clean });
    setBusy(false);
  };
  return (
    <main className="wh wh-write" data-game="whoami" data-phase="write">
      <h1 className="sr-only" tabIndex={-1}>{GAMES.whoami.title}</h1>
      {to ? (
        <section className="wh-pen" data-c={to.avatar.c}>
          <span className="wh-pen__to"><span className="wh-pen__l">{S.whWriteFor}</span><Av a={to.avatar} /><b><Nick name={to.name} /></b></span>
          <Card c={null} word={clean || null} />
          <form className="wh-pen__f" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
            <input className="field" value={text} maxLength={OWN_MAX + 8} autoComplete="off" enterKeyHint="done" placeholder={S.whWordField} aria-label={`${S.whWriteFor} ${to.name}`}
              onChange={(e) => setText(e.target.value)} />
            <button className="btn btn--primary" type="submit" disabled={!valid || busy || (w.word === clean)}><i className="i i-check" />{S.whWrite}</button>
          </form>
          <Err text={err} />
        </section>
      ) : <Err text={err} />}
      <ul className="wh-wrote" aria-label={S.whWritten}>
        {w.authors.map((p) => {
          const m = who(p);
          return m && <li key={p} className={w.wrote.includes(p) ? 'is-done' : undefined}><Av a={m.avatar} me={p === me} className={w.wrote.includes(p) ? undefined : 'is-off'} />
            <span><Nick name={m.name} /></span>{w.wrote.includes(p) && <i className="i i-check" aria-label={S.whWritten} />}</li>;
        })}
      </ul>
      {isHost && <footer className="wh-dock"><div className="wh-dock__in"><button className="btn btn--secondary" type="button" onClick={() => act({ type: 'go' })}><i className="i i-play" />{S.whGoNow}</button></div></footer>}
    </main>
  );
}

/* ---------- стіл: гра й підсумки ---------- */

/** Рух від подій логу: переворот відкритої картки, іскри на вгаданій, штамп підсумку питання. Перший знімок нічого не грає. */
/** Печатка «вгадано» падає, коли слово вже прочитали: переворот 420 мс і пауза. */
const GOT_AT = 700;

function useNews(v: View, root: RefObject<HTMLElement | null>) {
  const seen = useRef<number | null>(null);
  const [stamp, setStamp] = useState<{ by: UserId; out: Out; n: number } | null>(null);
  useLayoutEffect(() => {
    const news = fresh(v.log, seen.current);
    seen.current = lastN(v.log, seen.current);
    for (const e of news) {
      sfx.news(e);
      const seat = root.current?.querySelector<HTMLElement>(`.wh-seat[data-id="${CSS.escape(e.kind === 'over' ? '' : e.by)}"]`);
      // «вгадано» ставить сталу печатку після перевороту (burst), тимчасовий штамп відповіді лише для решти
      if (e.kind === 'answer' && e.out !== 'got') setStamp({ by: e.by, out: e.out, n: e.n });
      if (e.kind === 'open' && seat) {
        A(seat.querySelector('.wh-card__f'), [{ transform: 'rotateY(90deg)' }, { transform: 'none' }], { duration: 420, easing: EO });
        if (e.status === 'got') burst(seat);
      }
    }
  }, [v.log]);
  useEffect(() => {
    if (!stamp) return;
    const t = setTimeout(() => setStamp(null), still() ? 900 : 1250);
    return () => clearTimeout(t);
  }, [stamp]);
  return stamp;
}

/** Підсумки спільним аркушем (room/Results.tsx): хто вгадав найшвидше своїм кольором, кількість питань, слово кожного
 *  (і тих, хто не вгадав: його теж хочеться почути). «До кімнати» закриває сесію для всіх. */
function WhResults({ v, room, me, act, err, sealed, who, endSession, winners, live }: Ctx & { endSession: (next?: GameId) => void; winners: UserId[]; live: boolean }) {
  const o = v.over;
  if (!o) return null;
  const players = o.players.length ? o.players : v.seats;
  const rest = players.filter((p) => !winners.includes(p));
  const names = winners.map((p) => who(p)?.name).filter(Boolean).join(', ');
  const one = winners.length === 1 ? who(winners[0]) : undefined;
  const asked = winners.length ? v.cards[winners[0]]?.asked ?? 0 : 0;
  const word = (p: UserId) => v.cards[p]?.word;
  return (
    <Results id="wh-res" room={room} me={me} who={who} sealed={sealed} msg={err}
      label={winners.length ? S.resWin : S.resOver} title={winners.length ? names : S.whNobody}
      color={one ? { color: `var(--av-${one.avatar.c})` } : undefined}
      sub={winners.length ? S.whQ(asked) : undefined}
      line={winners.length ? `${S.resWin} · ${names} · ${S.whQ(asked)}` : `${S.resOver} · ${S.whNobody}`}
      winners={winners} winTail={(p) => word(p) && <span className="res__word">{up(word(p)!)}</span>}
      rest={rest} restTail={(p) => word(p) && <span className="res__word is-rest">{up(word(p)!)}</span>}
      back={{ label: S.whToRoom, onClick: () => endSession() }} again={{ label: S.whAgain, onClick: () => act({ type: 'rematch' }) }} next={endSession}
      live={live} rise={live} at={live ? 1300 : 0} fly={!live} />
  );
}

/** Вгадано: картка розвертається (420 мс), слово видно саме, іскри, і на 700 мс зверху падає печатка, тоді ж звук (sfx.ts). */
function burst(seat: HTMLElement) {
  A(seat.querySelector('.wh-got'), [{ scale: 1.6, opacity: 0 }, { scale: 1, opacity: 1 }], { duration: 210, easing: EO, delay: GOT_AT });
  A(seat.querySelector('.wh-card'), [{ transform: 'none' }, { transform: 'translateY(-10px)', offset: 0.4 }, { transform: 'none' }], { duration: 480, easing: SOFT, delay: 200 });
  if (still()) return;
  const card = seat.querySelector<HTMLElement>('.wh-card');
  if (!card) return;
  for (let i = 0; i < 6; i++) {
    const s = document.createElement('i');
    s.className = 'spark wh-spark';
    s.setAttribute('aria-hidden', 'true');
    card.append(s);
    const a = (i / 6) * Math.PI * 2 + 0.4, d = 46 + (i % 2) * 18;
    const an = s.animate([{ transform: 'translate(-50%,-50%) scale(.2) rotate(0deg)', opacity: 1 },
      { transform: `translate(calc(-50% + ${Math.cos(a) * d}px),calc(-50% + ${Math.sin(a) * d}px)) scale(1) rotate(90deg)`, opacity: 0 }],
      { duration: 560, delay: 240, easing: EO, fill: 'both' });
    an.onfinish = an.oncancel = () => s.remove();
  }
}

function Table(c: Ctx & { endSession: (next?: GameId) => void }) {
  const { v, room, me, act, err, who } = c;
  const root = useRef<HTMLElement>(null);
  const stamp = useNews(v, root);
  const over = v.phase === 'over';
  const ending = useEnding(over);
  const asker = who(v.asker);
  const mine = v.me && v.asker === me;
  const place = new Map<UserId, number>();
  v.over?.places.forEach((g, i) => g.forEach((p) => place.set(p, i + 1)));
  const winners = v.over && v.over.places.length ? v.over.places[0].filter((p) => v.cards[p]?.status === 'got') : [];
  const myVote = v.votes[me];
  const counts: Record<Answer, number> = { yes: 0, no: 0, idk: 0, got: 0 };
  for (const a of Object.values(v.votes)) counts[a]++;
  const canVote = v.me && !mine && !over;
  const [armed, tapGiveUp] = useSure(v.q);
  // моя картка перша й на два місця (на ній нотатки), далі решта за чергою ходу від мене; глядач бачить стіл як є
  const at = v.seats.indexOf(me), seats = at < 0 ? v.seats : [...v.seats.slice(at), ...v.seats.slice(0, at)];
  const cellsN = v.seats.length + (at < 0 ? 0 : 1), match = room.session ? `${room.session.id}:${room.session.match}` : '';

  const head = over
    ? null   // підсумки несе аркуш (room/Results.tsx)
    : <div className="wh-head" role="status">{asker && <>
        <Av a={asker.avatar} me={mine} />
        {mine ? <b className="wh-head__t">{S.whAskMe}</b> : <span className="wh-head__t">{S.whAsks} <b><Nick name={asker.name} /></b></span>}
        <span className="wh-head__n num">{S.whOf(v.cards[asker.id]?.asked ?? 0, v.limit)}</span>
      </>}</div>;

  const cells = (vote: boolean) => (
    <div className="wh-ans" role={vote ? 'group' : undefined} aria-label={vote ? S.whAsks : undefined}>
      {ANSWERS.map((a) => vote
        ? <button key={a} type="button" className={cls('wh-a', `is-${a}`, myVote === a && 'is-on')} aria-pressed={myVote === a}
            onClick={() => act({ type: 'vote', q: v.q, answer: a })}><span className="wh-a__f">{S.whAnswer[a]}{counts[a] > 0 && <i className="wh-a__n num">{counts[a]}</i>}</span></button>
        : <span key={a} className={cls('wh-a', `is-${a}`, 'is-ro', counts[a] > 0 && 'is-has')} role="img" aria-label={`${S.whAnswer[a]}: ${counts[a]}`}>
            <span className="wh-a__f">{S.whAnswer[a]}<i className="wh-a__n num">{counts[a]}</i></span></span>)}
    </div>
  );

  let dock: ReactNode = null;
  if (over) dock = null;
  else if (mine) {
    dock = <>{cells(false)}<div className="wh-row">
      <button className={cls('btn btn--secondary', armed && 'is-armed')} type="button" onClick={() => tapGiveUp(() => act({ type: 'giveUp', q: v.q }))}>{armed ? S.whGiveUpSure : S.whGiveUp}</button>
      <button className="btn btn--primary" type="button" disabled={Object.keys(v.votes).length === 0} onClick={() => act({ type: 'next', q: v.q })}>{S.whNext}<i className="i i-right" /></button>
    </div></>;
  } else dock = cells(!!canVote);

  return (
    <main className="wh wh-play" data-game="whoami" data-phase={v.phase} ref={root}>
      <h1 className="sr-only" tabIndex={-1}>{GAMES.whoami.title}</h1>
      {head}
      <Err text={err} />
      <ul className={cls('wh-table', at >= 0 && 'is-wide', cellsN > 10 && 'is-full', v.seats.length > 6 && 'is-many')} data-n={Math.min(Math.max(cellsN, 3), 10)}>
        {seats.map((p) => {
          const m = who(p), c = v.cards[p];
          if (!m || !c) return null;
          return <Seat key={p} p={p} c={c} word={c.word} back={c.word === null} m={m} me={p === me} host={false} asker={p === v.asker}
            stamp={stamp && stamp.by === p ? stamp : null} vote={over ? undefined : v.votes[p]} place={place.get(p)} limit={v.limit}
            notes={p === me && c.word === null && <MyNotes key={match} id={match} v={v} me={me} />} />;
        })}
      </ul>
      {!over && <footer className={cls('wh-dock', mine ? 'is-asker' : 'is-voter')}><div className="wh-dock__in">{dock}</div></footer>}
      {over && <WhResults {...c} winners={winners} live={ending} />}
    </main>
  );
}
