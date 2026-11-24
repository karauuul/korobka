// Оболонка кімнати (spec v2 1.5, 2.6–2.9, 3.1): шапка з капсулою завжди, під нею кімната або гра поточної сесії.
// Екран вирішує room.state: session === null означає кімнату, інакше гру; «← Кімната» може лише подивитися на кімнату поверх сесії
// (у кожного, і в того, хто керує), а нова сесія, нова партія чи вихід з підсумків повертають у гру (store.ts unpeek).
import { Component, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import type { GameId } from '../games/meta.ts';
import type { UserId } from '../shared/protocol.ts';
import { useTab, useTurnSignal, useWakeLock } from '../shared/attention.ts';
import { isMuted, setMuted } from '../shared/audio.ts';
import { keyAction } from '../shared/keys.ts';
import { S } from '../shared/strings/index.ts';
import { Bar, HostMenu, MBar, PlayerMenu } from './Capsule.tsx';
import type { HostAction } from './game-props.ts';
import { endKey, latch } from './end-notice.ts';
import { endScope, gameView, sinceTap, statusOf, turnOf } from './games.ts';
import { send } from './net.ts';
import { ProfileSheet, ProfileStep } from './Profile.tsx';
import { LastGame, Players, Table, Wins } from './Side.tsx';
import { Cta, Rules, Stage } from './Stage.tsx';
import { get, set, useStore, watch, type State } from './store.ts';
import { PHONE, cls, menuable, useMedia, type Anchor } from './ui.tsx';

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
  const end = async (msg: HostAction['msg']) => {
    const k = keyOf(get());
    if (!k) return;
    const l = (cur.current = latch(k));
    setText(null);
    const a = await send(msg);
    if (cur.current !== l || !l.open) return;
    if (a.ok || a.code === 'PHASE' || a.code === 'STALE') return void (cur.current = null);
    setText(a.code === 'OFFLINE' ? S.offline : S.tryAgain);   // засувка лишається: зміна контексту погасить і показану відмову
  };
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
      <button className="btn btn--secondary btn--icon" type="button" aria-label={S.retry} ref={ref} onClick={() => location.reload()}><i className="i i-retry" /></button>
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

const Logo = () => <span className="logo"><i className="spark" aria-hidden="true" />коробка</span>;

export function App() {
  const s = useStore(), phone = useMedia(PHONE);
  const [profile, setProfile] = useState(false), [menu, setMenu] = useState<{ id: UserId; at: Anchor } | null>(null);
  const [crown, setCrown] = useState<Anchor | null>(null);   // меню корони: звідки відкрите
  const [ended, endSession] = useEndNotice();
  const { room, me } = s, session = (me && room?.session) || null;   // сесія лише з профілем: 4001 вимикає увагу й Wake Lock
  const inGame = !!session && s.peek !== session.id;

  // заголовок і favicon пише лише цей ефект: мітку «твій хід» чи «кінець» прихованої вкладки ставить гра через attention.ts
  const tab = useTab();
  useEffect(() => {
    document.title = !room || !me ? S.baseTitle : tab === 'turn' ? S.turnTitle : tab === 'over' ? S.overTitle : inGame ? S.gameTitle(session!.game) : S.roomTitle(room.code);
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"][type="image/svg+xml"]');
    const href = tab === 'turn' ? '/favicon-turn.svg' : '/favicon.svg';
    if (icon && icon.getAttribute('href') !== href) icon.setAttribute('href', href);
  }, [room?.code, !me, inGame, session?.game, tab]);
  useWakeLock(!!session);
  useTurnSignal(session?.id ?? null, session ? turnOf(session.game, session.view) : null);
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

  if (s.full) {
    return (
      <div className="app">
        <header className="bar"><a className="logo" href="/" aria-label={S.homeAria}><i className="spark" aria-hidden="true" />коробка</a></header>
        <main className="full"><h1 className="t-h2">{S.roomFull}</h1></main>
      </div>
    );
  }
  if (!me || s.landing) return <ProfileStep />;
  // 4430 до першого знімка: шапки зі смугою зв’язку ще немає, тож причина тут, а net пробує знову за хвилину
  if (!room) return <div className="app"><header className="bar"><Logo />{s.limited && <p className="conn conn--off is-on" role="status">{S.codeTooMany}</p>}</header>{!s.limited && <Wait />}</div>;

  const online = room.members.filter((m) => m.online);
  const host = room.hostId === me.id;
  const pick = host ? (id: UserId, at: Anchor) => setMenu({ id, at }) : undefined;   // меню гравця лише в того, хто керує
  const picked = menu ? online.find((m) => m.id === menu.id) : undefined;
  const fresh = s.arrived;
  // поверх кімнати під час сесії: пігулка живої гри (стан від гри, status.ts) у шапці й на місці головної дії, з хвилинами партії
  const live = session && !inGame ? statusOf(session.game, session.view, room) : undefined;
  // хвилини партії: від її старту (годинник сервера, зведений до клієнта); після кінця стоять на тривалості (matchEndedAt)
  // старт партії невідомий (сесія старої збірки до наступного старту) чи підсумки без кінця: без хвилин, а не число з лобі чи що росте
  const unknownEnd = !!session && session.matchEndedAt == null && (session.view as { phase?: unknown }).phase === 'over';
  const since = session && !inGame && !unknownEnd && session.matchStartedAt != null ? session.matchStartedAt + s.skew : undefined;
  const until = session && !inGame && session.matchEndedAt != null ? session.matchEndedAt + s.skew : undefined;
  const bar = { room, me, online, inGame, offline: s.offline, restarting: s.restarting, regained: s.back, back: backToRoom, openProfile: () => setProfile(true), pick, crown: host && session ? setCrown : undefined, fresh, live, ret: toGame };
  const stage = { room, me: me.id, online, offline: s.offline, restarting: s.restarting, fresh, notice: ended, live, since, until, ret: toGame };
  const side = { room, me, online, pick, fresh };
  // права колонка за станом (01-room): поки вечір порожній і ні в кого з присутніх немає перемог, стіл на всю висоту; далі «Перемоги»
  // й «Вечір». Новий вечір у тих, хто вже вигравав: «Перемоги» і стіл під ними, доки не скінчиться перша партія
  const played = room.evening.length > 0, won = played || online.some((m) => m.wins > 0);
  const G = inGame ? gameView(session!.game) : null;

  return (
    <>
      <div className={cls('app', inGame ? 'app--game' : 'app--room', !inGame && (room.hostId !== me.id || session) && 'is-guest', s.offline && 'is-offline')}
        data-game={session?.game ?? room.pick}>
        {phone ? <MBar {...bar} /> : <Bar {...bar} />}
        {inGame
          ? <div className="play" inert={s.offline || s.restarting}>{G ? <Guard key={session!.id}><Suspense fallback={<Loading />}>
              <G view={session!.view} room={room} me={me.id} send={sendGame} backToRoom={backToRoom} endSession={() => endSession({ t: 'game.end' })} sealed={s.offline || s.restarting} notice={ended} />
            </Suspense></Guard> : <Wait />}</div>
          : <main className="room" inert={s.offline}>
              <Stage {...stage} phone={phone} />
              {phone
                ? <><Players {...side} />{room.evening.length > 0 && <LastGame room={room} />}</>
                : <div className="side">
                    {won && <Wins {...side} />}
                    {won && played ? <LastGame room={room} /> : <Table me={me} online={online} fresh={fresh} />}
                  </div>}
              {/* док fixed, але в main: головна дія лишається в орієнтирі сторінки */}
              {phone && <div className="dock"><div className="dock__in"><Cta {...stage} dock /><Rules game={session?.game ?? room.pick} /></div></div>}
            </main>}
      </div>
      {profile && <ProfileSheet onClose={() => setProfile(false)} />}
      {picked && pick && <PlayerMenu key={picked.id} m={picked} crown={room.ownerId === me.id && picked.online} at={menu?.at} onClose={() => setMenu(null)} />}
      {crown && host && session && <HostMenu game={session.game} sid={session.id} view={session.view} at={crown} end={endSession} onClose={() => setCrown(null)}
        players={inGame ? online.filter((m) => menuable(room, me.id, m.id)) : undefined} pick={pick} />}
    </>
  );
}
