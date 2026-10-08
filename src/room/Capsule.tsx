// Шапка кімнати (system.md «Сітка», «Ідея»): десктоп = локап · капсула (учасники, код, «Запросити») · чіп профілю;
// телефон = [←] знак · код · посилання · мій аватар. У грі першим «← Кімната».
import { useEffect, useRef, useState } from 'react';
import type { View as CnView } from '../games/codenames/types.ts';
import type { MemberView, Profile, RoomView, UserId } from '../shared/protocol.ts';
import { S } from '../shared/strings/index.ts';
import { useSure } from '../shared/sure.ts';
import { send } from './net.ts';
import { Av, Invite, Who, cls, lightDismiss, menuable, useMedia } from './ui.tsx';

/** pick є лише в того, хто керує: тап по чужому аватару відкриває меню гравця. */
type Props = { room: RoomView; me: Profile; online: MemberView[]; inGame: boolean; offline: boolean; restarting: boolean; back: () => void; openProfile: () => void;
  pick?: (id: UserId) => void };

/** Рядок зв’язку: живе в шапці, нічого не перекриває. Сервер перезапускається: лише іскра завантаження, без тривоги. */
const Conn = ({ offline, restarting }: { offline: boolean; restarting: boolean }) => (
  <p className={cls('conn', restarting && !offline && 'conn--wait')} role="status">
    {offline ? S.offline : restarting ? <i className="spark spark--load" aria-hidden="true" /> : ''}
  </p>
);

/** Підпис чіпа: у кімнаті перемоги, у Кодових іменах моя команда кольором команди (system.md «Чіп профілю»). */
function sub(room: RoomView, me: Profile, inGame: boolean) {
  const team = inGame && room.session?.game === 'codenames' ? (room.session.view as unknown as CnView).me?.team : undefined;
  if (team) return <span className={`t-${team}`}>{S.chipTeam[team]}</span>;
  return <span>{S.winsN(room.members.find((m) => m.id === me.id)?.wins ?? 0)}</span>;
}

export function Bar({ room, me, online, inGame, offline, restarting, back, openProfile, pick }: Props) {
  // ponytail: стеля аватарів у капсулі за шириною шапки; решта лічильником «+N», повний склад у «Перемогах».
  // 10 і 8 влазять поруч із чіпом 232 px лише від 1440; на 1280 капсула з 10 давала горизонтальний скрол
  const cap = useMedia('(min-width: 1440px)') ? (inGame ? 8 : 10) : 6;
  const shown = online.length > cap ? online.slice(0, cap - 1) : online;
  return (
    <header className="bar">
      <span className="logo"><i className="spark" aria-hidden="true" />коробка</span>
      <Conn offline={offline} restarting={restarting} />
      <div className="capsule glass" role="group" aria-label={S.roomAria(room.code)}>
        {inGame && <>
          <button className="btn btn--secondary btn--sm capsule__back" type="button" onClick={back}><i className="i i-back" />{S.room}</button>
          <span className="capsule__sep" />
        </>}
        {shown.map((m) => {
          const inner = <><Who a={m.id === me.id ? me.avatar : m.avatar} host={m.id === room.hostId} name={m.name} /><span className="member__n">{m.name}</span></>;
          return pick && menuable(room, me.id, m.id)
            ? <button className="member" type="button" key={m.id} aria-haspopup="dialog" onClick={() => pick(m.id)}>{inner}</button>
            : <span className={cls('member', m.id === me.id && 'is-me')} key={m.id}>{inner}</span>;
        })}
        {shown.length < online.length && <span className="count member__more">+{online.length - shown.length}</span>}
        <span className="capsule__sep" />
        <span className="code-inline" role="img" aria-label={S.roomCodeAria(room.code)}>{room.code}</span>
        <Invite code={room.code} />
      </div>
      <div className="me-chip glass">
        <Av a={me.avatar} />
        <span className="me-chip__t"><b>{me.name}</b>{sub(room, me, inGame)}</span>
        <button className="btn btn--secondary btn--icon btn--sm" type="button" aria-label={S.profile} onClick={openProfile}><i className="i i-edit" /></button>
      </div>
    </header>
  );
}

export function MBar({ room, me, inGame, offline, restarting, back, openProfile }: Props) {
  return (
    <header className="bar mbar">
      {inGame && <button className="btn btn--secondary btn--icon btn--sm back" type="button" aria-label={S.room} onClick={back}><i className="i i-back" /></button>}
      <span className="logo logo--mark" role="img" aria-label="коробка"><i className="spark" aria-hidden="true" /></span>
      <span className="code-inline" role="img" aria-label={S.roomCodeAria(room.code)}>{room.code}</span>
      <Invite code={room.code} icon />
      <Conn offline={offline} restarting={restarting} />
      <button className="me-btn" type="button" aria-label={S.profileOf(me.name)} onClick={openProfile}><Av a={me.avatar} /></button>
    </header>
  );
}

/** Меню гравця (v1 4.4, v2 3.1) для того, хто керує: передати керування (лише власник), прибрати з кімнати з підтвердженням тут само. */
export function PlayerMenu({ m, crown, onClose }: { m: MemberView; crown: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [sure, tapKick] = useSure(), [err, setErr] = useState('');
  useEffect(() => {
    ref.current?.showModal();
    return onClose;   // зникло без події close (корону передали, людина пішла): меню не відкриється саме, коли вона повернеться
  }, []);
  const act = async (t: 'room.crown' | 'room.kick') => {
    const a = await send({ t, user: m.id });
    if (a.ok) ref.current?.close();
    else setErr(a.code === 'OFFLINE' ? S.offline : S.tryAgain);
  };
  return (
    <dialog className="pm glass" ref={ref} onClose={onClose} onClick={lightDismiss} aria-labelledby="pm-t">
      <header className="pm__who">
        <Av a={m.avatar} />
        <b className="pm__n" id="pm-t">{m.name}</b>
        <span className="pm__w" role="img" aria-label={S.winsN(m.wins)}><i className="i i-cup" />{m.wins}</span>
      </header>
      {crown && <button className="pm__act" type="button" onClick={() => act('room.crown')}><i className="i i-crown" />{S.crown}</button>}
      <button className={cls('pm__act', sure && 'is-sure')} type="button" onClick={() => tapKick(() => void act('room.kick'))}>
        <i className="i i-leave" />{sure ? S.kickSure : S.kick}
      </button>
      <p className="pm__msg" role="status">{err}</p>
    </dialog>
  );
}
