// Оболонка кімнати (spec v2 1.5, 2.6–2.9, 3.1): шапка з капсулою завжди, під нею кімната або гра поточної сесії.
// Екран вирішує room.state: session === null означає кімнату, інакше гру; «← Кімната» може лише подивитися на кімнату поверх сесії.
import { Component, Suspense, lazy, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import type { GameId } from '../games/meta.ts';
import { isMuted, setMuted } from '../shared/audio.ts';
import { keyAction } from '../shared/keys.ts';
import { S } from '../shared/strings/index.ts';
import { Bar, MBar, PlayerMenu } from './Capsule.tsx';
import type { GameProps } from './game-props.ts';
import { send } from './net.ts';
import { ProfileSheet, ProfileStep } from './Profile.tsx';
import { CodeBlock, LastGame, Players, Wins } from './Side.tsx';
import { Cta, Rules, Stage } from './Stage.tsx';
import { get, set, useStore } from './store.ts';
import { PHONE, cls, useMedia } from './ui.tsx';

// Гра монтується лінивим чанком за id: src/games/<id>/Game.tsx з default-експортом за контрактом game-props.ts.
// glob, а не import: гілка гри додає файл, і оболонка підхоплює його без змін; поки файлу немає, сцена чекає.
type GameView = ComponentType<GameProps<any, any>>;
const MODULES = import.meta.glob<{ default: GameView }>('../games/*/Game.tsx');
const LAZY = new Map<GameId, GameView>();
function gameView(id: GameId): GameView | null {
  const load = MODULES[`../games/${id}/Game.tsx`];
  if (!load) return null;
  if (!LAZY.has(id)) LAZY.set(id, lazy(load));
  return LAZY.get(id)!;
}

const sendGame = (a: unknown) => send({ t: 'game.action', a });

/** «← Кімната» і «У кімнату» гри. Той, хто керує, закриває сесію для всіх (game.end дозволено будь-коли, v2 1.5),
 *  але посеред партії лише дивиться на кімнату, щоб не зірвати гру. Решта завжди лише дивиться: сесія триває.
 *  ponytail: «посеред партії» = view.phase не 'setup' і не 'over'; так мають обидві гри, інша форма view потребує поля в контракті. */
function backToRoom() {
  const { room, me } = get(), s = room?.session;
  if (!room || !s) return;
  const phase = (s.view as { phase?: unknown }).phase;
  if (room.hostId === me?.id && (phase === undefined || phase === 'setup' || phase === 'over')) void send({ t: 'game.end' });
  else set({ peek: s.id });
}

const Wait = () => <div className="wait"><i className="spark spark--load" aria-hidden="true" /></div>;

/** Помилка в коді гри не валить шапку: лишається «← Кімната». */
class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <Wait /> : this.props.children; }
}

const Logo = () => <span className="logo"><i className="spark" aria-hidden="true" />коробка</span>;

export function App() {
  const s = useStore(), phone = useMedia(PHONE);
  const [profile, setProfile] = useState(false), [menu, setMenu] = useState<string | null>(null);
  const { room, me } = s, session = room?.session ?? null;
  const inGame = !!session && s.peek !== session.id;

  useEffect(() => {
    if (room) document.title = inGame ? S.gameTitle(session!.game) : S.roomTitle(room.code);
  }, [room?.code, inGame, session?.game]);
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
  if (!me) return <ProfileStep />;
  // 4430 до першого знімка: шапки з рядком зв’язку ще немає, тож причина тут, а net пробує знову за хвилину
  if (!room) return <div className="app"><header className="bar"><Logo />{s.limited && <p className="conn" role="status">{S.codeTooMany}</p>}</header>{!s.limited && <Wait />}</div>;

  const online = room.members.filter((m) => m.online);
  const pick = room.hostId === me.id ? setMenu : undefined;   // меню гравця лише в того, хто керує
  const picked = menu ? online.find((m) => m.id === menu) : undefined;
  const bar = { room, me, online, inGame, offline: s.offline, back: backToRoom, openProfile: () => setProfile(true), pick };
  const stage = { room, me: me.id, online, offline: s.offline };
  const side = { room, me, online, delta: s.delta, pick };
  const G = inGame ? gameView(session!.game) : null;

  return (
    <>
      <div className={cls('app', inGame ? 'app--game' : 'app--room', !inGame && (room.hostId !== me.id || session) && 'is-guest', s.offline && 'is-offline')}
        data-game={session?.game ?? room.pick}>
        {phone ? <MBar {...bar} /> : <Bar {...bar} />}
        {inGame
          ? <div className="play" inert={s.offline}>{G ? <Guard key={session!.id}><Suspense fallback={<Wait />}>
              <G view={session!.view} room={room} me={me.id} send={sendGame} backToRoom={backToRoom} />
            </Suspense></Guard> : <Wait />}</div>
          : <main className="room">
              <Stage {...stage} phone={phone} />
              {phone
                ? <><Players {...side} />{s.last && <LastGame last={s.last} room={room} />}</>
                : <div className="side">
                    <Wins {...side} />
                    {s.last && online.length >= 4 ? <LastGame last={s.last} room={room} /> : <CodeBlock code={room.code} me={me} online={online} />}
                  </div>}
              {/* док fixed, але в main: головна дія лишається в орієнтирі сторінки */}
              {phone && <div className="dock"><div className="dock__in glass"><Cta {...stage} dock /><Rules game={session?.game ?? room.pick} /></div></div>}
            </main>}
      </div>
      {profile && <ProfileSheet onClose={() => setProfile(false)} />}
      {picked && pick && <PlayerMenu key={picked.id} m={picked} crown={room.ownerId === me.id} onClose={() => setMenu(null)} />}
    </>
  );
}
