// Змовник, стіл раунду (agent/design/v7): кожна фаза це один плакат. Слово: плита ведучого з конвертами й велика рука. Хід: картки
// ведучого, люди з конвертами, рука. Обговорення й голосування: виставка без руки. Вирок: плита кольору змовника.
// data-phase це правда сервера, data-stage те, що зараз на екрані.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { MemberView, UserId } from '../../shared/protocol.ts';
import { Rail } from '../../room/Throw.tsx';
import { Nick, useMedia, who as whoAt } from '../../room/ui.tsx';
import { useEnding } from '../../room/Results.tsx';
import { epochNow, useCueHold, useGlow } from '../../shared/attention.ts';
import { posterPx } from '../../shared/fit.ts';
import { scanVars } from '../../shared/flip.ts';
import { useHeld } from '../../shared/hold.ts';
import { A, burst, hop, off } from '../../shared/motion.ts';
import { holdDown } from '../../shared/press.ts';
import { feel } from '../../shared/audio.ts';
import { useFresh } from '../../shared/sure.ts';
import { S } from '../../shared/strings/index.ts';
import { GAMES } from '../meta.ts';
import { Av, Card, Envelope, Letter, preload, upper, type Ctx } from './bits.tsx';
import { FLIP, Stage, press, shock, slam, travel, useScene, voteStep, type Rects } from './scene.tsx';
import { actor, waitingOnMe } from './signal.ts';
import { sound } from './sound.ts';
import type { Action, PlayView, Recap } from './types.ts';
import { DONE, after, cardsOf, current, keepHand, shown, tally, votersOf, type Shown } from './ui.ts';
import { cleanWord } from './word.ts';
import './table.css';

type ZoomOf = (card: string, by: UserId) => (el: Element) => void;
/** Слово чи нік плакатом: --w1 кегль в один рядок у сотих ширини місця (cqw), --w2 у два (detective.css .dc-big). */
const big = (t: string) => { const k = /\p{Ll}{2}/u.test(t) ? 1.12 : 1;   // оцінка рахує великими, малі вужчі
  return { '--w1': (k * posterPx(t, 1e4, 1e6)) / 100, '--w2': (k * posterPx(t, 1e4, 1e6, 2)) / 100 } as CSSProperties; };
/** «Пояснює» з «Пояснює Оля»: підпис окремо від ніка. */
const verb = (f: (name: string) => string) => f('').trim();

type Draft = { sel: string | null; setSel: (card: string | null) => void; word: string; setWord: (w: string) => void };
export function Table({ final, began, sel, setSel, word, setWord, ...c }: Ctx & Draft & { began: boolean; final: (live: boolean) => ReactNode }) {
  const { v, room, me, act } = c;
  const glow = useGlow(), wide = useMedia('(min-width: 1024px)');
  // хто вийшов з кімнати після вироку, лишається на плиті з ніком і знаком, що були видно
  const met = useRef(new Map<UserId, MemberView>());
  for (const m of room.members) met.current.set(m.id, m);
  const who: Ctx['who'] = (id) => c.who(id) ?? (id ? met.current.get(id) : undefined);
  const name = (id: UserId | null | undefined) => who(id)?.name ?? '';

  const isHost = room.hostId === me, match = room.session!.match, epoch = epochNow(), live = `${epoch}:${match}`;
  // сцени (scene.tsx): розкриття карток, коли коло закінчилось, і вирок після останнього голосу. Дані живі завжди, відстає лише вигляд
  const kind = v.phase === 'discuss' || v.phase === 'vote' ? `t${v.ri}` : v.last && (v.phase === 'word' || v.phase === 'over') ? `v${v.last.round}` : null;
  const n = v.last && kind?.[0] === 'v' ? votersOf(v.last, v.seats).length : v.speakers.length - 1;
  const v1 = 900 + voteStep(n) * Math.max(0, n - 1);   // голоси впали й полежали в тиші
  const sc = useScene(kind, live, kind?.[0] === 't' ? [360, 780, 1240 + FLIP * (n - 1)] : [v1, v1 + 180, v1 + 700, v1 + 1120, ...(v.phase === 'over' ? [v1 + 2400] : [])],
    (prev) => (kind![0] === 't' ? prev === null : prev === `t${v.last!.round}`));
  const beat = sc.step === DONE ? undefined : `${sc.kind![0]}${sc.step}`;
  const lay = useScene(v.phase === 'play' ? `p${v.plays.length}` : null, live, [340], () => true);   // зіграна картка ще в повітрі
  useCueHold(!!beat || lay.step !== DONE);   // стук «твій хід» чекає, доки картка ляже чи вирок скінчиться

  const late = v.phase === 'over' && !!beat;
  const sh = shown(v, late), recap = sh?.recap ?? null;
  const myTurn = current(v) === me && (v.phase === 'word' || v.phase === 'play');
  const ahead = v.phase === 'play' && v.queue.slice(v.qi).includes(me);   // картку можна обрати наперед, поки ходять інші
  const voting = v.phase === 'vote' && v.voters.includes(me);
  const [look, setLook] = useState(false);   // вирок: усі картки раунду ще раз
  const votes = beat === 'v0' || beat === 'v1';
  const stage = v.phase === 'over' && !late ? 'over' : recap ? (look || votes ? 'talk' : 'verdict') : v.phase === 'word' ? 'word' : v.phase === 'play' || beat === 't0' ? 'play' : 'talk';
  const ending = useEnding(stage === 'over');
  // нова картка лягає на місце зіграної: решта руки не рухається
  const kept = useRef<string[]>([]), handX = useRef(0);
  if (v.hand) kept.current = keepHand(kept.current, v.hand);
  const [target, setTarget] = useState<UserId | null>(null);

  useEffect(() => { setTarget(v.myVote); }, [v.turn, v.myVote]);
  useEffect(() => { setLook(false); }, [v.phase, v.ri]);

  // звуки й удари сцен (audio.ts): картки перевертаються, слово й штамп лягають, кінець партії. Без руху звук лунає одразу
  const shot = useRef<string>(stage);   // яку фазу стіл показував на минулому русі
  const root = useRef<HTMLElement>(null), was = useRef({ kind: sc.kind, beat });
  useLayoutEffect(() => {
    const p = was.current, el = root.current, q = (s: string) => el?.querySelector(s) ?? null, all = (s: string) => [...(el?.querySelectorAll(s) ?? [])];
    was.current = { kind: sc.kind, beat };
    if (p.kind !== sc.kind) { if (sc.live && !beat) sound(sc.kind![0] === 't' ? 'snap' : 'stamp'); return; }
    if (p.beat === beat) return;
    const show = () => all('.dc-act>*, .dc-act .dock__in>*, .dc-plate__now, .dc-plate__say').forEach((e) => A(e, [{ opacity: 0 }, { opacity: 1 }], { duration: 200 }));
    if (beat === 't2') {
      sound('snap');
      const i = sh!.others.indexOf(me);
      if (i >= 0) all('.dc-dos[data-me] .dc-card').forEach((e) => hop(e, 5, FLIP * i));
    }
    if (p.beat === 't2') { show(); press(q('.dc-word'), () => feel('stamp')); }
    if (beat === 'v2') show();
    if (beat === 'v3') slam(q('.dc-stamp'), 2.3, 210, () => { feel('stamp'); shock(el); if (recap!.caught) burst(q('.dc-stamp')!, { n: 12, color: 'var(--dc-amb)', reach: 170 }); });
    if (p.beat === 'v3') all('.dc-v__f>*').forEach((e, i) => A(e, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 240, delay: 60 * i }));
  }, [sc.kind, beat]);
  useEffect(() => { if (ending) sound('end'); }, [ending]);
  // щойно розкрилось: малюнки вантажаться, поки лягає остання картка
  useEffect(() => { v.plays.forEach((p) => p.card && preload(p.card)); }, [v.plays.length, v.phase]);

  const clean = cleanWord(word);
  const deal = (el: HTMLElement | null) => { if (sel && clean) holdDown(el, act({ type: 'chooseWord', card: sel, word: clean })); };

  const round = recap ? recap.round : v.ri;
  const zoomOf: ZoomOf = (card, by) => (el) => c.open({ card, caption: S.dcCardOf(name(by), round + 1), from: el });

  const cur = current(v);
  // рядок статусу: коротко, без пояснень. Вирок і нового ведучого скрінрідер чує одним рядком
  const verdict = recap && (recap.caught ? S.dcCaught(name(recap.conspirator)) : S.dcMissed(name(recap.conspirator)));
  const now = (() => {
    if (v.phase === 'over') return late && verdict ? verdict : v.over?.reason === 'few' ? S.dcOverFew : S.dcResults;
    if (v.phase === 'word') return [verdict, myTurn ? S.dcYourWord : S.dcSeeks(name(v.ap))].filter(Boolean).join('. ');
    if (v.phase === 'play') return myTurn ? S.dcYourTurn : S.dcPlays(name(cur));
    if (v.phase === 'discuss') return `${S.dcWord}: ${upper(v.word ?? '')}. ${S.dcExplains(name(cur))}`;
    return voting && !v.voted.includes(me) ? S.dcWhom : `${S.dcVoting} · ${S.dcVotedN(v.voted.length, v.voters.length)}`;
  })();
  const say = useHeld(now, votes || beat?.[0] === 't', live);   // слово й вирок не раніше за картки
  const away = cur && cur !== me && who(cur) && !who(cur)!.online ? S.dcAway : '';
  // те саме видимо: підпис, нік і фішка того, на кого дивляться
  const line: Line = v.phase === 'play' ? (myTurn ? { text: S.dcYourTurn } : { text: verb(S.dcPlays), m: who(cur), sub: away })
    : v.phase === 'discuss' ? { text: verb(S.dcExplains), m: who(cur), sub: away }
    : v.phase === 'vote' ? (voting && !v.voted.includes(me) ? { text: S.dcWhom } : { text: S.dcVoting, n: S.dcVotedN(v.voted.length, v.voters.length) })
    : { text: S.dcVotes };
  // стіл не каже раніше за картку, хто ходить далі: рамка й рядок чекають, доки вона ляже
  const pass: 1 | 2 | null = v.phase === 'play' ? (v.qi < (v.queue.length - 1) / 2 ? 1 : 2) : null;
  const at = useHeld({ cur, line, pass }, v.plays.length > 1 && lay.step !== DONE || beat === 't0', live);

  // дія під рукою: на десктопі в плиті ведучого (у вироку рядком під плитою), на телефоні в доці
  const compose = (cl: string) => <form className={`dc-compose ${cl}`} onSubmit={(e) => { e.preventDefault(); deal(e.currentTarget.querySelector('[type=submit]')); }}>
    {cl === 'is-big' && (sel
      ? <button type="button" className="dc-compose__card" aria-label={S.dcCard} onClick={() => setSel(null)}><Card key={sel} id={sel} k={`h:${sel}`} /></button>
      : <span className="dc-compose__card is-empty" aria-hidden="true" />)}
    <span className="dc-compose__w"><input className="field dc-compose__f" style={big(word || S.dcWordField)} value={word} onChange={(e) => setWord(e.target.value)} placeholder={S.dcWordField} aria-label={S.dcWordField}
      maxLength={64} autoComplete="off" spellCheck={false} enterKeyHint="send" /></span>
    <button className="btn btn--primary" type="submit" disabled={!sel || !clean}>{S.dcDeal}</button>
  </form>;
  const early = useFresh(`${v.phase}:${v.speaker}`);
  let action: ReactNode = null;
  if (recap && look) action = <button className="btn btn--secondary" type="button" onClick={() => setLook(false)}>{S.dcClose}</button>;
  else if (v.phase === 'word' && myTurn) action = stage === 'verdict' ? compose('is-bar') : null;   // без вироку поле стоїть на самій плиті
  else if (v.phase === 'play' && myTurn) action = <button className="btn btn--primary" type="button" disabled={!sel} onClick={(e) => sel && holdDown(e.currentTarget, act({ type: 'playCard', card: sel, turn: v.turn }))}>{sel ? S.dcPlay : S.dcPick}</button>;
  else if (v.phase === 'discuss') {
    const canSpeak = me === v.ap || isHost || me === cur, next = v.speakers[v.speaker + 1];
    if (canSpeak && next || me === v.ap || isHost) action = <>
      {canSpeak && next && <button className="btn btn--secondary" type="button" onClick={() => { if (!early()) void act({ type: 'speak', index: v.speaker + 1 }, true); }}><span className="dc-cut">{S.dcNext(name(next))}</span></button>}
      {(me === v.ap || isHost) && <button className="btn btn--primary" type="button" onClick={() => { if (!early()) void act({ type: 'toVote' }); }}>{S.dcToVote}</button>}
    </>;
  } else if (voting) {
    const t = target && v.seats.includes(target) ? who(target) : undefined, same = !!target && target === v.myVote;
    action = <button className="btn btn--primary" type="button" disabled={!t || same} onClick={(e) => target && holdDown(e.currentTarget, act({ type: 'vote', target, turn: v.turn }))}>
      <span className="dc-cut">{t ? (same ? S.dcAccused(t.name) : S.dcAccuse(t.name)) : S.dcWhom}</span>
    </button>;
  }
  // чекаю на когось: наліпки в нього (room/Throw.tsx). Кого саме, вже сказано на плиті десктопа; док телефона й рядок вироку кажуть самі
  const on = actor(v), onM = who(on), idle = !!onM && !waitingOnMe(v) && !look;
  const msg = c.err ?? c.notice;
  const acts = (tell: boolean) => <>
    {msg && <span className="dc-msg">{msg}</span>}
    {action || (idle && tell && <span className="hold"><Av m={onM!} sm at={stage === 'verdict'} />
      <span className="hold__t"><span>{v.phase === 'word' ? verb(S.dcSeeks) : line.text}</span> <b><Nick name={onM!.name} /></b></span></span>)}
    {idle && (tell || !action) && <Rail actor={on} compact={!!action} />}
  </>;
  const inPlate = wide && stage !== 'verdict' && <div className="dc-act">{acts(false)}</div>;
  const people = sh?.others.length ?? 0;
  // чужа картка летить і лежить сорочкою, доки до неї не дійде переворот: у розкритті за порядком місць, у ведучого, щойно лягла
  const blind = beat === 't0' || beat === 't1', air = lay.step !== DONE ? v.plays.length - 1 : -1;
  const table = sh && { ...sh, plays: sh.plays.map((p, i) => (p.by !== me && (p.by === sh.ap ? i === air : blind) ? { ...p, card: null } : p)) };

  const move = (old: Rects, el: HTMLElement) => {
    const from = shot.current;
    shot.current = stage;
    travel(old, el, { me, ap: sh?.ap ?? null, order: sh?.others ?? [], stage, was: old.size ? from : '', from: beat === 'v2' ? recap!.conspirator : null, voters: recap && votersOf(recap, v.seats) });
  };
  // партія почалась на цьому екрані: рука піднімається, печатки конвертів прилітають з лобі переходом
  useLayoutEffect(() => { if (began && !off()) move(new Map(), root.current!); }, []);
  useEffect(() => { const t = setTimeout(scanVars, 1000); return () => clearTimeout(t); }, []);   // стіл уже стоїть: перший політ не чекатиме

  return (
    <main ref={root} className={`dc dc-play${glow ? ' is-glow' : ''}`} data-game="detective" data-phase={v.phase} data-stage={stage} data-role={v.role}
      data-many={people > 4 ? people : undefined} data-hand={v.hand ? '' : undefined} data-beat={beat} style={{ '--n': people, '--cols': people > 6 ? 4 : people > 4 ? 3 : 2, '--rows': people > 2 ? 2 : 1 } as CSSProperties}>
      <h1 className="sr-only" tabIndex={-1}>{GAMES.detective.title}</h1>
      <p className="sr-only dc-say" role="status">{msg ?? `${say}${away && ` · ${away}`}`}</p>
      {stage === 'over' ? final(ending) : table && <>
        {stage === 'word' && <WordPlate {...c} who={who} slot={inPlate}>{myTurn && compose('is-big')}</WordPlate>}
        {stage === 'verdict' && recap && <Verdict {...c} who={who} r={recap} zoomOf={zoomOf} onAll={() => setLook(true)} />}
        {(stage === 'play' || stage === 'talk') && <>
          <Plate key={stage} {...c} v={beat === 't0' ? { ...v, phase: 'play' } : v} quiet={votes} who={who} sh={table} line={at.line} round={round} pass={at.pass} zoomOf={zoomOf} slot={inPlate} rail={wide && idle && !!action && <Rail actor={on} compact />} faced={stage === 'talk'} />
          <ol key={`${stage}s`} className="dc-dossier" aria-label={S.dcTable}>
            {table.others.map((p, i) => <Dossier key={p} {...c} who={who} p={p} sh={table} cur={at.cur} quiet={votes} doom={beat === 'v1'} delay={beat === 't2' ? i * FLIP : 0} zoomOf={zoomOf} faced={stage === 'talk'}
              pick={voting && p !== me && p !== v.ap && v.seats.includes(p) ? () => setTarget(p) : undefined} chosen={target === p && !recap} />)}
          </ol>
        </>}
        {stage === 'verdict' && wide && <div className="dc-act dc-act--row">{acts(true)}</div>}
        {v.hand && stage !== 'talk' && <Hand x={handX} hand={kept.current} sel={sel} can={myTurn || ahead} out={stage === 'word' && myTurn} onSel={setSel} open={c.open} />}
      </>}
      {!wide && stage !== 'over' && (action || idle) && <footer className={`dock dc-act${action ? '' : ' is-wait'}`}><div className="dock__in">{acts(true)}</div></footer>}
      <Stage sig={[stage, v.plays.length, v.hand, stage === 'word' && sel, v.myVote, beat === 'v0'].join()} epoch={epoch} match={match} root={root} move={move} />
    </main>
  );
}

/** Рука: шість карток. Поки мій хід ще буде, тап обирає (ще раз: знімає), інакше відкриває на весь екран. out: обрана картка лежить на плиті. */
function Hand({ hand, sel, can, out, onSel, open, x }: { x: { current: number }; hand: string[]; sel: string | null; can: boolean; out: boolean; onSel: (id: string | null) => void; open: Ctx['open'] }) {
  return (
    <section className={`dc-hand${can ? ' is-mine' : ''}`} aria-label={S.dcHand}
      ref={(e) => { if (e && x.current) e.scrollLeft = x.current; }} onScroll={(e) => { x.current = e.currentTarget.scrollLeft; }}>
      <div className="dc-hand__row">
        {hand.map((id, i) => {
          const on = sel === id, zoom = (el: Element) => open({ card: id, caption: S.dcHand, from: el });
          return (
            <span key={id} className={`dc-hand__c${on ? (out ? ' is-out' : ' is-sel') : ''}`}>
              <button type="button" className="dc-hand__pick" aria-pressed={can ? on : undefined} aria-label={`${S.dcCard} ${i + 1}`} data-card={id}
                onClick={(e) => (can ? onSel(on ? null : id) : zoom(e.currentTarget))}><Card id={id} k={on && out ? undefined : `h:${id}`} /></button>
              {on && !out && <button type="button" className="dc-hand__zoom" aria-label={S.dcCard} onClick={(e) => zoom(e.currentTarget.previousElementSibling!)}><i className="i i-eye" /></button>}
            </span>
          );
        })}
      </div>
    </section>
  );
}

/** Ведучий шукає слово: його знак на всю плиту, конверт кожному, крім нього. У самого ведучого замість заголовка поле, картка й «Роздати». */
function WordPlate({ v, me, who, slot, children }: Ctx & { slot: ReactNode; children: ReactNode }) {
  const m = who(v.ap), to = v.ap ? after(v.seats, v.ap) : [];
  return (
    <section className="pp dc-plate dc-plate--word" data-k="p:">
      {m && <span className="pp__cut" aria-hidden="true"><i className="sign" data-shape={m.avatar.s} /></span>}
      <div className="dc-w__l">
        <header className="dc-w__h">
          <b className="dc-round">{S.dcRound(Math.min(v.ri + 1, v.rounds), v.rounds)}</b>
          {children && m && <span className="dc-plate__who"><Av m={m} me sm at /><span className="dc-plate__rn"><span className="dc-plate__role">{S.dcRole.ap}</span> <b><Nick name={m.name} /></b></span></span>}
        </header>
        {children || <h2 className="dc-w__t"><span>{verb(S.dcSeeks)}</span> {m && <span className="dc-w__who"><Av m={m} me={v.ap === me} at /><span className="dc-w__n"><b style={big(m.name)}><Nick name={m.name} /></b></span></span>}</h2>}
        {slot}
      </div>
      <div className="dc-lets">{to.map((p, i) => <Letter key={p} m={who(p)} i={i} at k={`e:${p}`} />)}</div>
    </section>
  );
}

type Line = { text: string; n?: string; m?: MemberView; sub?: string };
/** Хто зараз: фішка, тихий підпис, нік бурштином. */
const Now = ({ line }: { line: Line }) => (
  <p className="dc-now" aria-hidden="true">
    {line.m && <Av m={line.m} />}
    <span className="dc-now__t">{line.m || line.n ? <><span>{line.text}{line.sub && ` · ${line.sub}`}</span><b>{line.m ? <Nick name={line.m.name} /> : line.n}</b></> : <b>{line.text}</b>}</span>
  </p>
);

/** Плита ведучого: раунд і хто веде, слово плакатом (у ході на його місці мій конверт), дві його картки, хто зараз, дія. */
function Plate({ v, me, who, sh, line, round, pass, zoomOf, slot, rail, faced, quiet }: Ctx & { quiet: boolean; sh: Shown; line: Line; round: number; pass: 1 | 2 | null; zoomOf: ZoomOf; slot: ReactNode; rail: ReactNode; faced: boolean }) {
  const m = who(sh.ap), word = sh.recap?.word ?? v.word, d = quiet ? 0 : sh.recap?.deltas[sh.ap], mine = cardsOf(sh.plays, sh.ap).filter((x) => !!x);
  return (
    <section className="pp dc-plate dc-plate--table" data-k="p:" aria-label={S.dcApCards}>
      <header className="dc-plate__h">
        <b className="dc-round">{S.dcRound(Math.min(round + 1, v.rounds), v.rounds)}{pass && <span className="dc-round__p"> · {S.dcPass(pass)}</span>}</b>
        {faced && <b className="dc-plate__say" aria-hidden="true">{line.text} {line.m ? <Nick name={line.m.name} /> : line.n}</b>}
        {m && <span className="dc-plate__who"><Av m={m} me={sh.ap === me} sm at /><span className="dc-plate__rn"><span className="dc-plate__role">{S.dcRole.ap}</span> <b><Nick name={m.name} /></b></span>{!!d && <span className="dc-delta">+{d}</span>}</span>}
      </header>
      <div className="dc-plate__w">
        {faced && word ? <b className="dc-word dc-big" style={big(upper(word))}><span className="sr-only">{S.dcWord}: </span>{upper(word)}</b> : <><Envelope v={v} k={`e:${me}`} /><Now line={line} /></>}
      </div>
      <div className="dc-plate__cards" data-ap={sh.ap} style={{ '--c': mine.length } as CSSProperties}>
        {mine.map((x, i) => <span key={i} className="dc-plate__slot"><Card id={x.card} k={`c:${sh.ap}:${i}`} onOpen={x.card ? zoomOf(x.card, sh.ap) : undefined} label={x.card ? `${S.dcCard} ${i + 1}` : S.dcFaceDown} /></span>)}
        {!faced && mine.length === 1 && <span className="dc-plate__slot dc-plate__next" aria-hidden="true" />}
      </div>
      {faced && <div className="dc-plate__now"><Now line={line} />{rail}</div>}
      {slot}
    </section>
  );
}

/** Досьє гравця: фішка, нік, дві картки за колами (доки карток немає, його конверт), голоси, дельта очок. quiet: голоси ще падають, тож
 *  ні очок, ні вироку; doom: вирок відомий, досьє змовника підіймається; delay: коли його картки перевертаються. */
function Dossier({ v, me, who, p, sh, cur, zoomOf, pick: choose, chosen, faced, quiet, doom, delay }: Omit<Ctx, 'pick'> & { p: UserId; sh: Shown; cur: UserId | null; zoomOf: ZoomOf; pick?: () => void; chosen: boolean; faced: boolean;
  quiet: boolean; doom: boolean; delay: number }) {
  const m = who(p), r: Recap | null = sh.recap;
  const cards = cardsOf(sh.plays, p), d = quiet ? 0 : r?.deltas[p];
  const votes = r ? (tally(r)[p] ?? []) : v.phase === 'vote' && v.myVote === p ? [me] : [];
  const one = (x: PlayView | undefined, i: number) => x && <span key={i} className="dc-dos__slot"><Card id={x.card} delay={delay && delay + 60 * i} k={`c:${p}:${i}`}
    onOpen={x.card && (!choose || chosen) ? zoomOf(x.card, p) : undefined} label={x.card ? `${S.dcCard} ${i + 1}` : S.dcFaceDown} /></span>;
  return (
    <li className={`dc-dos${p === cur && !r ? ' is-cur' : ''}${r?.conspirator === p && (doom || !quiet) ? ' is-x' : ''}${chosen ? ' is-chosen' : ''}${v.seats.includes(p) ? '' : ' is-left'}`} data-me={p === me || undefined} data-p={p}>
      {/* голосування: вибір це окрема кнопка поверх досьє (не обгортка: картки самі кнопки перегляду). Перший тап обирає,
          в обраному досьє кнопка йде під картки, і тап по картці відкриває її на весь екран */}
      <div className="dc-dos__in" data-k={`d:${p}`}>
        <i className="dc-dos__bg" aria-hidden="true" />
        {choose && <button type="button" className="dc-dos__pick" aria-pressed={chosen} aria-label={m?.name} onClick={choose} />}
        <span className="dc-dos__h" data-k={`n:${p}`}>
          {m ? <Av m={m} me={p === me} sm at /> : <span className="av av--sm is-away" />}
          <span className="dc-dos__n">{m ? <Nick name={m.name} /> : ''}</span>
          {v.phase === 'vote' && v.voted.includes(p) && <i className="i i-check dc-dos__voted" role="img" aria-label={S.dcVoting} />}
          {!!d && <span className="dc-delta">+{d}</span>}
        </span>
        <span className="dc-dos__cards">{!faced && p !== me && !cards[1] && <Letter key={`e${cards.filter(Boolean).length}`} m={m} k={`e:${p}`} />}{cards.map(one)}{!faced && p === me && !cards[1] && <span className="dc-dos__mine" aria-hidden="true" />}</span>
        {votes.length > 0 && <span className="dc-dos__tokens" role="img" aria-label={`${S.dcVotes}: ${votes.length}`}>
          {votes.map((by) => { const vm = who(by); return vm && <Av key={by} m={vm} k={`t:${by}`} />; })}
        </span>}
      </div>
    </li>
  );
}

/** Вирок плакатом: плита кольору змовника з його знаком, слово, нік, дві його картки, штамп; очки, скільки вгадали й хто саме.
 *  Тап по плиті відкриває всі картки раунду. */
function Verdict({ v, me, who, r, zoomOf, onAll }: Ctx & { r: Recap; zoomOf: ZoomOf; onAll: () => void }) {
  const m = who(r.conspirator), d = r.deltas[r.conspirator];
  const order = votersOf(r, v.seats), hit = order.filter((p) => r.votes[p] === r.conspirator);
  const chip = (p: UserId) => { const x = who(p); return x && <Av key={p} m={x} me={p === me} at={p !== v.ap} />; };
  return (
    <section className="pp dc-v" data-k="p:" data-c={m?.avatar.c} data-pat={m && m.avatar.p !== 'solid' ? m.avatar.p : undefined}>
      <span className="pp__cut" aria-hidden="true">{m && <i className="sign sign--ghost" data-shape={m.avatar.s} />}</span>
      <div className="dc-v__l">
        <b className="dc-v__w">{upper(r.word)}</b>
        <h2 className="dc-v__n" {...(r.conspirator !== v.ap ? whoAt(r.conspirator) : {})}><b style={big(m?.name ?? '')}>{m && <Nick name={m.name} />}</b></h2>
        <p className="dc-v__f">
          {d > 0 && <b>+{d}</b>}
          <span className="dc-v__g"><b>{r.caught ? S.dcGot : S.dcMiss}</b> <span className="num">{S.dcVotedN(hit.length, order.length)}</span></span>
          {hit.length > 0 && <span className="dc-v__g">{hit.map(chip)}<span className="dc-delta">+3</span></span>}
          {r.deltas[r.ap] > 0 && <span className="dc-v__g">{chip(r.ap)}<span className="dc-delta">+{r.deltas[r.ap]}</span></span>}
        </p>
      </div>
      <button type="button" className="dc-v__all" aria-label={S.dcTable} onClick={onAll} />
      <div className="dc-v__cards">
        {cardsOf(r.plays, r.conspirator).map((x, i) => x && <span key={i}><Card id={x.card} k={`c:${r.conspirator}:${i}`} onOpen={x.card ? zoomOf(x.card, r.conspirator) : undefined} label={`${S.dcCard} ${i + 1}`} /></span>)}
        <b className="dc-stamp">{S.dcStamp}</b>
      </div>
    </section>
  );
}
