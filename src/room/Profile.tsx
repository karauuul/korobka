// Профіль (spec v2 2.5; 01-entry-invite, 04-profile, 04-profile-m): конструктор аватара, нік з кубиком,
// перший вхід за посиланням (крок профілю перед сокетом) і панель профілю з чіпа (живі зміни, debounce 400 мс).
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { GAMES, type GameId } from '../games/meta.ts';
import { COLORS, PATTERNS, SHAPES, type Avatar } from '../shared/avatar.ts';
import { isMuted, setMuted } from '../shared/audio.ts';
import { randomAvatar, store, stored } from '../shared/me.ts';
import type { Profile, ProfileUpdate } from '../shared/protocol.ts';
import { S } from '../shared/strings/index.ts';
import { useSure } from '../shared/sure.ts';
import { cleanText } from '../shared/text.ts';
import { PLAYABLE } from './games.ts';
import { connect, send } from './net.ts';
import { get, set, useStore } from './store.ts';
import { Art, Av, PHONE, Ring, Who, cls, lightDismiss, useMedia } from './ui.tsx';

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
const FINE = '(hover: hover) and (pointer: fine)';   // як поле коду на головній: на телефоні клавіатура сама не вискакує
const LAND = 600;   // посадка аватара: екран кімнати чекає на неї, але не довше

/** Номер хвилини гри, що йде (перша хвилина = 1), від since у годиннику клієнта, зведеному до серверного. */
const minuteOf = (since: number, now: number) => Math.floor(Math.max(0, now - since) / 60_000) + 1;

/** Хвилини гри від since; наступний тік на найближчій межі хвилини від since (+50 мс, щоб таймер не спрацював на мить раніше). */
function useMinutes(since: number | null) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (since === null) return;
    let t: ReturnType<typeof setTimeout>;
    const next = () => {
      const into = Math.max(0, Date.now() - since) % 60_000;
      t = setTimeout(() => { tick((n) => n + 1); next(); }, 60_000 - into + 50);
    };
    next();
    return () => clearTimeout(t);
  }, [since]);
  return since === null ? 0 : minuteOf(since, Date.now());
}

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
  const { code, present, game, me } = useStore();
  const phone = useMedia(PHONE);
  const [p, setP] = useState<ProfileUpdate>(() => stored() ?? { name: '', avatar: randomAvatar(present.map((x) => x.avatar.c)) });
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [landing, setLanding] = useState(false);
  const hold = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Сокет закрився 4001 посеред посадки (cookie не збереглась): net скинув me і landing, форма та сама, тож спроба
  // скидається тут, інакше busy назавжди блокував би наступний Enter
  useEffect(() => {
    if (me) return;
    clearTimeout(hold.current);
    setBusy(false);
    setLanding(false);
  }, [me]);
  const minutes = useMinutes(game?.since ?? null);
  useKeyboardInset();
  useEffect(() => {
    if (!p.name && matchMedia(FINE).matches) document.getElementById('nick')?.focus({ preventScroll: true });
  }, []);
  const name = cleanText(p.name);
  /** Посадка (аватар підстрибує на світле місце, нік стає в ряд) грає, поки летять POST і сокет; без руху екран міняється одразу. */
  const enter = async () => {
    if (!name || busy) return;
    setBusy(true);
    setErr('');
    const move = !matchMedia('(prefers-reduced-motion: reduce)').matches, t0 = performance.now();
    setLanding(move);
    try {
      const me = await save({ name, avatar: p.avatar });
      store({ name: me.name, avatar: me.avatar });
      set({ me, landing: move });
      connect();
      if (move) hold.current = setTimeout(() => set({ landing: false }), Math.max(0, LAND - (performance.now() - t0)));
    } catch {
      setErr(S.saveFailed);
      setBusy(false);
      setLanding(false);
    }
  };
  const go = (
    <button className="btn btn--primary btn--lg" type="button" disabled={!name} aria-busy={busy || undefined} onClick={enter}>
      {name ? S.enter : S.needNick}
    </button>
  );
  return (
    <div className="app app--invite">
      <header className="bar"><span className="logo"><i className="spark" aria-hidden="true" />коробка</span></header>
      <main className="entry entry--invite">
        <section className={cls('door door--room', landing && 'is-landing')} aria-labelledby="door-t" data-c={p.avatar.c}>
          <Ring me={p.avatar} others={present.map((m, i) => ({ id: String(i), a: m.avatar }))} />
          <span className="t-label">{S.room}</span>
          <h1 className="door__code num" id="door-t">{code}</h1>
          {game && <p className="door__live"><i className="dot dot--live" aria-hidden="true" /><span><b>{S.title(game.id)}</b> · {S.minutesN(minutes)}</span></p>}
          <div className="door__party" role="group" aria-label={S.inRoom(present.length)}>
            {present.map((m, i) => (
              <div className="player" key={i}><Who a={m.avatar} host={!!m.host} name={m.name} /><span className="player__n">{m.name}</span></div>
            ))}
            {landing && <div className="player player--me"><Who a={p.avatar} host={false} name={name} /><span className="player__n">{name}</span></div>}
          </div>
          {!phone && <div className="door__cta">{go}</div>}
          <p className="door__msg" role="status">{err}</p>
          <div className="door__games">
            <div className="t-label">{S.games}</div>
            <div className="switcher">
              {(Object.keys(GAMES) as GameId[]).map((id) => PLAYABLE.includes(id)
                ? <div className="switch" key={id}><Art game={id} /><span className="switch__l"><b>{S.title(id)}</b><span>{S.gameMeta(id)}</span></span></div>
                : <div className="switch is-soon" key={id} aria-disabled="true"><Art game={id} /><span className="switch__l"><b>{S.title(id)}</b><span>{S.gameMeta(id)}</span></span><span className="switch__soon">{S.soon}</span></div>)}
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
    save(p).then((saved) => {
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
    <dialog className="pf glass" ref={ref} onClose={onClose} onClick={lightDismiss} aria-labelledby="pf-t">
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
