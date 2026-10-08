// Профіль (spec v2 2.5; 01-entry-invite, 04-profile, 04-profile-m): конструктор аватара, нік з кубиком,
// перший вхід за посиланням (крок профілю перед сокетом) і панель профілю з чіпа (живі зміни, debounce 400 мс).
import { Fragment, useEffect, useId, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { COLORS, PATTERNS, SHAPES, type Avatar } from '../shared/avatar.ts';
import { isMuted, setMuted } from '../shared/audio.ts';
import { randomAvatar, store, stored } from '../shared/me.ts';
import type { Profile, ProfileUpdate } from '../shared/protocol.ts';
import { S } from '../shared/strings/index.ts';
import { cleanText } from '../shared/text.ts';
import { connect, send } from './net.ts';
import { get, set, useStore } from './store.ts';
import { Art, Av, PHONE, cls, useMedia } from './ui.tsx';

/** POST /api/profile (В17): один шлях для створення і зміни. */
async function save(p: ProfileUpdate): Promise<Profile> {
  const r = await fetch('/api/profile', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p), signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(String(r.status));
  return ((await r.json()) as { me: Profile }).me;
}

// ---------- конструктор (той самий .mk, що на вході) ----------
function Row({ label, value, grid, children }: { label: string; value: string; grid: string; children: ReactNode }) {
  const id = useId();
  return (
    <div className="mk-row" role="group" aria-labelledby={id}>
      <span className="mk-row__h"><span className="t-label" id={id}>{label}</span><em>{value.toLocaleLowerCase('uk')}</em></span>
      <div className={cls('mk-grid', grid)}>{children}</div>
    </div>
  );
}

/** Колір, форма, візерунок; гліфи й латки мають колір, обраний зараз (data-c на .mk). children: ряд ніка в панелі 04. */
function Maker({ a, pick, children }: { a: Avatar; pick: (a: Avatar) => void; children?: ReactNode }) {
  const opt = (on: boolean, label: string, click: () => void, inner: ReactNode) => (
    <button key={label} className={cls('opt', on && 'is-on')} type="button" aria-label={label} aria-pressed={on} onClick={click}>{inner}</button>
  );
  return (
    <div className="mk" data-c={a.c}>
      {children}
      <Row label={S.avColor} value={S.colorNames[a.c]} grid="mk-grid--sw">
        {COLORS.map((c) => (
          <button key={c} className={cls('swatch', a.c === c && 'is-on')} data-c={c} type="button" aria-label={S.colorNames[c]} aria-pressed={a.c === c}
            onClick={() => pick({ ...a, c })} />
        ))}
      </Row>
      <Row label={S.avShape} value={S.shapeNames[a.s]} grid="">
        {SHAPES.map((s) => opt(a.s === s, S.shapeNames[s], () => pick({ ...a, s }), <i className="glyph" data-shape={s} />))}
      </Row>
      <Row label={S.avPattern} value={S.patternNames[a.p]} grid="mk-grid--pat">
        {PATTERNS.map((p) => opt(a.p === p, S.patternNames[p], () => pick({ ...a, p }), <i className="patch" data-pat={p === 'solid' ? undefined : p} />))}
      </Row>
    </div>
  );
}

function NameBar({ id, name, setName, dice, onEnter }: { id: string; name: string; setName: (n: string) => void; dice: () => void; onEnter?: () => void }) {
  return (
    <div className="namebar">
      <input id={id} className="field" value={name} placeholder={S.nick} maxLength={16} autoComplete="nickname" spellCheck={false}
        enterKeyHint={onEnter ? 'go' : 'done'} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') onEnter?.(); }} />
      <button className="btn btn--secondary btn--icon" type="button" aria-label={S.dice} onClick={dice}><i className="i i-dice" /></button>
    </div>
  );
}

// ---------- перший вхід за посиланням (01-entry-invite): профіль, далі сокет ----------
const SEATS = [0, 2, 3, 5, 1, 4, 6, 8];
const k = (n: number) => ({ '--k': n }) as CSSProperties;

/** «Увійти» прилипає над клавіатурою телефона (spec v2 3.2): висота клавіатури з visualViewport у --kb. */
function useKeyboardInset() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const f = () => document.documentElement.style.setProperty('--kb', `${Math.max(0, innerHeight - vv.height - vv.offsetTop)}px`);
    vv.addEventListener('resize', f);
    vv.addEventListener('scroll', f);
    f();
    return () => { vv.removeEventListener('resize', f); vv.removeEventListener('scroll', f); };
  }, []);
}

export function ProfileStep() {
  const { code, present } = useStore();
  const phone = useMedia(PHONE);
  const [p, setP] = useState<ProfileUpdate>(() => stored() ?? { name: '', avatar: randomAvatar(present.map((x) => x.avatar.c)) });
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  useKeyboardInset();
  const name = cleanText(p.name);
  const enter = async () => {
    if (!name || busy) return;
    setBusy(true);
    setErr('');
    try {
      const me = await save({ name, avatar: p.avatar });
      store({ name: me.name, avatar: me.avatar });
      set({ me });
      connect();
    } catch {
      setErr(S.saveFailed);
      setBusy(false);
    }
  };
  const go = (
    <button className="btn btn--primary btn--lg" type="button" disabled={!name} aria-busy={busy || undefined} onClick={enter}>
      {name ? S.enter : S.needNick}
    </button>
  );
  const others = present.slice(0, SEATS.length);
  return (
    <div className="app app--invite">
      <header className="bar"><span className="logo"><i className="spark" aria-hidden="true" />коробка</span></header>
      <main className="entry entry--invite">
        <section className="door door--room" aria-labelledby="door-t" data-c={p.avatar.c}>
          <div className="door__art" aria-hidden="true">
            <div className="ring">
              <i className="ring__floor" /><i className="ring__pool" />
              {Array.from({ length: 12 }, (_, n) => <i key={n} className={cls('ring__seat', n === 7 && 'ring__seat--lit')} style={k(n)} />)}
              {others.map((m, i) => <Fragment key={i}><i className="ring__sh" style={k(SEATS[i])} /><Av a={m.avatar} className="ring__av" style={k(SEATS[i])} /></Fragment>)}
              <i className="ring__sh" style={k(7)} /><Av a={p.avatar} className="ring__av" style={k(7)} />
            </div>
          </div>
          <span className="t-label">{S.room}</span>
          <h1 className="door__code num" id="door-t">{code}</h1>
          <div className="door__party" aria-label={S.inRoom(present.length)}>
            {present.map((m, i) => (
              <div className="player" key={i}><span className="av-wrap"><Av a={m.avatar} /></span><span className="player__n">{m.name}</span></div>
            ))}
          </div>
          {!phone && <div className="door__cta">{go}</div>}
          <p className="door__msg" role="status">{err}</p>
          <div className="door__games">
            <div className="t-label">{S.games}</div>
            <div className="switcher">
              {(['codenames', 'detective'] as const).map((id) => (
                <div className="switch" key={id}><Art game={id} /><span className="switch__l"><b>{S.title(id)}</b><span>{S.gameMeta(id)}</span></span></div>
              ))}
            </div>
          </div>
        </section>
        <section className="block me" aria-labelledby="me-t">
          <div className="block__head"><h2 className="t-label" id="me-t">{S.profile}</h2></div>
          <div className="me__row">
            <div className="me__stage" data-c={p.avatar.c}><Av a={p.avatar} /></div>
            <div className="mk-row me__nick">
              <label className="mk-row__h" htmlFor="nick"><span className="t-label">{S.nick}</span></label>
              <NameBar id="nick" name={p.name} setName={(n) => setP({ ...p, name: n })} onEnter={enter}
                dice={() => setP({ ...p, avatar: randomAvatar(present.map((x) => x.avatar.c)) })} />
            </div>
          </div>
          <Maker a={p.avatar} pick={(avatar) => setP({ ...p, avatar })} />
        </section>
      </main>
      {phone && <div className="dock dock--kb"><div className="dock__in glass">{go}</div></div>}
    </div>
  );
}

// ---------- панель профілю (04): живі зміни без «Зберегти» ----------
export function ProfileSheet({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { me, room } = useStore();
  const [name, setNameState] = useState(me!.name);
  const [err, setErr] = useState(''), [sure, setSure] = useState(false), [sound, setSound] = useState(!isMuted());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined), queued = useRef<ProfileUpdate | null>(null), n = useRef(0);
  const stat = room?.members.find((m) => m.id === me!.id) ?? { wins: 0, plays: 0 };
  const avatar = me!.avatar;

  const flush = () => {
    clearTimeout(timer.current);
    const p = queued.current;
    queued.current = null;
    if (!p) return;
    const mine = ++n.current;
    save(p).then((saved) => {
      store(p);
      if (mine === n.current) { setErr(''); set({ me: { ...get().me!, name: saved.name } }); }
    }, () => { if (mine === n.current) setErr(S.saveFailed); });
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
  useEffect(() => {
    if (!sure) return;
    const t = setTimeout(() => setSure(false), 4000);
    return () => clearTimeout(t);
  }, [sure]);

  const light = (e: MouseEvent<HTMLDialogElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (e.target === e.currentTarget && (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right)) e.currentTarget.close();
  };
  const leave = () => { if (!sure) return setSure(true); void send({ t: 'room.leave' }); };   // далі сервер закриває 4003, net веде на /

  return (
    <dialog className="pf glass" ref={ref} onClose={onClose} onClick={light} aria-labelledby="pf-t">
      <i className="pf__grab" aria-hidden="true" />
      <header className="pf__head">
        <span className="t-label" id="pf-t">{S.profile}</span>
        <span className="pf__msg" role="status">{err}</span>
        <button className="btn btn--secondary btn--icon btn--sm" type="button" aria-label={S.close} onClick={() => ref.current?.close()}><i className="i i-close" /></button>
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
          <i className={cls('i', sound ? 'i-check' : 'i-close')} />{S.sound}
        </button>
      </div>
    </dialog>
  );
}
