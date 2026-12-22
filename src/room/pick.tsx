// Перемикач гри біля назви в лобі (макет room-m: назва з шевроном): лише в того, хто керує, і лише коли готових ігор більше однієї.
// Лобі це кімната, тож обрати іншу гру можна тут, а не лише з головної: room.pick міняє підготовку для всіх.
import { useEffect, useRef, useState } from 'react';
import type { GameId } from '../games/meta.ts';
import { S } from '../shared/strings/index.ts';
import { PLAYABLE, preloadGame } from './games.ts';
import { send } from './net.ts';
import { Cover, cls, lightDismiss, paint, shut, softCancel } from './ui.tsx';

export function GamePick({ game, host }: { game: GameId; host: boolean }) {
  const [open, setOpen] = useState(false);
  if (!host || PLAYABLE.length < 2) return null;
  return (
    <>
      <button className="btn btn--quiet btn--icon gpick" type="button" aria-haspopup="dialog" aria-label={S.games} onClick={() => setOpen(true)}><i className="i i-down" /></button>
      {open && <Menu game={game} onClose={() => setOpen(false)} />}
    </>
  );
}

function Menu({ game, onClose }: { game: GameId; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    PLAYABLE.forEach(preloadGame);   // обрана гра стає на стіл без порожнього кадру
    // showModal ставить фокус на першу плитку: на дотику її обвідка стояла поруч з обвідкою обраної, і здавалось, що обрано дві
    ref.current?.querySelector<HTMLElement>('.switch.is-on')?.focus();
    return undefined;
  }, []);
  const choose = (id: GameId) => shut(ref.current, () => { if (id !== game) void send({ t: 'room.pick', game: id }); });
  return (
    <dialog className="pm glass gpick__m" ref={ref} onClose={onClose} onCancel={softCancel} onClick={lightDismiss} aria-label={S.games}>
      <div className="switcher gpick__l">
        {PLAYABLE.map((id) => (
          <button key={id} type="button" className={cls('switch', id === game && 'is-on')} style={paint(id)} aria-pressed={id === game} onClick={() => choose(id)}>
            <Cover game={id} /><span className="switch__l"><b>{S.title(id)}</b><span>{S.gameMeta(id)}</span></span>
          </button>
        ))}
      </div>
    </dialog>
  );
}
