// Оболонка кімнати (spec v2 1.5, 2.6–2.9, 3.1): шапка з капсулою завжди, під нею кімната або гра поточної сесії.
// Екран вирішує room.state: session === null означає кімнату, інакше гру; «← Кімната» може лише подивитися на кімнату поверх сесії
// (у кожного, і в того, хто керує), а нова сесія, нова партія чи вихід з підсумків повертають у гру (store.ts unpeek).
import { Component, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { GameId } from '../games/meta.ts';
import type { UserId } from '../shared/protocol.ts';
import { useShown, useTab, useTurnSignal, useWakeLock } from '../shared/attention.ts';
import { rulesTurn } from '../shared/rules.ts';
import { isMuted, setMuted } from '../shared/audio.ts';
import { keyAction } from '../shared/keys.ts';
import { S } from '../shared/strings/index.ts';
import { Bar, HostMenu, MBar, PlayerMenu } from './Capsule.tsx';
import { ChatPanel, StatusFx, TableFx } from './Chat.tsx';
import type { HostAction } from './game-props.ts';
import { endKey, latch } from './end-notice.ts';
import { actorOf, endScope, gameView, hostActionsOf, playerActionsOf, reload, sinceTap, statusOf, turnOf } from './games.ts';
import { send } from './net.ts';
import { ProfileSheet, ProfileStep } from './Profile.tsx';
import { clearFlights } from '../shared/flip.ts';
import { drop } from '../shared/fly.ts';
import { get, set, useStore, watch, type State } from './store.ts';
import { PHONE, cls, useMedia, type Anchor } from './ui.tsx';

const sendGame = (a: unknown) => send({ t: 'game.action', a });

/** «← Кімната» гри й «У кімнату» гостя в підсумках: лише подивитися на кімнату, сесія триває в усіх. Закриває сесію той, хто керує,
 *  меню корони чи «У кімнату» своїх підсумків (endSession), а не ця стрілка: випадковий тап у лобі не розганяє всіх. */
function backToRoom() {
  const s = get().room?.session;
  if (s) set({ peek: s.id });
}
const toGame = () => set({ peek: null });

/** Завершення з меню корони чи «У кімнату» підсумків: меню на ту мить уже закрите, тож відмову (без зв’язку, без ack за 5 с, від’ємний
 *  ack) гра показує своїм рядком стану, як відмови власних дій (GameProps.notice), а поверх кімнати рядок під пігулкою живої гри (Cta).
 *  Відмова прив’язана до контексту в мить надсилання (end-notice.ts): лише останній запит, і перша ж зміна сесії, фази, того, хто
 *  керує, чи scope пункту завершення (хід, партія) гасить її назавжди; кожен стан стору, не лише показаний. Живе 3 с, як відмова
 *  дії в грі. Жодного діалогу з асинхронного колбека. */
function useEndNotice(): [string | null, (msg: HostAction['msg']) => void] {
  const [text, setText] = useState<string | null>(null);
  const cur = useRef<ReturnType<typeof latch> | null>(null);
  const keyOf = (st: State) => endKey(st, endScope);
  useEffect(() => watch((st) => {
    if (cur.current && !cur.current.see(keyOf(st))) {
      cur.current = null;
      setText(null);
    }
  }), []);
  useEffect(() => {
    if (!text) return;
    const t = setTimeout(() => { setText(null); cur.current = null; }, 3000);
    return () => clearTimeout(t);
  }, [text]);
  const end = useCallback(async (msg: HostAction['msg']) => {
    const k = keyOf(get());
    if (!k) return;
    const l = (cur.current = latch(k));
    setText(null);
    const a = await send(msg);
    if (cur.current !== l || !l.open) return;
    if (a.ok || a.code === 'PHASE' || a.code === 'STALE') return void (cur.current = null);
    setText(a.code === 'OFFLINE' ? S.offline : S.tryAgain);   // засувка лишається: зміна контексту погасить і показану відмову
  }, []);
  return [text, end];
}

const Wait = ({ now }: { now?: boolean }) => <div className={cls('wait', now && 'wait--now')}><i className="spark spark--load" aria-hidden="true" /></div>;
/** Чанк гри не завантажився і автоматичне перезавантаження вже було (чи сховище його не дає): повтор лише жестом людини.
 *  Кнопка, з якої запустили з клавіатури, зникла разом з кімнатою: фокус з body переходить на повтор, а не губиться. */
function Retry() {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const a = document.activeElement;
    if (!a || a === document.body) ref.current?.focus();
  }, []);
  return (
    <div className="wait wait--now wait--retry">
      <i className="spark spark--load" aria-hidden="true" />
      <button className="btn btn--secondary btn--icon" type="button" aria-label={S.retry} ref={ref} onClick={() => void reload()}><i className="i i-retry" /></button>
    </div>
  );
}
/** Чанк гри: після тапу «Грати» знак одразу; рішення фіксується при появі, тож повторний рендер не ховає знак знову на 300 мс. */
function Loading() {
  const [now] = useState(() => sinceTap() < 5000);
  return <Wait now={now} />;
}

/** Помилка в коді гри чи чанк, що не завантажився, не валить шапку: лишається «← Кімната» і повтор. */
class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <Retry /> : this.props.children; }
}

/** Нова сесія чи партія, обрив і повернення зв’язку: недолетілі картки й наліпки прибрано. Стоїть перед грою, тож її власна роздача
 *  (layout-ефект того самого знімка) стартує вже в чистому шарі. */
function Sweep({ k }: { k: string }) {
  useLayoutEffect(() => clearFlights(), [k]);
  return null;
}

const Logo = () => <a className="logo" href="/" aria-label={S.homeAria} />;

export function App() {
  const s = useStore(), phone = useMedia(PHONE);
  const [profile, setProfile] = useState(false), [menu, setMenu] = useState<{ id: UserId; at: Anchor } | null>(null);
  const [crown, setCrown] = useState<Anchor | null>(null);   // меню корони: звідки відкрите
  const [ended, endSession] = useEndNotice();
  const { room, me } = s, session = (me && room?.session) || null;   // сесія лише з профілем: 4001 вимикає увагу й Wake Lock
  // партія чи підсумки на екрані; підготовка це кімната, підгляд («← Кімната») теж
  const inGame = !!session && s.peek !== session.id && (session.view as { phase?: unknown }).phase !== 'setup';

  // заголовок і favicon пише лише цей ефект: мітку «твій хід» чи «кінець» прихованої вкладки ставить гра через attention.ts
  const tab = useTab();
  useEffect(() => {
    document.title = !room || !me ? S.baseTitle : tab === 'turn' ? S.turnTitle : tab === 'over' ? S.overTitle : inGame ? S.gameTitle(session!.game) : S.roomTitle(room.code);
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"][type="image/svg+xml"]');
    const href = tab === 'turn' ? '/favicon-turn.svg' : '/favicon.svg';
    if (icon && icon.getAttribute('href') !== href) icon.setAttribute('href', href);
  }, [room?.code, !me, inGame, session?.game, tab]);
  // плита з головної (shared/fly.ts) не висить над екраном, де дошки не буде: кімната повна, забагато спроб, гра без екрана
  const noBoard = s.full || s.limited || (!!session && !gameView(session.game));
  useEffect(() => { if (noBoard) drop(); }, [noBoard]);
  useWakeLock(!!session && (session.view as { phase?: unknown }).phase !== 'setup');   // екран не гасне лише під час партії
  useTurnSignal(session?.id ?? null, session ? turnOf(session.game, session.view) : null);
  // хід настав, поки людина читає правила: «Твій хід» у шапці шторки (тап закриває)
  const mineNow = useShown(!!session && !!turnOf(session.game, session.view)?.mine);
  useEffect(() => rulesTurn(mineNow), [mineNow]);
  // Кімната ↔ гра: кнопка, що мала фокус, зникла разом з екраном, тож фокус іде на заголовок нового (spec 4.10), а не на body.
  // Підсумки, що відкрились модально, тримають свій фокус; перший лінивий чанк гри може не встигнути, тоді фокус лишається, як був
  const shown = useRef(false);
  useEffect(() => {
    if (!room) return;
    if (!shown.current) return void (shown.current = true);
    const t = requestAnimationFrame(() => {
      const a = document.activeElement;
      if (!a || a === document.body) document.querySelector<HTMLElement>('main.room h1, .play h1')?.focus();
    });
    return () => cancelAnimationFrame(t);
  }, [inGame, !room]);
  // Без зв’язку (і під час рестарту для гри) екран під inert, і браузер скидає фокус на body. Коли печатка знята, фокус
  // повертається туди, де був, а якщо того елемента вже немає чи він досі запечатаний, на заголовок екрана
  const last = useRef<HTMLElement | null>(null), sealed = s.offline || s.restarting, wasSealed = useRef(false);
  useEffect(() => {
    const f = (e: FocusEvent) => { if (e.target instanceof HTMLElement) last.current = e.target; };
    addEventListener('focusin', f);
    return () => removeEventListener('focusin', f);
  }, []);
  useEffect(() => {
    if (sealed) return void (wasSealed.current = true);
    if (!wasSealed.current) return;
    wasSealed.current = false;
    const t = requestAnimationFrame(() => {
      const a = document.activeElement, l = last.current;
      if (a && a !== document.body) return;
      (l?.isConnected && !l.closest('[inert]') && !(l as HTMLButtonElement).disabled ? l : document.querySelector<HTMLElement>('main.room h1, .play h1'))?.focus();
    });
    return () => cancelAnimationFrame(t);
  }, [sealed]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (keyAction(e) === 'sound') setMuted(!isMuted()); };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);

  const openProfile = useCallback(() => setProfile(true), []);
  const endGame = useCallback((game?: GameId) => endSession({ t: 'game.end', game }), [endSession]);
  const host = !!me && room?.hostId === me.id;
  const over = useShown((session?.view as { phase?: unknown } | undefined)?.phase === 'over');   // шапка міняється, коли стіл уже показав кінець
  const pick = useMemo(() => (host ? (id: UserId, at: Anchor) => setMenu({ id, at }) : undefined), [host]);   // меню гравця лише в того, хто керує

  if (s.full) {
    return (
      <div className="app">
        <header className="bar"><a className="logo" href="/" aria-label={S.homeAria} /></header>
        <main className="full"><h1 className="t-h2">{S.roomFull}</h1></main>
      </div>
    );
  }
  if (!me || s.landing) return <ProfileStep retry={<Retry />} />;
  // 4430 до першого знімка: шапки зі смугою зв’язку ще немає, тож причина тут, а net пробує знову за хвилину
  if (!room) return <div className="app"><header className={cls('bar', s.limited && 'has-conn')}><Logo />{s.limited && <p className="conn conn--off is-on" role="status">{S.codeTooMany}</p>}</header>{!s.limited && <Wait />}</div>;

  // сервер тримає підготовку обраної гри завжди; до першого знімка з нею (чи для гри без екрана) знак очікування
  if (!session) return <div className="app"><header className="bar"><Logo /></header><Wait /></div>;

  const online = room.members.filter((m) => m.online);
  const phase = (session.view as { phase?: unknown }).phase;
  const peeking = s.peek === session.id && phase !== 'setup';   // підготовка й так кімната: підглядати нічого
  const playing = phase !== 'setup' && !peeking;                // екран партії чи підсумків: шапка компактна
  const picked = menu ? room.members.find((m) => m.id === menu.id) : undefined;
  // хвилини партії: від її старту (годинник сервера, зведений до клієнта); після кінця стоять на тривалості (matchEndedAt)
  // старт партії невідомий (сесія старої збірки до наступного старту) чи підсумки без кінця: без хвилин, а не число з лобі чи що росте
  const unknownEnd = session.matchEndedAt == null && over;
  const since = peeking && !unknownEnd && session.matchStartedAt != null ? session.matchStartedAt + s.skew : undefined;
  const until = peeking && session.matchEndedAt != null ? session.matchEndedAt + s.skew : undefined;
  const live = peeking ? statusOf(session.game, session.view, room) : undefined;
  const acts = host ? hostActionsOf(session.game, session.view) : [];
  const hasCrown = playing && (acts.length > 0 || (host && phase === 'over' && !over));
  const connOn = s.offline || s.restarting || s.back;
  const bar = { room, me, online, inGame: playing, offline: s.offline, restarting: s.restarting, regained: s.back, back: backToRoom, openProfile,
    crown: hasCrown ? setCrown : undefined, fresh: s.arrived, live, ret: toGame };
  const G = gameView(session.game);

  return (
    <>
      <Sweep k={`${session.id}:${session.match}:${sealed}`} />
      <div className={cls('app', playing ? 'app--game app--play' : 'app--room app--launch', over && 'is-over', playing && !over && 'has-turn', hasCrown && 'has-crown', connOn && 'has-conn', s.offline && 'is-offline')} data-game={session.game}>
        {phone ? <MBar {...bar} /> : <Bar {...bar} />}
        <div className="play" inert={s.offline || s.restarting}>{G ? <Guard key={session.id}><Suspense fallback={<Loading />}>
          <G view={session.view} room={room} me={me.id} send={sendGame} backToRoom={backToRoom} endSession={endGame} sealed={s.offline || s.restarting} notice={ended} skew={s.skew}
            peek={live && { status: live, since, until, ret: toGame }} pick={pick} arrived={s.arrived} />
        </Suspense></Guard> : <Wait />}</div>
      </div>
      <ChatPanel room={room} me={me.id} session={session} actor={playing ? actorOf(session.game, session.view) : null} />
      <TableFx />
      <StatusFx />
      {profile && <ProfileSheet onClose={() => setProfile(false)} />}
      {picked && pick && <PlayerMenu key={picked.id} m={picked} room={room} me={me.id} acts={playerActionsOf(session.game, session.view, picked.id)}
        crown={room.ownerId === me.id && picked.live} at={menu?.at} onClose={() => setMenu(null)} />}
      {crown && host && playing && <HostMenu game={session.game} sid={session.id} view={session.view} at={crown} end={endSession} onClose={() => setCrown(null)} />}
    </>
  );
}
