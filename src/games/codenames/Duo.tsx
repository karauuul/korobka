// Кодові імена вдвох: екран партії й підсумків (правила в duo.ts). Плитки, табличка підказки, поле вводу, пігулка ходу, рейки й
// аркуш підсумків ті самі, що у великої гри (codenames.css), тут лише своє: одна команда, дев’ять ходів, у кожного свій ключ,
// фішка того, хто вже пробував плитку. Телефон і широкий екран мають різне дерево, як у Game.tsx.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as KeyEv, type ReactNode } from 'react';
import type { MemberView, UserId } from '../../shared/protocol.ts';
import { Results } from '../../room/Results.tsx';
import { Nick, anchorOf, cls, menuable } from '../../room/ui.tsx';
import { epochNow, useCueHold } from '../../shared/attention.ts';
import { play } from '../../shared/audio.ts';
import { upperEm } from '../../shared/fit.ts';
import { calm } from '../../shared/flip.ts';
import { keyAction } from '../../shared/keys.ts';
import { S } from '../../shared/strings/index.ts';
import { busy as inVt } from '../../shared/vt.ts';
import { GAMES, type GameId } from '../meta.ts';
import { clueError, similarOnBoard } from './clue.ts';
import { AGENTS, TURNS } from './duo.ts';
import { Av, Badged, Countdown, DROP_MS, Decisive, END_MS, LAND_AT, Mark, PASS_MS, SHEET_AT, Sim, WAVE_AT, WAVE_BLACK_AT, beat, num, upper, useBar, useBeat, useCoarse, type Ctx } from './Game.tsx';
import type { Action, Key, Team, View } from './types.ts';
import { MAX_TARGETS, callClass, clueNumber, gridStep, matchOf, other, pendSettled, teamOf, tileClass, tileWord, type Num } from './ui.ts';
import './codenames.css';   // спершу спільне: duo.css його уточнює
import './duo.css';

const NUMS: Num[] = [1, 2, 3, 4, 5, 6, 0];
/** Переворот плитки (codenames.css --cn-flip) і скільки нейтральна лежить відкритою, перш ніж закритись із фішкою. */
const FLIP_MS = 580, MISS_MS = 1100;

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

type Run = { n: number; card: number; by: UserId | null; miss: boolean; from: View; sock: number; match: string; on: boolean };
/** Відкриття як подія того самого сокета й партії. Поки плитка перевертається, решта екрана (хід, рахунок, ходи, дії) показує
 *  знімок до нього (from): колір плитки не видно наперед з пігулки чи рахунку. */
function useReveal(v: View, match: string) {
  const reveals = v.log.reduce((n, e) => n + Number(e.kind === 'reveal'), 0), n = useBeat(reveals, match, Infinity).n, sock = epochNow();
  const before = useRef(v);
  useLayoutEffect(() => { before.current = v; });
  const [run, setRun] = useState<Run>(() => ({ n, card: 0, by: null, miss: false, from: v, sock, match, on: false }));
  let r = run;
  if (run.n !== n) {
    const e = v.log.findLast((x) => x.kind === 'reveal');
    r = { n, card: e?.card ?? 0, by: e?.by ?? null, miss: !!e && v.board[e.card].by === null, from: before.current, sock, match, on: !!e && !calm() };
    setRun(r);
  }
  const on = r.on && r.sock === sock && r.match === match;
  useCueHold(on);   // стук «твій хід» чекає, доки плитка ляже
  useEffect(() => {
    if (!r.by) return;
    const black = v.board[r.card].key === 'x' && v.board[r.card].by !== null;
    if (!on) return play(black ? 'stamp' : 'snap');
    play('snap');
    const ts = [setTimeout(() => setRun((x) => (x.n === r.n ? { ...x, on: false } : x)), r.miss ? MISS_MS : FLIP_MS)];
    if (black) ts.push(setTimeout(() => play('stamp'), LAND_AT));
    return () => ts.forEach(clearTimeout);
  }, [r.n]);
  return { ...r, on };
}

export default function Duo(c: Ctx & { endSession: (next?: GameId) => void; glow: number }) {
  const { v, room, me, act, play: phone, who } = c, duo = v.duo!;
  const over = v.phase === 'over', match = matchOf(v), era = over ? null : match;
  const coarse = useCoarse(), bar = useBar();
  const side = v.me?.team ?? null, left: Team = side ?? 'a', right = other(left);
  const run = useReveal(v, match);
  const d = run.on ? run.from : v, dd = d.duo!;   // що видно, поки плитка перевертається
  // хто вийшов після кінця, лишається на екрані з тим, що було видно
  const seen = useRef(new Map<UserId, MemberView>());
  for (const m of room.members) seen.current.set(m.id, m);
  const whom = (id: UserId | undefined) => (id === undefined ? undefined : who(id) ?? seen.current.get(id));
  const idOf = (t: Team) => teamOf(v, t)[0] ?? v.over?.players.find((p) => p !== teamOf(v, other(t))[0]);
  const giver = whom(idOf(d.team)), mateGuess = whom(idOf(dd.guess[0] ?? other(d.team)));
  const composing = d.phase === 'clue' && side === d.team;
  const guessing = d.phase === 'guess' && side !== null && dd.guess.includes(side);
  const clue = d.phase === 'guess' && !dd.sudden ? d.clues.at(-1) ?? null : null;

  // кінець партії: вирішальна плитка лягає, ключі решти проявляються хвилею, далі аркуш (та сама шкала, що у великої гри)
  const end = useBeat(Number(over), match, END_MS);
  const [fin, setFin] = useState({ n: end.n, at: 0, vt: false });
  let f = fin;
  if (fin.n !== end.n) setFin(f = { n: end.n, at: run.on ? (v.over?.reason === 'black' ? WAVE_BLACK_AT : WAVE_AT) : 0, vt: inVt() });
  useEffect(() => {
    if (!over || !end.on) return;
    const t = setTimeout(() => play('end'), f.at ? f.at + SHEET_AT : 160);
    return () => clearTimeout(t);
  }, [end.n]);
  const ending = over && end.on && !calm(), sink = ending && f.at > 0 && v.over?.reason === 'black';
  const sheet = { live: ending, rise: ending && (!f.vt || f.at > 0), at: f.vt && !f.at ? 0 : f.at + SHEET_AT, fly: !bar && !(ending && f.at > 0) };

  const fx = `${beat(useBeat(`${d.phase}${d.team}`, era, PASS_MS), 'is-pass')}${beat(useBeat(d.clues.length, era, DROP_MS), 'is-drop')}`;

  // ---------- дії ----------
  const [busy, setBusy] = useState(false);
  const send = (a: Action) => { setBusy(true); act(a).finally(() => setBusy(false)); };
  // моя пропозиція з тапу одразу, до знімка з сервера
  const [pend, setPend] = useState<number | null | undefined>(undefined);
  useEffect(() => { if (pend !== undefined && pendSettled(v, me, pend)) setPend(undefined); }, [v]);
  useEffect(() => setPend(undefined), [v.turn]);
  const mark = pend !== undefined ? pend : v.marks[me] ?? null;
  /** Чи може ця сторона ще відкрити плитку: не знайдена й не нейтральна для неї. */
  const open = (i: number) => v.board[i].by === null && !(side && duo.tried[side].includes(i));
  const mine = mark !== null && open(mark) ? mark : null;
  const canEnd = d.guessesMade > 0 && !dd.sudden, off = busy || run.on;
  const doEnd = () => guessing && canEnd && !off && send({ type: 'endTurn', turn: v.turn });
  const doReveal = () => guessing && mine !== null && !off && send({ type: 'reveal', card: mine, turn: v.turn });
  const mainRef = useRef<HTMLElement>(null), endKey = useRef(doEnd);
  endKey.current = doEnd;
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.repeat || e.defaultPrevented || keyAction(e) !== 'endTurn' || document.querySelector('dialog:modal') || mainRef.current?.closest('[inert]')) return;
      endKey.current();
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, []);

  const [word, setWord] = useState(''), [manual, setManual] = useState<Num | null>(null), [targets, setTargets] = useState<number[]>([]);
  const [clueErr, setClueErr] = useState<string | null>(null), [warned, setWarned] = useState(false);
  useEffect(() => { setWord(''); setManual(null); setTargets([]); setClueErr(null); setWarned(false); }, [v.turn]);
  const shut = useMemo(() => v.board.filter((t) => t.by === null).map((t) => t.word), [v.board]);
  const local = word.trim() ? clueError(word, shut) : null, similar = word.trim() && !local ? similarOnBoard(word, shut) : null;
  const n = clueNumber(manual, targets), ready = !!word.trim() && !local && n !== null && !off;
  const sendClue = async () => {
    if (!ready || n === null) return;
    setBusy(true);
    const code = await act({ type: 'clue', word, number: n, targets }, true);
    setBusy(false);
    if (code && code !== 'STALE') setClueErr(code);
  };
  const cmpMsg = clueErr ? S.cnErr[clueErr] ?? S.cnFail : local ? S.cnErr[local] : similar ? `${S.cnSimilar} ${upper(similar)}` : '';
  const cmpBad = !!(clueErr || local || (similar && warned));

  // розбір після партії: підказка в історії підсвічує задумані слова
  const [spot, setSpot] = useState<number | null>(null);
  useEffect(() => { if (!over) setSpot(null); }, [over]);
  const toggle = useCallback((i: number) => setSpot((x) => (x === i ? null : i)), []);
  const spotted = over && spot !== null ? v.clues[spot]?.targets ?? [] : [];

  const onTile = (i: number) => {
    if (v.board[i].by !== null) return;
    if (composing) setTargets((ts) => (ts.includes(i) ? ts.filter((x) => x !== i) : ts.length < MAX_TARGETS ? [...ts, i] : ts));
    else if (guessing && v.turn === d.turn && open(i)) {   // поки плитка лягає, наступну вже можна обрати
      const next = mine === i ? null : i;
      setPend(next);
      act({ type: 'mark', card: next }).then((code) => code && setPend(undefined), () => setPend(undefined));
    }
  };

  // ---------- дошка ----------
  const boardRef = useRef<HTMLDivElement>(null), tileAt = (i: number) => boardRef.current?.children[i] as HTMLElement | undefined;
  const [cur, setCur] = useState<number | null>(null);
  const stop = cur ?? mine ?? Math.max(0, v.board.findIndex((t) => t.by === null));
  const onKey = (e: KeyEv<HTMLDivElement>) => {
    const i = Number((e.target as HTMLElement).dataset.i);
    if (Number.isNaN(i) || e.nativeEvent.isComposing) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) { if (e.key === 'Enter') e.preventDefault(); return; }
    if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      const to = gridStep(i, e.key);
      if (to !== null) tileAt(to)?.focus();
    } else if (e.key === 'Enter' && (e.repeat || (guessing && i === mine))) {
      e.preventDefault();
      if (!e.repeat) doReveal();
    }
  };
  const maxEmD = useMemo(() => (phone ? 0 : Math.ceil(Math.max(...v.board.map((t) => upperEm(t.word) + [...t.word].length * 0.25 / 14)) * 1000) / 1000), [v.board, phone]);
  const board = (
    <div className={cls('cn-board is-b', sink && 'is-sink')} role="group" aria-label={S.cnBoard} ref={boardRef} onKeyDown={onKey}
      style={{ '--max-em': String(v.maxEm || 1), ...(!phone && { '--max-em-d': String(maxEmD) }), ...(ending && { '--wave-at': `${f.at}ms`, '--land-at': `${LAND_AT}ms` }) } as CSSProperties}>
      {v.board.map((t, i) => {
        const flip = run.on && run.card === i, tried = (['a', 'b'] as Team[]).filter((x) => duo.tried[x].includes(i) && !(flip && run.miss && idOf(x) === run.by));
        // нейтральна в обох напрямках: для всіх уже відкрита; щойно відкрита нейтральна лежить світлою, поки не закриється з фішкою
        const dead = !over && t.by === null && (tried.length === 2 || (flip && run.miss));
        const marks = over ? [] : [...new Set([...(mine === i && guessing ? [me] : []), ...Object.keys(v.marks).filter((p) => v.marks[p] === i && !(p === me && mine !== i))])].flatMap((p) => who(p) ?? []);
        const key = dead ? 'n' : over && duo.keys && t.by === null ? duo.keys[left][i] : t.key, mate = over && duo.keys && t.by === null ? duo.keys[right][i] : null;
        // хвилею міняється лише те, чого не було видно: власний ключ гравця вже лежав на дошці
        const was = side && duo.keys ? duo.keys[side][i] : 'n', wave = ending && t.by === null && t.key !== was;
        const tap = composing || (guessing && open(i));
        const state = [flip ? S.cnOpen : t.by !== null || dead ? `${S.cnOpen}, ${S.cnKey[key ?? 'n']}` : key ? `${S.cnClosed}, ${S.cnKey[key]}` : S.cnClosed,
          ...tried.map((x) => S.cnDuoTried(whom(idOf(x))?.name ?? '')), marks.length && `${S.cnPropose}: ${marks.map((m) => m.name).join(', ')}`].filter(Boolean).join(', ');
        return (
          <button key={i} type="button" data-i={i} tabIndex={i === stop ? 0 : -1} onFocus={() => setCur(i)} onClick={() => onTile(i)} aria-disabled={!tap || t.by !== null || undefined}
            className={cls(dead ? 'tile is-n' : tileClass(v, i, me, { mine: guessing ? mine : null, targets: composing ? targets : [], last: null }), flip && 'is-flip', wave && 'is-wave',
              spotted.includes(i) && 'is-spot', guessing && t.by === null && !dead && !open(i) && 'is-shut')}
            style={ending ? { '--d': Math.floor(i / 5) + (i % 5), ...(was === 'x' && { '--cn-cl': 'var(--cn-black)' }) } as CSSProperties : undefined}
            aria-pressed={composing ? targets.includes(i) : guessing ? mine === i : undefined} aria-label={`${tileWord(t.word)}, ${state}`}>
            <span className="tile__w">{tileWord(t.word)}</span>
            {key && <Mark k={key} />}
            {mate && <span className={ending ? 'duo-mate is-in' : 'duo-mate'}><Mark k={mate} /></span>}
            {((composing && targets.includes(i)) || spotted.includes(i)) && <span className="tile__pin" aria-hidden="true"><i className="i i-check" /></span>}
            {!over && t.by === null && tried.length === 1 && <span className={cls('duo-no', run.n > 0 && run.miss && run.card === i && 'is-new')} aria-hidden="true">{tried.map((x) => { const m = whom(idOf(x)); return m && <Av key={x} m={m} />; })}</span>}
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
  const rest = AGENTS - d.found.b;
  const score = <span className="score__n" role="img" aria-label={S.cnLeftOf(rest, AGENTS)}><small>{S.cnLeft}</small><span className="score__d" key={rest}>{rest}</span></span>;
  const chip = !over && <span className={cls('chip chip--solid-b turn', dd.sudden && 'is-sudden')}><b>{dd.sudden && (guessing || dd.guess.length > 1) ? S.cnSudden
    : d.phase === 'clue' ? (composing ? S.cnRole.captain : S.cnGivesBy(giver?.name ?? '')) : guessing ? S.cnRole.guesser : S.cnGuessesBy(mateGuess?.name ?? '')}</b>
    {d.deadline !== null && <Countdown deadline={d.deadline} skew={c.skew} />}</span>;

  // ---------- історія ----------
  const all = useMemo(() => said(d), [d]), past = clue ? all.slice(0, -1) : all;
  const say = (p: Said) => <>{p.word}<b>{num(p.number)}</b><Sim w={p.similar} /></>;
  const spotBtn = (p: Said, c2?: string) => (over && (v.clues[p.i]?.targets?.length ?? 0) > 0
    ? <button className={c2} type="button" aria-pressed={spot === p.i} onClick={() => toggle(p.i)}>{say(p)}</button> : c2 ? <span className={c2}>{say(p)}</span> : say(p));

  // ---------- табличка підказки ----------
  const away = (m: MemberView | undefined) => !over && !!m && !m.online;
  // підказку вже дано: слово важливіше за «не на зв’язку», його каже згасла фішка
  const from = (wait: boolean) => giver && (
    <span className={`clue__from${wait && away(giver) ? ' is-away' : ''}`}>
      <Badged m={giver} capt />
      <span><small>{away(giver) ? `${S.cnGives} · ${S.cnAway}` : S.cnGives}</small>{giver.name}</span>
      {wait && !away(giver) && <i className="spark spark--load" aria-hidden="true" />}
    </span>
  );
  const lack = d.phase === 'guess' && !dd.sudden && away(mateGuess) && <span className="cn-lack">{mateGuess!.name} · {S.cnAway}</span>;
  const input = (
    <input className="field cmp__word" value={word} placeholder={S.cnClueWord} aria-label={S.cnClueWord} maxLength={24} autoComplete="off" spellCheck={false} enterKeyHint="send"
      onChange={(e) => { setWord(e.target.value); setClueErr(null); setWarned(false); }}
      onKeyDown={(e) => { if (e.key !== 'Enter') return; if (similar && !warned) return setWarned(true); void sendClue(); }} />
  );
  // ряд чисел великої гри без ∞: ліміту спроб удвох немає. Більше за шість задуманих плиток зсуває останнє число
  const nums = NUMS.map((x) => (x === 6 && typeof n === 'number' && n > 6 ? n : x));
  const stepper = (
    <span className="cmp__num num" role="group" aria-label={S.cnNumber}>
      {nums.map((x) => <button key={x} type="button" className={n === x ? 'clue__n is-on' : undefined} aria-pressed={n === x} onClick={() => setManual(x)}>{x}</button>)}
    </span>
  );
  const msg = <p className={`m-clue__msg${cmpBad ? ' is-bad' : ''}`} role="status">{cmpMsg}</p>;
  const said1 = clue && <><span className="clue__word" style={{ '--len': [...clue.word].length } as CSSProperties}>{clue.word}</span>
    <span className="clue__n" role="img" aria-label={S.cnWords(Number(clue.number))}>{num(clue.number)}</span></>;
  const last = dd.sudden && <span className="duo-last">{dd.guess.map((t) => { const m = whom(idOf(t)); return m && <Av key={t} m={m} />; })}<b>{S.cnSudden}</b></span>;
  const tab = <>{last || (clue ? <>{phone && from(false)}{said1}{!phone && <Sim w={clue.similar} />}{!phone && from(false)}{lack}</> : from(true))}</>;
  const sendBtn = <button className={`btn btn--primary${!similar ? ' is-send' : ''}`} type="button" disabled={!ready} onClick={sendClue}>{!similar && <i className="i i-send" />}{similar ? S.cnSendAnyway : S.cnSend}</button>;
  const acts = composing ? sendBtn : guessing && <>
    {canEnd && <button className={`btn btn--secondary${off ? ' is-off' : ''}`} type="button" aria-disabled={off || undefined} aria-keyshortcuts="E" onClick={doEnd}>{S.cnEndTurn}</button>}
    <button className={`btn btn--primary cn-rev${mine === null || off ? ' is-off' : ''}`} type="button" aria-disabled={mine === null || off || undefined} onClick={doReveal}>
      {S.cnReveal}{mine !== null && ` ${upper(v.board[mine].word)}`}</button>
  </>;
  const note = over ? null : c.notice ?? c.err;
  const lastTry = all.at(-1)?.cards.at(-1);
  const sr = <p className="sr-only cn-say" role="status">{over || run.on || !lastTry || d.phase === 'guess' && d.guessesMade === 0 ? '' : S.cnSay(tileWord(v.board[lastTry.card].word), S.cnKey[lastTry.key])}</p>;
  const root = { 'data-game': 'codenames', 'data-mode': 'duo', 'data-phase': over ? 'over' : 'play', 'data-my-team': side ? 'b' : undefined, ref: mainRef } as const;
  const res = over && <DuoResults {...c} whom={whom} {...sheet} />;
  const h1 = <h1 className="sr-only" tabIndex={-1}>{GAMES.codenames.title}</h1>;

  if (phone) {
    return (
      <>
        <main className={`cn-m duo duo-m${fx}`} {...root}>
          {h1}{chip}
          <div className="m-teams"><span className="m-team"><span className="ppl">{person(left)}{person(right)}</span></span>{pips}<span className="m-team">{score}</span></div>
          {board}
          {past.length > 0 && <ol className="m-hist" aria-label={S.cnPrevClues}>
            {[...past].reverse().map((p) => { const m = whom(p.by); return <li key={p.i} className={spot === p.i ? 'is-spot' : undefined}>{m && <Av m={m} />}{spotBtn(p)}</li>; })}
          </ol>}
          {note && <p className="m-log" role="status">{note}</p>}
          {sr}
          {!over && <div className="duo-dock">
            <section className={`m-clue is-b${callClass(c.glow)}`} aria-label={S.cnClues} aria-live="polite">
              {composing ? <><span className="m-clue__main">{input}</span>{stepper}{msg}</> : <><span className={`m-clue__main${clue ? ' has-word' : ''}`}>{tab}</span>{clue && <Sim w={clue.similar} />}</>}
            </section>
            {acts && <div className="cn-acts">{acts}</div>}
          </div>}
        </main>
        {res}
      </>
    );
  }
  const rail = (t: Team, head: ReactNode, cls2: string) => {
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
        {rail(left, score, 'team--a')}
        <section className="table">
          {board}
          <div className={`cn-bar${composing ? ' is-cmp' : ''}`}>
            {!over && <div className={cls(`clue is-b${callClass(c.glow)}`, composing && 'is-cmp', clue && 'has-word', clue?.similar && 'has-sim')} aria-live="polite">
              {composing ? <>{input}{stepper}{coarse && msg}</> : tab}
            </div>}
            <div className="foot">
              <span className={`foot__log${composing && cmpBad && !note ? ' is-bad' : ''}`} role="status">{note ?? (composing && !coarse ? cmpMsg : '')}</span>
              {acts}
            </div>
          </div>
        </section>
        {rail(right, pips, 'team--b')}
      </main>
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
    <Results id="cn-res" room={room} me={me} who={who} sealed={sealed} msg={err ?? notice} label={win ? S.cnWin : S.cnOver} title={title} tone={win ? 'is-b' : undefined}
      sub={<>{S.cnDuoOut[o.reason] && `${S.cnDuoOut[o.reason]} · `}<b className="nw">{score}</b> · <span className="nw">{S.cnDuoUsed(used)}</span></>}
      line={`${title} · ${score}`} describe={e && S.cnSay(tileWord(v.board[e.card].word), S.cnKey[v.board[e.card].key ?? 'n'], whom(e.by)?.name)}
      move={move && <Decisive move={move} v={v} whom={whom} />} winners={win ? o.players : []} winTone="is-b" rest={win ? [] : o.players}
      back={{ label: S.cnChange, onClick: () => act({ type: 'toSetup' }) }} again={{ label: S.cnAgain, onClick: () => act({ type: 'rematch' }) }} next={endSession}
      live={live} rise={rise} at={at} fly={fly} />
  );
}
