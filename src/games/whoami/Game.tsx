// «Хто я?», клієнт (docs/spec-whoami.md 4): підготовка (вона ж кімната), написання своїх карток, стіл з картками на лобі, підсумки.
// Одне дерево на телефон і десктоп: розкладку міняє CSS (whoami.css), док на телефоні прилипає знизу.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import type { GameProps } from '../../room/game-props.ts';
import { Rail } from '../../room/Throw.tsx';
import { Av, InviteMore, Live, Nick, PHONE, Who, cls, useMedia, who as whoAt } from '../../room/ui.tsx';
import { Fact, Hold, LobbyDock, LobbyTop, Me, PhoneDock, Seats, Seg } from '../../room/lobby.tsx';
import { useCueHold } from '../../shared/attention.ts';
import { buzz } from '../../shared/audio.ts';
import { wordEm } from '../../shared/fit.ts';
import { flyIn } from '../../shared/flip.ts';
import { A, burst, EIN, EIO, EO, flights, hop, off, shake, SOFT } from '../../shared/motion.ts';
import type { MemberView, RoomView, UserId } from '../../shared/protocol.ts';
import { useSure } from '../../shared/sure.ts';
import { useTurn } from '../../shared/turn.ts';
import { S } from '../../shared/strings/index.ts';
import { GAMES, type GameId } from '../meta.ts';
import { AT, END_AT, begin, release, shown, step, type Beat } from './beat.ts';
import { fresh, lastN } from './events.ts';
import { deal, lines } from './poster.ts';
import * as sfx from './sfx.ts';
import { actor } from './signal.ts';
import { ANSWERS, DECKS, OWN_MAX, OWN_RE, type Action, type Answer, type CardView, type Deck, type Out, type View } from './types.ts';
import { Results, useEnding } from '../../room/Results.tsx';
import { answered, load, save, type Notes } from './notes.ts';
import './whoami.css';

const MIN = GAMES.whoami.min, MAX = GAMES.whoami.max;
type Act = (a: Action) => Promise<string | null>;
type Ctx = { v: View; room: RoomView; me: UserId; act: Act; err: string | null; sealed: boolean; who: (id: UserId | null | undefined) => MemberView | undefined };

export default function Game({ view: v, room, me, send, endSession, sealed = false, notice = null, peek, pick, arrived }: GameProps<View, Action>) {
  const [err, setErr] = useState<string | null>(null);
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
  // Роздача (useDeal): нова партія на цьому ж екрані. Звідки: віяло лобі, картка, яку щойно писали, або середина столу («Ще раз»);
  // прямокутник знято до коміту, що прибирає старий екран. Повернення з підгляду й перший знімок картки не роздають
  const match = room.session ? `${room.session.id}:${room.session.match}` : '', screen = v.phase === 'setup' || peek ? 'lobby' : v.phase === 'write' ? 'write' : 'table';
  const [draft, setDraft] = useState<{ match: string; text: string } | null>(null);   // чернетка своєї картки переживає «← Кімната», але не партію
  const was = useRef({ match, screen, phase: v.phase }), deck = useRef<Deck3 | null>(null);
  if (was.current.match !== match || was.current.screen !== screen) {
    const b = was.current;
    deck.current = screen === 'table' && v.phase === 'play' && (b.phase !== 'play') ? deckAt() : null;
    was.current = { match, screen, phase: v.phase };
  } else was.current.phase = v.phase;
  if (screen === 'lobby') return <Lobby {...c} peek={peek} pick={pick} arrived={arrived} />;
  if (screen === 'write') return <Write {...c} draft={draft?.match === match ? draft.text : null} setDraft={(text) => setDraft({ match, text })} />;
  return <Table key={match} {...c} deck={deck.current} endSession={endSession} />;
}
type Deck3 = { r: DOMRect; cards: HTMLElement[] };
/** Колода роздачі: копії карток віяла лобі там, де вони лежали, або одна сорочка на місці написаної картки чи посеред столу. */
function deckAt(): Deck3 {
  const fans = [...document.querySelectorAll<HTMLElement>('.seats__deck .wh-fan')], mid = fans.find((f) => f.classList.contains('is-back'));
  const place = (el: HTMLElement, x: number, y: number, w: number, h: number) => { el.style.cssText = `--dw:${w}px;position:absolute;left:${x - w / 2}px;top:${y - h / 2}px;width:${w}px;height:${h}px;animation:none;z-index:1`; return el; };
  if (mid?.offsetWidth) {
    const w = mid.offsetWidth, h = mid.offsetHeight, at = (f: Element) => { const r = f.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
    const cards = [...fans.filter((f) => f !== mid), mid].map((f) => {
      const c = place(f.cloneNode(true) as HTMLElement, at(f)[0], at(f)[1], w, h), m = new DOMMatrix(getComputedStyle(f.parentElement!).transform);
      m.e = m.f = 0;
      c.style.transform = String(m);
      return c;
    });
    const [x, y] = at(mid);
    return { r: new DOMRect(x - w / 2, y - h / 2, w, h), cards };
  }
  const pen = document.querySelector('.wh-pen .wh-card')?.getBoundingClientRect(), w = innerWidth < 768 ? 88 : 140, h = w * 1.36;
  const x = pen ? pen.left + pen.width / 2 : innerWidth / 2, y = pen ? pen.top + pen.height / 2 : innerHeight * 0.42;
  const c = document.createElement('span');
  c.className = 'wh-fan is-back';
  c.innerHTML = '<b>?</b>';
  return { r: new DOMRect(x - w / 2, y - h / 2, w, h), cards: [place(c, x, y, w, h)] };
}

/* ---------- дрібне ---------- */

const up = (w: string) => w.toLocaleUpperCase('uk');
/** Знак відповіді на фішці гравця: колір каже відповідь, знак лишає її читною без кольору. */
const VOTE_MARK: Record<Answer, ReactNode> = { yes: <i className="i i-check" />, no: <i className="i i-close" />, idk: '?', got: '!' };

/** Картка гравця: плакат його кольору, візерунка й знака або сорочка з «?». Одна й та сама в ряду й на сцені (stage), розміри дає CSS
 *  від її власної рамки, тож між ними вона росте шматками (data-m, useShift). Усе, від чого залежить вигляд, на ній самій: у польоті
 *  (flip.ts copy) предків немає. */
function Card({ m, c, word, back, me, vt, stage, label, end, wide, cardRef, children }: {
  m: MemberView; c?: CardView; word: string | null; back?: boolean; me?: boolean; vt?: boolean; stage?: boolean; wide?: boolean;
  label?: ReactNode; end?: ReactNode; cardRef?: RefObject<any>; children?: ReactNode;
}) {
  const w = useMemo(() => (word ? lines(word) : null), [word]);
  const open = !!c && c.status !== 'in' && !back;
  return (
    <div ref={cardRef} className={cls('wh-card', stage && 'is-stage', back && 'is-back', me && 'is-me', wide && 'is-wide', open && `st-${c.status}`)} data-c={m.avatar.c}>
      <span className="wh-plate pp" data-m="" data-pat={back || m.avatar.p === 'solid' ? undefined : m.avatar.p}>
        <span className="pp__cut">{back ? <b className="wh-ghost" data-m="">?</b> : <i className="sign sign--ghost" data-m="" data-shape={m.avatar.s} />}</span>
      </span>
      <div className="wh-face">
        <div className={cls('wh-id', stage && 'wh-head')}>
          <span className="wh-av" data-m=""><Av a={m.avatar} {...(vt ? { vt: m.id } : c ? whoAt(m.id) : {})} className={m.online ? undefined : 'is-away'} /></span>
          {label}
          <span className="wh-nick" data-m="" style={{ '--nem': Math.max(wordEm(m.name), 2).toFixed(2) } as CSSProperties}>{stage && me && back ? S.whAskMe : <Nick name={m.name} />}</span>
          {end}
        </div>
        {back ? <span className="wh-q" data-m="" aria-hidden="true">?</span>
          : w && <span className={cls('wh-word', w.one < 14 && 'is-one')} data-m="" style={{ '--em': w.em.toFixed(2), '--ln': w.rows.length, '--em1': w.one.toFixed(2) } as CSSProperties}>{w.rows.map((r, i) => <span key={i}>{r}</span>)}</span>}
        {children}
      </div>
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
        <li key={n} className={`is-${out}`} data-m="">
          <i className={`i ${out === 'yes' ? 'i-check' : 'i-close'}`} aria-hidden="true" />
          <input value={notes[n] ?? ''} maxLength={40} placeholder={S.whNote} aria-label={`${S.whAnswer[out]}, ${S.whNote}`} autoComplete="off" enterKeyHint="done"
            onChange={(e) => write(n, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        </li>
      ))}
    </ul>
  );
}

/** Слова на віялі з обраного набору; свої слова: олівець на картках, бо слова ще ніхто не написав. */
const FAN: Record<Deck, [string, string] | null> = { world: ['ЙОДА', 'ФРОДО'], ua: ['МАВКА', 'ЕНЕЙ'], animals: ['КІТ', 'ЛЕВ'], things: ['ЧАЙНИК', 'ЛОЖКА'], own: null };
/** Колода лобі: дві картки зі словами набору й моя сорочкою між ними. Новий набір: картки перевертаються з новими словами (key). */
const deckOf = (deck: Deck) => {
  const w = FAN[deck];
  return [<span key={`a-${deck}`} className="wh-fan" data-c="6"><b>{w ? w[0] : <i className="i i-edit" />}</b></span>, <span className="wh-fan is-back"><b>?</b></span>,
    <span key={`b-${deck}`} className="wh-fan" data-c="2"><b>{w ? w[1] : <i className="i i-edit" />}</b></span>];
};

const Err = ({ text }: { text: string | null }) => <p className="wh-err" role="status">{text}</p>;

/** Хто вирішує: фішка того, хто керує, і підпис. */
const Wait = ({ m, text }: { m: MemberView | undefined; text: string }) => m ? <Hold av={<Who a={m.avatar} host name={m.name} />} text={text} name={m.name} /> : null;

/* ---------- підготовка: це кімната ---------- */

function Lobby({ v, room, me, act, err, who, peek, pick, arrived }: Ctx & Pick<GameProps<View, Action>, 'peek' | 'pick' | 'arrived'>) {
  const ro = v.phase !== 'setup';
  const isHost = room.hostId === me;
  const host = who(room.hostId);
  const watchers = room.members.filter((m) => m.online && !v.seats.includes(m.id)).length;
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
  return (
    <main className="lob wh-lobby" data-game="whoami" data-phase={ro ? 'peek' : 'setup'}>
      <LobbyTop game="whoami" room={room} watchers={watchers} setup={setup} err={err}
        sets={<Seg className="wh-decks" label={S.whDecks} items={DECKS} value={v.deck} text={deckText} onPick={(d) => act({ type: 'deck', deck: d })} />}>
        {!setup && <Fact icon="words" label={`${S.whDecks}: ${S.whDeck[v.deck]}`}>{S.whDeck[v.deck]}</Fact>}
      </LobbyTop>
      <Seats room={room} seats={v.seats} me={me} host={room.hostId} min={MIN} ro={ro} deck={deckOf(v.deck)} arrived={arrived} onPick={pick} />
      <LobbyDock className="wh-ldock" phone={phone} me={me_ && !phone && <Me av={<Av a={me_.avatar} />} head={v.seats.includes(me) ? S.seated : S.watchingMe} />} end={side} />
      {phone && <PhoneDock>{side}</PhoneDock>}
    </main>
  );
}

/* ---------- свої картки ---------- */

function Write({ v, room, me, act, err, sealed, who, draft, setDraft }: Ctx & { draft: string | null; setDraft: (text: string) => void }) {
  const w = v.write!;
  const to = who(w.to);
  const text = draft ?? w.word ?? '';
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
          <Card m={to} word={clean || null} back={!clean} stage label={<span className="wh-asks">{S.whWriteFor}</span>} />
          <form className="wh-pen__f" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
            <input className="field" value={text} maxLength={OWN_MAX + 8} autoComplete="off" enterKeyHint="done" placeholder={S.whWordField} aria-label={`${S.whWriteFor} ${to.name}`}
              onChange={(e) => setDraft(e.target.value)} />
            <button className="btn btn--primary" type="submit" disabled={!valid || busy || (w.word === clean)}><i className="i i-check" />{S.whWrite}</button>
          </form>
          <Err text={err} />
        </section>
      ) : <Err text={err} />}
      <ul className="wh-wrote" aria-label={S.whWritten}>
        {w.authors.map((p) => {
          const m = who(p);
          return m && <li key={p} className={w.wrote.includes(p) ? 'is-done' : undefined}><Av a={m.avatar} me={p === me} className={w.wrote.includes(p) ? undefined : 'is-off'} vt={p} />
            <span><Nick name={m.name} /></span>{w.wrote.includes(p) && <i className="i i-check" aria-label={S.whWritten} />}</li>;
        })}
        {(!w.to || w.word !== null) && <li className="wh-wrote__r"><Rail actor={actor(v)} compact /></li>}
      </ul>
      {isHost && <footer className="wh-dock"><div className="wh-dock__in"><button className="btn btn--secondary" type="button" onClick={() => act({ type: 'go' })}><i className="i i-play" />{S.whGoNow}</button></div></footer>}
    </main>
  );
}

/* ---------- стіл: гра й підсумки ---------- */

/** Місце за столом: та сама картка в ряду чи на сцені. back: сорочка (моя ще не відкрита або ще летить з колоди). */
function Seat({ p, c, m, me, vt, back, asker, lean, wide, span, beat, place, limit, notes, rail, chips }: {
  p: UserId; c: CardView; m: MemberView; me: boolean; vt: boolean; back: boolean; asker: boolean; lean?: number; wide: boolean; span: number; beat: Beat | null;
  place?: number; limit: number; notes?: ReactNode; rail?: ReactNode; chips?: ReactNode;
}) {
  const mine = beat?.by === p ? beat : null;
  const { shown: side, ref } = useTurn(back ? 'back' : 'face', { axis: 'x', ms: 480, delay: mine?.open ? AT.flip : 0 });
  const away = !m.online, missed = side === 'face' && (c.status === 'out' || c.status === 'gave');
  return (
    <li className={cls('wh-seat', asker && 'is-asker', me && 'is-me', wide && 'is-wide', away && 'is-away')} style={{ '--span': span, '--lean': lean } as CSSProperties}
      data-id={p} aria-label={me && c.word === null ? S.whMyCard : S.whCardOf(m.name, c.word)}>
      <Card m={m} c={c} word={c.word} back={side === 'back'} me={me} vt={vt} stage={asker} wide={wide} cardRef={ref}
        label={asker && !me && <span className="wh-asks">{S.whAsks}</span>}
        end={<>
          {place !== undefined ? <span className="wh-place num" data-m="">{place}</span>
            : missed ? <span className="wh-n is-missed" data-m="">{S.whMissed}</span>
              : away ? <span className="wh-n" data-m="">{S.away}</span>
                : <span className={cls('wh-n num', asker && 'wh-head__n')} data-m="">{S.whOf(c.asked, limit)}</span>}
          {rail}
        </>}>
        {side === 'back' && notes}
      </Card>
      {/* вгадана: печатка лягає на картку після перевороту й лишається до кінця партії */}
      {c.status === 'got' && <b className="wh-got is-got" data-m=""><span>{S.whOut.got}<span className="wh-got__n num">{`\u00a0·\u00a0${c.asked}`}</span></span></b>}
      {mine && !mine.open && mine.out && <b key={mine.n} className={`wh-stamp is-${mine.out}`} style={{ '--ms': `${(mine.hold > 500 ? mine.hold : mine.ms) - AT.stamp}ms` } as CSSProperties} aria-hidden="true">{S.whOut[mine.out]}</b>}
      {chips}
    </li>
  );
}

/** Відповіді фішками на краю сцени: «Так» праворуч, «Ні» ліворуч, «Не знаю» посередині, «Вгадано» згори. out: питання закрито, фішки з’їжджають. */
function Chips({ votes, who, out }: { votes: Record<UserId, Answer>; who: Ctx['who']; out: boolean }) {
  return <>{ANSWERS.map((a) => {
    const ps = Object.keys(votes).filter((p) => votes[p] === a);
    return ps.length > 0 && (
      <span key={a} className={cls('wh-chips', `is-${a}`, out && 'is-out')} style={{ '--k-n': ps.length } as CSSProperties}>
        {ps.map((p) => { const m = who(p); return m && (
          <span key={p} className="wh-chip" data-vote={p} role="img" aria-label={`${m.name}: ${S.whAnswer[a]}`}><Av a={m.avatar} /><span className="wh-vb">{VOTE_MARK[a]}</span></span>
        ); })}
      </span>
    );
  })}</>;
}

/* ---------- рух столу ---------- */

/** Такт сцени (beat.ts): що зараз на столі й подія, яку він догорює. */
function useStage(v: View, key: string): { s: View; beat: Beat | null; held: boolean } {
  const [st, set] = useState(() => begin(v, key));
  const cur = step(st, v, key, off());
  if (cur !== st) set(cur);
  const b = cur.beat;
  useEffect(() => {
    if (!b) return;
    const free = (all: boolean) => set((x) => (x.beat === b ? release(x, all) : x));
    const ts = [setTimeout(free, b.hold, false), setTimeout(free, b.ms, true)];
    return () => ts.forEach(clearTimeout);
  }, [b]);
  return { s: shown(cur), beat: b, held: !!cur.held };
}

/** Зміна ходу: плита росте з ряду в сцену, попередня їде у свою картку; тягнеться лише тло плит, а слово, фішка, нік і нотатки
 *  їдуть кожне своїм масштабом. sig: розкладка; прямокутники знято перед комітом, де вона нова. Усі виміри до першої анімації, інакше
 *  кожна змушувала б браузер рахувати розкладку наново; зсув від лівого верхнього кута, тож розкладка для глядача не стрибає (CLS). */
function useShift(root: RefObject<HTMLElement | null>, sig: string) {
  const was = useRef(sig), from = useRef<Map<Element, DOMRect> | null>(null), runs = useRef<Animation[]>([]);
  if (was.current !== sig && !from.current && root.current && !off()) {
    if (runs.current.some((a) => a.playState === 'running')) for (const a of runs.current) a.cancel();   // новий хід посеред руху: попередній одразу на місці
    from.current = new Map([...root.current.querySelectorAll('.wh-seat,[data-m]')].map((e) => [e, e.getBoundingClientRect()]));
  }
  useLayoutEffect(() => {
    const f = from.current, el = root.current;
    from.current = null;
    was.current = sig;
    if (!f || !el || off() || document.hidden) return;
    const R = innerWidth < 768 ? 28 : 36, run: Animation[] = (runs.current = []);
    const jobs = [...el.querySelectorAll<HTMLElement>('.wh-seat')].flatMap((li) => {
      const a = f.get(li), b = li.getBoundingClientRect();
      if (!a || !a.width || (Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1 && Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1)) return [];
      const whole = Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1, stage = li.classList.contains('is-asker'), left = !stage && a.width > b.width * 1.6;
      const parts = whole ? [] : [...li.querySelectorAll<HTMLElement>('[data-m]')].map((p) => ({ p, r: f.get(p), b: p.getBoundingClientRect() }));
      const plate = left ? li.querySelector<HTMLElement>('.wh-plate')! : null;
      return [{ li, a, b, whole, stage, left, parts, rest: plate && rest(plate, a, b, R) }];
    });
    const move = (e: Element, x: number, y: number, k: string, o: KeyframeAnimationOptions) =>
      run.push(e.animate([{ transformOrigin: '0 0', translate: `${x}px ${y}px`, scale: k }, { transformOrigin: '0 0', translate: '0 0', scale: '1' }], { easing: EO, fill: 'backwards', ...o }));
    const next = jobs.some((j) => j.stage);
    // стара сцена стоїть, доки нова її накриє, і лише тоді їде в ряд: темної дірки між ними немає
    const time = (j: (typeof jobs)[number]) => ({ delay: j.left && next ? 170 : 0, duration: j.stage ? 540 : 420 });
    // тло плит (псевдоелемент) першим: така анімація змушує рахувати розкладку, тож до неї нічого не міняємо
    for (const j of jobs) for (const { p, r, b: q } of j.parts) {
      if (!p.classList.contains('wh-plate') || !r?.width || !q.width) continue;
      const o = time(j);
      move(p, 0, 0, `${r.width / q.width} ${r.height / q.height}`, { ...o, pseudoElement: '::before' });
      if (j.rest) for (const [kf, d] of j.rest(o.delay, o.duration)) run.push(p.animate(kf, { duration: d, pseudoElement: '::before' }));
    }
    for (const j of jobs) {
      const { li, a, b, whole, stage, left, parts } = j, o = time(j), { delay, duration } = o;
      const x = a.left - b.left, y = a.top - b.top;
      run.push(li.animate([{ translate: `${x}px ${y}px` }, { translate: '0 0' }], { easing: EO, fill: 'backwards', ...o }));   // місце їде цілим, шматки на ньому лише догладжують різницю розкладок
      if (whole) continue;
      if (left) run.push(li.animate([{ zIndex: 1 }, { zIndex: 1 }], duration + delay));
      const swap = stage || left;   // знак на сцені й у ряду стоїть інакше: проявляється вже на місці; у сусіда їде з карткою
      for (const { p, r, b: q } of parts) {
        if (swap && p.parentElement!.classList.contains('pp__cut')) continue;
        if (!r?.width || !q.width) { if (q.width) run.push(p.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, delay: 200, fill: 'backwards' })); continue; }   // у ряду його не було
        if (!p.classList.contains('wh-plate')) { move(p, r.left - q.left - x, r.top - q.top - y, String(Math.min(r.width / q.width, r.height / q.height)), o); continue; }
        if (swap) run.push(p.querySelector('.pp__cut>*')!.animate([{ opacity: 0, visibility: 'hidden', offset: 0 }], { duration: duration / 2, delay: delay + duration * 0.35, easing: EO, fill: 'backwards' }));
      }
      if (stage) for (const e of li.querySelectorAll('.wh-asks,.rail')) run.push(e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, delay: 200, fill: 'backwards' }));
    }
  }, [sig]);
}

/** Поки попередня сцена стоїть і чекає (delay), її тло розтягнуте з маленької картки: кут, грань і візерунок (base.css .pp) стискаємо так,
 *  щоб вигляд не змінився; далі кут і грань розтискаються п’ятьма кроками, бо кожен це перемальована плита. Виміри одразу, кадри потім. */
function rest(plate: HTMLElement, from: DOMRect, b: DOMRect, R: number) {
  const { borderRadius, borderBottomWidth } = getComputedStyle(plate, '::before'), kx = b.width / from.width, ky = b.height / from.height, pat = plate.dataset.pat;
  const a = Math.atan2(-1 / kx, 1 / ky), t = (44 * Math.SQRT2) / Math.hypot(1 / kx, 1 / ky);
  const back: Keyframe | null = pat === 'dots' ? { backgroundSize: `${40 * kx}px ${40 * ky}px` } : pat === 'stripes' ? { backgroundImage: `repeating-linear-gradient(${a}rad,rgb(16 17 20/.1) 0 ${t / 2}px,transparent 0 ${t}px)` } : null;
  const was = { borderRadius: `${R * kx}px / ${R * ky}px`, borderBottomWidth: `${8 * ky}px` }, now = { borderRadius, borderBottomWidth };
  return (delay: number, ms: number): [Keyframe[], number][] => {
    const offset = delay / (delay + ms);
    return [[[was, { ...was, offset, easing: 'steps(5)' }, now], delay + ms], ...(back ? [[[back, back], delay] as [Keyframe[], number]] : [])];
  };
}

/** Звук і рух відкриття: переворот робить Seat, тут печатка з розгону, картка подається під нею, іскри й дрібні фішки вгаданого. */
function useNews(v: View, beat: Beat | null, root: RefObject<HTMLElement | null>) {
  const seen = useRef<number | null>(null);
  useLayoutEffect(() => {
    for (const e of fresh(v.log, seen.current)) sfx.news(e);
    seen.current = lastN(v.log, seen.current);
  }, [v.log]);
  useLayoutEffect(() => {
    if (!beat?.open || beat.out !== 'got' || off()) return;
    const li = root.current?.querySelector<HTMLElement>(`.wh-seat[data-id="${CSS.escape(beat.by)}"]`), mark = li?.querySelector('.wh-got');
    if (!li || !mark) return;
    const an = A(mark, [{ scale: 1.4, opacity: 0 }, { scale: 1.4, opacity: 1, offset: 0.01 }, { scale: 1, opacity: 1 }], { duration: 150, easing: EIN, delay: AT.got - 150 });
    // у решти слово й так відкрите: замість перевороту плакат підіймається назустріч печатці
    const c = li.querySelector<HTMLElement>('.wh-card');
    const lift = c?.classList.contains('is-back') ? null : A(c, [{ transform: 'none', easing: EO }, { transform: 'translateY(-10px)', offset: 0.62, easing: EIN }, { transform: 'translateY(-10px)', offset: 0.8, easing: EIN }, { transform: 'none' }], { duration: AT.got - AT.flip, delay: AT.flip });
    const t = setTimeout(() => {
      buzz([18, 40, 30]);
      A(li, [{ translate: '0 0' }, { translate: '0 5px', offset: 0.25 }, { translate: '0 0' }], { duration: 300, easing: SOFT });
      burst(mark, { n: 10, color: 'var(--t1)', reach: 160 });
      if (c) chipBurst(mark, c.querySelector('.av')!);
    }, AT.got);
    return () => { an?.cancel(); lift?.cancel(); clearTimeout(t); };
  }, [beat]);
}
/** Копії фішки того, хто вгадав, розлітаються з-під печатки й падають. */
function chipBurst(at: Element, av: Element) {
  const r = at.getBoundingClientRect(), n = 9, k = innerWidth < 768 ? 0.72 : 1.3, size = Math.round(30 * k);
  for (let i = 0; i < n; i++) {
    const s = av.cloneNode() as HTMLElement, a = -Math.PI * (0.04 + (0.92 * i) / (n - 1)), d = (i % 2 ? 190 : 120) * k, x = Math.cos(a) * d * 1.4, y = Math.sin(a) * d * 0.8;
    s.removeAttribute('data-who');
    s.className = 'av';
    s.style.cssText = `outline:${Math.round(2.4 * k)}px solid var(--t1);--size:${size}px;position:absolute;left:${r.left + r.width / 2 - size / 2}px;top:${r.top + r.height / 2 - size / 2}px`;
    flights().append(s);
    const an = s.animate([{ transform: `translate(${x * 0.25}px,${y * 0.2}px) scale(.5)`, easing: 'cubic-bezier(.2,.8,.5,1)' }, { transform: `translate(${x}px,${y}px) rotate(${x / 2}deg)`, offset: 0.36, easing: 'cubic-bezier(.5,0,.9,.6)' },
      { transform: `translate(${x * 1.3}px,${y + 300 * k}px) rotate(${x * 1.2}deg)`, opacity: 1, offset: 0.9 }, { transform: `translate(${x * 1.34}px,${y + 360 * k}px) rotate(${x * 1.3}deg)`, opacity: 0 }], { duration: 760, fill: 'both' });
    an.onfinish = an.oncancel = () => s.remove();
  }
}

/** Підсумки спільним аркушем (room/Results.tsx): хто вгадав найшвидше своїм кольором, кількість питань, слово кожного
 *  (і тих, хто не вгадав: його теж хочеться почути). «До кімнати» закриває сесію для всіх. */
function WhResults({ v, room, me, act, err, sealed, endSession, winners, live, at }: Ctx & { endSession: (next?: GameId) => void; winners: UserId[]; live: boolean; at: number }) {
  const o = v.over;
  if (!o) return null;
  const players = o.players.length ? o.players : v.seats;
  const rest = players.filter((p) => !winners.includes(p));
  const asked = winners.length ? v.cards[winners[0]]?.asked ?? 0 : 0;
  return (
    <Results id="wh-res" room={room} me={me} sealed={sealed} msg={err}
      title={winners.length ? undefined : S.whNobody} sub={winners.length ? S.whQ(asked) : undefined}
      winners={winners} rest={rest} of={(p) => ({ word: v.cards[p]?.word && up(v.cards[p].word) })}
      back={{ label: S.whToRoom, onClick: () => endSession() }} again={{ label: S.whAgain, onClick: () => act({ type: 'rematch' }) }} next={endSession}
      live={live} rise={live} at={live ? at : 0} fly={!live} />
  );
}

function Table(c: Ctx & { deck: Deck3 | null; endSession: (next?: GameId) => void }) {
  const { v, room, me, act, err, who, sealed, deck } = c;
  const root = useRef<HTMLElement>(null);
  const match = room.session ? `${room.session.id}:${room.session.match}` : '';
  const { s, beat, held } = useStage(v, `${match}:${sealed}`);
  const phone = useMedia(PHONE), wideScreen = useMedia('(min-width: 1280px)'), tall = useMedia('(max-width: 1023px) and (orientation: portrait)');
  const over = v.phase === 'over', done = s.phase === 'over';
  useCueHold(held);   // стук, шапка й підсумки чекають на картку разом зі столом
  const ending = useEnding(done), endAt = useRef(0);
  if (over && !endAt.current) endAt.current = held ? END_AT : 1300;   // остання картка ще перевертається: підсумки після неї
  useEffect(() => { if (ending) return sfx.end(endAt.current === END_AT ? END_AT : 200); }, [ending]);   // після останньої картки разом із підсумками
  const asker = s.asker && who(s.asker) && s.cards[s.asker] ? s.asker : null;
  const mine = s.me && asker === me;
  const place = new Map<UserId, number>();
  s.over?.places.forEach((g, i) => g.forEach((p) => place.set(p, i + 1)));
  const winners = v.over && v.over.places.length ? v.over.places[0].filter((p) => v.cards[p]?.status === 'got') : [];

  // моя картка перша в ряді й на два місця (на ній нотатки), далі решта за чергою ходу від мене; глядач бачить стіл як є.
  // На сцені той, хто питає: порядок у розмітці той самий, місце дає CSS, тож поле нотатки не губить фокус
  const at = s.seats.indexOf(me), order = (at < 0 ? s.seats : [...s.seats.slice(at), ...s.seats.slice(0, at)]).filter((p) => who(p) && s.cards[p]);
  const row = order.filter((p) => p !== asker), wide = at >= 0 && !mine && !done;
  const n = order.length, few = row.length - (wide && phone ? 1 : 0);   // на телефоні моя картка окремим рядом
  const rows = phone ? Math.ceil(few / 3) : Math.ceil(n / (wideScreen ? 7 : tall ? 4 : 5));
  const { cols, span } = deal(few, rows, wide && !phone);
  if (wide && phone) span.unshift(cols);

  useShift(root, `${asker}|${done}|${row.join()}`);
  useNews(v, beat, root);
  const up_ = useDeal(root, order, deck);

  // мій голос видно в кадрі тапу; чужий і підсумок лише з сервера
  const [soon, setSoon] = useState<{ q: number; a: Answer } | null>(null);
  const votes = soon && soon.q === s.q && s.me && asker !== me ? { ...s.votes, [me]: soon.a } : s.votes;
  const my = soon?.q === s.q ? soon.a : s.votes[me];
  useChips(root, votes, s.q);
  const vote = async (a: Answer, el: HTMLElement) => {
    if (v.phase !== 'play' || v.asker === me) return;   // стіл ще догорює попередній хід, а питаю вже я
    const was = my, q = s.q;   // голос за питання, яке на столі: воно вже закрите, то STALE, а не голос за наступне
    setSoon({ q, a });
    if (await act({ type: 'vote', q, answer: a })) { setSoon((x) => (x?.q === q && x.a === a ? (was ? { q, a: was } : null) : x)); shake(el); }
  };
  const lean = held && beat ? 0 : Math.max(-3, Math.min(3, Object.values(votes).reduce((d, a) => d + (a === 'yes' ? 1 : a === 'no' ? -1 : 0), 0)));

  const counts: Record<Answer, number> = { yes: 0, no: 0, idk: 0, got: 0 };
  for (const a of Object.values(votes)) counts[a]++;
  const [armed, tapGiveUp] = useSure(v.q);
  const foot = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) return void (first.current = false);
    A(foot.current, [{ transform: 'translateY(16px)' }, { transform: 'none' }], { duration: 240, easing: EO });
  }, [mine]);

  const asks = asker && who(asker)!;
  return (
    <main className="wh wh-play" data-game="whoami" data-phase={v.phase} data-over={done || undefined} data-rows={rows} ref={root}>
      <h1 className="sr-only" tabIndex={-1}>{GAMES.whoami.title}</h1>
      <p className="sr-only" role="status">{asks ? (mine ? S.whAskMe : `${S.whAsks} ${asks.name}`) : ''}{beat?.out ? ` ${S.whOut[beat.out]}` : ''}</p>
      <ul className={cls('wh-table', asker && 'has-stage')} style={{ '--cols': cols } as CSSProperties} data-n={n}>
        {order.map((p) => {
          const m = who(p)!, k = s.cards[p];
          return <Seat key={p} p={p} c={k} m={m} me={p === me} vt={!done && up_.has(p)} asker={p === asker} lean={p === asker ? lean : undefined} wide={p === me && wide} span={p === asker ? cols : span[row.indexOf(p)]} beat={beat}
            back={k.word === null || !up_.has(p)} place={place.get(p)} limit={s.limit}
            notes={p === me && <MyNotes key={match} id={match} v={s} me={me} />}
            rail={p === asker && p !== me && up_.has(p) && <Rail actor={p} compact />}
            chips={p === asker && <Chips votes={votes} who={who} out={held} />} />;
        })}
      </ul>
      <Err text={err} />
      {!done && (s.me || mine) && <footer className={cls('wh-dock', mine ? 'is-asker' : 'is-voter')}><div className="wh-dock__in" ref={foot}>
        {mine
          ? <><div className="wh-ans">{ANSWERS.map((a) => <span key={a} className={cls('wh-a', `is-${a}`, 'is-ro', counts[a] > 0 && 'is-has')} role="img" aria-label={`${S.whAnswer[a]}: ${counts[a]}`}>
              <span className="wh-a__f">{S.whAnswer[a]}<i className="wh-a__n num">{counts[a]}</i></span></span>)}</div>
            <div className="wh-row">
              <button className={cls('btn btn--secondary', armed && 'is-armed')} type="button" onClick={() => tapGiveUp(() => act({ type: 'giveUp', q: v.q }))}>{armed ? S.whGiveUpSure : S.whGiveUp}</button>
              <button className="btn btn--primary" type="button" disabled={v.asker !== me || Object.keys(v.votes).length === 0} onClick={() => act({ type: 'next', q: v.q })}>{S.whNext}<i className="i i-right" /></button>
            </div></>
          : <div className="wh-ans" role="group" aria-label={S.whAsks}>{ANSWERS.map((a) => <button key={a} type="button" className={cls('wh-a', `is-${a}`, my === a && 'is-on')} aria-pressed={my === a}
              onClick={(e) => void vote(a, e.currentTarget)}><span className="wh-a__f">{S.whAnswer[a]}</span></button>)}</div>}
      </div></footer>}
      {done && <WhResults {...c} winners={winners} live={ending} at={endAt.current} />}
    </main>
  );
}

/** Нова відповідь: фішка того, хто відповів, летить зі свого місця на край сцени. Перший знімок і нове питання ставлять без польоту. */
function useChips(root: RefObject<HTMLElement | null>, votes: Record<UserId, Answer>, q: number) {
  const was = useRef<Record<UserId, Answer> | null>(null);
  const key = Object.entries(votes).map(([p, a]) => p + a).join();
  useLayoutEffect(() => {
    const prev = was.current;
    was.current = votes;
    if (!prev || off()) return;
    for (const p of Object.keys(votes)) {
      if (prev[p] === votes[p]) continue;
      const chip = root.current?.querySelector<HTMLElement>(`[data-vote="${CSS.escape(p)}"]`), from = root.current?.querySelector(`.wh-seat[data-id="${CSS.escape(p)}"] .wh-id .av`);
      if (!chip || !from) continue;
      void flyIn(chip, from.getBoundingClientRect(), { ms: 340, arc: 30, spin: -12 }).then(() => { hop(from, 3); });
    }
  }, [key, q]);
}

/** Роздача: колода на місці віяла лобі, картки летять по одній за чергою місць від мого сусіда, моя остання; лягла чужа, і відкривається.
 *  Повертає, чиї картки вже на столі. Порядок і час однакові для всіх. */
function useDeal(root: RefObject<HTMLElement | null>, order: UserId[], deck: Deck3 | null): { has(p: UserId): boolean } {
  const [left, setLeft] = useState<ReadonlySet<UserId>>(() => new Set(deck && !off() ? order : []));
  useLayoutEffect(() => {
    if (!deck || !left.size || !root.current) return;
    let live = true;
    // віяло складається в колоду, картки виходять з-під неї; остання моя, і колоди більше немає
    const wait = deck.cards.length > 1 ? 140 : 40, top = deck.cards.at(-1)!;
    const n = order.length;
    for (const c of deck.cards) {
      flights().append(c);
      const a = c.animate([{ translate: '0 0', transform: c.style.transform || 'none' }, { translate: `${deck.r.left + deck.r.width / 2 - parseFloat(c.style.left) - deck.r.width / 2}px ${deck.r.top - parseFloat(c.style.top)}px`, transform: top.style.transform || 'none' }], { duration: 140, easing: EIO, fill: 'forwards' });
      a.oncancel = () => c.remove();
    }
    const gone = setTimeout(() => deck.cards.forEach((c) => c.remove()), wait + (n - 1) * 80);
    const cards = [...order.slice(1), order[0]].map((p) => [p, root.current!.querySelector<HTMLElement>(`.wh-seat[data-id="${CSS.escape(p)}"] .wh-card`)] as const);
    // копія картки робиться в мить її вильоту, а не всі п’ять в одному кадрі
    const outs = cards.map(([p, el], i) => {
      const land = () => { if (live) setLeft((x) => { const y = new Set(x); y.delete(p); return y; }); };
      if (el) el.style.opacity = '0';
      return setTimeout(() => {
        if (!el) return land();
        el.style.opacity = '';
        void flyIn(el, deck.r, { layer: true, spin: -10 }).then(land);
      }, wait + i * 80);
    });
    return () => { live = false; clearTimeout(gone); outs.forEach(clearTimeout); for (const [, el] of cards) if (el) el.style.opacity = ''; deck.cards.forEach((c) => c.remove()); };
  }, []);
  return { has: (p) => !left.has(p) };
}
