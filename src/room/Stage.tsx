// Сцена обраної гри (02-room, 03-room-m): назва, гравці й хвилини, місця, «Грати» або «Обирає Іван», правила, перемикач ігор.
import { useEffect, useRef, useState } from 'react';
import { GAMES, type GameId } from '../games/meta.ts';
import type { MemberView, RoomView, UserId } from '../shared/protocol.ts';
import { S } from '../shared/strings/index.ts';
import { PLAYABLE } from './games.ts';
import { send } from './net.ts';
import { set } from './store.ts';
import { Art, Av, Who, cls } from './ui.tsx';

type Ctx = { room: RoomView; me: UserId; online: MemberView[]; offline: boolean; restarting: boolean };

/** Місця: присутні, далі порожні до максимуму гри; бракуючі до мінімуму підсвічені (system.md «Місця»). */
function Fit({ game, online }: { game: GameId; online: MemberView[] }) {
  const { min, max } = GAMES[game], n = online.length, need = Math.max(0, min - n);
  return (
    <div className="fit">
      <span className="seats" aria-hidden="true">
        {online.slice(0, max).map((m) => <Av key={m.id} a={m.avatar} />)}
        {Array.from({ length: Math.max(0, max - n) }, (_, i) => <i key={i} className={cls('seat', i < need && 'seat--need')} />)}
      </span>
      <span className="fit__n" role="img" aria-label={`${S.outOf(Math.min(n, max), max)}${n > max ? `, ${S.watching(n - max)}` : ''}`}>
        <b>{Math.min(n, max)}</b> / {max}{n > max && ` · ${S.watching(n - max)}`}
      </span>
      {need > 0 && <span className="fit__need">{S.seatsNeed(need)}</span>}
    </div>
  );
}

/** Головна дія: «Грати» для того, хто керує, стан того, хто керує, для решти, «Повернутися» поверх живої сесії.
 *  dock: у доці телефона кнопка стоїть там само, де «У кімнату» підсумків і «Почати» лобі, тож тап у перші 500 мс після появи
 *  вважаємо другим тапом попереднього жесту (подвійний тап інакше запускав гру одразу після кінця партії). */
export function Cta({ room, me, offline, restarting, dock }: Ctx & { dock?: boolean }) {
  const [busy, setBusy] = useState(false), [fail, setFail] = useState('');
  const born = useRef(performance.now());
  useEffect(() => setFail(''), [room.pick, room.ready]);   // відмова стосувалась попередньої гри чи іншого складу
  const host = room.members.find((m) => m.id === room.hostId);
  if (room.session) return <button className="btn btn--primary btn--lg" type="button" onClick={() => set({ peek: null })}>{S.goBack}</button>;
  if (room.hostId !== me) {
    return (
      <div className="hold" role="status">
        {host && <Who a={host.avatar} host name={host.name} />}{host && <span className="hold__t">{S.picks(host.name)}</span>}
      </div>
    );
  }
  // з ready, а не з показаних онлайн: після рестарту ті, хто ще перепідключається, за стіл не сядуть
  const need = GAMES[room.pick].min - room.ready;
  const label = offline ? S.offline : need > 0 ? S.needPlayers(need) : '';
  const launch = async () => {
    if (busy || (dock && performance.now() - born.current < 500)) return;
    setBusy(true);
    setFail('');
    const a = await send({ t: 'game.launch' });
    setBusy(false);
    if (!a.ok) setFail(a.code === 'NEED_PLAYERS' ? S.needPlayers(Math.max(1, need)) : a.code === 'OFFLINE' ? S.offline : S.tryAgain);
  };
  // Відмова стає підписом кнопки, доки її не натиснуть знову: ні тосту, ні рядка, що зсуває сцену
  return (
    <button className="btn btn--primary btn--lg" type="button" disabled={!!label || restarting} aria-busy={busy || undefined} onClick={launch}>
      {label || fail || <><i className="i i-play" />{S.play}</>}
    </button>
  );
}

export const Rules = ({ game }: { game: GameId }) => (
  <a className="btn btn--secondary btn--lg btn--icon" href={`/rules/${game}`} target="_blank" rel="noopener" aria-label={S.rulesAria(game)}><i className="i i-rules" /></a>
);

/** Перемикач ігор: кнопки в того, хто керує, без живої сесії; у решти той самий вибір лише для читання. */
function Switcher({ room, can }: { room: RoomView; can: boolean }) {
  const label = (id: GameId) => <span className="switch__l"><b>{S.title(id)}</b><span>{S.gameMeta(id)}</span></span>;
  return can
    ? <nav className="switcher" aria-label={S.games}>
        {PLAYABLE.map((id) => (
          <button key={id} type="button" className={cls('switch', id === room.pick && 'is-on')} aria-pressed={id === room.pick}
            onClick={() => id !== room.pick && send({ t: 'room.pick', game: id })}><Art game={id} />{label(id)}</button>
        ))}
      </nav>
    : <div className="switcher" role="group" aria-label={S.games}>
        {PLAYABLE.map((id) => <div key={id} className={cls('switch', id === room.pick && 'is-on')} aria-current={id === room.pick || undefined}><Art game={id} />{label(id)}</div>)}
      </div>;
}

export function Stage(p: Ctx & { phone: boolean }) {
  const { room, me, online, phone } = p, game = room.session?.game ?? room.pick;
  const can = room.hostId === me && !room.session && !p.offline && !p.restarting;
  return (
    <section className="hero" aria-label={S.chosenGame}>
      <div className="hero__art"><Art game={game} /></div>
      <h1 className="hero__title" tabIndex={-1}>{S.title(game).split(' ').flatMap((w, i) => (i ? [<br key={i} />, w] : [w]))}</h1>
      <div className="meta">
        <span><i className="i i-users" />{S.gamePlayers(game)}</span>
        <span><i className="i i-clock" />{S.minutes(game)}</span>
      </div>
      <Fit game={game} online={online} />
      {!phone && <div className="hero__cta"><Cta {...p} /><Rules game={game} /></div>}
      {phone ? <Switcher room={room} can={can} />
        : <div className="rail"><div className="rail__head"><span className="t-label">{S.games}</span></div><Switcher room={room} can={can} /></div>}
    </section>
  );
}
