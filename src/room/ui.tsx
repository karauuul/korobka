// Дрібні спільні шматки кімнати: аватар, корона, арт ігор, медіазапит, «Запросити».
import { useState, useSyncExternalStore, type CSSProperties, type MouseEvent } from 'react';
import type { GameId } from '../games/meta.ts';
import type { Avatar } from '../shared/avatar.ts';
import { S } from '../shared/strings/index.ts';

export const cls = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(' ');

/** Аватар з system.md «Аватар»: суцільний візерунок = без data-pat. */
export function Av({ a, me, className, style }: { a: Avatar; me?: boolean; className?: string; style?: CSSProperties }) {
  return <span className={cls('av', me && 'is-me', className)} data-c={a.c} data-shape={a.s} data-pat={a.p === 'solid' ? undefined : a.p} style={style} />;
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
/** Арт гри лише CSS (system.md «Арт ігор»): ізометрична дошка або віяло карт. */
export function Art({ game, className }: { game: GameId; className?: string }) {
  return game === 'codenames'
    ? <div className={cls(className, 'art-cn')} aria-hidden="true"><div className="board">{TILES.map((t, i) => <i key={i} className={t || undefined} />)}</div></div>
    : <div className={cls(className, 'art-dc')} aria-hidden="true"><div className="fan"><i /><i /><i /><i /><i /></div></div>;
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

/** «Запросити» (капсула) і іконка посилання (шапка телефону): іконка на 1.2 с стає галочкою, «Скопійовано» чує лише скрінрідер. */
export function Invite({ code, icon, label = S.invite }: { code: string; icon?: boolean; label?: string }) {
  const [msg, setMsg] = useState('');
  const click = () => share(`${location.origin}/r/${code}`).then(
    (copied) => {
      if (!copied) return;
      setMsg(S.copied);
      setTimeout(() => setMsg(''), 1200);
    },
    () => setMsg(S.copyFailed),
  );
  return (
    <>
      <button className={cls('btn btn--secondary btn--sm', icon && 'btn--icon')} type="button" onClick={click} aria-label={icon ? S.linkAria : undefined}>
        <i className={cls('i', msg === S.copied ? 'i-check' : 'i-link')} />{!icon && label}
      </button>
      <span className="sr-only" role="status">{msg}</span>
    </>
  );
}
