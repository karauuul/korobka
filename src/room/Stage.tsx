// Сцена обраної гри (02-room, 03-room-m): назва, гравці й хвилини, місця, «Грати» («Запросити», поки людей бракує) або «Обирає Іван»,
// правила, перемикач ігор (неготові з «скоро»).
import { useEffect, useRef, useState } from 'react';
import { GAMES, type GameId } from '../games/meta.ts';
import type { MemberView, RoomView, UserId } from '../shared/protocol.ts';
import { S } from '../shared/strings/index.ts';
import { PLAYABLE, SOON, preloadGame, tapPlay } from './games.ts';
import type { GameStatus } from './game-props.ts';
import { send } from './net.ts';
import { hopTile } from './presence.ts';
import { Art, Av, Live, SoonTile, Who, cls, useShare } from './ui.tsx';

/** Поверх сесії: live стан гри, since початок партії й until її кінець (годинник клієнта), ret повертає в гру; notice відмова завершення з меню корони,
 *  поки той, хто керує, дивиться на кімнату (Room.tsx useEndNotice). */
type Ctx = { room: RoomView; me: UserId; online: MemberView[]; offline: boolean; restarting: boolean; fresh: readonly UserId[]; notice?: string | null;
  live?: GameStatus; since?: number; until?: number; ret?: () => void };

/** Місця: присутні, далі порожні до максимуму гри; бракуючі до мінімуму підсвічені (system.md «Місця»).
 *  Хто прийшов, сідає на місце, а число прокручується (новий key: рух лише раз). */
function Fit({ game, online, ready, fresh }: { game: GameId; online: MemberView[]; ready: number; fresh: readonly UserId[] }) {
  // «ще N» з ready, як і головна дія: після рестарту показані онлайн ще перепідключаються й за стіл не сядуть
  const { min, max } = GAMES[game], n = online.length, need = Math.max(0, min - ready);
  // порожніх місць може бути менше, ніж бракує (великий стіл одразу після рестарту): решту бракуючих позначають останні аватари
  const shown = online.slice(0, max), wait = Math.max(0, need - Math.max(0, max - n));
  return (
    <div className="fit">
      <span className="seats" aria-hidden="true">
        {/* місця: єдиний аватар людини в кімнаті з ім’ям переходу, звідси він летить на місце в лобі */}
        {shown.map((m, i) => <Av key={m.id} a={m.avatar} vt={m.id} className={cls(fresh.includes(m.id) && 'is-new', i >= shown.length - wait && 'seat--need')} />)}
        {Array.from({ length: Math.max(0, max - n) }, (_, i) => <i key={i} className={cls('seat', i < need && 'seat--need')} />)}
      </span>
      <span className="fit__n" role="img" aria-label={`${S.outOf(Math.min(n, max), max)}${n > max ? `, ${S.watching(n - max)}` : ''}`}>
        <b key={n} className={fresh.length ? 'roll' : undefined}>{Math.min(n, max)}</b> / {max}{n > max && ` · ${S.watching(n - max)}`}
      </span>
      {need > 0 && <span className="fit__need">{S.seatsNeed(need)}</span>}
    </div>
  );
}

/** Головна дія: «Грати» для того, хто керує («Запросити», поки людей менше за мінімум гри), стан того, хто керує, для решти,
 *  пігулка живої гри поверх сесії («Хід синіх · 7 хв», тап повертає в гру). Коли людей стає досить, «Грати» один раз підстрибує й відблискує.
 *  dock: у доці телефона кнопка стоїть там само, де «У кімнату» підсумків і «Почати» лобі, тож тап у перші 500 мс після появи
 *  вважаємо другим тапом попереднього жесту (подвійний тап інакше запускав гру одразу після кінця партії). */
export function Cta({ room, me, offline, restarting, fresh, dock, notice, live, since, until, ret }: Ctx & { dock?: boolean }) {
  const [busy, setBusy] = useState(false), [fail, setFail] = useState(''), [ready, setReady] = useState(false);
  const born = useRef(performance.now()), tapped = useRef(-Infinity);
  const sh = useShare(room.code);
  // з ready, а не з показаних онлайн: після рестарту ті, хто ще перепідключається, за стіл не сядуть
  const need = GAMES[room.pick].min - room.ready;
  const was = useRef(need);
  const game = room.session?.game ?? room.pick, warm = () => preloadGame(game);
  // чанк гри вантажиться, щойно «Грати» можна натиснути (у кожного, не лише в того, хто керує) чи сесія вже йде
  useEffect(() => { if (need <= 0 || room.session) warm(); }, [game, need <= 0, !room.session]);
  useEffect(() => setFail(''), [room.pick, room.ready]);   // відмова стосувалась попередньої гри чи іншого складу
  // «Ще N» стала «Грати» через того, хто щойно прийшов: ready вмикає pop і відблиск. Перший знімок після (пере)підключення
  // приходить без arrived, тож лише оновлює was; людей знову бракує, і ready гасне одразу
  useEffect(() => {
    if (was.current > 0 && need <= 0 && fresh.length > 0) setReady(true);
    else if (need > 0) setReady(false);
    was.current = need;
  }, [need]);
  // власний життєвий цикл скидання: п’ятий, що прийшов посеред анімації, його не скасовує
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => setReady(false), 1100);
    return () => clearTimeout(t);
  }, [ready]);
  const host = room.members.find((m) => m.id === room.hostId);
  // поверх сесії відмова завершення з меню корони окремим рядком під пігулкою (absolute, місця не займає): підпис пігулки
  // лишається її дією, а на 320 довга відмова не розпирає кнопку. Live-ділянка в DOM завжди, щоб скрінрідер почув відмову
  if (room.session) {
    return <>
      <Live status={live ?? { text: S.title(game) }} since={since} until={until} lg onClick={ret ?? (() => {})} />
      <p className="cta__msg" role="status">{notice}</p>
    </>;
  }
  if (room.hostId !== me) {
    return (
      <div className="hold" role="status">
        {host && <Who a={host.avatar} host name={host.name} />}{host && <span className="hold__t">{S.picks(host.name)}</span>}
      </div>
    );
  }
  // тап у перші 500 мс після появи доку чи після попередньої дії (подвійний тап «Запросити», а на тому місці вже «Грати») не рахується
  const early = () => (dock && performance.now() - born.current < 500) || performance.now() - tapped.current < 500;
  // без зв’язку підпис той самий, кнопка вимкнена: причину вже каже смуга зв’язку (і кімната під inert)
  // поки людей бракує, головна дія кличе їх: те саме посилання, що «Запросити» в шапці; скільки бракує, кажуть місця
  if (need > 0) {
    return <>
      <button className="btn btn--primary btn--lg" type="button" disabled={offline} onClick={() => { if (!early()) void sh.click(); tapped.current = performance.now(); }}>{sh.icon}{S.invite}</button>
      {sh.status}
    </>;
  }
  const launch = async () => {
    if (busy || early()) return;
    setBusy(true);
    setFail('');
    tapPlay();
    const a = await send({ t: 'game.launch' });
    setBusy(false);
    if (!a.ok) setFail(a.code === 'NEED_PLAYERS' ? S.needPlayers(Math.max(1, need)) : a.code === 'OFFLINE' ? S.offline : S.tryAgain);
  };
  // Відмова стає підписом кнопки, доки її не натиснуть знову: ні тосту, ні рядка, що зсуває сцену
  return (
    <button className={cls('btn btn--primary btn--lg', ready && 'is-ready')} type="button" disabled={restarting || offline} aria-busy={busy || undefined}
      onPointerEnter={warm} onPointerDown={warm} onClick={launch}>
      {fail || <><i className="i i-play" />{S.play}</>}
    </button>
  );
}

export const Rules = ({ game }: { game: GameId }) => (
  <a className="btn btn--secondary btn--lg btn--icon" href={`/rules/${game}`} target="_blank" rel="noopener" aria-label={S.rulesAria(game)}><i className="i i-rules" /></a>
);

/** Перемикач ігор: кнопки в того, хто керує, без живої сесії; у решти той самий вибір лише для читання.
 *  Ігри з реєстру без екрана стоять приглушеною плиткою «скоро» без дії: видно, що вибір є, просто ця гра ще не готова. */
function Switcher({ room, can }: { room: RoomView; can: boolean }) {
  const label = (id: GameId) => <span className="switch__l"><b>{S.title(id)}</b><span>{S.gameMeta(id)}</span></span>;
  const tiles = [...PLAYABLE.map((id) => can
    ? <button key={id} type="button" className={cls('switch', id === room.pick && 'is-on')} aria-pressed={id === room.pick}
        onClick={() => id !== room.pick && send({ t: 'room.pick', game: id })}><Art game={id} />{label(id)}</button>
    : <div key={id} className={cls('switch', id === room.pick && 'is-on')} aria-current={id === room.pick || undefined}><Art game={id} />{label(id)}</div>),
  ...SOON.map((id) => <SoonTile key={id} game={id} button={can} />)];
  return can ? <nav className="switcher" aria-label={S.games}>{tiles}</nav> : <div className="switcher" role="group" aria-label={S.games}>{tiles}</div>;
}

export function Stage(p: Ctx & { phone: boolean }) {
  const { room, me, online, phone, fresh } = p, game = room.session?.game ?? room.pick;
  const can = room.hostId === me && !room.session && !p.offline && !p.restarting;
  // плитка підскакує кольором аватара останнього, хто прийшов
  const who = fresh.length ? online.find((m) => m.id === fresh[fresh.length - 1]) : undefined;
  const hop = who && { id: who.id, k: hopTile(who.id), c: who.avatar.c };
  return (
    <section className="hero" aria-label={S.chosenGame}>
      <div className="hero__art"><Art game={game} hop={hop} live /></div>
      <h1 className="hero__title" tabIndex={-1}>{S.title(game).split(' ').flatMap((w, i) => (i ? [<br key={i} />, w] : [w]))}</h1>
      <div className="meta">
        <span><i className="i i-users" />{S.gamePlayers(game)}</span>
        <span><i className="i i-clock" />{S.minutes(game)}</span>
      </div>
      <Fit game={game} online={online} ready={room.ready} fresh={fresh} />
      {!phone && <div className="hero__cta"><Cta {...p} /><Rules game={game} /></div>}
      {/* рядок «Ігри» видно завжди, і з однією готовою грою: інакше здається, що гру обрали за тебе */}
      {phone ? <Switcher room={room} can={can} />
        : <div className="rail"><div className="rail__head"><span className="t-label">{S.games}</span></div><Switcher room={room} can={can} /></div>}
    </section>
  );
}
