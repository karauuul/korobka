// Зміни профілю за столом і виняткове повернення у форму, якщо браузер не зберіг cookie.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Avatar } from '../shared/avatar.ts';
import { isMuted, setMuted } from '../shared/audio.ts';
import { randomAvatar, saveProfile, store } from '../shared/me.ts';
import type { ProfileUpdate } from '../shared/protocol.ts';
import { S } from '../shared/strings/index.ts';
import { useSure } from '../shared/sure.ts';
import { cleanText } from '../shared/text.ts';
import { connect, send } from './net.ts';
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
      release = invite(box.current, get(), async (me, until) => {
        set({ me, landing: true });
        connect();
        await new Promise<void>(done => setTimeout(done, Math.max(0, until - performance.now())));
        if (!get().me) throw new Error('cookie');
        set({ landing: false });
      });
    }).catch(() => setFailed(true));
    return () => release?.();
  }, []);
  return failed ? retry : <div style={{ display: 'contents' }} ref={box} />;
}

// ---------- панель профілю (04): живі зміни без «Зберегти» ----------
export function ProfileSheet({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { me, room } = useStore();
  const [name, setNameState] = useState(me!.name);
  const [err, setErr] = useState(''), [sure, tapLeave] = useSure(), [sound, setSound] = useState(!isMuted());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined), queued = useRef<ProfileUpdate | null>(null), busy = useRef(false);
  const stat = room?.members.find((m) => m.id === me!.id) ?? { wins: 0, plays: 0 };
  const avatar = me!.avatar;

  /** Один POST за раз: інакше старший запит, що прийшов на сервер пізніше, перезаписав би новіший нік.
   *  Зміни, що набігли за час запиту, летять одним наступним, коли він закінчиться. */
  const flush = () => {
    clearTimeout(timer.current);
    if (busy.current) return;
    const p = queued.current;
    queued.current = null;
    if (!p) return;
    busy.current = true;
    saveProfile(p).then((saved) => {
      store(p);
      const me = get().me;   // між POST і відповіддю сокет міг закритися 4001: тоді профіль знову крок профілю
      if (!queued.current && me) { setErr(''); set({ me: { ...me, name: saved.name } }); }
    }, () => { if (!queued.current) setErr(S.saveFailed); }).finally(() => {
      busy.current = false;
      flush();
    });
  };
  /** Зміна видна одразу на всіх моїх аватарах (стор), на сервер летить з debounce 400 мс; порожній нік не шлемо. */
  const change = (next: { name?: string; avatar?: Avatar }) => {
    const nm = next.name ?? name, av = next.avatar ?? avatar, clean = cleanText(nm);
    if (next.name !== undefined) setNameState(nm);
    set({ me: { ...get().me!, avatar: av, ...(clean ? { name: clean } : {}) } });
    if (!clean) return;
    queued.current = { name: clean, avatar: av };
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 400);
  };

  useEffect(() => {
    ref.current?.showModal();
    return flush;   // закрили раніше за 400 мс: зміна однаково йде на сервер
  }, []);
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
