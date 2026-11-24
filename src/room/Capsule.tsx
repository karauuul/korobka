// Шапка кімнати (system.md «Сітка», «Ідея»): десктоп = локап · капсула (учасники, код, «Запросити») · чіп профілю;
// телефон = [←] знак · код · посилання · [корона] · мій аватар. У грі першим «← Кімната», поверх кімнати під час сесії на його
// місці пігулка живої гри (тап повертає в гру). Смуга зв’язку поверх знака.
// Корона (меню «Керування») лише в того, хто керує, поки йде сесія: завершити партію й дії гри (host.ts гри).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { View as CnView } from '../games/codenames/types.ts';
import type { GameId } from '../games/meta.ts';
import type { MemberView, Profile, RoomView, UserId } from '../shared/protocol.ts';
import { S } from '../shared/strings/index.ts';
import { useSure } from '../shared/sure.ts';
import { hostActionsOf } from './games.ts';
import type { GameStatus, HostAction } from './game-props.ts';
import { send } from './net.ts';
import { Av, Invite, Live, Sound, Who, anchorOf, cls, lightDismiss, menuable, useMedia, useMenu, type Anchor } from './ui.tsx';

/** pick є лише в того, хто керує: тап по чужому аватару відкриває меню гравця. crown: лише в того, хто керує, поки йде сесія.
 *  live: стан сесії, поверх якої людина дивиться на кімнату (пігулка замість «←», ret повертає в гру). */
type Props = { room: RoomView; me: Profile; online: MemberView[]; inGame: boolean; offline: boolean; restarting: boolean; regained: boolean; back: () => void; openProfile: () => void;
  pick?: (id: UserId, at: Anchor) => void; crown?: (at: Anchor) => void; fresh: readonly UserId[]; live?: GameStatus; ret: () => void };

/** Корона в шапці: відкриває меню «Керування» від себе. */
const Crown = ({ open }: { open: (at: Anchor) => void }) => (
  <button className="btn btn--secondary btn--icon btn--sm crown-btn" type="button" aria-label={S.hostMenu} aria-haspopup="dialog" title={S.hostMenu}
    onClick={(e) => open(anchorOf(e.currentTarget, () => document.querySelector('.crown-btn')))}><i className="i i-crown" /></button>
);

/** Смуга зв’язку в шапці поверх знака (на телефоні без зв’язку ще й коду з посиланням; absolute, місця не займає): без зв’язку храповик і «Немає зв’язку»; сервер перезапускається: лише знак,
 *  без тривоги; зв’язок повернувся: 1.2 с м’ятна з галочкою. Елемент живе завжди: ховається translate й opacity, рядок статусу не зникає. */
function Conn({ offline, restarting, back }: { offline: boolean; restarting: boolean; back: boolean }) {
  const now = offline ? 'off' : restarting ? 'wait' : back ? 'back' : null;
  // знак лишається на час виходу: смуга ховається з тим, що показувала (текст «Немає зв’язку» сам до виходу не доходить)
  const [last, setLast] = useState<'wait' | 'back' | null>(null);
  const keep = now === 'wait' || now === 'back' ? now : now === 'off' ? null : last;
  if (keep !== last) setLast(keep);
  const k = now ?? keep;
  return (
    <p className={cls('conn', now && 'is-on', k && `conn--${k}`)} role="status">
      {k === 'off' || k === 'wait' ? <i className="spark spark--load" aria-hidden="true" /> : null}
      {k === 'back' && <i className="i i-check" role="img" aria-label={S.online} />}
      {k === 'off' && <span className="conn__t">{S.offline}</span>}
    </p>
  );
}

/** Підпис чіпа: у кімнаті перемоги, у Кодових іменах моя команда кольором команди (system.md «Чіп профілю»). */
function sub(room: RoomView, me: Profile, inGame: boolean) {
  const team = inGame && room.session?.game === 'codenames' ? (room.session.view as unknown as CnView).me?.team : undefined;
  const view = inGame && room.session?.game === 'codenames' ? (room.session.view as unknown as CnView) : undefined;
  if (team && view?.me && view.phase !== 'setup') return <><span className={`t-${team}`}>{S.chipTeam[team]}</span><span className="sep">·</span><b>{S.cnRole[view.me.role].toLocaleLowerCase('uk')}</b></>;
  return <b>{me.name}</b>;
}

export function Bar({ room, me, online, inGame, offline, restarting, regained, back, openProfile, pick, crown, fresh, live, ret }: Props) {
  // ponytail: стеля аватарів у капсулі за шириною шапки; решта лічильником «+N», що відкриває список схованих (меню гравця звідти ж:
  // поки перемог немає, «Перемог» на сторінці немає, а стіл і місця лише картинка).
  // 10 і 8 влазять поруч із чіпом 232 px лише від 1440; на 1280 капсула з 10 давала горизонтальний скрол
  // корона (36) бере місце одного аватара: на 1280 у грі без цього капсула виходила за край на 27 px. Пігулка живої гри (до 200)
  // ширша за «← Кімната» (~110) ще на один аватар: на 1280 з повною кімнатою й довгим станом без цього скрол на 19 px
  const cap = (useMedia('(min-width: 1440px)') ? (inGame || live ? 8 : 10) : 6) - (crown ? 1 : 0) - (live ? 1 : 0);
  const shown = online.length > cap ? online.slice(0, cap - 1) : online;
  const [more, setMore] = useState<Anchor | null>(null);
  return (
    <header className="bar">
      <span className="logo"><i className="spark" aria-hidden="true" />коробка</span>
      <div className="capsule" role="group" aria-label={S.roomAria(room.code)}>
        {inGame && <button className="btn btn--secondary btn--sm capsule__back" type="button" onClick={back}><i className="i i-back" />{S.room}</button>}
        {live && <Live status={live} onClick={ret} />}
        {crown && <Crown open={crown} />}
        <span className="capsule__sep" />
        {shown.map((m) => {
          const inner = <><Who a={m.id === me.id ? me.avatar : m.avatar} host={m.id === room.hostId} name={m.name} /><span className="member__n">{m.name}</span></>;
          const c = cls('member', m.id === me.id && 'is-me', fresh.includes(m.id) && 'is-new');
          return pick && menuable(room, me.id, m.id)
            ? <button className={c} type="button" key={m.id} aria-haspopup="dialog" onClick={(e) => pick(m.id, anchorOf(e.currentTarget))}>{inner}</button>
            : <span className={c} key={m.id}>{inner}</span>;
        })}
        {shown.length < online.length && <button className="count member__more" type="button" aria-haspopup="dialog"
          aria-label={S.morePlayersAria(online.length - shown.length)} onClick={(e) => setMore(anchorOf(e.currentTarget))}>+{online.length - shown.length}</button>}
        <span className="invite"><Invite code={room.code} /><span className="code-inline" role="img" aria-label={S.roomCodeAria(room.code)}>{room.code}</span></span>
      </div>
      {more && <MoreMenu room={room} me={me.id} rest={online.slice(shown.length)} pick={pick} at={more} onClose={() => setMore(null)} />}
      <Sound />
      <div className="me-chip">
        <Av a={me.avatar} />
        <span className="me-chip__t">{sub(room, me, inGame)}</span>
        <button className="btn btn--secondary btn--icon btn--sm" type="button" aria-label={S.profileOf(me.name)} title={S.profile} onClick={openProfile}><i className="i i-edit" /></button>
      </div>
      <Conn offline={offline} restarting={restarting} back={regained} />
    </header>
  );
}

export function MBar({ room, me, inGame, offline, restarting, regained, back, openProfile, crown, live, ret }: Props) {
  return (
    <header className="bar mbar">
      {inGame && <button className="btn btn--secondary btn--icon btn--sm back" type="button" aria-label={S.room} onClick={back}><i className="i i-back" /></button>}
      {live && <Live status={live} onClick={ret} />}
      {crown && <Crown open={crown} />}
      {/* знак · «Запросити» з кодом: смуга зв’язку лягає поверх них, а не на «←» чи гру */}
      <span className="mbar__id">
        <span className="logo logo--mark" role="img" aria-label="коробка"><i className="spark" aria-hidden="true" /></span>
        <span className="invite"><Invite code={room.code} /><span className="code-inline" role="img" aria-label={S.roomCodeAria(room.code)}>{room.code}</span></span>
        <Conn offline={offline} restarting={restarting} back={regained} />
      </span>
      <Sound />
      <button className="me-btn" type="button" aria-label={S.profileOf(me.name)} onClick={openProfile}><Av a={me.avatar} /></button>
    </header>
  );
}

/** Ті, хто за «+N» у капсулі: та сама поверхня, що меню гравця; у того, хто керує, рядок відкриває меню гравця. */
function MoreMenu({ room, me, rest, pick, at, onClose }: { room: RoomView; me: UserId; rest: MemberView[]; pick?: (id: UserId, at: Anchor) => void; at: Anchor; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useMenu(ref, at, onClose);
  useEffect(() => { if (!rest.length) ref.current?.close(); }, [rest.length]);   // усі сховані пішли чи влізли в капсулу
  return (
    <dialog className="pm glass" ref={ref} onClose={onClose} onClick={lightDismiss} aria-labelledby="more-t">
      <span className="sr-only" id="more-t">{S.playersLabel}</span>
      {rest.map((m) => {
        const inner = <><Who a={m.avatar} host={m.id === room.hostId} name={m.name} /><span className="pm__n">{m.name}</span>
          <span className="pm__w" role="img" aria-label={S.winsN(m.wins)}><i className="i i-cup" />{m.wins}</span></>;
        return pick && menuable(room, me, m.id)
          ? <button key={m.id} className="pm__act pm__row" type="button" aria-haspopup="dialog" onClick={(e) => { const a = anchorOf(e.currentTarget); ref.current?.close(); pick(m.id, a); }}>{inner}</button>
          : <div key={m.id} className="pm__act pm__row">{inner}</div>;
      })}
    </dialog>
  );
}

/** Меню гравця (v1 4.4, v2 3.1) для того, хто керує: передати керування (лише власник), прибрати з кімнати з підтвердженням тут само. */
export function PlayerMenu({ m, crown, at, onClose }: { m: MemberView; crown: boolean; at?: Anchor; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [sure, tapKick] = useSure(), [err, setErr] = useState('');
  useMenu(ref, at, onClose);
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

/** Меню корони «Керування» (spec v2 1.5, 2.6): пункти дає гра чистою функцією з view (host.ts), «Правила» завжди.
 *  end: підтверджене завершення; шле й показує відмову власник (Room.tsx), бо меню на ту мить уже закрите. */
export function HostMenu({ game, sid, view, at, end, onClose, players, pick }: { game: GameId; sid: string; view: unknown; at: Anchor; end: (msg: HostAction['msg']) => void;
  onClose: () => void; players?: MemberView[]; pick?: (id: UserId, at: Anchor) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useMenu(ref, at, onClose);
  const acts = hostActionsOf(game, view);
  // пункт зник з-під фокуса (лобі стало партією, «Перемішати» більше немає): фокус на першому пункті, а не на body
  useLayoutEffect(() => {
    const d = ref.current, a = document.activeElement;
    if (d?.open && (!a || a === document.body)) d.querySelector<HTMLElement>('.pm__act')?.focus();
  });
  return (
    <dialog className="pm glass pm--host" ref={ref} onClose={onClose} onClick={lightDismiss} aria-label={S.hostMenu}>
      <HostActs acts={acts} sid={sid} end={end} close={() => ref.current?.close()} />
      <a className="pm__act" href={`/rules/${game}`} target="_blank" rel="noopener" onClick={() => ref.current?.close()}><i className="i i-rules" />{S.rules}</a>
      {/* у грі складу в шапці немає (він у рейках команд), тож меню гравця відкривається звідси */}
      {players && players.length > 0 && pick && <div className="pm__ppl" role="group" aria-label={S.playersLabel}>
        {players.map((m) => (
          <button key={m.id} className="pm__act pm__row" type="button" aria-haspopup="dialog" onClick={() => { ref.current?.close(); pick(m.id, at); }}>
            <Who a={m.avatar} host={false} name={m.name} /><span className="pm__n">{m.name}</span>
            <span className="pm__w" role="img" aria-label={S.winsN(m.wins)}><i className="i i-cup" />{m.wins}</span>
          </button>
        ))}
      </div>}
    </dialog>
  );
}

/** Пункти меню корони. Підтверджене завершення спершу закриває меню, потім іде до end: dialog не лишається у верхньому шарі, коли знімок
 *  міняє екран переходом (shared/vt.ts), а повторний тап нікуди не дійде, бо підтвердження приймається лише через 400 мс після озброєння.
 *  Решта (перемішати) чекає ack зі знімком (net.ts) з відкритим меню, і поки дія в дорозі, другий тап нічого не шле; відмова в рядку меню.
 *  Озброєння скидає нова сесія чи scope пункту (хід, партія); кнопки лишаються тими самими вузлами, тож фокус не губиться.
 *  ponytail: одне озброєння на меню, бо пункт із sure поки один (завершити). */
function HostActs({ acts, sid, end, close }: { acts: HostAction[]; sid: string; end: (msg: HostAction['msg']) => void; close: () => void }) {
  const [sure, tap] = useSure(`${sid}:${acts.map((h) => `${h.key}=${h.scope ?? ''}`).join()}`);
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const go = async (h: HostAction) => {
    if (busy) return;
    if (h.sure) {
      close();
      return end(h.msg);
    }
    setBusy(true);
    const a = await send(h.msg);
    setBusy(false);
    if (a.ok) close();
    else setErr(a.code === 'OFFLINE' ? S.offline : S.tryAgain);
  };
  return (
    <>
      {acts.map((h) => (
        <button key={h.key} className={cls('pm__act', h.sure && sure && 'is-sure')} type="button" aria-disabled={busy || undefined}
          onClick={() => { setErr(''); (h.sure ? tap(() => void go(h)) : void go(h)); }}>
          <i className={`i ${h.icon}`} />{h.sure && sure ? h.sure : h.label}
        </button>
      ))}
      <p className="pm__msg" role="status">{err}</p>
    </>
  );
}
