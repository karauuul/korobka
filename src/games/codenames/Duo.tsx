// Кодові імена вдвох: екран партії й підсумків (правила в duo.ts). Стіл, роздача, клич, переворот без спойлерів, рядок поля на телефоні
// й композер ті самі, що у великої гри (table.ts, deal.ts, Cry.tsx, composer.ts), вигляд з codenames.css; тут лише своє: одна команда,
// дев’ять ходів, у кожного свій ключ, нейтральна, що закривається з фішкою того, хто пробував, і мозаїка перемоги.
// Партнер бачить лише те, що вже сказав стіл: доки плитка летить, нейтральна, агент, чорна й остання однакові в усьому.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { MemberView, UserId } from '../../shared/protocol.ts';
import { Results } from '../../room/Results.tsx';
import { Rail } from '../../room/Throw.tsx';
import { Nick, anchorOf, cls, menuable } from '../../room/ui.tsx';
import { upperEm } from '../../shared/fit.ts';
import { holdDown } from '../../shared/press.ts';
import { S } from '../../shared/strings/index.ts';
import { GAMES, type GameId } from '../meta.ts';
import { Cry, sentFrom, type Sent } from './Cry.tsx';
import { useComposer } from './composer.ts';
import { mosaic, turn, type Face } from './deal.ts';
import { AGENTS, TURNS } from './duo.ts';
import { Av, Badged, Countdown, Decisive, Early, Mark, Sim, WordField, num, upper, type Ctx } from './Game.tsx';
import { actor, waitingOnMe } from './signal.ts';
import { DROP_MS, LAND_AT, PASS_MS, beat, boardKeys, facesOf, media, useBar, useBeat, useChips, useCoarse, useEndKey, useRow, useTable } from './table.ts';
import type { Action, Key, Team, View } from './types.ts';
import { callClass, other, pendSettled, teamOf, tileClass, tileWord, type Num } from './ui.ts';
import './codenames.css';   // спершу спільне: duo.css його уточнює
import './duo.css';

const NUMS: Num[] = [1, 2, 3, 4, 5, 6, 0];
/** Скільки нейтральна лежить відкритою після посадки, перш ніж закритись із фішкою того, хто пробував. */
const LIE_MS = 480;
/** Найнижчий рядок поля: композер на 375×553 лишає полю менше, ніж док великої гри. */
const FLOOR = 38;
/** Дві кнопки ходу стають одна під одною (codenames.css): слово тоді рядком, а не плакатом. */
const NARROW = media('(max-width: 359px)');

type Try = { card: number; key: Key; late?: true };   // late: без помилок, уже не під цю підказку
type Said = { i: number; by: UserId; word: string; number: Num; similar: string | null; cards: Try[] };
/** Усі підказки з тим, що під них відкривали: нейтральна лишається закритою плиткою, тож беремо її з логу, а не з дошки. */
export function said(v: View): Said[] {
  const out: Said[] = v.clues.map((c, i) => ({ i, by: c.by, word: c.word, number: c.number, similar: c.similar, cards: [] }));
  let i = -1, turns = 0;
  for (const e of v.log) {
    if (e.kind === 'clue') i++;
    else if (e.kind === 'turn') turns++;
    else if (e.kind === 'reveal') out[i]?.cards.push({ card: e.card, key: v.board[e.card].by === e.by ? v.board[e.card].key ?? 'n' : 'n', ...(turns === TURNS && { late: true as const }) });
  }
  return out;
}

/** Знайдені агенти в порядку, в якому їх відкривали. */
const finds = (v: View) => v.log.flatMap((e) => (e.kind === 'reveal' && v.board[e.card].by !== null && v.board[e.card].key === 'b' ? [e.card] : []));

export default function Duo(c: Ctx & { endSession: (next?: GameId) => void; glow: number }) {
  const { v, room, me, act, play: phone, who } = c, duo = v.duo!;
  const coarse = useCoarse(), bar = useBar();
  const mainRef = useRef<HTMLElement>(null), boardRef = useRef<HTMLDivElement>(null), dockRef = useRef<HTMLDivElement>(null);
  useRow(v, phone, null, mainRef, boardRef, dockRef, FLOOR);
  const whose = (i: number) => who(v.board[i].by ?? undefined)?.avatar.c;
  const table = useTable(v, phone, mainRef, boardRef, () => (v.over?.winner ? facesOf(v).map(([k, w], i): Face => [k, w, k === 'is-b' ? whose(i) : undefined]) : facesOf(v)));
  const { tileAt, match, era, sock, over, ending, waited, quiet, d, sv, fr, flipLive, flipping, unflip, wave, sheet, sink, reduce } = table;
  const dd = d.duo!, keys = over ? duo.keys : null;
  const side = v.me?.team ?? null, left: Team = side ?? 'a', right = other(left);
  // хто вийшов після кінця, лишається на екрані з тим, що було видно
  const seen = useRef(new Map<UserId, MemberView>());
  for (const m of room.members) seen.current.set(m.id, m);
  const whom = (id: UserId | undefined) => (id === undefined ? undefined : who(id) ?? seen.current.get(id));
  const idOf = (t: Team) => teamOf(v, t)[0] ?? v.over?.players.find((p) => p !== teamOf(v, other(t))[0]);
  const giver = whom(idOf(d.team)), mateGuess = whom(idOf(dd.guess[0] ?? other(d.team)));
  const composing = d.phase === 'clue' && side === d.team;
  const guessing = d.phase === 'guess' && side !== null && dd.guess.includes(side);
  const clue = d.phase === 'guess' && !dd.sudden ? d.clues.at(-1) ?? null : null;

  const passBeat = useBeat(`${d.phase}${d.team}`, era, PASS_MS), dropBeat = useBeat(d.clues.length, era, DROP_MS);
  const fx = `${beat(passBeat, 'is-pass')}${beat(dropBeat, 'is-drop')}`;

  // нейтральна: сіла світлою, трохи лежить і перевертається назад уже з фішкою. Те саме для обох напрямків, коли вона тепер відкрита всім
  const missed = fr.card !== null && fr.match === match && fr.sock === sock && !over && v.board[fr.card].by === null ? fr.card : null;
  const [closed, setClosed] = useState(fr.n);
  const lying = missed !== null && closed !== fr.n && !reduce ? missed : null;
  useEffect(() => {
    if (lying === null || flipping !== null) return;
    const as: Animation[] = [], el = tileAt(lying);
    const t = setTimeout(() => {
      if (!el || document.hidden || duo.tried.a.includes(lying) && duo.tried.b.includes(lying)) return setClosed(fr.n);
      turn(el, { delay: 0, ms: 360, hop: 6, add: (a) => as.push(a), swap: () => { flown.current = as; setClosed(fr.n); } });
    }, LIE_MS);
    return () => { clearTimeout(t); if (flown.current !== as) for (const a of as) { a.onfinish = null; a.cancel(); } };
  }, [lying, flipping, phone]);   // інше дерево посеред руху: плитка нова, відлік з початку
  const flown = useRef<Animation[] | null>(null);

  // перемога: поле стає мозаїкою двох, кожен агент кольором і знаком того, хто його знайшов, у порядку, як їх знаходили
  const won = over && !!v.over?.winner;
  useLayoutEffect(() => {
    if (won && ending) return mosaic(finds(v).flatMap((i) => tileAt(i) ?? [])) ?? undefined;
  }, [won]);

  // ---------- дії ----------
  const [busy, setBusy] = useState(false);
  // press: що лишається втиснутим, доки сервер не відповість (press.ts)
  const run = (a: Action, ...press: (HTMLElement | null | undefined)[]) => {
    setBusy(true);
    const p = act(a).finally(() => setBusy(false));
    for (const el of press) holdDown(el ?? null, p);
  };
  const btn = (q: string) => mainRef.current?.querySelector<HTMLElement>(q);
  // моя пропозиція з тапу одразу, до знімка з сервера; поставлена, доки плитка летить, іде на сервер, коли та лягла
  const [pend, setPend] = useState<number | null | undefined>(undefined), late = useRef(false);
  useEffect(() => { if (pend !== undefined && !late.current && pendSettled(v, me, pend)) setPend(undefined); }, [v]);
  useEffect(() => { late.current = false; setPend(undefined); }, [v.turn]);
  const mark = pend !== undefined ? pend : d.marks[me] ?? null;
  /** Чи може ця сторона ще відкрити плитку: не знайдена й не нейтральна для неї. Та, що летить, уже ні, хоч би що під нею. */
  const open = (i: number) => d.board[i].by === null && !(side && dd.tried[side].includes(i)) && !(quiet && i === fr.card);
  const mine = mark !== null && open(mark) ? mark : null;
  // запізніла відмова не чіпає вже наступного тапу
  const propose = (card: number | null) => {
    const drop = () => setPend((p) => (p === card ? undefined : p));
    return act({ type: 'mark', card }).then((code) => code && drop(), drop);
  };
  useEffect(() => {
    if (quiet || !late.current) return;
    late.current = false;
    if (guessing && pend !== undefined && (pend === null || open(pend))) void propose(pend);
    else setPend(undefined);
  }, [quiet]);
  // що на кнопці: поки плитка летить, те саме слово, що й до натиску
  const told = quiet && pend === undefined ? fr.from.marks[me] ?? null : mine;
  const canEnd = d.guessesMade > 0 && !dd.sudden, off = busy || quiet;
  const doEnd = () => guessing && canEnd && !off && run({ type: 'endTurn', turn: v.turn }, btn('.cn-end'));
  const doReveal = () => guessing && mine !== null && !off && run({ type: 'reveal', card: mine, turn: v.turn }, btn('.cn-rev'), tileAt(mine));
  useEndKey(mainRef, doEnd);

  const cmp = useComposer(v), { similar, targets, n } = cmp, ready = cmp.ready && !off;
  const sent = useRef<Sent | null>(null);
  const sendClue = async () => {
    if (!ready || n === null) return;
    sent.current = sentFrom(mainRef.current);   // звідки моя підказка полетить у табличку (Cry.tsx)
    setBusy(true);
    const p = act({ type: 'clue', word: cmp.word, number: n, targets }, true);
    holdDown(btn('.cn-send') ?? null, p);
    const code = await p;
    setBusy(false);
    if (code && code !== 'STALE') cmp.fail(code);
  };

  // розбір після партії: підказка в історії підсвічує задумані слова
  const [spot, setSpot] = useState<number | null>(null);
  useEffect(() => { if (!over) setSpot(null); }, [over]);
  const toggle = useCallback((i: number) => setSpot((x) => (x === i ? null : i)), []);
  const spotted = over && spot !== null ? v.clues[spot]?.targets ?? [] : [];

  const onTile = (i: number) => {
    if (composing && d.board[i].by === null) return cmp.toggle(i);
    if (!guessing || !open(i)) return;
    const next = mine === i ? null : i;
    setPend(next);
    if (quiet) late.current = true;
    else void propose(next);
  };

  // ---------- дошка ----------
  useChips(boardRef, v.marks, phone);
  const [cur, setCur] = useState<number | null>(null);
  const stop = cur ?? mine ?? Math.max(0, v.board.findIndex((t) => t.by === null));
  const onKey = boardKeys(tileAt, guessing ? mine : null, doReveal);
  const maxEmD = useMemo(() => (phone ? 0 : Math.ceil(Math.max(...v.board.map((t) => upperEm(t.word) + [...t.word].length * 0.25 / 14)) * 1000) / 1000), [v.board, phone]);
  const board = (
    <div className={cls('cn-board is-b', sink && 'is-sink')} role="group" aria-label={S.cnBoard} ref={boardRef} onKeyDown={onKey}
      style={{ '--max-em': String(v.maxEm || 1), ...(!phone && { '--max-em-d': String(maxEmD) }), ...(sink && { '--land-at': `${LAND_AT}ms` }) } as CSSProperties}>
      {sv.board.map((t, i) => {
        const flip = i === flipping, light = i === lying, was = fr.from.board[i]?.key;
        const tried = over || flip || light ? [] : (['a', 'b'] as Team[]).filter((x) => sv.duo!.tried[x].includes(i));
        // нейтральна в обох напрямках: для всіх уже відкрита; щойно відкрита лежить світлою, поки не закриється з фішкою
        const dead = !over && t.by === null && (tried.length === 2 || light);
        const marks = over ? [] : [...new Set([...(mine === i && guessing ? [me] : []), ...Object.keys(d.marks).filter((p) => d.marks[p] === i && !(p === me && mine !== i))])].flatMap((p) => who(p) ?? []);
        const key = dead ? 'n' : keys && t.by === null ? keys[left][i] : t.key, mate = keys && t.by === null ? keys[right][i] : null;
        const waving = wave.includes(i), by = won && t.key === 'b' && t.by !== null ? whom(t.by) : undefined;
        const tap = composing || (guessing && open(i));
        const state = [flip ? S.cnOpen : t.by !== null || dead ? `${S.cnOpen}, ${S.cnKey[key ?? 'n']}` : key ? `${S.cnClosed}, ${S.cnKey[key]}` : S.cnClosed,
          ...tried.map((x) => S.cnDuoTried(whom(idOf(x))?.name ?? '')), by && by.name, marks.length && `${S.cnPropose}: ${marks.map((m) => m.name).join(', ')}`].filter(Boolean).join(', ');
        return (
          <button key={i} type="button" data-i={i} tabIndex={i === stop ? 0 : -1} onFocus={() => setCur(i)} onClick={() => onTile(i)} aria-disabled={!tap || t.by !== null || flip || undefined}
            className={cls(dead ? 'tile is-n' : tileClass(sv, i, me, { mine: guessing ? mine : null, targets: composing ? targets : [], last: null }), flip && 'is-flip', waving && 'is-wave',
              spotted.includes(i) && 'is-spot', guessing && t.by === null && !dead && !flip && !open(i) && 'is-shut', by && 'is-by')}
            data-was={flip && was ? was : undefined} data-c={by?.avatar.c} onAnimationEnd={(e) => e.animationName === 'cn-flip' && flip && unflip(fr.n)}
            style={waving || (mate && ending) ? { '--d': Math.floor(i / 5) + (i % 5) } as CSSProperties : undefined}
            aria-pressed={composing ? targets.includes(i) : guessing ? mine === i : undefined} aria-label={`${tileWord(t.word)}, ${state}`}>
            {by && <span className="duo-by" aria-hidden="true"><i className="sign" data-shape={by.avatar.s} /></span>}
            <span className="tile__w">{tileWord(t.word)}</span>
            {key && <Mark k={key} />}
            {flip && was && <span className="tile__was"><Mark k={was} /></span>}
            {mate && <span className={ending ? 'duo-mate is-in' : 'duo-mate'}><Mark k={mate} /></span>}
            {((composing && targets.includes(i)) || spotted.includes(i)) && <span className="tile__pin" aria-hidden="true"><i className="i i-check" /></span>}
            {t.by === null && tried.length === 1 && <span className="duo-no" aria-hidden="true">{tried.map((x) => { const m = whom(idOf(x)); return m && <Av key={x} m={m} />; })}</span>}
            {marks.length > 0 && <span className="marks" aria-hidden="true">{marks.map((m) => <Av key={m.id} m={m} me={m.id === me} id />)}</span>}
          </button>
        );
      })}
      <i className="cn-board__vt" aria-hidden="true" />
    </div>
  );

  // ---------- хто, скільки ходів, скільки лишилось ----------
  /** Око в того, чий ключ зараз судить: він і підказав. Без права на помилку судять обидва. */
  const eye = (t: Team) => !over && (dd.sudden ? dd.guess.includes(other(t)) : t === d.team);
  const person = (t: Team) => {
    const m = whom(idOf(t));
    if (!m) return null;
    const inner = <><Badged m={m} me={m.id === me} capt={eye(t)} sm={phone} label={phone} vt={phone ? !over : bar || !over} />
      {!phone && <span className="roster__n"><Nick name={m.name} />{!over && <small>{(d.phase === 'clue' ? t === d.team : !dd.guess.includes(t)) ? (eye(t) && !dd.sudden ? S.cnGives : '') : d.phase === 'guess' ? S.cnGuesses : ''}</small>}</span>}</>;
    return c.pick && menuable(room, me, m.id)
      ? <button className={phone ? 'ppl__b' : 'roster__b'} type="button" aria-haspopup="dialog" aria-label={S.cnPlayerMenu(m.name)} onClick={(e) => c.pick!(m.id, anchorOf(e.currentTarget))}>{inner}</button> : inner;
  };
  const pips = (
    <span className="duo-pips" role="img" aria-label={S.cnDuoTurns(dd.turns)}>
      {Array.from({ length: TURNS }, (_, i) => <i key={i} className={i < dd.turns ? 'is-on' : undefined} />)}
    </span>
  );
  const rest = AGENTS - table.found.b;
  const score = <span className="score__n" role="img" aria-label={S.cnLeftOf(rest, AGENTS)}><small>{S.cnLeft}</small><span className="score__d">{rest}</span></span>;
  const chip = !over && <span className={cls('chip chip--solid-b turn', dd.sudden && 'is-sudden')}><b>{dd.sudden && (guessing || dd.guess.length > 1) ? S.cnSudden
    : d.phase === 'clue' ? (composing ? S.cnRole.captain : S.cnGivesBy(giver?.name ?? '')) : guessing ? S.cnRole.guesser : S.cnGuessesBy(mateGuess?.name ?? '')}</b>
    {d.deadline !== null && <Countdown deadline={d.deadline} skew={c.skew} />}</span>;

  // ---------- історія ----------
  const all = useMemo(() => said(sv), [sv]), past = clue && !over ? all.slice(0, -1) : all;
  const say = (p: Said) => <>{p.word}<b>{num(p.number)}</b><Sim w={p.similar} /></>;
  const spotBtn = (p: Said, c2?: string) => (over && (v.clues[p.i]?.targets?.length ?? 0) > 0
    ? <button className={c2} type="button" aria-pressed={spot === p.i} onClick={() => toggle(p.i)}>{say(p)}</button> : c2 ? <span className={c2}>{say(p)}</span> : say(p));

  // ---------- табличка підказки ----------
  const away = (m: MemberView | undefined) => !!m && !m.online;
  // підказку вже дано: слово важливіше за «не на зв’язку», його каже згасла фішка
  const from = (wait: boolean) => giver && (
    <span className={`clue__from${wait && away(giver) ? ' is-away' : ''}`}>
      <Badged m={giver} capt />
      <span><small>{away(giver) ? `${S.cnGives} · ${S.cnAway}` : S.cnGives}</small>{giver.name}</span>
      {wait && !away(giver) && <i className="spark spark--load" aria-hidden="true" />}
    </span>
  );
  const lack = d.phase === 'guess' && !dd.sudden && away(mateGuess) && <span className="cn-lack">{mateGuess!.name} · {S.cnAway}</span>;
  const input = <WordField c={cmp} send={sendClue} />;
  // ряд чисел великої гри без ∞: ліміту спроб удвох немає. Більше за шість задуманих плиток зсуває останнє число
  const nums = NUMS.map((x) => (x === 6 && typeof n === 'number' && n > 6 ? n : x));
  const stepper = (
    <span className="cmp__num num" role="group" aria-label={S.cnNumber}>
      {nums.map((x) => <button key={x} type="button" className={n === x ? 'clue__n is-on' : undefined} aria-pressed={n === x} onClick={() => cmp.setNumber(x)}>{x}</button>)}
    </span>
  );
  const msg = <p className={`m-clue__msg${cmp.bad ? ' is-bad' : ''}`} role="status">{cmp.msg}</p>;
  const said1 = clue && <><span className="clue__word" style={{ '--len': [...clue.word].length } as CSSProperties}>{clue.word}</span>
    <span className="clue__n" role="img" aria-label={S.cnWords(Number(clue.number))}>{num(clue.number)}</span></>;
  const last = dd.sudden && <span className="duo-last">{dd.guess.map((t) => { const m = whom(idOf(t)); return m && <Av key={t} m={m} />; })}<b>{S.cnSudden}</b></span>;
  // чекаю на партнера: наліпки в нього (room/Throw.tsx); поруч зі словом рейка одна кнопка
  const rail = (!over || waited) && !waitingOnMe(d) && <Rail key={clue ? 'clue' : 'wait'} actor={actor(d)} compact={!!clue || away(giver)} />;
  const tab = <>{last || (clue ? <>{phone && from(false)}{said1}{!phone && <Sim w={clue.similar} />}{!phone && from(false)}{lack}</> : from(true))}{rail}</>;
  const cry = <Cry key={`${sock}:${match}`} n={dropBeat.n} cut={flipLive} main={mainRef} clue={clue && { team: 'b', word: clue.word }} num={clue ? num(clue.number) : ''} by={clue ? whom(clue.by) : undefined} mine={clue?.by === me ? sent : null} />;
  const sendBtn = <button className={`btn btn--primary cn-send${!similar ? ' is-send' : ''}`} type="button" disabled={!ready} onClick={sendClue}>{!similar && <i className="i i-send" />}{similar ? S.cnSendAnyway : S.cnSend}</button>;
  const acts = composing ? sendBtn : guessing && <>
    {canEnd && <button className="btn btn--secondary cn-end" type="button" aria-disabled={off || undefined} aria-keyshortcuts="E" onClick={doEnd}>{S.cnEndTurn}</button>}
    <button className={`btn btn--primary cn-rev${told === null ? ' is-off' : ''}`} type="button" aria-disabled={told === null || off || undefined} onClick={doReveal}>
      {S.cnReveal}{told !== null && ` ${upper(v.board[told].word)}`}</button>
  </>;
  const note = over ? null : c.notice ?? c.err;
  const lastTry = all.at(-1)?.cards.at(-1);
  const sr = <p className="sr-only cn-say" role="status">{over || quiet || !lastTry || d.phase === 'guess' && d.guessesMade === 0 ? '' : S.cnSay(tileWord(v.board[lastTry.card].word), S.cnKey[lastTry.key])}</p>;
  const root = { 'data-game': 'codenames', 'data-mode': 'duo', 'data-phase': over ? 'over' : 'play', 'data-my-team': side ? 'b' : undefined, ref: mainRef } as const;
  const res = table.pre && <Early on={over}><DuoResults {...c} whom={whom} {...sheet} live={over && sheet.live} rise={over && sheet.rise} /></Early>;
  const h1 = <h1 className="sr-only" tabIndex={-1}>{GAMES.codenames.title}</h1>;

  if (phone) {
    return (
      <>
        <main className={`cn-m has-dock is-capt duo duo-m${fx}`} {...root}>
          {h1}{chip}
          <div className="m-teams"><span className="m-team"><span className="ppl">{person(left)}{person(right)}</span></span>{pips}<span className="m-team">{score}</span></div>
          {board}
          <div className="m-under">
            {past.length > 0 && <ol className="m-hist" aria-label={S.cnPrevClues}>
              {[...past].reverse().map((p) => { const m = whom(p.by); return <li key={p.i} className={spot === p.i ? 'is-spot' : undefined}>{m && <Av m={m} />}{spotBtn(p)}</li>; })}
            </ol>}
            {note && <p className="m-log" role="status">{note}</p>}
          </div>
          {sr}
          {/* док однієї висоти на всю партію: обоє по черзі й підказують, і відгадують, тож поле між ходами не стрибає */}
          <div className={cls('dock cn-dock duo-dock', over && (waited ? 'is-out' : 'is-gone'))} ref={dockRef} inert={over} style={won ? { '--out': `${sheet.at - 200}ms` } as CSSProperties : undefined}><div className="cn-dock__in">
            <section className={cls(`m-clue is-b${callClass(c.glow)}`, clue && [...clue.word].length > 12 && 'is-long', !composing && !(guessing && canEnd && NARROW?.matches) && 'is-tall')} aria-label={S.cnClues} aria-live="polite">
              {composing ? <><span className="m-clue__main">{input}</span>{stepper}{msg}</> : <><span key={clue ? 'word' : 'wait'} className={`m-clue__main${clue ? ' has-word' : ''}`}>{tab}</span>{clue && <Sim w={clue.similar} />}</>}
            </section>
            {acts && <div className="cn-acts">{acts}</div>}
          </div></div>
        </main>
        {cry}
        {res}
      </>
    );
  }
  const panel = (t: Team, head: ReactNode, cls2: string) => {
    const m = whom(idOf(t)), mineSaid = past.filter((p) => p.by === m?.id).reverse();
    return (
      <aside className={`team ${cls2} is-turn`} aria-label={m?.name}>
        <div className="score">{head}</div>
        <ul className="roster">{m && <li className={cls(m.id === me && 'is-me', !m.online && 'is-away') || undefined} data-c={m.avatar.c} data-pat={m.avatar.p === 'solid' ? undefined : m.avatar.p}>{person(t)}</li>}</ul>
        <div className={mineSaid.length ? 'history' : 'history is-empty'}>
          <ol aria-label={S.cnClues}>{mineSaid.map((p) => (
            <li key={p.i} className={spot === p.i ? 'is-spot' : undefined}>{spotBtn(p, 'history__c')}
              {p.cards.some((x) => !x.late) && <span className="words">{p.cards.filter((x) => !x.late).map((x, k) => <span key={k} className={`w is-${x.key}`}>{v.board[x.card].word}</span>)}</span>}</li>
          ))}</ol>
        </div>
      </aside>
    );
  };
  return (
    <>
      <main className={`cn duo${fx}`} {...root}>
        {h1}{sr}{chip}
        {panel(left, score, 'team--a')}
        <section className="table">
          {board}
          <div className={`cn-bar${!over && composing ? ' is-cmp' : ''}`} inert={over}>
            {(!over || waited) && <div className={cls(`clue is-b${callClass(c.glow)}`, composing && 'is-cmp', clue && 'has-word', clue?.similar && 'has-sim')} aria-live="polite">
              {composing ? <>{input}{stepper}{coarse && msg}</> : tab}
            </div>}
            <div className="foot">
              <span className={`foot__log${composing && !coarse && cmp.bad && !note ? ' is-bad' : ''}`} role="status">{note ?? (composing && !coarse ? cmp.msg : '')}</span>
              {acts}
            </div>
          </div>
        </section>
        {panel(right, pips, 'team--b')}
      </main>
      {cry}
      {res}
    </>
  );
}

/** Підсумки спільним аркушем кімнати: виграли обоє або ніхто; над гравцями плитка, що закінчила партію. */
function DuoResults({ v, room, me, act, who, whom, sealed, err, notice, endSession, live, rise, at, fly }:
  Ctx & { endSession: (next?: GameId) => void; whom: (p: UserId | undefined) => MemberView | undefined; live: boolean; rise: boolean; at: number; fly: boolean }) {
  const o = v.over;
  if (!o) return null;
  const win = o.winner !== null, used = TURNS - v.duo!.turns, score = `${v.found.b} ${S.cnOf(AGENTS)}`;
  const e = o.reason === 'ended' ? undefined : v.log.findLast((x) => x.kind === 'reveal');
  const move = e && { card: e.card, by: e.by, clue: v.duo!.sudden ? null : v.clues.at(-1) ?? null };
  const title = win ? S.cnWin : e ? S.cnDuoLoss : S.cnNoWinner;
  return (
    <Results id="cn-res" room={room} me={me} sealed={sealed} msg={err ?? notice} title={title} tone={win ? 'b' : undefined}
      sub={<>{S.cnDuoOut[o.reason] && `${S.cnDuoOut[o.reason]} · `}<b className="nw">{score}</b> · <span className="nw">{S.cnDuoUsed(used)}</span></>}
      fact={score} describe={e && S.cnSay(tileWord(v.board[e.card].word), S.cnKey[v.board[e.card].key ?? 'n'], whom(e.by)?.name)}
      move={move && <Decisive move={move} v={v} whom={whom} />} winners={win ? o.players : []} of={(p) => (win ? { pts: S.cnWords(finds(v).filter((i) => v.board[i].by === p).length) } : {})} rest={win ? [] : o.players}
      back={{ label: S.cnChange, onClick: () => act({ type: 'toSetup' }) }} again={{ label: S.cnAgain, onClick: () => act({ type: 'rematch' }) }} next={endSession}
      live={live} rise={rise} at={at} fly={fly} />
  );
}
