// Спільний каркас лобі всіх ігор (скрін власника 07.12: «деякі кнопки це не кнопки», «консистентність в усіх іграх»).
// Три шари з однаковим місцем і виглядом у кожній грі:
//  1. факти гри рядком (гравці, хвилини, глядачі, обране тим, хто керує): сірий текст без плашки, бо це не дії; праворуч «Правила»
//     плашкою;
//  2. налаштування того, хто керує, окремим рядком: ямки вибору й «Свої слова»; решта бачить обране серед фактів;
//  3. док: я і мій стан, мої дії тихими плашками, праворуч інструменти того, хто керує, і головна дія.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { GAMES, type GameId } from '../games/meta.ts';
import { A, EIN, EO, SOFT, SPR, hop, off } from '../shared/motion.ts';
import { SHAPES } from '../shared/avatar.ts';
import onest from '../shared/onest600.json' with { type: 'json' };
import { useHeld } from '../shared/hold.ts';
import { openRules, plainClick } from '../shared/rules.ts';
import type { MemberView, RoomView, UserId } from '../shared/protocol.ts';
import { S } from '../shared/strings/index.ts';
import { Evening } from './Evening.tsx';
import { GamePick } from './pick.tsx';
import { LAND, useSeatsFx } from './seats-fx.ts';
import { get } from './store.ts';
import { Friends } from './Friends.tsx';
import { Carton } from './World.tsx';
import { Av, Nick, anchorOf, cls, menuable, vtAv, type Anchor } from './ui.tsx';

/** Верх лобі: назва з вибором гри, факти (children: свої факти гри), налаштування того, хто керує, і відмова. setup: я керую і зараз підготовка. */
export function LobbyTop({ game, room, watchers, setup, sets, err, clock, children }:
  { game: GameId; room: RoomView; watchers: number; setup: boolean; sets?: ReactNode; err?: string | null; clock?: string; children?: ReactNode }) {
  return (
    <section className="lob__top" aria-labelledby="lob-t">
      <div className="gtitle"><h1 className="lob__t" id="lob-t" tabIndex={-1}>{GAMES[game].title}</h1><GamePick game={game} host={setup} /></div>
      <div className="lob__row"><Facts game={game} room={room} watchers={watchers} clock={clock}>{children}</Facts>{setup && sets && <Setup>{sets}</Setup>}</div>
      {err && <p className="lob__err" role="status">{err}</p>}
    </section>
  );
}

/** «Правила» в лобі: одна кнопка на всі ігри, шторка поверх кімнати; Cmd/Ctrl-клік лишає пряме посилання. */
export const RulesBtn = ({ game }: { game: GameId }) => (
  <a className="btn btn--quiet btn--sm" href={`/rules/${game}`} aria-label={S.rulesAria(game)}
    onClick={(e) => { if (!plainClick(e)) return; e.preventDefault(); openRules(game, e.currentTarget); }}>
    <i className="i i-rules" /><span className="meta__l">{S.rules}</span>
  </a>
);

/** Факти гри: гравці й хвилини з опису гри (clock: іконка хвилин, у Балі масок годинник зайнятий Північчю), глядачі, далі свої факти гри (children), наприкінці «Правила». */
export function Facts({ game, room, watchers, children, clock = 'clock' }: { game: GameId; room: RoomView; watchers: number; children?: ReactNode; clock?: string }) {
  return (
    <div className="meta">
      <span><i className="i i-users" />{S.gamePlayers(game)}</span>
      <span><i className={`i i-${clock}`} />{S.minutes(game)}</span>
      {watchers > 0 && <span><i className="i i-eye" />{S.watching(watchers)}</span>}
      {children}
      <RulesBtn game={game} />
      <Evening room={room} className="btn btn--quiet btn--sm btn--icon" />
      <Friends room={room} className="btn btn--quiet btn--sm btn--icon" />
    </div>
  );
}

/** Факт з іконкою: те саме, що гравці й хвилини (обране тим, хто керує, для решти). */
export const Fact = ({ icon, label, children }: { icon: string; label?: string; children: ReactNode }) => (
  <span role={label ? 'img' : undefined} aria-label={label}><i className={`i i-${icon}`} />{children}</span>
);

/** Налаштування рядком під фактами: лише в того, хто керує, і лише в підготовці. */
export const Setup = ({ children }: { children: ReactNode }) => <div className="lset">{children}</div>;

/** Вибір одного з кількох: ямка, обраний пункт піднятий (той самий вигляд у таймері, годиннику, тривалості й наборах). */
export function Seg<T extends string | number>({ label, icon, items, value, text, onPick, className }:
  { label: string; icon?: string; items: readonly T[]; value: T; text: (t: T) => ReactNode; onPick: (t: T) => void; className?: string }) {
  return (
    <span className={cls('lseg', className)} role="radiogroup" aria-label={label}>
      {icon && <i className={`i i-${icon}`} aria-hidden="true" />}
      {items.map((t) => (
        <button key={t} type="button" role="radio" aria-checked={value === t} className={value === t ? 'is-on' : undefined}
          onClick={() => value !== t && onPick(t)}>{text(t)}</button>
      ))}
    </span>
  );
}

/** Мій стан у доці: фішка, жирний перший рядок (команда чи «За столом»), другий тихіше; не кнопка, тож без плашки. */
export const Me = ({ av, head, sub, className }: { av: ReactNode; head: ReactNode; sub?: ReactNode; className?: string }) => (
  <span className={cls('ldock__me', className)}>{av}<span className="ldock__t"><b>{head}</b>{sub && <span>{sub}</span>}</span></span>
);

/** Головна дія дока відповідає на новачка: стоїть, як була, доки фішка не вдариться об стіл, тоді змінюється й підскакує, тож видно, хто
 *  зробив «Почати» можливим. Лише вигляд: кнопка весь час жива. Перший показ, зміна того, хто керує, і без руху: одразу. */
function Lead({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null), was = useRef<string | null>(null);
  const came = get().arrived.join(), [done, setDone] = useState(came), held = came !== '' && came !== done && !off();
  useEffect(() => {
    if (!held) return setDone(came);
    const t = setTimeout(() => setDone(came), LAND);
    return () => clearTimeout(t);
  }, [came]);
  useLayoutEffect(() => {
    const btn = ref.current?.querySelector<HTMLButtonElement>('.btn--primary'), now = btn ? `${btn.disabled}${btn.textContent}` : null, old = was.current;
    was.current = now;
    if (!btn || old === null || old === now) return;
    A(btn, [{ transform: 'translateY(3px)' }, { transform: `translateY(${btn.disabled || btn.matches('.btn--more') ? -3 : -9}px)`, offset: 0.35 }, { transform: 'none' }], { duration: 420, easing: SOFT });
    A(btn.querySelector('.need'), [{ transform: 'scale(1.5)' }, { transform: 'none' }], { duration: 420, easing: SPR });
  });
  return <span className="lead" ref={ref}>{useHeld(children, held)}</span>;
}

/**
 * Док лобі. Десктоп: смуга внизу вікна, ліворуч я з моїми діями, праворуч end (інструменти й головна дія).
 * Телефон: та сама смуга без тла в потоці під місцями (я й мої дії), головна дія в доці під пальцем (PhoneDock).
 */
export function LobbyDock({ className, me, acts, end, phone }: { className?: string; me?: ReactNode; acts?: ReactNode; end?: ReactNode; phone: boolean }) {
  return (
    <>
      {!phone && <i className="ct ct--back" />}
      <footer className={cls('ldock', className)}>
        {me}
        {acts && <span className="ldock__acts">{acts}</span>}
        {!phone && <><span className="ldock__sp" /><Lead>{end}</Lead><Carton phone={false} /></>}
      </footer>
    </>
  );
}

/** Док телефона: головна дія (чи хто запускає) на всю ширину під пальцем. */
export const PhoneDock = ({ children }: { children: ReactNode }) => (
  <><i className="ct ct--back" /><div className="dock"><div className="dock__in"><Lead>{children}</Lead></div><Carton phone /></div></>
);

/** Гість: на місці «Почати» хто запускає; стан, а не кнопка, тож без плашки (той самий у доці десктопа й телефона). */
export const Hold = ({ av, text, name }: { av: ReactNode; text: string; name: string }) => (
  <span className="hold">{av}<span className="hold__t">{text} <b>{name}</b></span></span>
);

/** Новачок падає на своє місце зі стисненням при посадці, решта ледь підскакує хвилею від нього. list: будь-який предок місць; місце це li,
 *  у якому стоїть якір людини (data-who). ids: GameProps.arrived; кілька новачків разом падають по черзі. */
export function useArrivals(list: RefObject<HTMLElement | null>, ids: readonly UserId[] = []) {
  const fell = useRef(new Set<UserId>());   // arrived тримається 1,5 с і приходить з кожним знімком: кожен падає раз
  const next = useRef(0);
  useLayoutEffect(() => {
    const was = fell.current, now = new Set<UserId>();
    for (const id of ids) {
      const li = list.current?.querySelector(`[data-who="${CSS.escape(id)}"]`)?.closest('li');
      if (was.has(id)) { now.add(id); continue; }
      if (!li) continue;   // місця ще немає: впаде, коли з’явиться
      now.add(id);
      const t = performance.now(), wait = Math.max(0, next.current - t), land = 290;
      next.current = t + wait + 90;
      const r = li.getBoundingClientRect();
      // спершу новачок: розсадка, яку змінив його прихід (Codenames useSeatFlight, той самий коміт), рушає після удару
      for (const x of list.current!.querySelectorAll('[data-fly]')) for (const a of x.getAnimations()) a.effect?.updateTiming({ delay: Number(a.effect.getTiming().delay) + wait + land });
      A(li.firstElementChild, [
        { transform: `translateY(${-(r.bottom)}px) scale(.96,1.05)`, zIndex: 3, easing: EIN },
        { transform: 'translateY(0) scale(1.05,.92)', zIndex: 3, offset: 0.55, easing: EO },
        { transform: 'translateY(-6px) scale(.985,1.015)', zIndex: 3, offset: 0.76 },
        { transform: 'none', zIndex: 3 },
      ], { duration: land / 0.55, delay: wait, easing: 'linear', id: 'fall' });   // linear: криві стоять у кадрах, а A() інакше додає ще й свою
      const all = [...li.parentElement!.children], at = all.indexOf(li);
      all.forEach((x, i) => x !== li && hop(x.firstElementChild, 3, wait + land + Math.abs(i - at) * 25));
    }
    fell.current = now;
  });
}

const adv: Record<string, number> = onest.adv, WIDEST = Math.max(...Object.values(adv));
/** Ширина ніка в em (Onest 600), не менша за справжню: літеру поза таблицею рахуємо найширшою. */
export const nickEm = (name: string) => [...name].reduce((w, ch) => w + (ch === ' ' ? 300 : adv[ch] ?? WIDEST), 0) / onest.upm;

/** Меню гравця з його місця: коли є кому й навіщо його відкрити (ro, підгляд посеред партії: лише там, де воно щось дає). */
type WhoProps = { room: RoomView; me: UserId; host: UserId; ro?: boolean; onPick?: (id: UserId, at: Anchor) => void };
const menuOf = ({ room, me, ro, onPick }: WhoProps, id: UserId, name: string) => (onPick && (!ro || menuable(room, me, id))
  ? { type: 'button' as const, 'aria-haspopup': 'dialog' as const, 'aria-label': S.cnPlayerMenu(name), onClick: (e: { currentTarget: Element }) => onPick(id, anchorOf(e.currentTarget)) }
  : null);

/** Місце людини: плита її кольору зі знаком, ніком і перемогами. n: порядковий номер. */
export function Seat({ m, n, ...w }: WhoProps & { m: MemberView; n?: number }) {
  const p = { className: cls('seat pp', !m.online && 'is-away'), 'data-c': m.avatar.c, 'data-pat': m.avatar.p === 'solid' ? undefined : m.avatar.p }, menu = menuOf(w, m.id, m.name);
  const body = <>
    <span className="seat__n">{n !== undefined && <b className="seat__i num">{n}</b>}<span className="seat__t"><Nick name={m.name} /></span>{m.id === w.me && <span className="sr-only">{S.you}</span>}</span>
    <span className="av-wrap seat__s" {...vtAv(m.id)}><i className="sign" data-shape={m.avatar.s} />
      {m.id === w.host && <span className="host" role="img" aria-label={S.hostTitle(m.name)}><i className="i i-crown" /></span>}</span>
    {m.online ? <span className="seat__w num" role="img" aria-label={S.winsN(m.wins)}><i className="i i-cup" />{m.wins}</span> : <span className="seat__w">{S.away}</span>}
  </>;
  return <li data-me={m.id === w.me || undefined}>{menu ? <button {...p} {...menu}>{body}</button> : <div {...p}>{body}</div>}</li>;
}
/** Вільне місце з тінню знака. */
export const Free = ({ k }: { k: number }) => <div className="seat seat--free"><i className="sign" data-shape={SHAPES[k % SHAPES.length]} /><span className="sr-only">{S.dcFree}</span></div>;
/** Глядачі рядком під місцями. */
export const Watchers = ({ list, ...w }: WhoProps & { list: readonly MemberView[] }) => (list.length > 0 && (
  <ul className="seats__w" aria-label={S.cnWatchers}>
    {list.map((m) => {
      const menu = menuOf(w, m.id, m.name), body = <><Av a={m.avatar} me={m.id === w.me} vt={m.id} /><span><Nick name={m.name} /></span></>;
      return <li key={m.id}>{menu ? <button className="who" {...menu}>{body}</button> : <span className="who">{body}</span>}</li>;
    })}
  </ul>
));

/**
 * Місця лобі: кожен за столом це плита свого кольору на весь зріст (телефон: дві колонки до доку), під ними глядачі.
 * min: скільки місць стоїть, навіть вільними. onPick: меню гравця (ro, підгляд посеред партії: лише там, де воно щось дає).
 * onSit: я можу сісти, тоді перше вільне місце це «Сісти». order: порядкові номери. deck: лиця карток гри, віялом виглядають з-за місць.
 */
export function Seats({ room, seats, me, host, min, ro, order, deck, arrived, onPick, onSit }: {
  room: RoomView; seats: readonly UserId[]; me: UserId; host: UserId; min: number; ro?: boolean; order?: boolean; deck?: readonly ReactNode[];
  arrived?: readonly UserId[]; onPick?: (id: UserId, at: Anchor) => void; onSit?: () => void;
}) {
  const ref = useRef<HTMLElement>(null);
  useSeatsFx(ref, arrived);
  const sat = seats.flatMap((id) => room.members.find((m) => m.id === id) ?? []);
  const watch = room.members.filter((m) => m.online && !seats.includes(m.id)), who = { room, me, host, ro, onPick };
  const n = Math.max(min, sat.length + (onSit ? 1 : 0));
  const longest = Math.max(4, ...sat.map((m) => nickEm(m.name)));   // один кегль на всіх, з найдовшого ніка
  return (
    <section className="seats" ref={ref} aria-label={S.seated} style={{ '--n': n, '--rows': Math.ceil(n / 2), '--l': longest, '--ix': order ? 0.9 : 0, '--fan': `${deck && deck.length < 5 ? 19 : 11}deg` } as CSSProperties}>
      {deck && <div className="seats__deck" aria-hidden="true">{deck.map((x, i) => <span key={i} style={{ '--i': i - (deck.length - 1) / 2 } as CSSProperties}>{x}</span>)}</div>}
      <ol className="seats__l">
        {sat.map((m, i) => <Seat key={m.id} m={m} n={order ? i + 1 : undefined} {...who} />)}
        {Array.from({ length: n - sat.length }, (_, i) => <li key={`free${i}`}>{onSit && i === 0
          ? <button className="seat seat--free" type="button" onClick={onSit}><i className="i i-plus" />{S.dcSeat}</button>
          : <Free k={sat.length + i} />}</li>)}
      </ol>
      <Watchers list={watch} {...who} />
    </section>
  );
}
