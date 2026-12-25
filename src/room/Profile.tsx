// Зміни профілю за столом і виняткове повернення у форму, якщо браузер не зберіг cookie.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Avatar } from '../shared/avatar.ts';
import { isMuted, setMuted } from '../shared/audio.ts';
import { randomAvatar, saveProfile, store } from '../shared/me.ts';
import type { Profile, ProfileUpdate } from '../shared/protocol.ts';
import { S } from '../shared/strings/index.ts';
import { useSure } from '../shared/sure.ts';
import { cleanText } from '../shared/text.ts';
import { arrive } from './arrive.ts';
import { connect, edit, send } from './net.ts';
import { get, set, useStore } from './store.ts';
import { Av, cls, lightDismiss, shut, softCancel } from './ui.tsx';
import { Maker, NameBar } from './Door.tsx';

export function ProfileStep({ retry }: { retry: ReactNode }) {
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let release: (() => void) | undefined;
    void import('./invite.ts').then(({ invite }) => {
      if (!box.current) return;
      release = invite(box.current, get(), async (me, since) => {
        set({ me, landing: true });
        connect();
        await arrive(since, () => { if (get().me) set({ landing: false }); });
        if (!get().me) throw new Error('cookie');
      });
    }).catch(() => setFailed(true));
    return () => release?.();
  }, []);
  return failed ? retry : <div style={{ display: 'contents' }} ref={box} />;
}

// ---------- панель профілю (04): живі зміни без «Зберегти» ----------
// Правка живе довше за шторку: її можна закрити й відкрити знову, поки запит ще летить.
let timer: ReturnType<typeof setTimeout> | undefined, queued: ProfileUpdate | null = null, busy = false;
/** Рядок помилки відкритої шторки; null: закрита. */
let tell: ((err: string) => void) | null = null;

/** Один POST за раз: інакше старший запит, що прийшов на сервер пізніше, перезаписав би новіший нік.
 *  Зміни, що набігли за час запиту, летять одним наступним, коли він закінчиться. */
function flush() {
  clearTimeout(timer);
  if (busy) return;
  const p = queued;
  queued = null;
  if (!p) return;
  busy = true;
  edit.echo = p;
  saveProfile(p).then((saved) => {
    store(p);
    if (!queued) tell?.('');
    if (edit.echo) edit.server = null;   // луна ще в дорозі: усе, що чекало, старіше за збережене
    if (edit.mine === p) release(saved);
  }, () => { edit.echo = null; if (!queued) tell?.(S.saveFailed); }).finally(() => {
    busy = false;
    if (queued) flush();
    else if (!tell) release();
  });
}
/** Своєї правки більше немає: далі знову діє профіль сервера, найновіший із тих, що чекали. */
function release(saved?: Profile) {
  const { mine, server } = edit, me = get().me;   // між POST і відповіддю сокет міг закритися 4001: тоді профіль знову крок профілю
  edit.mine = edit.server = null;
  if (mine && me) set({ me: server ?? { ...me, name: saved?.name ?? me.name } });
}

export function ProfileSheet({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { me, room } = useStore();
  const [name, setNameState] = useState(me!.name);
  const [err, setErr] = useState(''), [sure, tapLeave] = useSure(undefined, 0), [sound, setSound] = useState(!isMuted());
  const stat = room?.members.find((m) => m.id === me!.id) ?? { wins: 0, plays: 0 };
  const avatar = me!.avatar;

  /** Зміна видна одразу на всіх моїх аватарах (стор), на сервер летить з debounce 400 мс; порожній нік не шлемо. */
  const change = (next: { name?: string; avatar?: Avatar }) => {
    const nm = next.name ?? name, av = next.avatar ?? avatar, clean = cleanText(nm);
    if (next.name !== undefined) setNameState(nm);
    set({ me: { ...get().me!, avatar: av, ...(clean ? { name: clean } : {}) } });
    edit.mine = { name: clean, avatar: av };
    if (!clean) return;
    queued = edit.mine;
    clearTimeout(timer);
    timer = setTimeout(flush, 400);
  };

  useEffect(() => {
    ref.current?.showModal();
    tell = setErr;
    return () => {
      tell = null;
      flush();   // закрили раніше за 400 мс: зміна однаково йде на сервер
      if (!busy) release();
    };
  }, []);
  // нік змінився не звідси (інша вкладка чи пристрій): поле бере його, інакше наступна зміна вигляду повернула б старий
  useEffect(() => { if (cleanText(name) !== me!.name) setNameState(me!.name); }, [me!.name]);
  const leave = () => tapLeave(() => void send({ t: 'room.leave' }));   // далі сервер закриває 4003, net веде на /

  return (
    <dialog className="pf glass" ref={ref} onClose={onClose} onCancel={softCancel} onClick={lightDismiss} aria-labelledby="pf-t">
      <i className="pf__grab" aria-hidden="true" />
      <header className="pf__head">
        <span className="t-label" id="pf-t">{S.profile}</span>
        <span className="pf__msg" role="status">{err}</span>
        <button className="btn btn--secondary btn--icon btn--sm" type="button" aria-label={S.close} onClick={() => shut(ref.current)}><i className="i i-close" /></button>
      </header>
      <div className="pf-card">
        <div className="pf-stage" data-c={avatar.c}><Av a={avatar} /><b className="pf-name">{cleanText(name) || me!.name}</b></div>
        <div className="pf-stats">
          <div className="stat"><b>{stat.wins}</b><span>{S.winsWord(stat.wins)}</span></div>
          <div className="stat"><b>{stat.plays}</b><span>{S.playsWord(stat.plays)}</span></div>
        </div>
      </div>
      <Maker a={avatar} pick={(a) => change({ avatar: a })}>
        <div className="mk-row">
          <label className="mk-row__h" htmlFor="pf-nick"><span className="t-label">{S.nick}</span></label>
          <NameBar id="pf-nick" name={name} setName={(v) => change({ name: v })} dice={() => change({ avatar: randomAvatar() })} />
        </div>
      </Maker>
      <div className="pf-foot">
        <button className={cls('pf-leave', sure && 'is-sure')} type="button" onClick={leave}><i className="i i-leave" />{sure ? S.leaveSure : S.leave}</button>
        <button className="pf-sound" type="button" role="switch" aria-checked={sound} onClick={() => { setMuted(sound); setSound(!sound); }}>
          <i className={cls('i', sound ? 'i-sound' : 'i-mute')} />{S.sound}<i className="sw" aria-hidden="true" />
        </button>
      </div>
    </dialog>
  );
}
