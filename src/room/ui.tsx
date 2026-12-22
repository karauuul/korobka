// Дрібні спільні шматки кімнати: аватар, корона, арт ігор, медіазапит, «Запросити».
import { Fragment, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent, type RefObject, type SyntheticEvent } from 'react';
import type { GameId } from '../games/meta.ts';
import { isMuted, onMuted, setMuted } from '../shared/audio.ts';
import { EIN, still } from '../shared/motion.ts';
import type { Avatar } from '../shared/avatar.ts';
import type { RoomView, UserId } from '../shared/protocol.ts';
import { S } from '../shared/strings/index.ts';
import { nickParts } from '../shared/text.ts';
import type { GameStatus } from './game-props.ts';
import { MaskFan } from '../games/masks/svg.tsx';

export const cls = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(' ');

/** Меню гравця (в того, хто керує) не на собі; на власнику лише в самого власника: заступник його не прибирає (spec 2.8). */
export const menuable = (room: RoomView, me: UserId, id: UserId) => id !== me && (room.ownerId === me || id !== room.ownerId);

/** Якір людини: на її єдину видиму фішку екрана гри, звідси реакції, бульбашки, статуси й наліпки (Chat.tsx, Throw.tsx). Імені
 *  переходу не дає: два однакові імені обірвали б перехід. Кілька id: фішка «+N», за якою вони сховані. */
export const who = (...ids: UserId[]) => ({ 'data-who': ids.join(' ') });
/** Де зараз фішка людини: на екрані й не під панеллю чи аркушем. Аркуш підсумків має власні фішки, і поки він розгорнутий, вони перші;
 *  згорнутий стоїть за краєм вікна, тоді це фішка столу. under: байдуже, що її закрито. */
export function whoEl(id: UserId, under = false): HTMLElement | null {
  const all = [...document.querySelectorAll<HTMLElement>(`[data-who~="${CSS.escape(id)}"]`)];
  if (all.length > 1) all.sort((a, b) => +!!b.closest('.res') - +!!a.closest('.res'));
  return all.find((el) => {
    const r = el.getBoundingClientRect();
    if (!r.width || r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) return false;
    const over = under ? null : document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.chat, dialog');
    return !over || over.contains(el);
  }) ?? null;
}
/** Ім’я переходу між екранами (shared/vt.ts) для єдиного на екрані аватара людини: діє лише під html.is-vt (room.css). Він же її якір. */
export const vtAv = (id: UserId) => ({ 'data-vt': '', ...who(id), style: { '--vt': `av-${id}` } as CSSProperties });

/** Аватар з system.md «Аватар»: суцільний візерунок = без data-pat. vt: id людини, чий це єдиний аватар на екрані. */
export function Av({ a, me, className, style, vt, ...at }: { a: Avatar; me?: boolean; className?: string; style?: CSSProperties; vt?: UserId; 'data-who'?: UserId }) {
  const v = vt ? vtAv(vt) : undefined;
  return <span className={cls('av', me && 'is-me', className)} data-c={a.c} data-shape={a.s} data-pat={a.p === 'solid' ? undefined : a.p}
    data-vt={v?.['data-vt']} data-who={v?.['data-who'] ?? at['data-who']} style={v ? { ...style, ...v.style } : style} />;
}

/** Аватар з короною того, хто керує. */
/** Нік з дедуп-хвостом « 2»: обрізається основа, номер лишається видно (як на головній, council: два «Максимілі…» не розрізнити). */
export function Nick({ name }: { name: string }) {
  const [a, b] = nickParts(name);
  return b ? <span className="nk"><span>{a}</span><span>{b}</span></span> : <>{name}</>;
}

export function Who({ a, host, me, name, ...at }: { a: Avatar; host: boolean; me?: boolean; name: string; vt?: UserId; 'data-who'?: UserId }) {
  return (
    <span className="av-wrap">
      <Av a={a} me={me} {...at} />
      {host && <span className="host" role="img" aria-label={S.hostTitle(name)} title={S.hostTitle(name)}><i className="i i-crown" /></span>}
    </span>
  );
}

// арт гри в тонах ключа (agent/design/v6 ART_KEY): це не справжній ключ, гру ще не роздано
const TILES = [...'.b...a..b...k.a.ab...a..b'].map((c) => (c === '.' ? '' : c));
const board = (hop?: { id: UserId; k: number; c: number }) => <div className="art__vt"><div className="board">{TILES.map((t, i) => (hop?.k === i
  ? <i key={`${i}-${hop.id}`} className="hop" data-c={hop.c} />
  : <i key={i} className={t || undefined} />))}</div></div>;
/** Арт гри лише CSS (agent/design/v6): поле, що лежить, або віяло карт.
 *  hop: порожня плитка k підскакує кольором фішки того, хто щойно прийшов; новий id дає новий key, тож рух повторюється.
 *  Дошка в рамці `.art__vt` без 3D: під переходом між екранами летить рамка (ім’я на самій дошці сплющило б її). */
export function Art({ game, className, hop }: { game: GameId; className?: string; hop?: { id: UserId; k: number; c: number }; live?: boolean }) {
  if (game === 'masks') return <MaskFan className={className} />;
  if (game === 'whoami') return <div className={cls(className, 'art-wh')} aria-hidden="true"><div className="whfan"><i /><i /><i /></div></div>;
  return game === 'codenames'
    ? <div className={cls(className, 'art-cn')} aria-hidden="true">{board(hop)}</div>
    : <div className={cls(className, 'art-dc')} aria-hidden="true"><div className="fan"><i /><i /><i /><i /><i /></div></div>;
}

/** Плитка гри з реєстру без екрана: приглушена, з чипом «скоро», без дії (system.md «Плитка гри в перемикачі»).
 *  button: у перемикачі того, хто керує, вимкнена кнопка (без фокуса, скрінрідер чує «недоступно»); деінде просто плитка.
 *  Кома для скрінрідера: інакше назва склеюється в «45 хвскоро». */
export function SoonTile({ game, button }: { game: GameId; button?: boolean }) {
  const inner = <><Art game={game} /><span className="switch__l"><b>{S.title(game)}</b><span>{S.gameMeta(game)}</span></span>
    <span className="sr-only">, </span><span className="switch__soon">{S.soon}</span></>;
  return button ? <button type="button" className="switch is-soon" disabled>{inner}</button> : <div className="switch is-soon">{inner}</div>;
}

const SEATS = [0, 2, 10, 4, 1, 9, 5, 11, 3, 8, 6];
const seat = (n: number) => ({ '--k': n }) as CSSProperties;
/** Сцена (door.css, макет entry): поле лежить, друзі навколо нього на 12 місцях, моє місце 7 спереду. Крок профілю і кімната.
 *  fresh: id тих, хто щойно прийшов, їхні аватари сідають на місце. */
export function Ring({ me, others, fresh, name }: { me: Avatar; others: { id: string; a: Avatar }[]; fresh?: readonly string[]; name?: string }) {
  return (
    <div className="door__art" aria-hidden="true">
      <div className="door__table"><div className="ring">
        <div className="art-cn">{board()}</div>
        {others.slice(0, SEATS.length).map((o, i) => <Fragment key={o.id}>
          <Av a={o.a} className={cls('ring__av', fresh?.includes(o.id) && 'is-new')} style={seat(SEATS[i])} />
        </Fragment>)}
        <Av a={me} me className="ring__av ring__av--me" style={seat(7)} />
        {name !== undefined && <span className="ring__me"><span>{name}</span><span className="pill-me">{S.you}</span></span>}
      </div></div>
    </div>
  );
}

/** Модальний dialog закривається тим самим рухом, яким відкрився, назад (160 мс, лише transform і opacity), і тоді close():
 *  панель і поповер гаснуть і сідають, аркуш на телефоні їде вниз, тло гасне. Без руху (prefers-reduced-motion) закривається одразу.
 *  then: після close(), коли dialog уже не в верхньому шарі (дія меню корони, що міняє екран, іде саме тоді). */
export function shut(d: HTMLDialogElement | null | undefined, then?: () => void) {
  if (!d?.open || d.dataset.out) return;
  if (still() || typeof d.animate !== 'function') { d.close(); return then?.(); }
  d.dataset.out = '1';
  const sheet = matchMedia(PHONE).matches;
  const kf: Keyframe[] = sheet ? [{ transform: 'none' }, { transform: 'translateY(100%)' }]
    : d.classList.contains('is-at') ? [{ opacity: 1, scale: '1' }, { opacity: 0, scale: '.9' }]
      : [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(8px) scale(.985)' }];
  const back = d.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, pseudoElement: '::backdrop', fill: 'forwards' });
  const a = d.animate(kf, { duration: 160, easing: EIN, fill: 'forwards' });
  // після close() рух знімаємо: якщо той самий вузол відкриють знову, він не лишиться прозорим
  const end = () => { delete d.dataset.out; d.close(); a.cancel(); back.cancel(); then?.(); };
  a.finished.then(end, end);
}
/** Escape: замість миттєвого закриття той самий рух назад. */
export function softCancel(e: SyntheticEvent<HTMLDialogElement>) {
  e.preventDefault();
  shut(e.currentTarget);
}
/** Тап поза модальним dialog (по ::backdrop) закриває його. */
export function lightDismiss(e: MouseEvent<HTMLDialogElement>) {
  const r = e.currentTarget.getBoundingClientRect();
  if (e.target === e.currentTarget && (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right)) shut(e.currentTarget);
}

/** Звідки відкрили меню: джерело (учасник капсули з ніком, рядок «Перемог», «Гравці», корона, «+N») і аватар у ньому, якщо є.
 *  Прямокутники беремо в мить тапу: рядок за «+N» живе в іншому меню, яке закривається раніше, ніж відкриється це.
 *  find: як знайти джерело знову, коли того вузла вже немає (корона в іншій шапці після зміни ширини вікна). */
export type Anchor = { el: Element; r: DOMRect; av: DOMRect; find?: () => Element | null };
const avOf = (el: Element) => (el.querySelector('.av') ?? el).getBoundingClientRect();
export const anchorOf = (el: Element, find?: () => Element | null): Anchor => ({ el, r: el.getBoundingClientRect(), av: avOf(el), find });
const source = (at: Anchor) => (at.el.isConnected ? at.el : at.find?.() ?? null);

const GAP = 8, EDGE = 16;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
/** Меню на поверхні .pm: dialog через showModal (фокус усередині, Escape, тап повз закриває lightDismiss). Десктоп: поповер під джерелом
 *  (над ним, якщо внизу не влазить) по центру аватара, і росте з аватара (transform-origin, scale .9 → 1, room.css); завжди цілий у вікні
 *  з полем 16, навіть коли сторінку під ним прокрутили. Телефон: аркуш знизу, як був.
 *  Місце рахується наново на кожен рендер меню (новий знімок кімнати: хтось прийшов чи пішов, капсула зсунулась), на вікно, прокрутку
 *  й висоту меню; зникле джерело лишає останнє місце. Закрилось, а джерела вже немає: фокус на тому, що його замінило (find), а не на body.
 *  Зникло без події close (корону передали, людина пішла): onClose усе одно, і меню не відкриється саме, коли вона повернеться. */
export function useMenu(ref: RefObject<HTMLDialogElement | null>, at: Anchor | undefined, onClose: () => void) {
  const place = useRef(() => {});
  useLayoutEffect(() => {
    const d = ref.current;
    if (!d) return;
    const phone = matchMedia(PHONE);
    let r = at?.r, av = at?.av;
    // під усім джерелом, а не під самим аватаром: нік учасника капсули лишається видно
    place.current = () => {
      d.classList.toggle('is-at', !!at && !phone.matches);
      if (!at || !r || !av || phone.matches || !d.open) return;
      const el = source(at), live = el?.getBoundingClientRect();
      if (el && live?.width) [r, av] = [live, avOf(el)];
      const w = d.offsetWidth, h = d.offsetHeight, cx = av.left + av.width / 2;
      const x = Math.round(clamp(cx - w / 2, EDGE, innerWidth - w - EDGE));
      const y = Math.round(clamp(r.bottom + GAP + h <= innerHeight - EDGE ? r.bottom + GAP : r.top - GAP - h, EDGE, innerHeight - h - EDGE));
      d.style.setProperty('--pm-x', `${x}px`);
      d.style.setProperty('--pm-y', `${y}px`);
      d.style.setProperty('--pm-o', `${Math.round(cx - x)}px ${Math.round(av.top + av.height / 2 - y)}px`);
    };
    const place_ = () => place.current();
    const back = () => {
      const a = document.activeElement;
      // джерела немає: фокус лишився на пункті закритого меню (до виправлення фокуса браузером) чи впав на body
      if (at && (!a || a === document.body || d.contains(a))) (source(at) as HTMLElement | null)?.focus?.();
    };
    d.classList.toggle('is-at', !!at && !phone.matches);   // до showModal: поява одразу своя, а не аркуша
    d.showModal();
    place_();
    const ro = new ResizeObserver(place_);
    ro.observe(d);
    addEventListener('resize', place_);
    addEventListener('scroll', place_, { capture: true, passive: true });
    phone.addEventListener('change', place_);
    return () => {
      ro.disconnect();
      removeEventListener('resize', place_);
      removeEventListener('scroll', place_, { capture: true });
      phone.removeEventListener('change', place_);
      back();   // не на події close: її слухач React уже демонтує меню, і наш до неї не дійде
      onClose();
    };
  }, []);
  // кожен рендер меню: знімок кімнати міг зсунути джерело (DOM уже новий, браузер ще не малював)
  useLayoutEffect(() => place.current());
}

export function useMedia(q: string) {
  return useSyncExternalStore((f) => {
    const m = matchMedia(q);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, () => matchMedia(q).matches);
}
export const PHONE = '(max-width: 767px)';

/** Перемикач звуку в шапці (бриф v5: не в глибині профілю). Стан спільний з клавішею й панеллю профілю (audio.ts onMuted). */
export function Sound() {
  const muted = useSyncExternalStore(onMuted, isMuted);
  return (
    <button className="btn btn--quiet btn--icon btn--sm snd" type="button" role="switch" aria-checked={!muted} aria-label={S.sound} title={S.sound} onClick={() => setMuted(!muted)}>
      <i className={cls('i', muted ? 'i-mute' : 'i-sound')} />
    </button>
  );
}

/** Посилання на кімнату: на дотиковому екрані системне «Поділитися», інакше буфер обміну (spec v2 3.1). */
async function share(url: string): Promise<boolean> {
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ url }); return false; } catch (e) { if ((e as Error).name === 'AbortError') return false; }
  }
  try { await navigator.clipboard.writeText(url); return true; } catch { /* http, старий WebView, заборона */ }
  const t = Object.assign(document.createElement('textarea'), { value: url, readOnly: true });
  t.style.cssText = 'position:fixed;opacity:0';
  document.body.append(t);
  t.select();
  const ok = document.execCommand('copy');
  t.remove();
  if (!ok) throw new Error('copy');
  return true;
}

/** Копіювання посилання на кімнату (/r/<id>) з фідбеком: іконка на 1.2 с стає галочкою лише після вдалого запису, «Скопійовано» чує
 *  скрінрідер. Відмова буфера: посилання з’являється виділеним полем під кнопкою, його копіюють руками (council A N F). */
export function useShare(id: string) {
  const [msg, setMsg] = useState(''), [url, setUrl] = useState('');
  const link = `${location.origin}/r/${id}`;
  const click = () => share(link).then(
    (copied) => {
      setUrl('');
      if (!copied) return;
      setMsg(S.copied);
      setTimeout(() => setMsg(''), 1200);
    },
    () => { setMsg(S.copyFailed); setUrl(link); },
  );
  const field = url ? <input className="invite__url" readOnly value={url} aria-label={S.linkAria} autoFocus onFocus={(e) => e.currentTarget.select()}
    onBlur={() => { setUrl(''); setMsg(''); }} onKeyDown={(e) => { if (e.key === 'Escape') e.currentTarget.blur(); }} /> : null;
  return { msg, link, click, field, icon: <i className={cls('i', msg === S.copied ? 'i-check' : 'i-link')} />, status: <span className="sr-only" role="status">{msg}</span> };
}

/** «Запросити» (капсула) і іконка посилання (шапка телефону): посилання на id, код поруч показує капсула. */
export function Invite({ id, icon }: { id: string; icon?: boolean }) {
  const sh = useShare(id);
  return (
    <>
      <button className={cls('btn btn--secondary btn--sm', icon && 'btn--icon')} type="button" onClick={sh.click} aria-label={icon ? S.linkAria : undefined}>
        {sh.icon}{!icon && S.invite}
      </button>
      {sh.status}
      {sh.field}
    </>
  );
}

/** Людей бракує до гри: головна дія лобі кличе друзів (те саме посилання, що «Запросити» в шапці), скільки бракує, на значку.
 *  Замість вимкненої «Ще 2 гравці», яка нічого не робила (скрін власника 06.12). */
export function InviteMore({ id, need }: { id: string; need: number }) {
  const sh = useShare(id);
  return (
    <>
      <button className="btn btn--primary btn--more" type="button" onClick={sh.click} aria-label={`${S.invite}, ${S.needAria(need)}`}>
        {sh.icon}{S.invite}<i className="need num" aria-hidden="true">{S.need(need)}</i>
      </button>
      {sh.status}
      {sh.field}
    </>
  );
}

/** Скільки людей бракує в кімнаті до мінімуму гри: рахуємо тих, хто справді на зв’язку. */
export const roomShort = (room: RoomView, min: number) => Math.max(0, min - room.members.filter((m) => m.live).length);

/** Номер хвилини гри, що йде (перша хвилина = 1), від since у годиннику клієнта, зведеному до серверного. */
const minuteOf = (since: number, now: number) => Math.floor(Math.max(0, now - since) / 60_000) + 1;

/** Хвилини гри від since; наступний тік на найближчій межі хвилини від since (+50 мс, щоб таймер не спрацював на мить раніше). */
export function useMinutes(since: number | null) {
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

/** Пігулка живої гри (system.md «Навігація»): поверх кімнати, поки йде сесія, у шапці замість «←» і на місці головної дії.
 *  Крапка кольору команди (tone) пульсує, поруч стан гри; тап повертає в гру. since: хвилини партії після стану (головна дія);
 *  until: партія скінчилась, хвилини стоять на її тривалості (той самий годинник, що since). Стан ріжеться трикрапкою, хвилини ні;
 *  скрінрідер чує ще й дію. */
export function Live({ status, since, until, lg, onClick }: { status: GameStatus; since?: number; until?: number; lg?: boolean; onClick: () => void }) {
  const tick = useMinutes(since === undefined || until !== undefined ? null : since);
  const m = since === undefined ? '' : S.minutesN(until === undefined ? tick : minuteOf(since, until));
  return (
    <button className={cls('btn live', lg ? 'btn--primary live--lg' : 'btn--secondary btn--sm')} type="button" data-tone={status.tone}
      aria-label={S.liveAria(m ? `${status.text} · ${m}` : status.text)} title={lg ? undefined : status.text} onClick={onClick}>
      <i className="live__dot" aria-hidden="true" />
      <span className="live__l"><span className="live__t">{status.text}</span>{m && <span className="live__m">{` · ${m}`}</span>}</span>
    </button>
  );
}
