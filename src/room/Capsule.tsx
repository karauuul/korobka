// Шапка кімнати (system.md «Сітка», «Ідея»): десктоп = локап · капсула (учасники, код, «Запросити») · чіп профілю;
// телефон = [←] знак · код · посилання · [корона] · мій аватар. У грі першим «← Кімната», поверх кімнати під час сесії на його
// місці пігулка живої гри (тап повертає в гру). Смуга зв’язку поверх знака.
// Корона (меню «Керування») лише в того, хто керує, поки йде сесія: завершити партію й дії гри (host.ts гри).
import { memo, useLayoutEffect, useRef, useState } from 'react';
import type { View as CnView } from '../games/codenames/types.ts';
import type { GameId } from '../games/meta.ts';
import type { MemberView, Profile, RoomView, UserId } from '../shared/protocol.ts';
import { openRules, plainClick } from '../shared/rules.ts';
import { S } from '../shared/strings/index.ts';
import { useSure, useSureKey } from '../shared/sure.ts';
import { ChatBtn } from './Chat.tsx';
import { hostActionsOf } from './games.ts';
import type { GameStatus, HostAction, PlayerAction } from './game-props.ts';
import { send } from './net.ts';
import { get } from './store.ts';
import { Av, Invite, Live, Nick, Sound, Who, anchorOf, cls, lightDismiss, menuable, shut, softCancel, useMedia, useMenu, type Anchor } from './ui.tsx';

/** pick є лише в того, хто керує: тап по чужому аватару відкриває меню гравця. crown: лише в того, хто керує, поки йде сесія.
 *  live: стан сесії, поверх якої людина дивиться на кімнату (пігулка замість «←», ret повертає в гру). */
type Props = { room: RoomView; me: Profile; online: MemberView[]; inGame: boolean; offline: boolean; restarting: boolean; regained: boolean; back: () => void; openProfile: () => void;
  crown?: (at: Anchor) => void; fresh: readonly UserId[]; live?: GameStatus; ret: () => void };

/** Правила посеред партії для всіх (у лобі вони в рядку гри): забув правило, тап, шторка поверх столу, гра під нею йде далі. */
/** Шапка memo і на хід не перемальовується, тож view для «Зараз» береться зі стору в мить натиску. */
const RulesBtn = ({ game }: { game: GameId }) => (
  <a className="btn btn--secondary btn--icon btn--sm rules-btn" href={`/rules/${game}`} aria-label={S.rules} title={S.rules}
    onClick={(e) => {
      if (!plainClick(e)) return;
      e.preventDefault();
      const st = get();
      openRules(game, e.currentTarget, undefined, { view: st.room?.session?.view, me: st.me?.id });
    }}><i className="i i-rules" /></a>
);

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

/** Ключ підпису чіпа в Bar: команда й роль змінюються рідко, тож memo не перемальовує шапку на кожен хід чи мітку. */
function subKey(room: RoomView, inGame: boolean) {
  if (!inGame || room.session?.game !== 'codenames') return '';
  const view = room.session.view as unknown as CnView;
  return view.me && view.phase !== 'setup' ? `${view.me.team}:${view.me.role}` : '';
}

function sameBar(a: Props, b: Props) {
  return a.room.id === b.room.id && a.room.code === b.room.code
    && a.me.name === b.me.name && a.me.avatar.c === b.me.avatar.c && a.me.avatar.s === b.me.avatar.s && a.me.avatar.p === b.me.avatar.p
    && a.inGame === b.inGame && a.offline === b.offline && a.restarting === b.restarting && a.regained === b.regained
    && a.room.session?.game === b.room.session?.game
    && a.back === b.back && a.openProfile === b.openProfile && a.crown === b.crown && a.ret === b.ret
    && a.live?.tone === b.live?.tone && a.live?.text === b.live?.text
    && subKey(a.room, a.inGame) === subKey(b.room, b.inGame);
}

export const Bar = memo(function Bar({ room, me, inGame, offline, restarting, regained, back, openProfile, crown, live, ret }: Props) {
  const connOn = offline || restarting || regained;
  return (
    <header className={cls('bar', connOn && 'has-conn')}>
      <a className="logo" href="/" aria-label={S.homeAria} />
      <div className="capsule" role="group" aria-label={S.roomAria(room.code)}>
        {inGame && <button className="btn btn--secondary btn--sm capsule__back" type="button" onClick={back}><i className="i i-back" />{S.room}</button>}
        {!inGame && <a className="btn btn--secondary btn--sm capsule__home" href="/"><i className="i i-back" />{S.home}</a>}
        {live && <Live status={live} onClick={ret} />}
        {crown && <Crown open={crown} />}
        <span className="capsule__sep" />
        <span className="invite"><Invite id={room.id} /><span className="code-inline" role="img" aria-label={S.roomCodeAria(room.code)}>{room.code}</span></span>
      </div>
      {inGame && room.session && <RulesBtn game={room.session.game} />}
      <ChatBtn />
      <Sound />
      <div className="me-chip">
        <Av a={me.avatar} />
        <span className="me-chip__t">{sub(room, me, inGame)}</span>
        <button className="btn btn--secondary btn--icon btn--sm" type="button" aria-label={S.profile} onClick={openProfile}><i className="i i-edit" /></button>
      </div>
      <Conn offline={offline} restarting={restarting} back={regained} />
    </header>
  );
}, sameBar);

export const MBar = memo(function MBar({ room, me, inGame, offline, restarting, regained, back, openProfile, crown }: Props) {
  const connOn = offline || restarting || regained;
  return (
    <header className={cls('bar mbar', crown && 'has-act', offline && 'is-off')}>
      {inGame && <button className="btn btn--secondary btn--icon btn--sm back" type="button" aria-label={S.room} onClick={back}><i className="i i-back" /><span className="back__t" aria-hidden="true">{S.room}</span></button>}
      {/* пігулки живої гри в шапці телефону немає: у підгляді вона вже стоїть великою кнопкою в доку, а в шапці була тьмяною
          крапкою без підпису поруч зі стрілкою «Головна» без підпису (обхід 06.12) */}
      {crown && <Crown open={crown} />}
      {/* знак · «Запросити» з кодом: смуга зв’язку лягає поверх них, а не на «←» чи гру */}
      <span className={cls('mbar__id', connOn && 'has-conn', offline && 'has-conn-off')}>
        {inGame ? <a className="logo logo--mark" href="/" aria-label={S.homeAria} />
          : <a className="btn btn--secondary btn--sm back back--home" href="/" aria-label={S.home}><i className="i i-back" /><span className="back__t" aria-hidden="true">{S.home}</span></a>}
        <span className="invite"><Invite id={room.id} /><span className="code-inline" role="img" aria-label={S.roomCodeAria(room.code)}>{room.code}</span></span>
        <Conn offline={offline} restarting={restarting} back={regained} />
      </span>
      {inGame && room.session && <RulesBtn game={room.session.game} />}
      <ChatBtn />
      <Sound />
      <button className="me-btn" type="button" aria-label={S.profileOf(me.name)} onClick={openProfile}><Av a={me.avatar} /></button>
    </header>
  );
}, sameBar);

/** Меню гравця (v1 4.4, v2 3.1) для того, хто керує: передати керування (лише власник), прибрати з кімнати з підтвердженням тут само. */
export function PlayerMenu({ m, room, me, acts, crown, at, onClose }: { m: MemberView; room: RoomView; me: UserId; acts: PlayerAction[]; crown: boolean; at?: Anchor; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [sure, tapKick] = useSure(), [err, setErr] = useState('');
  useMenu(ref, at, onClose);
  const act = async (msg: Parameters<typeof send>[0]) => {
    const a = await send(msg);
    if (a.ok) shut(ref.current);
    else setErr(a.code === 'OFFLINE' ? S.offline : S.tryAgain);
  };
  // себе не прибирають і собі керування не передають; власника прибирає лише він сам (spec 2.8)
  const other = menuable(room, me, m.id);
  return (
    <dialog className="pm glass" ref={ref} onClose={onClose} onCancel={softCancel} onClick={lightDismiss} aria-labelledby="pm-t">
      <header className="pm__who">
        <Av a={m.avatar} />
        <b className="pm__n" id="pm-t"><Nick name={m.name} /></b>
        <span className="pm__w" role="img" aria-label={S.winsN(m.wins)}><i className="i i-cup" />{m.wins}</span>
      </header>
      {acts.map((h) => <button key={h.key} className="pm__act" type="button" onClick={() => act(h.msg)}><i className={`i ${h.icon}`} />{h.label}</button>)}
      {other && crown && <button className="pm__act" type="button" onClick={() => act({ t: 'room.crown', user: m.id })}><i className="i i-crown" />{S.crown}</button>}
      {other && <button className={cls('pm__act', sure && 'is-sure')} type="button" onClick={() => tapKick(() => void act({ t: 'room.kick', user: m.id }))}>
        <i className="i i-leave" />{sure ? S.kickSure : S.kick}
      </button>}
      <p className="pm__msg" role="status">{err}</p>
    </dialog>
  );
}

/** Меню корони «Керування» (spec v2 1.5, 2.6): пункти дає гра чистою функцією з view (host.ts), «Правила» завжди.
 *  end: підтверджене завершення; шле й показує відмову власник (Room.tsx), бо меню на ту мить уже закрите. */
export function HostMenu({ game, sid, view, at, end, onClose }: { game: GameId; sid: string; view: unknown; at: Anchor; end: (msg: HostAction['msg']) => void;
  onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useMenu(ref, at, onClose);
  const acts = hostActionsOf(game, view);
  // пункт зник з-під фокуса (лобі стало партією, «Перемішати» більше немає): фокус на першому пункті, а не на body
  useLayoutEffect(() => {
    const d = ref.current, a = document.activeElement;
    if (d?.open && (!a || a === document.body)) d.querySelector<HTMLElement>('.pm__act')?.focus();
  });
  return (
    <dialog className="pm glass pm--host" ref={ref} onClose={onClose} onCancel={softCancel} onClick={lightDismiss} aria-label={S.hostMenu}>
      <HostActs acts={acts} sid={sid} end={end} close={(then) => shut(ref.current, then)} />
      <a className="pm__act" href={`/rules/${game}`} onClick={(e) => {
        if (!plainClick(e)) return;
        e.preventDefault();
        const ret = (at.el.isConnected ? at.el : at.find?.()) as HTMLElement | null;
        const st = get();
        shut(ref.current, () => openRules(game, ret, undefined, { view: st.room?.session?.view, me: st.me?.id }));
      }}><i className="i i-rules" />{S.rules}</a>
    </dialog>
  );
}

/** Пункти меню корони. Підтверджене завершення спершу закриває меню тим самим рухом назад (160 мс, як після відмови), і лише тоді
 *  іде до end: dialog не лишається у верхньому шарі, коли знімок міняє екран переходом (shared/vt.ts), а фокус стає на те, що дія
 *  відкрила (заголовок підсумків). Поки меню їде, другий тап нічого не шле (busy), і пункт лишається «Так, завершити».
 *  Решта (перемішати) чекає ack зі знімком (net.ts) з відкритим меню, і поки дія в дорозі, другий тап нічого не шле; відмова в рядку меню.
 *  Озброєння скидає нова сесія чи scope пункту (хід, партія); кнопки лишаються тими самими вузлами, тож фокус не губиться.
 *  Озброєння своє в кожного пункту (useSureKey): у Змовнику поруч «Пропустити», «Анулювати» й «Завершити». */
function HostActs({ acts, sid, end, close }: { acts: HostAction[]; sid: string; end: (msg: HostAction['msg']) => void; close: (then?: () => void) => void }) {
  const [armed, tap] = useSureKey(`${sid}:${acts.map((h) => `${h.key}=${h.scope ?? ''}`).join()}`);
  const [busyKey, setBusyKey] = useState<string | null>(null), [err, setErr] = useState(''), busy = busyKey !== null;
  const go = async (h: HostAction) => {
    if (busy) return;
    if (h.sure) {
      setBusyKey(h.key);
      return close(() => end(h.msg));
    }
    setBusyKey(h.key);
    const a = await send(h.msg);
    setBusyKey(null);
    if (a.ok) close();
    else setErr(a.code === 'OFFLINE' ? S.offline : S.tryAgain);
  };
  return (
    <>
      {acts.map((h) => (
        <button key={h.key} className={cls('pm__act', h.sure && (armed === h.key || busyKey === h.key) && 'is-sure')} type="button" aria-disabled={busy || undefined}
          onClick={() => { setErr(''); (h.sure ? tap(h.key, () => void go(h)) : void go(h)); }}>
          <i className={`i ${h.icon}`} />{h.sure && (armed === h.key || busyKey === h.key) ? h.sure : h.label}
        </button>
      ))}
      <p className="pm__msg" role="status">{err}</p>
    </>
  );
}
