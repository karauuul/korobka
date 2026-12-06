// Кодові імена, клієнт (05 запуск, 06 гра, 08 підсумки; agent/design/v2). Оболонка кімнати монтує це під капсулою.
// Телефон і десктоп мають різне дерево (06-codenames-m), тож вибір робить matchMedia, а не CSS.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent as KeyEv, type ReactNode, type RefObject } from 'react';
import type { GameProps } from '../../room/game-props.ts';
import { streaks } from '../../shared/evening.ts';
import { upperEm } from '../../shared/fit.ts';
import { calm, cssMs, cssVar, flipFrom, flyBy, motion, pagePos } from '../../shared/flip.ts';
import { busy } from '../../shared/vt.ts';
import { pickup } from '../../shared/fly.ts';
import { keyAction } from '../../shared/keys.ts';
import type { MemberView, RoomView, UserId } from '../../shared/protocol.ts';
import { SOON } from '../../room/games.ts';
import { GamePick } from '../../room/pick.tsx';
import { InviteMore, Live, Nick, SoonTile, anchorOf, lightDismiss, menuable, roomShort, softCancel, vtAv, type Anchor } from '../../room/ui.tsx';
import { epochNow, useCueHold, useGlow } from '../../shared/attention.ts';
import { play } from '../../shared/audio.ts';
import { openRules, plainClick } from '../../shared/rules.ts';
import { S } from '../../shared/strings/index.ts';
import { GAMES } from '../meta.ts';
import { clueError, similarOnBoard } from './clue.ts';
import { ADD_CHARS, ownCheck } from './own.ts';
import { blockers } from './ready.ts';
import { TIMERS, type Action, type Blocker, type Team, type View } from './types.ts';
import type { Beat, Past } from './ui.ts';
import {
  MAX_TARGETS, TEAMS, TEAM_MAX, agreedOn, beatAt, beatStep, blockerTeam, callClass, captainOf, clueNumber, currentClue, decisive, flipOn, gridStep, history, lastReveal, marksOn,
  matchOf, needs, news, other, revealNews, pendSettled, seatedCount, smallerTeam, step, teamOf, tileClass, tileWord, tries, type Num,
} from './ui.ts';
import './codenames.css';

const media = (q: string) => (typeof matchMedia === 'function' ? matchMedia(q) : null);
const subscribe = (m: MediaQueryList | null) => (f: () => void) => {
  m?.addEventListener('change', f);
  return () => m?.removeEventListener('change', f);
};
// лобі й підсумки: телефон за шириною, як у CSS (max-width:767px)
const NARROW = media('(max-width: 767px)'), onNarrow = subscribe(NARROW);
// партія: телефон боком (низький і ширший за 567) грає деревом широкого екрана, команди рейками обабіч дошки (codenames.css «боком»)
const PHONE = media('(max-width: 767px) and (min-height: 501px), (max-width: 567px)'), onPhone = subscribe(PHONE);
const usePhone = () => useSyncExternalStore(onNarrow, () => NARROW?.matches ?? false);
const usePlayPhone = () => useSyncExternalStore(onPhone, () => PHONE?.matches ?? false);
// дотиковий екран ширший за 767 (ландшафт телефона, планшет): клавіатура закриває рядок під дошкою
const COARSE = typeof matchMedia === 'function' ? matchMedia('(pointer: coarse)') : null;
const onCoarse = (f: () => void) => {
  COARSE?.addEventListener('change', f);
  return () => COARSE?.removeEventListener('change', f);
};
const useCoarse = () => useSyncExternalStore(onCoarse, () => COARSE?.matches ?? false);
// reduced motion посеред руху: відкриття доходить до кінця одразу
const REDUCED = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
const onReduced = (f: () => void) => {
  REDUCED?.addEventListener('change', f);
  return () => REDUCED?.removeEventListener('change', f);
};
const useReduced = () => useSyncExternalStore(onReduced, () => REDUCED?.matches ?? false);

// Рядок дошки на телефоні: менше за 52 px фішки меншають (is-tight), нижче 46 px слово й фішка вже не розійдуться
const ROW_TIGHT = 52, ROW_FLOOR = 46;
const MIN = GAMES.codenames.min;
const MAX = GAMES.codenames.max;
const upper = (w: string) => w.toLocaleUpperCase('uk');
const num = (n: Num) => (n === 'inf' ? '∞' : String(n));
/** Спірна підказка: слово поля, на яке вона схожа (сервер, similarOnBoard). Видно всім, скрінрідер чує «Схоже на міст». */
const Sim = ({ w }: { w: string | null | undefined }) => w ? <span className="cn-sim" role="img" aria-label={`${S.cnSimilar} ${w}`}>≈ {upper(w)}</span> : null;

type Act = (a: Action, quiet?: boolean) => Promise<string | null>;
type Ctx = { v: View; room: RoomView; me: UserId; act: Act; phone: boolean; play: boolean; err: string | null; notice: string | null; sealed: boolean; who: (id: UserId | undefined) => MemberView | undefined;
  peek?: GameProps<View, Action>['peek']; pick?: (id: UserId, at: Anchor) => void; skew: number };

export default function Game({ view: v, room, me, send, endSession, sealed = false, notice = null, peek, pick, skew = 0 }: GameProps<View, Action>) {
  const phone = usePhone(), play = usePlayPhone();
  const [err, setErr] = useState<string | null>(null);
  // щойно з головної: дошка (лобі чи партії) летить з плити гри (shared/fly.ts); на широкому дереві плита це стіл з доком
  useLayoutEffect(() => pickup(document.querySelector<HTMLElement>('.band__art .art__vt') ?? document.querySelector<HTMLElement>('.cn .table') ?? document.querySelector<HTMLElement>('.cn-board')), []);
  useEffect(() => {
    if (!err) return;
    const t = setTimeout(() => setErr(null), 3000);
    return () => clearTimeout(t);
  }, [err]);
  // відмову показуємо рядком; STALE і PHASE означають, що знімок уже новіший, його й видно
  const act: Act = async (a, quiet) => {
    const r = await send(a);
    if (r.ok) return null;
    if (!quiet && r.code !== 'STALE' && r.code !== 'PHASE') setErr(S.cnErr[r.code] ?? S.cnFail);
    return r.code;
  };
  const who = (id: UserId | undefined) => room.members.find((m) => m.id === id);
  // notice: відмова дії, яку послала оболонка (завершити партію з меню корони), тим самим рядком, що й відмова своєї дії
  const ctx: Ctx = { v, room, me, act, phone, play, err, notice, sealed, who, peek, pick, skew };
  const glow = useGlow();   // стукає оболонка кімнати (attention.ts), екран лише світить смугою
  // підготовка це кімната; «← Кімната» посеред партії показує її ж, лише для читання (peek)
  return v.phase === 'setup' || peek ? <Lobby {...ctx} /> : <Play {...ctx} endSession={endSession} glow={glow} />;
}

/* ---------- дрібне ---------- */

/** vt: єдиний аватар людини на цьому екрані, з ім’ям переходу між екранами (shared/vt.ts): місця лобі, рейки чи склад команд у грі,
 *  підсумки. Решта (капсула, око капітана, чипи на плитках, лог, вирішальний хід) без імені: два однакові імена обривають перехід. */
function Av({ m, me, label, id, vt }: { m: MemberView; me?: boolean; label?: boolean; id?: boolean; vt?: boolean }) {
  return (
    <span className={`av${me ? ' is-me' : ''}${m.online ? '' : ' is-away'}`} data-c={m.avatar.c} data-shape={m.avatar.s} data-id={id ? m.id : undefined}
      data-pat={m.avatar.p === 'solid' ? undefined : m.avatar.p} role={label ? 'img' : undefined} aria-label={label ? m.name : undefined} {...(vt ? vtAv(m.id) : {})} />
  );
}

/** Аватар з короною того, хто керує, і оком того, хто підказує. label: нік для скрінрідера, де його не видно поруч. */
function Badged({ m, me, host, capt, sm, label, vt }: { m: MemberView; me?: boolean; host?: boolean; capt?: boolean; sm?: boolean; label?: boolean; vt?: boolean }) {
  return (
    <span className="av-wrap">
      <Av m={m} me={me} label={label} vt={vt} />
      {host && <span className="host" role="img" aria-label={S.cnHostBy(m.name)} title={S.cnHostBy(m.name)}><i className="i i-crown" /></span>}
      {capt && <span className={sm ? 'capt capt--sm' : 'capt'} role="img" aria-label={S.cnGives} title={S.cnGives}><i className="i i-eye" /></span>}
    </span>
  );
}

/** Відлік таймера ходу: «0:48» до deadline (годинник сервера, зведений до клієнта через skew), стоїть на 0:00. Пісковий годинник:
 *  по нулю гра нічого не робить сама. */
function Countdown({ deadline, skew }: { deadline: number; skew: number }) {
  const left = () => Math.max(0, Math.ceil((deadline + skew - Date.now()) / 1000));
  const [sec, setSec] = useState(left);
  useEffect(() => {
    setSec(left());
    const t = setInterval(() => setSec(left()), 250);
    return () => clearInterval(t);
  }, [deadline, skew]);
  return <span className={`turn__t num${sec === 0 ? ' is-out' : ''}`} role="timer">{Math.floor(sec / 60)}:{String(sec % 60).padStart(2, '0')}</span>;
}

const Rules = () => (
  <a className="btn btn--secondary btn--sm" href="/rules/codenames" aria-label={S.rulesAria('codenames')}
    onClick={(e) => { if (!plainClick(e)) return; e.preventDefault(); openRules('codenames', e.currentTarget); }}>
    <i className="i i-rules" />{S.rules}
  </a>
);

// арт гри в тонах ключа (agent/design/v6 ART_KEY): це не справжній ключ, гру ще не роздано
const ART = [...'.b...a..b...k.a.ab...a..b'].map((c) => (c === '.' ? '' : c));
const Art = () => (
  <div className="band__art" aria-hidden="true">
    <div className="art-cn"><div className="art__vt"><div className="board">{ART.map((c, i) => <i key={i} className={c || undefined} />)}</div></div></div>
  </div>
);

/**
 * Подія зі знімків для руху (system.md «Рух», крок beatStep в ui.ts): n росте, коли key змінився між двома знімками того самого
 * сокета в тій самій партії (era); on тримається ms, стільки ж, скільки рух, тож смуга, змонтована пізніше (телефон ↔ десктоп),
 * не рухається (Infinity: лише лічильник). Перший знімок після входу чи перепідключення й нова партія рух гасять.
 */
function useBeat(key: string | number, era: string | null, ms: number): Beat {
  const e = epochNow();
  const [s, setS] = useState(() => beatAt(key, era, e));
  const b = beatStep(s, key, era, e);
  if (b !== s) setS(b);
  // кінець руху гасить лише свою подію; перепідключення чи нова партія гасять рух одразу (beatStep), і таймер тоді знімається
  useEffect(() => {
    if (!b.on || ms === Infinity) return;
    const t = setTimeout(() => setS((x) => (x.n === b.n ? { ...x, on: false } : x)), ms);
    return () => clearTimeout(t);
  }, [b.n, b.on]);
  return b;
}
/** Клас руху: наступна подія посеред попередньої міняє ім’я анімації (codenames.css має пари ключових кадрів), тож рух з початку.
 *  Під prefers-reduced-motion класу немає: затримки з fill backwards інакше блимали б навіть з анімацією в 1 мс (base.css). */
const beat = ({ n, on }: Beat, c: string) => (!on || calm() ? '' : n % 2 ? ` ${c}` : ` ${c} ${c}2`);
const PASS_MS = 1400, DROP_MS = 600;   // передача ходу (заливка 420 + згасання 1260) і нова підказка (240 + затримки)
/** Переворот відкриття: n з useBeat відкриттів, card плитка, from знімок до відкриття (вигляд ходу, поки turned: відкриття
 *  закінчило хід), done плитка лягла чи руху немає, upto n останнього запису логу в ту мить (що прийшло за переворот, чекало на неї). */
type Flip = { n: number; card: number | null; sock: number; match: string; from: View; turned: boolean; done: boolean; upto: number };
/** Кінець партії відкриттям: вирішальна плитка лягає (560 мс), далі тиша, коли всі бачать лише її (чорна ще осідає), тоді хвиля
 *  ключа (крок 80 мс на діагональ, codenames.css .is-wave), і посеред хвилі аркуш підсумків разом зі звуком кінця. Шкала та сама
 *  і з переходом між екранами: аркуш не стоїть одразу. END_MS: доки йдуть усі ці рухи. */
const LAND_AT = 560, WAVE_AT = 900, WAVE_BLACK_AT = 1400, SHEET_AT = 500, END_MS = 4200;
const inVt = busy;   // у Play ім’я busy зайняте станом дій

/** Мітка масті: коло сині, ромб помаранчеві, кільце нейтральна, хрестик чорна (не лише кольором, spec 4.10). */
const Mark = ({ k }: { k: string }) => <i className={`tile__g k-mark is-${k}`} aria-hidden="true" />;

/* ---------- 05 запуск ---------- */

const FLY = 650, STAGGER = 50;
type Snap = { sig: string; at: Map<string, [number, number]>; caps: (UserId | undefined)[]; mine: string };

/**
 * Розсадка змінилась: картки перелітають зі старих місць на нові, око капітана підстрибує, моє місце й моя роль
 * коротко відгукуються. Команди в різних списках, тож React перестворює картку, яка змінила команду: шукаємо за data-fly.
 */
function useSeatFlight(root: RefObject<HTMLElement | null>, v: View, phone: boolean) {
  const sig = v.order.map((p) => `${p}${v.seats[p] ? v.seats[p].team + v.seats[p].role[0] : ''}`).join();
  const last = useRef<Snap | null>(null);
  const flight = useRef(0);
  // місця без перельоту: інакше рахувати від них наступний переліт; посеред перельоту знімок уже має кінцеві місця
  const measure = (el: HTMLElement) => {
    const items = [...el.querySelectorAll<HTMLElement>('[data-fly]')];
    for (const x of items) for (const a of x.getAnimations()) a.cancel();
    return { items, at: new Map(items.map((x) => [x.dataset.fly!, pagePos(x)])) };
  };
  // ширина вікна чи шрифти зсувають картки без зміни розсадки: старий знімок дав би переліт з чужого місця;
  // посеред перельоту не міряємо, це зробить його кінець
  useEffect(() => {
    const again = () => {
      const el = root.current;
      if (el && last.current && !el.classList.contains('is-flying')) last.current.at = measure(el).at;
    };
    addEventListener('resize', again);
    document.fonts?.addEventListener('loadingdone', again);
    document.fonts?.ready.then(again);
    return () => {
      removeEventListener('resize', again);
      document.fonts?.removeEventListener('loadingdone', again);
    };
  }, []);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    // інший рендер посеред перельоту (хтось вийшов на зв’язок): переліт не чіпаємо
    if (last.current?.sig === sig && el.classList.contains('is-flying')) return;
    const { items, at } = measure(el);
    const now: Snap = { sig, at, caps: TEAMS.map((t) => captainOf(v, t)), mine: JSON.stringify(v.me) };
    const was = last.current;
    last.current = now;
    // поверх переходу між екранами (shared/vt.ts) картки не летять: знімок уже з кінцевими місцями
    if (!was || was.sig === sig || calm() || busy()) return;
    // спершу всі зсуви з двох знімків, потім анімації: між animate() жодного заміру
    const moves = items.flatMap((x) => {
      const from = was.at.get(x.dataset.fly!), to = at.get(x.dataset.fly!)!;
      const d: [number, number] = from ? [from[0] - to[0], from[1] - to[1]] : [0, 0];
      return Math.abs(d[0]) < 1 && Math.abs(d[1]) < 1 ? [] : [{ x, d }];
    });
    const ease = cssVar('--ease-in-out');
    const flights = moves.map(({ x, d }, i) => flyBy(x, d, { ms: FLY, delay: i * STAGGER, lift: x.dataset.fly!.startsWith('free:') ? 0 : 18, ease }));
    const land = flights.length ? FLY + (flights.length - 1) * STAGGER : 0;   // коли сяде остання картка
    const id = ++flight.current;
    // .block ріже все, що за краєм, а картка летить в іншу команду
    el.classList.toggle('is-flying', flights.length > 0);
    // сіли: знімок наново, бо вікно чи шрифти могли змінитись посеред перельоту, а тоді перемір відкладено
    Promise.all(flights.map((a) => a.finished)).catch(() => {}).finally(() => {
      if (flight.current !== id) return;
      el.classList.remove('is-flying');
      if (last.current && el.isConnected) last.current.at = measure(el).at;
    });
    const pop = (x: Element | null | undefined, k: Keyframe[], ms: number, pseudoElement?: string) =>
      x?.animate(k, { duration: ms, delay: land, easing: 'ease-out', pseudoElement });
    TEAMS.forEach((t, i) => {
      if (now.caps[i] && now.caps[i] !== was.caps[i]) pop(el.querySelector(`.capt-btn[data-team="${t}"]`), [{ scale: '1' }, { scale: '1.18' }, { scale: '1' }], 420);
    });
    const meEl = el.querySelector('[data-me]');
    if (moves.some((m) => m.x === meEl) || now.mine !== was.mine) {
      pop(meEl?.querySelector('.place'), [{ opacity: 1, scale: '1' }, { opacity: 0, scale: '1.08' }], 900, '::after');
      pop(el.querySelector('.lob-dock .role'), [{ scale: '1' }, { scale: '1.05' }, { scale: '1' }], 420);
    }
  }, [sig, phone, (v.words?.length ?? 0) > 0, v.timer]);
}

function Lobby(c: Ctx) {
  const { v, room, me, act, phone, err, who, peek, pick } = c;
  const ro = v.phase !== 'setup';   // партія йде: місця лише для читання, на місці запуску пігулка живої гри
  const isHost = room.hostId === me;
  const host = who(room.hostId);
  const seated = seatedCount(v);
  const watchers = room.members.filter((m) => m.online && !v.seats[m.id]);
  // ті самі причини, що в start на сервері: місце того, хто не на зв’язку, стіл не наповнює (view присутності не бачить).
  // `live`, а не `online`: після тихого рестарту `online` ще 12 с показує тих, хто не повернувся, а сервер їх уже не рахує
  const online = (p: UserId) => who(p)?.live === true;
  const blocks = blockers(v.seats, online);
  const [block] = blocks;
  const bt = block ? blockerTeam(block) : null;
  const label = !block ? S.cnStart : block === 'NEED_PLAYERS' ? S.cnNeedPlayers(MIN - seatedCount(v, online)) : block.startsWith('NEED_CAPTAIN') ? S.cnNeedCaptain : S.cnNeedGuesser;
  const start = (
    <button className="btn btn--primary" type="button" disabled={!!block} onClick={() => act({ type: 'start' })}
      aria-label={bt ? `${label}: ${S.cnTeam[bt]}` : undefined}>
      {!block && <i className="i i-play" />}{label}
    </button>
  );
  const shuffle = (
    <button className={`btn btn--secondary band__mix${phone ? ' btn--icon' : ''}`} type="button" aria-label={S.cnShuffle} onClick={() => act({ type: 'shuffle' })}>
      <i className="i i-shuffle" />{!phone && S.cnShuffle}
    </button>
  );
  const mine = room.members.find((m) => m.id === me);
  const root = useRef<HTMLElement>(null);
  useSeatFlight(root, v, phone);
  const [panel, setPanel] = useState(false);
  const own = v.words ?? [];
  const words = isHost && !ro && (
    <button className="btn btn--secondary btn--sm cn-own" type="button" aria-haspopup="dialog" onClick={() => setPanel(true)}>
      <i className="i i-words" />{S.cnOwn}
    </button>
  );
  // таймер ходу: той, хто керує, обирає в підготовці; решта бачить обране як факт
  const timer = isHost && !ro
    ? <span className="seg" role="radiogroup" aria-label={S.cnTimer}><i className="i i-timer" aria-hidden="true" />{TIMERS.map((t) => (
        <button key={t} type="button" role="radio" aria-checked={v.timer === t} className={v.timer === t ? 'is-on' : undefined} onClick={() => act({ type: 'timer', sec: t })}>{t ? S.cnSec(t) : S.cnTimerOff}</button>
      ))}</span>
    : v.timer > 0 && <span role="img" aria-label={`${S.cnTimer}: ${S.cnSec(v.timer)}`}><i className="i i-timer" />{S.cnSec(v.timer)}</span>;
  // людей у кімнаті бракує: головна дія кличе друзів, а не вимкнена кнопка
  const more = roomShort(room, MIN), invite = more > 0 && <InviteMore id={room.id} need={more} />;
  const wait = host && <span className="starts"><i className="spark spark--load" aria-hidden="true" /><span>{S.cnStarts} <b>{host.name}</b></span></span>;
  // моя роль і що з нею можна зробити самому (дії seat): підказувати, якщо місце вільне, відгадувати, перейти, дивитися
  const my = v.me, myCap = my ? captainOf(v, my.team) : undefined;
  const canSwitch = !!my && teamOf(v, other(my.team)).length < TEAM_MAX;
  const roleActs = my && !ro && <>
    {my.role === 'captain'
      ? <button className="btn btn--secondary" type="button" onClick={() => act({ type: 'seat', team: my.team, role: 'guesser' })}>{S.cnBeGuesser}</button>
      : !myCap && <button className="btn btn--secondary" type="button" onClick={() => act({ type: 'seat', team: my.team, role: 'captain' })}>{!phone && <i className="i i-eye" />}{S.cnBeCaptain}</button>}
    {canSwitch && <button className="btn btn--secondary" type="button" onClick={() => act({ type: 'seat', team: other(my.team), role: 'guesser' })}>{!phone && <i className="i i-swap" />}{S.cnSwitchTeam}</button>}
    <button className="btn btn--secondary" type="button" onClick={() => act({ type: 'seat', team: null })}>{S.cnWatch}</button>
  </>;

  const showGames = !phone && SOON.length > 0;
  return (
    <main className={`launch${watchers.length ? '' : ' no-watch'}${showGames ? '' : ' no-games'}`} data-game="codenames" data-phase={ro ? 'peek' : 'setup'} ref={root}>
      <section className="band" aria-labelledby="cn-title">
        <div className="gtitle"><h1 className="band__title" id="cn-title" tabIndex={-1}>{GAMES.codenames.title}</h1><GamePick game="codenames" host={isHost && !ro} /></div>
        <div className="meta">
          <span><i className="i i-users" />{S.gamePlayers('codenames')}</span>
          <span><i className="i i-clock" />{S.cnMinutes(GAMES.codenames.minutes)}</span>
          {watchers.length > 0 && <span><i className="i i-eye" />{S.watching(watchers.length)}</span>}
          {own.length > 0 && <span className="cn-own-n"><i className="i i-words" />{S.cnOwnN(own.length)}</span>}
          <Rules />
          {timer}
          {!phone && words}
        </div>
        {(err ?? c.notice) && <p className="cn-err" role="status">{err ?? c.notice}</p>}
      </section>
      {/* ігри, що будуть: видно, що вибір є; обрана гра це сама кімната */}
      {showGames && <div className="band__games">{SOON.map((id) => <SoonTile key={id} game={id} />)}</div>}
      <Art />

      {TEAMS.map((t) => <TeamSeats key={t} t={t} blocks={blocks} {...c} />)}

      {watchers.length > 0 && (
        <section className="watch" aria-labelledby="cn-watch">
          <h2 className="sr-only" id="cn-watch">{S.cnWatchers}</h2>
          <ul className="watch__l">
            {watchers.map((m) => (
              <li key={m.id}>{pick && (!ro || menuable(room, me, m.id))
                ? <button className="who" type="button" aria-haspopup="dialog" aria-label={S.cnPlayerMenu(m.name)} onClick={(e) => pick(m.id, anchorOf(e.currentTarget))}><Av m={m} me={m.id === me} vt /><span><Nick name={m.name} /></span></button>
                : <span className="who"><Av m={m} me={m.id === me} vt /><span><Nick name={m.name} /></span></span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* док: ліворуч моя роль з діями, праворуч запуск (у того, хто керує) або хто починає */}
      <footer className="lob-dock">
        {mine && <div className={`role${my ? ` is-${my.team}` : ''}`}>
          <Badged m={mine} capt={my?.role === 'captain'} />
          <span className="role__t">{my ? <><b>{S.cnTeam[my.team]}</b><span>{S.cnRole[my.role]}</span></> : <span>{S.cnRole.none}</span>}</span>
        </div>}
        {roleActs}
        {phone && words}
        {!phone && <><span className="lob-dock__sp" />{peek ? <Live status={peek.status} since={peek.since} until={peek.until} lg onClick={peek.ret} /> : invite || (isHost ? <>{shuffle}{start}</> : wait)}</>}
      </footer>

      {phone && (
        <div className="dock"><div className="dock__in">
          {peek ? <Live status={peek.status} since={peek.since} until={peek.until} lg onClick={peek.ret} />
            : invite || (isHost ? <>{shuffle}{start}</> : host && <span className="hold"><Badged m={host} host /><span className="hold__t">{S.cnStarts} {host.name}</span></span>)}
        </div></div>
      )}
      {panel && isHost && <OwnWords words={own} act={act} sealed={c.sealed} onClose={() => setPanel(false)} />}
    </main>
  );
}

/** Слова компанії (spec 5.8 v2): той, хто керує, додає й прибирає. Вставлений список іде однією дією addWords.
 *  Формат, ширину й дублі зі своїми клієнт перевіряє заздалегідь (own.ts, та сама логіка, що на сервері); що з надісланого
 *  не з’явилось у списку знімка з rev дії (send чекає на нього), те збіглось зі словником. Відхилене лишається в полі.
 *  Поки пакет у дорозі, поле лише для читання, тож відповідь не затре нового тексту; чужі зміни списку поля не чіпають.
 *  sealed: showModal виводить діалог з-під inert гри, тож inert ставимо й тут, як у підсумках */
function OwnWords({ words, act, sealed, onClose }: { words: string[]; act: Act; sealed: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const latest = useRef(words);
  latest.current = words;
  // надіслане чекає рендеру зі знімком своєї дії: тоді latest уже новий список
  type Tok = { raw: string; word: string | null; code: string | null };
  const [settle, setSettle] = useState<Tok[] | null>(null);
  useEffect(() => {
    ref.current?.showModal();
    return onClose;
  }, []);
  const finish = (toks: Tok[]) => {
    const bad = toks.filter((t) => t.code !== null);
    setText(bad.map((t) => t.raw).join(' '));
    setMsg(bad.length ? S.cnErr[bad[0].code!] ?? S.cnFail : '');
    setBusy(false);
  };
  useEffect(() => {
    if (!settle) return;
    setSettle(null);
    finish(settle.map((t) => (t.word !== null && !latest.current.includes(t.word) ? { ...t, code: 'WORD_DUP' } : t)));
  }, [settle]);
  const add = async () => {
    if (busy) return;
    const own = [...words];
    const toks: Tok[] = text.split(/[\s,;]+/u).filter(Boolean).map((raw) => {
      const r = ownCheck(raw, own);
      if ('code' in r) return { raw, word: null, code: r.code };
      own.push(r.word);
      return { raw, word: r.word, code: null };
    });
    const send = toks.flatMap((t) => (t.word === null ? [] : [t.word]));
    if (!send.length) return finish(toks);
    setBusy(true);
    const code = await act({ type: 'addWords', words: send }, true);
    if (code) {
      setBusy(false);
      setMsg(S.cnErr[code] ?? S.cnFail);
    } else setSettle(toks);
  };
  return (
    <dialog className="pm glass cn-words" ref={ref} inert={sealed} onClose={onClose} onCancel={softCancel} onClick={lightDismiss} aria-labelledby="cn-words-t">
      <header className="cn-words__head">
        <b className="pm__n" id="cn-words-t">{S.cnOwn}</b>
        <span className="pm__w num">{words.length}</span>
      </header>
      <form className="cn-words__add" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <input className="field" value={text} placeholder={S.cnOwnWord} aria-label={S.cnOwnWord} maxLength={ADD_CHARS} readOnly={busy} autoComplete="off" spellCheck={false}
          enterKeyHint="done" onChange={(e) => { setText(e.target.value); setMsg(''); }} />
        <button className="btn btn--secondary btn--icon" type="submit" aria-label={S.cnOwnAdd} disabled={!text.trim() || busy}><i className="i i-plus" /></button>
      </form>
      <p className="pm__msg" role="status">{msg}</p>
      {words.length > 0 && (
        <ul className="cn-words__l" aria-label={S.cnOwn}>
          {[...words].reverse().map((w) => (
            <li key={w}>
              <span>{w}</span>
              <button type="button" aria-label={S.cnOwnDrop(w)} onClick={() => act({ type: 'dropWord', word: w }, true)}><i className="i i-close" /></button>
            </li>
          ))}
        </ul>
      )}
    </dialog>
  );
}

function TeamSeats({ t, v, room, me, act, who, blocks, pick }: Ctx & { t: Team; blocks: Blocker[] }) {
  const ro = v.phase !== 'setup';
  const ids = teamOf(v, t);
  const need = needs(blocks, t);
  const words = v.first === t ? 9 : 8;
  const tableFull = seatedCount(v) >= MAX;
  // меню гравця в того, хто керує: у підготовці на кожному місці (і на своєму: дії гри), у підгляді посеред партії лише там,
  // де воно щось дає (передати керування, прибрати)
  const canPick = (p: UserId) => !!pick && (!ro || menuable(room, me, p));
  // той, хто підказує, першим: його місце читається як перше в команді
  const sorted = [...ids].sort((x, y) => Number(v.seats[y]?.role === 'captain') - Number(v.seats[x]?.role === 'captain'));
  const members = sorted.flatMap((p) => {
    const m = who(p);
    return m ? [{ p, m }] : [];
  });
  const showNeedCap = !ro && need.captain && captainOf(v, t) === undefined;
  const showJoin = !ro && ids.length < TEAM_MAX && !v.me && !tableFull;
  const placeCount = members.length + Number(showNeedCap) + Number(showJoin);

  return (
    <section className={`team team--${t}`} aria-labelledby={`cn-${t}`}>
      <div className="team__head">
        <h2 className="team__name" id={`cn-${t}`}>{S.cnTeam[t]}</h2>
        <span className="team__info"><span className="team__meta"><b>{words}</b> {S.cnWordsOf(words)}</span>{v.first === t && <span className={`chip chip--${t}`}>{S.cnFirst.toLocaleLowerCase('uk')}</span>}</span>
      </div>
      <ul className={`places${placeCount >= 4 ? ' is-n4' : ''}${placeCount >= 5 ? ' is-n5' : ''}${placeCount >= 6 ? ' is-n6' : ''}`}>
        {members.map(({ p, m }) => {
          const capt = v.seats[p]?.role === 'captain';
          const clsPlace = m.online ? 'place' : 'place is-away';
          const body = <>
            <Badged m={m} me={p === me} host={p === room.hostId} capt={capt} vt />
            <span className="place__h"><span className="place__n"><Nick name={m.name} /></span>{p === me && <span className="pill-me">{S.you}</span>}{canPick(p) && <i className="i i-more place__more" aria-hidden="true" />}</span>
            <span className="place__s">
              {!m.online ? <span>{S.away}</span> : <>
                {capt && <span className="place__r">{S.cnGives.toLocaleLowerCase('uk')}</span>}
                <span className="place__w" role="img" aria-label={S.winsN(m.wins)}><i className="i i-cup" />{m.wins}</span>
              </>}
            </span>
          </>;
          // той, хто керує: тап по місцю відкриває меню гравця (хто підказуватиме, до іншої команди, у глядачі, передати керування, прибрати)
          return (
            <li key={p} data-fly={p} data-me={p === me || undefined} data-c={m.avatar.c} data-pat={m.avatar.p === 'solid' ? undefined : m.avatar.p}>{pick && canPick(p)
              ? <button className={clsPlace} type="button" aria-haspopup="dialog" aria-label={S.cnPlayerMenu(m.name)} onClick={(e) => pick(p, anchorOf(e.currentTarget))}>
                  {body}
                </button>
              : <div className={clsPlace}>{body}</div>}
            </li>
          );
        })}
        {/* бракує того, хто підказує: порожнє місце з оком; сісти може будь-хто з команди («Підказувати» в доці) чи з глядачів */}
        {/* лише коли місце справді вільне: той, хто підказує, не на зв’язку тримає його за собою (сервер відмовив би SEAT_TAKEN); глядачу при повному столі теж ні (TABLE_FULL) */}
        {showNeedCap && (
          <li data-fly={`capt:${t}`}>{v.me?.team === t || (!v.me && !tableFull)
            ? <button className="place place--free is-need" type="button" onClick={() => act({ type: 'seat', team: t, role: 'captain' })}>
                <span className="place__slot"><i className="i i-eye" /></span><span className="place__n">{S.cnBeCaptain}</span>
              </button>
            : <div className="place place--free is-need"><span className="place__slot"><i className="i i-eye" /></span><span className="place__n">{S.cnNeedCaptain}</span></div>}
          </li>)}
        {showJoin && (
          <li data-fly={`free:${t}`}><button className={`place place--free place--join${need.guesser ? ' is-need' : ''}`} type="button" aria-label={`${S.cnJoin} ${S.cnToTeam[t]}`}
            onClick={() => act({ type: 'seat', team: t, role: 'guesser' })}>
            <span className="place__slot"><i className="i i-plus" /></span><span className="place__n">{S.cnJoin}</span>
          </button></li>)}
      </ul>
    </section>
  );
}

/* ---------- 06 гра і 08 підсумки ---------- */

function Play(c: Ctx & { endSession: () => void; glow: number }) {
  const { v, room, me, act, play: phone, err, who } = c;   // партія боком: дерево широкого екрана
  const coarse = useCoarse();
  const isHost = room.hostId === me;
  const over = v.phase === 'over';
  const last = lastReveal(v);
  const match = matchOf(v), era = over ? null : match;

  // переворот відкриття (Flip): подія рахується вже в рендері зі знімком відкриття, а не в ефекті, тож перший же коміт має
  // і переворот, і вигляд ходу до відкриття (інакше передача ходу встигла б рушити на кадр). Лише нове відкриття під час гри
  // того самого сокета; без руху (reduced motion) переворот одразу закінчений
  const reveals = v.log.reduce((n, e) => n + Number(e.kind === 'reveal'), 0);
  const flipBeat = useBeat(reveals, match, Infinity).n;
  const sock = epochNow();
  const reduce = useReduced();
  const before = useRef(v);   // знімок попереднього коміту: вигляд ходу до відкриття
  useLayoutEffect(() => { before.current = v; });
  const tail = v.log.at(-1)?.n ?? 0, tailRef = useRef(tail);
  useLayoutEffect(() => { tailRef.current = tail; });   // до ефекту відкриття нижче: settle() бере вже цей знімок
  const [flipRun, setFlipRun] = useState<Flip>(() => ({ n: flipBeat, card: null, sock, match, from: v, turned: false, done: true, upto: tail }));
  let fr = flipRun;
  if (flipRun.n !== flipBeat) {
    const was = before.current;
    fr = { n: flipBeat, card: last, sock, match, from: was, turned: !over && was.team !== v.team, done: last === null || reduce, upto: tail };
    setFlipRun(fr);
  }
  const flipLive = !fr.done && fr.sock === sock && fr.match === match;
  const flipping = flipLive ? fr.card : null;
  useCueHold(flipLive);   // стук і світіння «твій хід» чекають, доки плитка ляже (attention.ts)
  // кінець партії як подія (той самий сокет і партія): вирішальна плитка перевертається (flipRun), ключ невідкритих плиток, якого
  // цей екран не бачив, проявляється діагональною хвилею, коли вона лягла, далі виїжджає аркуш підсумків. Коли зміну екрана несе
  // перехід (shared/vt.ts), аркуш стоїть одразу, а аватари перелітають у нього з рейок: це і є їхня поява. Перший знімок після
  // входу чи перепідключення й reduced motion одразу в кінцевому стані
  const endBeat = useBeat(Number(over), match, END_MS);
  const [waveRun, setWaveRun] = useState(() => ({ n: endBeat.n, tiles: [] as number[], at: 0, vt: false }));
  let wv = waveRun;
  if (waveRun.n !== endBeat.n) {
    const was = before.current;
    wv = { n: endBeat.n, tiles: over ? v.board.flatMap((t, i) => (t.by === null && t.key && !was.board[i]?.key ? [i] : [])) : [], at: flipLive ? (v.over?.reason === 'black' ? WAVE_BLACK_AT : WAVE_AT) : 0, vt: inVt() };
    setWaveRun(wv);
  }
  // кінець партії на слух (audio.ts): після штампа чорної плитки, коли та лягла; без перевороту (reduced motion) за 160 мс,
  // поза вікном тротлінгу 120 мс після snap чи stamp вирішальної плитки, інакше end глушиться
  useEffect(() => {
    if (!over || !endBeat.on) return;
    const t = setTimeout(() => play('end'), wv.at ? wv.at + SHEET_AT : 160);
    return () => clearTimeout(t);
  }, [endBeat.n]);
  const ending = over && endBeat.on && !calm();
  const wave = ending ? wv.tiles : [];
  // аркуш після паузи (і з переходом теж): виїжджає сам, переможці сідають самі; імена переходу аватари отримують, коли рух скінчився
  const sheet = { live: ending, rise: ending && (!wv.vt || wv.at > 0), at: wv.vt && !wv.at ? 0 : wv.at + SHEET_AT, fly: !(ending && wv.at > 0) };
  const sink = ending && wv.at > 0 && v.over?.reason === 'black';
  const unflip = (n?: number) => setFlipRun((x) => (x.done || (n !== undefined && x.n !== n) ? x : { ...x, done: true, upto: tailRef.current }));
  // відкриття закінчило хід (чужа чи нейтральна плитка, останню спробу): доки плитка не лягла, хід видно таким, як до відкриття
  // (чип, смуга, рейка, «Хід …», підказка й кнопки), інакше помилку видно раніше за колір плитки. Дошка, рахунок і дії живуть
  // знімком. Натиски на час будь-якого перевороту не діють (flipLive у діях), композер того, хто підказує далі, з’являється, коли плитка лягла
  const d = flipLive && fr.turned ? fr.from : v;
  const team = d.team;
  const guessing = d.phase === 'guess' && d.me?.team === team && d.me.role === 'guesser';
  const composing = d.phase === 'clue' && d.me?.team === team && d.me.role === 'captain';
  const clue = currentClue(d);
  const capM = who(captainOf(d, team));
  // хто з цієї команди на зв’язку й відгадує: без них хід стоїть (v1 5.10 «Нікому відгадувати»)
  const guessersOf = (t: Team) => teamOf(d, t).filter((p) => d.seats[p]?.role === 'guesser' && who(p)?.online);
  const guessers = guessersOf(team);
  const noGuesser = !over && guessers.length === 0;
  // рух від подій: хід перейшов (смуга заливається кольором нової команди, рейка тих, чий хід, світлішає), нова підказка падає на смугу
  const passBeat = useBeat(team, era, PASS_MS), dropBeat = useBeat(d.clues.length, era, DROP_MS);
  const fx = `${beat(passBeat, 'is-pass')}${beat(dropBeat, 'is-drop')}`;

  // мій чип одразу, до знімка з сервера; живе, доки знімок його не наздожене (знімок попереднього тапу чип не скидає)
  const [pend, setPend] = useState<number | null | undefined>(undefined);
  useEffect(() => { if (pend !== undefined && pendSettled(v, me, pend)) setPend(undefined); }, [v]);
  useEffect(() => setPend(undefined), [v.turn]);
  const mine = pend !== undefined ? pend : (v.marks[me] ?? null);
  const [busy, setBusy] = useState(false);
  const run = (a: Action) => {
    setBusy(true);
    act(a).finally(() => setBusy(false));
  };
  // згода команди: мій чип з тапу рахується одразу, як і is-mine
  const marks = { ...v.marks };
  if (guessing && mine === null) delete marks[me];
  else if (guessing && mine !== null) marks[me] = mine;
  const agreed = agreedOn(v, guessers, marks);
  // вигляд вимкненої, але без disabled: фокус клавіатури лишається на кнопці після «Відкрити» (disabled скидав його на body)
  const endOff = d.guessesMade === 0 || busy, revOff = mine === null || busy;
  const doEnd = () => !endOff && !flipLive && run({ type: 'endTurn', turn: v.turn });
  const doReveal = () => !revOff && mine !== null && !flipLive && run({ type: 'reveal', card: mine, turn: v.turn });
  // E: «Завершити хід» (spec 4.9); keyAction не ловить у полях вводу і з модифікаторами
  const endKey = useRef(doEnd);
  endKey.current = () => guessing && doEnd();
  useEffect(() => {
    // не за модальним діалогом (профіль, меню) і не в грі під inert: слухач на window inert не зупиняє
    const k = (e: KeyboardEvent) => {
      if (e.repeat || e.defaultPrevented || keyAction(e) !== 'endTurn') return;
      if (document.querySelector('dialog:modal') || mainRef.current?.closest('[inert]')) return;
      endKey.current();
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, []);

  // композер: задумані плитки, слово й число живуть до зміни ходу
  const [word, setWord] = useState('');
  const [manual, setManual] = useState<Num | null>(null);
  const [targets, setTargets] = useState<number[]>([]);
  const [clueErr, setClueErr] = useState<string | null>(null);
  const [warned, setWarned] = useState(false);   // схоже на слово поля: Enter спершу лише підсвічує попередження
  useEffect(() => {
    setWord('');
    setManual(null);
    setTargets([]);
    setClueErr(null);
    setWarned(false);
  }, [v.turn]);
  const unrevealed = useMemo(() => v.board.filter((t) => t.by === null).map((t) => t.word), [v.board]);
  const local = word.trim() ? clueError(word, unrevealed) : null;
  const similar = word.trim() && !local ? similarOnBoard(word, unrevealed) : null;
  const n = clueNumber(manual, targets);
  const ready = !!word.trim() && !local && n !== null && !busy;
  const send = async () => {
    if (!ready || n === null) return;
    setBusy(true);
    const code = await act({ type: 'clue', word, number: n, targets }, true);
    setBusy(false);
    if (code && code !== 'STALE') setClueErr(code);
  };
  const cmpMsg = clueErr ? S.cnErr[clueErr] ?? S.cnFail : local ? S.cnErr[local] : similar ? `${S.cnSimilar} ${upper(similar)}` : noGuesser ? S.cnNeedGuesser : '';
  const cmpBad = !!(clueErr || local || (similar && warned));

  const pills = (ms: MemberView[], icon: string, label: (n: string) => string, role: 'captain' | 'guesser') => ms.length > 0 && (
    <span className="cands">
      {ms.map((m) => (
        <button key={m.id} className="capt-btn" type="button" aria-label={label(m.name)} onClick={() => run({ type: 'setRole', player: m.id, team, role })}>
          <i className={`i ${icon}`} /><Av m={m} /><span className="cands__n"><Nick name={m.name} /></span>
        </button>
      ))}
    </span>
  );
  // нікому відгадувати: той, хто керує, садить того, хто дивиться, чи когось із тих, хто відгадує в суперників, якщо їх там більше одного.
  // Ті, хто бачив ключ у цій партії, відгадувати не можуть (SAW_KEY)
  const spare = guessersOf(other(team)).length > 1;
  // того, хто підказує, немає чи він не на зв’язку: той, хто керує, садить підказувати когось на зв’язку (v1 5.10): з тих, хто відгадує
  // в цій команді, із зайвих у суперників або з тих, хто дивиться. Останнього, хто відгадує, з команди не беремо:
  // інакше хід перейшов би в «Нікому відгадувати». Підказувати можна й тому, хто вже бачив ключ
  const capAway = !capM || !capM.online;
  const promote = isHost && d.phase === 'clue' && capAway && pills([
    ...guessers.length > 1 ? guessers.flatMap((p) => who(p) ?? []) : [],
    ...spare ? guessersOf(other(team)).flatMap((p) => who(p) ?? []) : [],
    ...room.members.filter((m) => m.online && v.seats[m.id] === null && seatedCount(v) < MAX),
  ], 'i-eye', S.cnPromoteAria, 'captain');
  const fill = isHost && noGuesser && pills(room.members.filter((m) => {
    const s = v.seats[m.id];
    return m.online && !v.exCaptains.includes(m.id) && (s === null ? seatedCount(v) < MAX : spare && s?.team === other(team) && s.role === 'guesser');
  }), 'i-plus', S.cnGuessAria, 'guesser');
  const lack = noGuesser && <span className="cn-lack">{S.cnNeedGuesser}</span>;
  // хто керує, змінився посеред партії (spec 2.8): кілька секунд рядком логу, бо корони на телефоні в грі ніде не видно
  const hostRef = useRef(room.hostId);
  const [hostMsg, setHostMsg] = useState<string | null>(null);
  useEffect(() => {
    if (room.hostId === hostRef.current) return;
    hostRef.current = room.hostId;
    const h = who(room.hostId);
    if (!h) return;
    setHostMsg(S.cnHostBy(h.name));
    const t = setTimeout(() => setHostMsg(null), 4000);
    return () => clearTimeout(t);
  }, [room.hostId]);

  // розбір: після кінця партії підказка в історії підсвічує на полі слова, які задумував той, хто її дав (targets відкриті всім лише в over)
  const [spot, setSpot] = useState<number | null>(null);
  useEffect(() => { if (!over) setSpot(null); }, [over]);
  const toggleSpot = useCallback((i: number) => setSpot((x) => (x === i ? null : i)), []);
  const spotted = over && spot !== null ? v.clues[spot]?.targets ?? [] : [];

  const onTile = (i: number) => {
    if (v.board[i].by !== null || flipLive) return;
    if (composing) {
      setTargets((ts) => (ts.includes(i) ? ts.filter((x) => x !== i) : ts.length < MAX_TARGETS ? [...ts, i] : ts));
    } else if (guessing) {
      const next = mine === i ? null : i;
      setPend(next);
      // ack приходить раніше за знімок, тож чип знімає новий view (ефект вище), а ack лише відмова
      act({ type: 'mark', card: next }).then((code) => code && setPend(undefined), () => setPend(undefined));
    }
  };

  const root = { 'data-game': 'codenames', 'data-phase': over ? 'over' : 'play', 'data-my-team': v.me?.team } as const;

  // Телефон з доком: рядок дошки не вищий за місце, що справді лишилось між верхом дошки й кнопками дока (--row-fit, CSS бере min
  // зі своєю висотою). Довга підказка, «Спроби» окремим рядком і стрічка попередніх підказок інакше ховали нижній ряд під док
  // (аудит F03). Верх дошки від її рядків не залежить, тож вимір не ходить по колу
  const mainRef = useRef<HTMLElement>(null), boardRef = useRef<HTMLDivElement>(null), dockRef = useRef<HTMLDivElement>(null);
  const tileAt = (i: number) => boardRef.current?.children[i] as HTMLElement | undefined;
  const [row, setRow] = useState<number | null>(null);
  const docked = phone && !over;   // док телефона несе підказку завжди, дії ходу лише в того, чий хід
  useLayoutEffect(() => {
    if (!docked) return setRow(null);
    let dead = false, lastDock = '';
    const fit = () => {
      if (dead) return;
      // клавіатура Android зменшує innerHeight і піднімає док: тримаємо останній вимір, інакше дошка стискалась би на кожен фокус поля
      if (document.activeElement?.matches('input, textarea')) return;
      const b = boardRef.current, dock = dockRef.current?.firstElementChild, m = mainRef.current;
      if (!b || !dock || !m) return;
      // дошка сама плита: її відступи й грань знизу теж стоять між верхом дошки й доком
      const cs = getComputedStyle(b), gap = parseFloat(cs.rowGap) || 0, pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
      const br = b.getBoundingClientRect(), dr = dock.getBoundingClientRect();
      // що стоїть під дошкою в потоці (стрічка попередніх підказок, рядок стану) від висоти рядків не залежить
      let maxB = br.bottom;
      for (const x of m.children) {
        if (x === dockRef.current || x === b) continue;
        const xr = x.getBoundingClientRect();
        if ((xr.width || xr.height) && xr.bottom > maxB) maxB = xr.bottom;
      }
      const below = maxB - br.bottom;
      const free = dr.top - (br.top + scrollY) - 4 * gap - pad - below - 12;
      const dh = `${Math.ceil(dr.height)}px`;
      if (dh !== lastDock) { lastDock = dh; m.style.setProperty('--cn-dock', dh); }
      setRow(Math.max(ROW_FLOOR, Math.floor(free / 5)));
    };
    fit();
    // перший вимір буває до шрифтів і до того, як док набрав висоту: ще раз наступним кадром і коли шрифти готові
    const raf = requestAnimationFrame(fit);
    document.fonts?.ready.then(fit);
    const ro = new ResizeObserver(fit);
    if (mainRef.current) ro.observe(mainRef.current);
    if (dockRef.current) ro.observe(dockRef.current);
    addEventListener('resize', fit);
    return () => { dead = true; cancelAnimationFrame(raf); ro.disconnect(); removeEventListener('resize', fit); };
  }, [docked]);

  // смуга десктопа одна для композера й читання: чип · слово · число · хто · спроби. Хто підказує й «Спроби», що не влізли поруч
  // зі словом, переходять рядком нижче (flex-wrap, codenames.css); роздільник перед ними тоді зайвий. Роздільник абсолютний
  // і місця не займає, тож is-wrap розкладки не міняє і вимір не ходить по колу
  const clueRef = useRef<HTMLDivElement>(null);
  const [wrap, setWrap] = useState(false);
  const fitWrap = useRef(() => {});
  fitWrap.current = () => {
    const el = clueRef.current, side = el?.querySelector<HTMLElement>('.clue__side'), first = el?.firstElementChild as HTMLElement | null;
    setWrap(!!side && !!first && side.offsetTop >= first.offsetTop + first.offsetHeight);
  };
  useLayoutEffect(() => {
    if (phone || over || composing || !clue) return setWrap(false);
    fitWrap.current();
  }, [phone, over, composing, clue?.word, clue?.number, clue?.similar, d.guessesLeft, d.guessesMade, noGuesser, capAway, capM?.name, !!promote, !!fill]);
  useLayoutEffect(() => {
    if (!clueRef.current) return;
    const ro = new ResizeObserver(() => fitWrap.current());
    ro.observe(clueRef.current);
    return () => ro.disconnect();
  }, [phone, over]);   // у підсумках смуги немає, «Ще раз» ставить нову

  // чип перелітає на нову плитку, коли гравець передумав: React ставить новий вузол в іншу плитку, тож FLIP від колишнього прямокутника
  const marksKey = Object.entries(v.marks).sort().map(([k, x]) => `${k}:${x}`).join(',');
  const chips = useRef(new Map<string, { i: number; r: DOMRect }>());
  useLayoutEffect(() => {
    const next = new Map<string, { i: number; r: DOMRect }>();
    const moves: [HTMLElement, DOMRect][] = [];
    for (const el of boardRef.current?.querySelectorAll<HTMLElement>('.marks .av[data-id]') ?? []) {
      const i = Number(el.closest<HTMLElement>('.tile')?.dataset.i), r = el.getBoundingClientRect(), was = chips.current.get(el.dataset.id!);
      if (was && was.i !== i) moves.push([el, was.r]);
      next.set(el.dataset.id!, { i, r });
    }
    chips.current = next;
    for (const [el, from] of moves) flipFrom(el, from, 420);
  }, [marksKey, phone, row]);

  // відкриття як подія: плитка перевертається (CSS, .is-flip), на десктопі очко летить у панель команди. Доки плитка не лягла
  // (і очко не долетіло), обидві команди показують рахунок і точки до відкриття, тож колір ключа не видно наперед; далі новий
  // рахунок прокручується (як .roll кімнати), а нова точка сідає з перельотом (--ease-pop). Лише нове відкриття під час гри того
  // самого сокета: перший знімок, перезавантаження, перепідключення й нова партія не анімуються (сам переворот: flipRun угорі)
  const seen = useRef({ n: reveals, beat: flipBeat, found: v.found, sock, match });
  const [held, setHeld] = useState<View['found'] | null>(null);
  const [landed, setLanded] = useState<{ key: Team; n: number } | null>(null);
  const flight = useRef<{ anims: Animation[]; fly: HTMLElement | null; timers: ReturnType<typeof setTimeout>[] }>({ anims: [], fly: null, timers: [] });
  const stopRun = () => {
    const r = flight.current;
    for (const a of r.anims) a.cancel();
    r.fly?.remove();
    for (const t of r.timers) clearTimeout(t);
    flight.current = { anims: [], fly: null, timers: [] };
  };
  // відкриття одразу в кінцевому стані: інша ширина перебудувала дошку й рахунок, увімкнули reduced motion, реванш чи перепідключення
  const settle = () => {
    stopRun();
    setHeld(null);
    setLanded(null);
    unflip();
  };
  useEffect(() => stopRun, []);
  const env = useRef({ phone, reduce });
  useLayoutEffect(() => {
    if (env.current.phone === phone && env.current.reduce === reduce) return;
    env.current = { phone, reduce };
    settle();
  }, [phone, reduce]);
  useLayoutEffect(() => {
    const was = seen.current;
    seen.current = { n: reveals, beat: flipBeat, found: v.found, sock, match };
    // перепідключення чи нова партія посеред відкриття: кінцевий стан одразу, навіть коли відкриттів стільки ж
    if (sock !== was.sock || match !== was.match) return settle();
    if (reveals === was.n) return;
    if (reveals < was.n || last === null || flipBeat === was.beat) return settle();
    stopRun();
    setLanded(null);
    const key = v.board[last].key, tileEl = tileAt(last);
    // без руху (reduced motion) плитка не перевертається: ключ і рахунок одразу
    if (!tileEl || reduce || !motion(1)) {
      play(key === 'x' ? 'stamp' : 'snap');
      return settle();
    }
    const r = flight.current;
    const LAND = 560, FLY = 520;   // LAND: плитка лягла (.is-flip у codenames.css)
    // звук (audio.ts): плитка клацає, щойно перевертається; чорна б’є штампом, коли лягла, бо раніше звук видав би її колір
    play('snap');
    if (key === 'x') r.timers.push(setTimeout(() => play('stamp'), LAND));
    // запобіжник: кінець перевороту приходить подією animationend (прихована вкладка її затримує), а ключ у тексті й хід чекають на нього.
    // У видимій вкладці під навантаженням кадри спізнюються, а годинник анімації рушає з першого кадру, не з коміту: запобіжник
    // чекає, скільки переворотові лишилось за його власним часом. Коли час вийшов, animationend прийде в найближчому кадрі
    // (події анімацій кадр розсилає раніше за колбеки rAF), тож запобіжник закінчує в rAF і не обриває переворот перед подією
    const hero = cssMs(cssVar('--d-hero')) ?? 640;
    const guard = (ms: number) => r.timers.push(setTimeout(() => {
      if (document.hidden) return unflip(flipBeat);
      const a = tileAt(last)?.getAnimations().find((x) => (x as CSSAnimation).animationName === 'cn-flip');
      const left = a && a.playState !== 'finished' ? hero - Number(a.currentTime ?? 0) : 0;
      if (left > 0) guard(left + 200);
      else requestAnimationFrame(() => unflip(flipBeat));
    }, ms));
    guard(hero + 200);
    if (key !== 'a' && key !== 'b') return setHeld(null);
    setHeld(was.found);
    const at = phone ? LAND : LAND + FLY;
    r.timers.push(setTimeout(() => {
      setHeld(null);
      setLanded({ key, n: v.found[key] });
    }, at));
    // на телефоні рахунок унизу, під дошкою: летіти нема куди, піп просто наповнюється. Ціль: порожня точка, що зараз наповниться
    const pip = !phone && mainRef.current?.querySelector<HTMLElement>(`.team--${key} .score__d`);
    if (!pip) return;
    const a = tileEl.getBoundingClientRect(), b = pip.getBoundingClientRect();
    const fly = r.fly = document.createElement('i');
    fly.className = `cn-fly is-${key}`;
    Object.assign(fly.style, { left: `${b.left + b.width / 2 - 8}px`, top: `${b.top + b.height / 2 - 8}px`, width: '16px', height: '16px' });
    document.body.append(fly);
    const dx = a.left + a.width / 2 - (b.left + b.width / 2), dy = a.top + a.height / 2 - (b.top + b.height / 2);
    const f = fly.animate([
      { transform: `translate(${dx}px,${dy}px) scale(1.6)`, opacity: 0 },
      { transform: `translate(${dx * 0.5}px,${dy * 0.5 - 60}px) scale(1.2)`, opacity: 1, offset: 0.45 },
      { transform: 'none', opacity: 0 },
    ], { duration: FLY, delay: LAND, easing: cssVar('--ease-in-out'), fill: 'backwards' });
    f.onfinish = () => fly.remove();
    r.anims.push(f);
  }, [reveals, sock, match]);
  // плитка лягла: новий рахунок прокручується, нова точка сідає
  useLayoutEffect(() => {
    if (!landed) return;
    const panel = mainRef.current?.querySelector(`.team--${landed.key}`), slow = cssMs(cssVar('--d-slow')) ?? 420;
    const score = panel?.querySelector('.score__d');
    if (score) flight.current.anims.push(score.animate([{ opacity: 0, translate: '0 .7em' }, { opacity: 1, translate: '0 0' }], { duration: slow, easing: cssVar('--ease-out') }));
  }, [landed]);
  const found = held ?? v.found;

  // дошка одним Tab-зупином (spec 4.10): roving tabindex, стрілки по сітці, Space ставить чип чи задумує (рідний click кнопки),
  // Enter на своїй позначеній плитці відкриває її
  const [cur, setCur] = useState<number | null>(null);
  const firstShut = v.board.findIndex((t) => t.by === null);
  const stop = cur ?? mine ?? (firstShut < 0 ? 0 : firstShut);
  const flip = flipOn(v, flipping);
  const onBoardKey = (e: KeyEv<HTMLDivElement>) => {
    const i = Number((e.target as HTMLElement).dataset.i);
    if (Number.isNaN(i) || e.nativeEvent.isComposing) return;
    // з модифікаторами дошка не ходить і не відкриває (Alt+← це «Назад» браузера); Enter з ними й рідного кліку не робить
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) {
      if (e.key === 'Enter') e.preventDefault();
      return;
    }
    if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      const n = gridStep(i, e.key);
      if (n !== null) tileAt(n)?.focus();
    } else if (e.key === 'Enter' && (e.repeat || (guessing && i === mine))) {
      e.preventDefault();
      if (!e.repeat) doReveal();
    }
  };

  // десктоп: слова великими в Unbounded, тож найширше слово рахуємо його метриками (з запасом на цілі пікселі гліфів)
  const maxEmD = useMemo(
    () => (phone ? 0 : Math.ceil(Math.max(...v.board.map((t) => upperEm(t.word) + [...t.word].length * 0.25 / 14)) * 1000) / 1000),
    [v.board, phone],
  );
  const hasKeyA = useMemo(() => v.board.some((t) => t.by === null && t.key === 'a'), [v.board]);
  const board = (
    <div className={`cn-board is-${team}${row !== null && row < ROW_TIGHT ? ' is-tight' : ''}${hasKeyA ? ' has-key' : ''}${sink ? ' is-sink' : ''}`} role="group" aria-label={S.cnBoard} ref={boardRef}
      style={{ '--max-em': String(v.maxEm || 1), ...(!phone && { '--max-em-d': String(maxEmD) }), ...(row !== null && { '--row-fit': `${row}px` }), ...(wave.length > 0 && { '--wave-at': `${wv.at}ms` }), ...(sink && { '--land-at': `${LAND_AT}ms` }) } as CSSProperties} onKeyDown={onBoardKey}>
      {v.board.map((t, i) => {
        const marks = marksOn(v, i, me).map(who).filter((m) => m !== undefined);
        const cap = phone ? 2 : 3;   // до 3 чипів (на телефоні 2), а коли більше, останнє місце бере «+N»
        const shown = marks.length > cap ? marks.slice(0, cap - 1) : marks;
        const waving = wave.includes(i);
        const state = i === flip ? S.cnOpen : t.by !== null ? `${S.cnOpen}, ${S.cnKey[t.key ?? 'n']}` : t.key ? `${S.cnClosed}, ${S.cnKey[t.key]}` : S.cnClosed;
        return (
          // aria-disabled, а не disabled: вимкнена кнопка випадає з фокуса, і стрілки спотикались би об відкриті плитки
          <button key={i} type="button" className={`${tileClass(v, i, me, { mine, targets: composing ? targets : [], last, all: agreed })}${i === flip ? ' is-flip' : ''}${waving ? ' is-wave' : ''}${spotted.includes(i) ? ' is-spot' : ''}`}
            style={waving ? { '--d': Math.floor(i / 5) + (i % 5) } as CSSProperties : undefined}
            aria-disabled={t.by !== null || !(composing || guessing) || undefined} onClick={() => onTile(i)}
            data-i={i} tabIndex={i === stop ? 0 : -1} onFocus={() => setCur(i)}
            data-w={i === flip || waving ? tileWord(t.word) : undefined} onAnimationEnd={(e) => e.animationName === 'cn-flip' && i === flipping && unflip(fr.n)}
            aria-pressed={composing ? targets.includes(i) : guessing ? mine === i : undefined}
            aria-label={`${tileWord(t.word)}, ${state}${marks.length ? `, ${S.cnPropose}: ${marks.map((m) => m.name).join(', ')}` : ''}`}>
            <span className="tile__w">{tileWord(t.word)}</span>
            {t.key && <Mark k={t.key} />}
            {((composing && targets.includes(i)) || spotted.includes(i)) && <span className="tile__pin" aria-hidden="true"><i className="i i-check" /></span>}
            {shown.length > 0 && <span className="marks" aria-hidden="true">
              {shown.map((m) => <Av key={m.id} m={m} me={m.id === me} id />)}
              {marks.length > shown.length && <span className="marks__more">+{marks.length - shown.length}</span>}
            </span>}
          </button>
        );
      })}
      {/* рамка дошки для переходу між екранами: летить вона, а не плитки (ім’я на дошці відрізало б їх від натисків); останньою, бо tileAt рахує дітей */}
      <i className="cn-board__vt" aria-hidden="true" />
    </div>
  );

  const lastBy = last !== null ? who(v.board[last].by ?? undefined) : undefined;
  // скрінрідер (spec 4.10: команди не лише кольором): події (чия плитка, чий тепер хід) окремою live-ділянкою cn-say,
  // а останнє відкриття лишається читабельним рядком логу з ключем, хоч би що потім казала смуга
  // ключ плитки, що ще перевертається, і хід після неї текст не називає (як і рахунок): скрінрідер чує їх, коли вона лягла,
  // навіть коли за переворот лог пішов далі (нова підказка): відкриття, побачене тут, і останній хід після нього (revealNews).
  // Наступний знімок після того, як плитка лягла, знову з хвоста логу (news): нова підказка подій для скрінрідера не має
  const nw = fr.card !== null && fr.card === last && fr.match === match && tail <= fr.upto ? revealNews(v, last) : news(v);
  const nwBy = nw.card !== null ? who(v.board[nw.card].by ?? undefined) : undefined;
  const say = over || flipLive ? '' : [
    nw.card !== null && S.cnSay(tileWord(v.board[nw.card].word), S.cnKey[v.board[nw.card].key ?? 'n'], nwBy?.name),
    nw.turn && S.cnTurn[nw.turn],
  ].filter(Boolean).join('. ');
  const sayEl = <p className="sr-only cn-say" role="status">{say}</p>;
  // на телефоні й дотиковому екрані повідомлення композера живе під полем підказки, над клавіатурою; тут лише лог і відмови.
  // Відмови й композер оголошує свій role=status; лог стоїть поза ним, тож не перечитується з кожним знімком
  // у підсумках відмови (свої й оболонки) живуть в аркуші, біля кнопок, що їх дали
  const text = over ? null : c.notice ?? (composing && !phone && !coarse ? cmpMsg : err ?? hostMsg ?? null);
  const line: ReactNode = <>
    {text === null && last !== null && (
      <span className="log">{S.cnRevealed} <b>{upper(v.board[last].word)}</b>{last !== flip && <span className="sr-only">, {S.cnKey[v.board[last].key ?? 'n']}</span>} · {lastBy && <><Av m={lastBy} /><span className="log__n"><Nick name={lastBy.name} /></span></>}</span>
    )}
    <span className="log__live" role="status">{text}</span>
  </>;
  const msg = <p className={`m-clue__msg${cmpBad ? ' is-bad' : ''}`} role="status">{cmpMsg}</p>;

  // «Завершити хід» з’являється після першого відкриття (правило NEED_FIRST_GUESS): вимкнена кнопка без причини лише плутала
  const canEnd = d.guessesMade > 0;
  const endTurn = (
    <button className={`btn btn--secondary${endOff ? ' is-off' : ''}`} type="button" aria-disabled={endOff || undefined} aria-keyshortcuts="E"
      onClick={doEnd}>{S.cnEndTurn}</button>
  );
  // згода: замість галочки стос тих, хто погодився (до трьох), і один імпульс кнопки; відкриває все одно людина.
  // У доці телефона стос не влазить поруч зі словом, там лишаються кільце на плитці й імпульс
  const all = agreed !== null && agreed === mine;
  const stack = all && <span className="cn-stack" aria-hidden="true">{guessers.slice(0, 3).flatMap((p) => who(p) ?? []).map((m) => <Av key={m.id} m={m} />)}</span>;
  const reveal = (
    <button className={`btn btn--primary cn-rev${revOff ? ' is-off' : ''}${all ? ' is-all' : ''}`} type="button" aria-disabled={revOff || undefined}
      onClick={doReveal}>
      {mine !== null ? <>{!phone && stack}{S.cnReveal} {upper(v.board[mine].word)}</> : S.cnReveal}
    </button>
  );
  const sendBtn = <button className={`btn btn--primary${!similar ? ' is-send' : ''}`} type="button" disabled={!ready} onClick={send}>{!similar && <i className="i i-send" />}{similar ? S.cnSendAnyway : S.cnSend}</button>;

  const wordInput = (
    <input className="field cmp__word" value={word} placeholder={S.cnClueWord} aria-label={S.cnClueWord} maxLength={24} autoComplete="off" spellCheck={false}
      enterKeyHint="send" onChange={(e) => { setWord(e.target.value); setClueErr(null); setWarned(false); }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return;
        if (similar && !warned) return setWarned(true);   // «Все одно надіслати» за клавіатурою не видно: другий Enter
        void send();
      }} />
  );
  // ряд чисел (макет captain): шість поспіль, далі 0 і ∞. Вікно 1…6 зсувається до 4…9, коли число дійшло до краю (задумані плитки
  // чи тап по останньому): ряд не росте й не забирає місце в поля підказки на 1280
  const top = typeof n === 'number' ? Math.min(9, Math.max(6, n + 1)) : 6;
  const numBtn = (x: Num) => (
    <button key={x} type="button" className={n === x ? 'clue__n is-on' : undefined} aria-pressed={n === x} aria-label={x === 'inf' ? S.cnNoLimit : undefined} onClick={() => setManual(x)}>
      {x === 'inf' ? <i className="i i-inf" /> : x}
    </button>
  );
  const stepper = (
    <span className="cmp__num num" role="group" aria-label={S.cnNumber}>
      {Array.from({ length: 6 }, (_, i) => numBtn(top - 5 + i))}<span className="cmp__gap" />{numBtn(0)}{numBtn('inf')}
    </span>
  );

  const triesEl = (() => {
    const tr = tries(d);
    return tr
      ? <span className="tries" role="img" aria-label={S.cnTriesAria(tr.left, tr.total)}>{S.cnLeft} <b>{tr.left}</b> <span className="tries__w">{S.cnTryWord(tr.left)}</span></span>
      : <span className="tries" role="img" aria-label={S.cnNoLimit}><b>∞</b></span>;
  })();
  // хто підказує: фішка з оком; нікого: чого бракує (В14); не на зв’язку: так і кажемо, бо хід стоїть
  const from = (wait: boolean) => !capM
    ? <span className="clue__from"><span>{S.cnNeedCaptain}</span></span>
    : (
      <span className={`clue__from${capAway ? ' is-away' : ''}`}>
        <Badged m={capM} capt />
        <span><small>{capAway ? `${S.cnGives} · ${S.cnAway}` : S.cnGives}</small>{capM.name}</span>
        {wait && !capAway && <i className="spark spark--load" aria-hidden="true" />}
      </span>
    );
  const clueWord = clue && <span className="clue__word" style={{ '--len': [...clue.word].length } as CSSProperties}>{clue.word}</span>;
  const clueN = clue && <span className="clue__n" role="img" aria-label={clue.number === 'inf' ? '∞' : S.cnWords(clue.number)}>{num(clue.number)}</span>;
  // відлік стоїть на часі знімка, який видно (d): поки плитка перевертається, це ще старий хід
  const chip = !over && <span className={`chip chip--solid-${team} turn`}><b>{S.cnTurn[team]}</b>{d.deadline !== null && <Countdown deadline={d.deadline} skew={c.skew} />}</span>;
  const sim = clue && <Sim w={clue.similar} />;
  const past = useMemo(() => history(d), [d]);
  const pastA = useMemo(() => past.filter((p) => p.team === 'a'), [past]);
  const pastB = useMemo(() => past.filter((p) => p.team === 'b'), [past]);
  const call = callClass(c.glow);

  const score = (t: Team) => (
    <span className="score__n" role="img" aria-label={S.cnLeftOf(v.total[t] - found[t], v.total[t])}><small>{S.cnLeft}</small><span className="score__d">{v.total[t] - found[t]}</span></span>
  );
  if (phone) {
    const acts = composing ? sendBtn : guessing ? <>{canEnd && endTurn}{reveal}</> : null;
    return (
      <>
        <main className={`cn-m${over ? '' : ' has-dock'}${fx}`} {...root} ref={mainRef}>
          <h1 className="sr-only" tabIndex={-1}>{GAMES.codenames.title}</h1>
          {chip}
          <div className="m-teams">
            {TEAMS.map((t) => {
              // до 3 місць: той, хто підказує, я, далі «+N»; склад цілком на десктопі й у підсумках
              const ids = teamOf(v, t).sort((x, y) => Number(v.seats[y]?.role === 'captain') - Number(v.seats[x]?.role === 'captain') || Number(y === me) - Number(x === me));
              const shown = ids.length > 3 ? ids.slice(0, 2) : ids;
              return (
                <section key={t} className={`team team--${t} m-team${!over && t === team ? ' is-turn' : ''}`} aria-label={S.cnTeam[t]}>
                  <span className="team__name"><span>{S.cnTeam[t]}</span></span>
                  {score(t)}
                  <span className="ppl">
                    {shown.map((p) => {
                      const m = who(p), av = m && <Badged key={p} m={m} me={p === me} capt={v.seats[p]?.role === 'captain'} sm label={!c.pick || !menuable(room, me, p)} vt={!over} />;
                      // той, хто керує: фішка відкриває меню гравця (передати керування, прибрати) і посеред партії на телефоні
                      return m && c.pick && menuable(room, me, p)
                        ? <button key={p} className="ppl__b" type="button" aria-haspopup="dialog" aria-label={S.cnPlayerMenu(m.name)} onClick={(e) => c.pick!(p, anchorOf(e.currentTarget))}>{av}</button>
                        : av;
                    })}
                    {shown.length < ids.length && <span className="count">+{ids.length - shown.length}</span>}
                  </span>
                </section>
              );
            })}
          </div>
          {board}
          {past.length > 0 && (
            <ol className="m-hist" aria-label={S.cnPrevClues}>
              {[...past].reverse().map((p) => <li key={p.i} className={`is-${p.team}${spot === p.i ? ' is-spot' : ''}`}>{over && (v.clues[p.i]?.targets?.length ?? 0) > 0
                ? <button type="button" aria-pressed={spot === p.i} onClick={() => toggleSpot(p.i)}>{p.word}<b>{num(p.number)}</b><Sim w={p.similar} /></button>
                : <>{p.word}<b>{num(p.number)}</b><Sim w={p.similar} /></>}</li>)}
            </ol>
          )}
          <p className={`m-log${text ? '' : ' is-empty'}`}>{line}</p>
          {sayEl}
          {!over && <div className="dock cn-dock" ref={dockRef}><div className="cn-dock__in">
            <section className={`m-clue is-${team}${clue && [...clue.word].length > 7 ? ' is-long' : ''}${call}`} aria-label={S.cnClues} aria-live="polite">
              {composing ? <><span className="m-clue__main">{wordInput}</span>{stepper}{msg}{fill}</>
                : clue ? <><span className="m-clue__main has-word">{from(false)}{clueWord}{clueN}{lack || triesEl}</span>{sim}{fill}</>
                : <span className="m-clue__main">{from(true)}{lack}{promote}{fill}</span>}
            </section>
            {acts && <div className="cn-acts">{acts}</div>}
          </div></div>}
        </main>
        {over && <Results {...c} {...sheet} />}
      </>
    );
  }

  return (
    <>
      <main className={`cn${fx}`} {...root} ref={mainRef}>
        <h1 className="sr-only" tabIndex={-1}>{GAMES.codenames.title}</h1>
        {sayEl}
        {chip}
        <Panel t="a" v={d} me={me} room={room} left={v.total.a - found.a} total={v.total.a} pick={c.pick} spot={spot} onSpot={over ? toggleSpot : undefined} past={pastA} />
        <section className="table">
          {board}
          {/* док під полем: тут той, хто підказує, пише підказку, решта її читає; праворуч дії ходу */}
          <div className={`cn-bar${!over && composing ? ' is-cmp' : ''}`}>
            {!over && <div className={`clue is-${team}${wrap ? ' is-wrap' : ''}${composing ? ' is-cmp' : ''}${!composing && clue ? ' has-word' : ''}${!composing && clue?.similar ? ' has-sim' : ''}${call}`} aria-live="polite" ref={clueRef}>
              {composing ? <>{wordInput}{stepper}{coarse && msg}{fill}</>
                : clue ? <>{clueWord}{clueN}{sim}<span className="clue__side">{from(false)}{lack || triesEl}</span>{fill}</>
                : <>{from(true)}{promote}{lack}{fill}</>}
            </div>}
            <div className="foot">
              <span className={`foot__log${composing && !coarse && cmpBad ? ' is-bad' : ''}`}>{line}</span>
              {composing ? sendBtn : guessing && <>{canEnd && endTurn}{reveal}</>}
            </div>
          </div>
        </section>
        <Panel t="b" v={d} me={me} room={room} left={v.total.b - found.b} total={v.total.b} pick={c.pick} spot={spot} onSpot={over ? toggleSpot : undefined} past={pastB} />
      </main>
      {over && <Results {...c} {...sheet} />}
    </>
  );
}

const Panel = memo(function Panel({ t, v, me, room, left, total, pick, spot, onSpot, past }: { t: Team; v: View; me: UserId; room: RoomView; left: number; total: number; pick?: (id: UserId, at: Anchor) => void; spot: number | null; onSpot?: (i: number) => void; past: Past[] }) {
  const ids = teamOf(v, t);
  const byId = new Map(room.members.map((m) => [m.id, m]));
  return (
    <aside className={`team team--${t}${v.phase !== 'over' && v.team === t ? ' is-turn' : ''}`} aria-label={S.cnTeam[t]}>
      <div className="team__head"><span className="team__name">{S.cnTeam[t]}</span></div>
      <div className="score">
        <span className="score__n" role="img" aria-label={S.cnLeftOf(left, total)}><small>{S.cnLeft}</small><span className="score__d">{left}</span></span>
      </div>
      <ul className="roster" aria-label={S.cnRoster}>
        {ids.map((p) => {
          const m = byId.get(p);
          const inner = <><Badged m={m!} me={p === me} host={p === room.hostId} capt={v.seats[p]?.role === 'captain'} vt={v.phase !== 'over'} /><span className="roster__n">{m && <Nick name={m.name} />}</span></>;
          const liCls = `${p === me ? 'is-me' : ''}${m && !m.online ? ' is-away' : ''}`.trim() || undefined;
          // той, хто керує: меню гравця (передати керування, прибрати) від його місця в рейці
          return m && <li key={p} className={liCls} data-c={m.avatar.c} data-pat={m.avatar.p === 'solid' ? undefined : m.avatar.p}>{pick && menuable(room, me, p)
            ? <button className="roster__b" type="button" aria-haspopup="dialog" aria-label={S.cnPlayerMenu(m.name)} onClick={(e) => pick(p, anchorOf(e.currentTarget))}>{inner}</button>
            : inner}</li>;
        })}
      </ul>
      <div className={past.length ? 'history' : 'history is-empty'}>
        <ol aria-label={S.cnClues}>
          {past.map((p) => (
            <li key={p.i} className={spot === p.i ? 'is-spot' : undefined}>
              {/* розбір після партії: тап по підказці показує на полі, які слова було задумано */}
              {onSpot && (v.clues[p.i]?.targets?.length ?? 0) > 0
                ? <button className="history__c" type="button" aria-pressed={spot === p.i} onClick={() => onSpot(p.i)}>{p.word}<span>{num(p.number)}</span><Sim w={p.similar} /></button>
                : <span className="history__c">{p.word}<span>{num(p.number)}</span><Sim w={p.similar} /></span>}
              {p.cards.length > 0 && <span className="words">{p.cards.map((k) => <span key={k} className={`w is-${v.board[k].key}`}>{v.board[k].word}</span>)}</span>}
            </li>
          ))}
        </ol>
      </div>
    </aside>
  );
});

/** Підсумки (08) аркушем знизу над живою дошкою: не модальні, тож дошку з ключем видно й читається; ручка згортає аркуш до рядка
 *  «Перемога · Сині · 9 з 9» і розгортає назад. Дії лише в того, хто керує (spec 2.7): «Ще раз» головна, «У кімнату» закриває
 *  сесію для всіх; решта бачить, хто вирішує, а на кімнату дивиться через «←» шапки. live: кінець прийшов наживо (рух у Play);
 *  rise: аркуш виїжджає й переможці сідають самі (без переходу між екранами, що несе аватари); at: коли аркуш на місці. */
function Results({ v, room, me, act, who, sealed, err, notice, endSession, live, rise, at, fly }: Ctx & { endSession: () => void; live: boolean; rise: boolean; at: number; fly: boolean }) {
  // фокус на заголовок аркуша й далі в порядку сторінки: модальності немає, дошка під аркушем жива
  const head = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => { head.current?.focus({ preventScroll: true }); }, []);
  const [folded, setFolded] = useState(false);
  // підсумки це знімок кінця партії: хто вийшов з кімнати після нього, лишається тут з тим, що було видно
  const seen = useRef(new Map<UserId, MemberView>());
  for (const m of room.members) seen.current.set(m.id, m);
  const whom = (p: UserId) => who(p) ?? seen.current.get(p);
  const o = v.over;
  if (!o) return null;
  const w = o.winner;
  const isHost = room.hostId === me, host = who(room.hostId);
  // лише ті, хто грав партію: хто прийшов на підсумки, уже сидить до «Ще раз», але +1 не має.
  // Команда з o.teams, а не з місць: місце того, хто вийшов, прибирає leave. Старі сесії без players і teams беруть місця
  const team = (p: UserId) => o.teams?.[p] ?? v.seats[p]?.team;
  const of = (t: Team) => [...new Set([...teamOf(v, t), ...(o.players ?? [])])].filter((p) => team(p) === t && (o.players?.includes(p) ?? true));
  const winners = w ? of(w) : [];
  const rest = w ? of(other(w)) : TEAMS.flatMap(of);
  const score = (t: Team) => `${v.found[t]} ${S.cnOf(v.total[t])}`;
  // рахунок команди не рветься між рядками на 320: «Сині 0 з» і «9» окремо
  const seg = (t: Team) => <span className="nw">{S.cnTeam[t]} {score(t)}</span>;
  const reason = o.reason === 'black' || o.reason === 'gift' ? `${S.cnReason[o.reason]} · ` : '';
  // згорнутий аркуш: один рядок над дошкою; він же ім’я ручки для скрінрідера (стан у aria-expanded)
  const line = w ? `${S.cnWin} · ${S.cnTeam[w]} · ${score(w)}` : `${S.cnOver} · ${S.cnTeam.a} ${score('a')} · ${S.cnTeam.b} ${score('b')}`;
  // відкриття, що закінчило партію: слово, ключ і хто відкрив для скрінрідера одним описом аркуша (на дошці воно щойно перевернулось).
  // Вирішальний хід над переможцями показує те саме з підказкою; сам рядок прихований
  const fin = o.reason === 'ended' ? null : lastReveal(v);
  const finTile = fin === null ? null : v.board[fin];
  const move = decisive(v), clue = move?.clue;
  const finSay = finTile && [clue && S.cnClueAria(whom(clue.by)?.name ?? '', clue.word, num(clue.number)),
    S.cnSay(tileWord(finTile.word), S.cnKey[finTile.key ?? 'n'], whom(finTile.by ?? '')?.name)].filter(Boolean).join('. ');
  // серія з історії вечора: партія, що щойно скінчилась, у ній уже є (сервер пише її в мить over)
  const streak = streaks(room.evening);
  // sealed: аркуш у дереві гри, тож inert предка його вже запечатує; атрибут тут для певності, як у панелі слів
  return (
    <dialog open className={`res glass${folded ? ' is-folded' : ''}${live ? ' is-live' : ''}${rise ? ' is-rise' : ''}`} style={{ '--res-at': `${at}ms` } as CSSProperties} inert={sealed}
      aria-labelledby="cn-res" aria-describedby={finSay ? 'cn-res-fin' : undefined}>
      <button className="res__handle" type="button" aria-expanded={!folded} aria-controls="cn-res-in" onClick={() => setFolded((f) => !f)}>
        <i className="res__grip" aria-hidden="true" />
        <span className="t-label res__lab" aria-hidden="true">{w ? S.cnWin : S.cnOver}</span>
        <span className="res__line">{line}</span>
      </button>
      <div className="res__in" id="cn-res-in" inert={folded}>
        <div className="res__body">
          <div className="res__top">
            <h1 className={`res__t${w ? ` is-${w}` : ''}`} id="cn-res" tabIndex={-1} ref={head}>{w ? S.cnTeam[w] : S.cnNoWinner}</h1>
            {finSay && <p className="sr-only" id="cn-res-fin">{finSay}</p>}
            <p className="res__s">{w
              ? <>{reason}<b className="nw">{score(w)}</b> · {seg(other(w))}</>
              : <>{seg('a')} · {seg('b')}</>}</p>
          </div>
          {move && <Decisive move={move} v={v} whom={whom} />}
          {w && winners.length > 0 && (
            <ul className={`res__win is-${w}`} aria-label={S.cnTeam[w]}>
              {winners.map((p, i) => {
                const m = whom(p);
                return m && (
                  <li key={p} className={p === me ? 'is-me' : undefined} style={{ '--i': i } as CSSProperties} data-c={m.avatar.c} data-pat={m.avatar.p === 'solid' ? undefined : m.avatar.p}>
                    {(streak[p] ?? 0) >= 2 && <span className="streak" role="img" aria-label={S.streakN(streak[p])}><i className="i i-flame" />{streak[p]}</span>}
                    <Badged m={m} me={p === me} host={p === room.hostId} capt={v.seats[p]?.role === 'captain'} vt={fly} />
                    <span className="res__n"><Nick name={m.name} /></span>
                    <span className="res__w" role="img" aria-label={`+1, ${S.winsN(m.wins)}`}><span className="delta">+1</span><span className="res__cup"><i className="i i-cup" /><span className="res__cn">{m.wins}</span></span></span>
                  </li>
                );
              })}
            </ul>
          )}
          {rest.length > 0 && (
            <div className="res__rest">
              {rest.map((p) => {
                const m = whom(p);
                return m && <span key={p} className="who"><Av m={m} me={p === me} vt={fly} /><span className="who__n"><Nick name={m.name} /></span><span className="cup" role="img" aria-label={S.winsN(m.wins)}><i className="i i-cup" />{m.wins}</span></span>;
              })}
            </div>
          )}
        </div>
        <div className="res__foot">
          {/* відмова «Ще раз» чи «У кімнату» (без зв’язку, без відповіді): тут, біля кнопок, а не під аркушем */}
          <p className="res__msg" role="status">{err ?? notice}</p>
          <div className="res__cta">
            {isHost
              ? <>
                  {/* місця ті самі, що в 08 і доці гри: другорядна ліворуч, головна праворуч */}
                  <button className="btn btn--secondary btn--lg" type="button" onClick={() => act({ type: 'toSetup' })}>{S.cnChange}</button>
                  <button className="btn btn--primary btn--lg" type="button" onClick={() => act({ type: 'rematch' })}><i className="i i-play" />{S.cnAgain}</button>
                </>
              : host && <span className="hold res__hold"><Badged m={host} host /><span className="hold__t">{S.cnDecides(host.name)}</span></span>}
          </div>
        </div>
      </div>
    </dialog>
  );
}

/** Вирішальний хід над переможцями: підказка з аватаром того, хто її дав, плитка останнього відкриття, що перевертається
 *  в колір ключа (чорна, якщо програш через чорну картку), і хто відкрив. Лише картинка: скрінрідер чує це в описі аркуша (finSay). */
function Decisive({ move, v, whom }: { move: NonNullable<ReturnType<typeof decisive>>; v: View; whom: (p: UserId) => MemberView | undefined }) {
  const tile = v.board[move.card], key = tile.key ?? 'n', c = move.clue, capt = c && whom(c.by), by = whom(move.by);
  return (
    <div className="res__move" aria-hidden="true">
      {c && (
        <span className={`res__clue is-${c.team}`}>
          {capt && <Av m={capt} />}<span className="res__cw" style={{ '--len': [...c.word].length } as CSSProperties}>{upper(c.word)}</span><b>{num(c.number)}</b>
        </span>
      )}
      {c && <i className="i i-back res__arr" />}
      <span className="res__card">
        <span className="res__flip">
          <span className="res__face">{upper(tile.word)}</span>
          <span className={`res__face res__key is-${key}`}>{upper(tile.word)}</span>
        </span>
      </span>
      {by && <span className="res__by"><Av m={by} /><span className="res__byn"><Nick name={by.name} /></span></span>}
    </div>
  );
}
