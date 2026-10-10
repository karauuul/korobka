// Дрібні спільні шматки кімнати: аватар, корона, арт ігор, медіазапит, «Запросити».
import { Fragment, useState, useSyncExternalStore, type CSSProperties, type MouseEvent } from 'react';
import type { GameId } from '../games/meta.ts';
import type { Avatar } from '../shared/avatar.ts';
import type { RoomView, UserId } from '../shared/protocol.ts';
import { S } from '../shared/strings/index.ts';

export const cls = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(' ');

/** Меню гравця (в того, хто керує) не на собі; на власнику лише в самого власника: заступник його не прибирає (spec 2.8). */
export const menuable = (room: RoomView, me: UserId, id: UserId) => id !== me && (room.ownerId === me || id !== room.ownerId);

/** Ім’я переходу між екранами (shared/vt.ts) для єдиного на екрані аватара людини: діє лише під html.is-vt (room.css). */
export const vtAv = (id: UserId) => ({ 'data-vt': '', style: { '--vt': `av-${id}` } as CSSProperties });

/** Аватар з system.md «Аватар»: суцільний візерунок = без data-pat. vt: id людини, чий це єдиний аватар на екрані. */
export function Av({ a, me, className, style, vt }: { a: Avatar; me?: boolean; className?: string; style?: CSSProperties; vt?: UserId }) {
  const v = vt ? vtAv(vt) : undefined;
  return <span className={cls('av', me && 'is-me', className)} data-c={a.c} data-shape={a.s} data-pat={a.p === 'solid' ? undefined : a.p}
    data-vt={v?.['data-vt']} style={v ? { ...style, ...v.style } : style} />;
}

/** Аватар з короною того, хто керує. */
export function Who({ a, host, me, name }: { a: Avatar; host: boolean; me?: boolean; name: string }) {
  return (
    <span className="av-wrap">
      <Av a={a} me={me} />
      {host && <span className="host" role="img" aria-label={S.hostTitle(name)} title={S.hostTitle(name)}><i className="i i-crown" /></span>}
    </span>
  );
}

const TILES = ['', 'b', 'n', 'a', '', 'a', '', 'b', '', 'n', 'b', 'n', 'b up', 'a', '', '', 'a', 'k', '', 'b', 'n', '', 'a', 'b', 'n'];
const board = (hop?: { id: UserId; k: number; c: number }, live?: boolean) => <div className="board">{TILES.map((t, i) => (hop?.k === i
  ? <i key={`${i}-${hop.id}`} className="hop" data-c={hop.c} />
  : <i key={i} className={cls(t, live && t.includes('up') && 'ambient') || undefined} />))}</div>;
/** Арт гри лише CSS (system.md «Арт ігор»): ізометрична дошка або віяло карт.
 *  hop: порожня плитка k підскакує кольором аватара того, хто щойно прийшов; новий id дає новий key, тож рух повторюється.
 *  live: арт сцени Кодових імен, тло (`.ambient`) рухається само: світло дрейфує, піднята плитка колишеться. Мініатюри стоять.
 *  Дошка сцени в рамці `.art__vt` без 3D: під переходом між екранами летить рамка (ім’я на самій дошці сплющило б її). */
export function Art({ game, className, hop, live }: { game: GameId; className?: string; hop?: { id: UserId; k: number; c: number }; live?: boolean }) {
  return game === 'codenames'
    ? <div className={cls(className, 'art-cn')} aria-hidden="true">{live ? <div className="art__vt">{board(hop, live)}</div> : board(hop, live)}
        {live && <i className="art__light ambient" />}</div>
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

const SEATS = [0, 2, 3, 5, 1, 4, 6, 8, 9, 10, 11];
const seat = (n: number) => ({ '--k': n }) as CSSProperties;
/** Коло з 12 місць (door.css, 01-entry-invite): світле місце 7 моє, хто ще тут, на інших. Крок профілю і стіл кімнати.
 *  fresh: id тих, хто щойно прийшов, їхні аватари сідають на місце. */
export function Ring({ me, others, fresh }: { me: Avatar; others: { id: string; a: Avatar }[]; fresh?: readonly string[] }) {
  return (
    <div className="door__art" aria-hidden="true">
      <div className="door__table"><div className="ring">
        <i className="ring__floor" /><i className="ring__pool ambient" />
        {Array.from({ length: 12 }, (_, n) => <i key={n} className={cls('ring__seat', n === 7 && 'ring__seat--lit')} style={seat(n)} />)}
        {others.slice(0, SEATS.length).map((o, i) => <Fragment key={o.id}>
          <i className={cls('ring__sh', fresh?.includes(o.id) && 'is-new')} style={seat(SEATS[i])} />
          <Av a={o.a} className={cls('ring__av', fresh?.includes(o.id) && 'is-new')} style={seat(SEATS[i])} />
        </Fragment>)}
        <i className="ring__sh" style={seat(7)} /><Av a={me} className="ring__av ring__av--me" style={seat(7)} />
      </div></div>
    </div>
  );
}

/** Тап поза модальним dialog (по ::backdrop) закриває його. */
export function lightDismiss(e: MouseEvent<HTMLDialogElement>) {
  const r = e.currentTarget.getBoundingClientRect();
  if (e.target === e.currentTarget && (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right)) e.currentTarget.close();
}

export function useMedia(q: string) {
  return useSyncExternalStore((f) => {
    const m = matchMedia(q);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, () => matchMedia(q).matches);
}
export const PHONE = '(max-width: 767px)';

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

/** Копіювання посилання на кімнату з фідбеком: іконка на 1.2 с стає галочкою, «Скопійовано» чує лише скрінрідер. */
export function useShare(code: string) {
  const [msg, setMsg] = useState('');
  const click = () => share(`${location.origin}/r/${code}`).then(
    (copied) => {
      if (!copied) return;
      setMsg(S.copied);
      setTimeout(() => setMsg(''), 1200);
    },
    () => setMsg(S.copyFailed),
  );
  return { msg, click, icon: <i className={cls('i', msg === S.copied ? 'i-check' : 'i-link')} />, status: <span className="sr-only" role="status">{msg}</span> };
}

/** «Запросити» (капсула) і іконка посилання (шапка телефону). */
export function Invite({ code, icon }: { code: string; icon?: boolean }) {
  const sh = useShare(code);
  return (
    <>
      <button className={cls('btn btn--secondary btn--sm', icon && 'btn--icon')} type="button" onClick={sh.click} aria-label={icon ? S.linkAria : undefined}>
        {sh.icon}{!icon && S.invite}
      </button>
      {sh.status}
    </>
  );
}
