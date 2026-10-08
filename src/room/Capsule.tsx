// Шапка кімнати (system.md «Сітка», «Ідея»): десктоп = локап · капсула (учасники, код, «Запросити») · чіп профілю;
// телефон = [←] знак · код · посилання · мій аватар. У грі першим «← Кімната».
import type { View as CnView } from '../games/codenames/types.ts';
import type { MemberView, Profile, RoomView } from '../shared/protocol.ts';
import { S } from '../shared/strings/index.ts';
import { Av, Invite, Who, cls, useMedia } from './ui.tsx';

type Props = { room: RoomView; me: Profile; online: MemberView[]; inGame: boolean; offline: boolean; back: () => void; openProfile: () => void };

/** Рядок зв’язку: живе в шапці, нічого не перекриває. */
const Conn = ({ offline }: { offline: boolean }) => <p className="conn" role="status">{offline ? S.offline : ''}</p>;

/** Підпис чіпа: у кімнаті перемоги, у Кодових іменах моя команда кольором команди (system.md «Чіп профілю»). */
function sub(room: RoomView, me: Profile, inGame: boolean) {
  const team = inGame && room.session?.game === 'codenames' ? (room.session.view as unknown as CnView).me?.team : undefined;
  if (team) return <span className={`t-${team}`}>{S.chipTeam[team]}</span>;
  return <span>{S.winsN(room.members.find((m) => m.id === me.id)?.wins ?? 0)}</span>;
}

export function Bar({ room, me, online, inGame, offline, back, openProfile }: Props) {
  // ponytail: стеля аватарів у капсулі за шириною шапки; решта лічильником «+N», повний склад у «Перемогах»
  const cap = useMedia('(min-width: 1280px)') ? (inGame ? 8 : 10) : 6;
  const shown = online.length > cap ? online.slice(0, cap - 1) : online;
  return (
    <header className="bar">
      <span className="logo"><i className="spark" aria-hidden="true" />коробка</span>
      <Conn offline={offline} />
      <div className="capsule glass" role="group" aria-label={S.roomAria(room.code)}>
        {inGame && <>
          <button className="btn btn--secondary btn--sm capsule__back" type="button" onClick={back}><i className="i i-back" />{S.room}</button>
          <span className="capsule__sep" />
        </>}
        {shown.map((m) => (
          <span className={cls('member', m.id === me.id && 'is-me')} key={m.id}>
            <Who a={m.id === me.id ? me.avatar : m.avatar} host={m.id === room.hostId} name={m.name} />
            <span className="member__n">{m.name}</span>
          </span>
        ))}
        {shown.length < online.length && <span className="count member__more">+{online.length - shown.length}</span>}
        <span className="capsule__sep" />
        <span className="code-inline" aria-label={S.roomCodeAria(room.code)}>{room.code}</span>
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

export function MBar({ room, me, inGame, offline, back, openProfile }: Props) {
  return (
    <header className="bar mbar">
      {inGame && <button className="btn btn--secondary btn--icon btn--sm back" type="button" aria-label={S.room} onClick={back}><i className="i i-back" /></button>}
      <span className="logo logo--mark" role="img" aria-label="коробка"><i className="spark" aria-hidden="true" /></span>
      <span className="code-inline" aria-label={S.roomCodeAria(room.code)}>{room.code}</span>
      <Invite code={room.code} icon />
      <Conn offline={offline} />
      <button className="me-btn" type="button" aria-label={S.profileOf(me.name)} onClick={openProfile}><Av a={me.avatar} /></button>
    </header>
  );
}
