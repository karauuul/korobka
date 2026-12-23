// Друзі одразу після партії: кнопка поруч з «Вечором» (підсумки й кімната), поки в кімнаті є акаунт, якого ще можна додати чи
// прийняти. Хто тут акаунт, каже лише GET /api/friends (спільна партія вже була), у знімку кімнати цього немає.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Friends as Data, MemberView, RoomView, UserId } from '../shared/protocol.ts';
import { S } from '../shared/strings/index.ts';
import { useStore } from './store.ts';
import { Av, Nick, cls, lightDismiss, softCancel } from './ui.tsx';

const KINDS = ['incoming', 'played', 'outgoing', 'friends'] as const;
type Row = { m: MemberView; kind: (typeof KINDS)[number] };

export function Friends({ room, className }: { room: RoomView; className: string }) {
  const { me, acct } = useStore();
  const [data, setData] = useState<Data | null>(null), [open, setOpen] = useState(false);
  const load = async (path = '', id?: UserId) => {
    try {
      const r = await fetch(`/api/friends${path}`, { signal: AbortSignal.timeout(8000), ...(id && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }) });
      if (r.ok) setData(await r.json() as Data);
      else if (id) await load();   // хтось устиг раніше (зустрічний запит): беремо, як є
    } catch { /* мережа: лишаємо, що було, тап можна повторити */ }
  };
  // acct росте з кожним сигналом сервера (хтось покликав чи прийняв), партія вечора додає нових знайомих
  useEffect(() => { if (acct) void load(); }, [acct, room.evening.length]);
  const rows: Row[] = data && acct ? KINDS.flatMap((kind) => room.members.filter((m) => m.id !== me?.id && data[kind].some((p) => p.id === m.id)).map((m) => ({ m, kind }))) : [];
  const asks = rows.filter((r) => r.kind === 'incoming').length;
  if (!open && !rows.some((r) => r.kind === 'incoming' || r.kind === 'played')) return null;
  return (
    <>
      <button className={cls(className, 'fr-b')} type="button" aria-haspopup="dialog" aria-label={asks ? S.friendsAsks(asks) : S.addFriends} title={S.addFriends} onClick={() => setOpen(true)}>
        <i className="i i-friend" />{asks > 0 && <span className="fr-b__n" aria-hidden="true">{asks}</span>}
      </button>
      {open && createPortal(<Sheet rows={rows} act={load} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function Sheet({ rows, act, onClose }: { rows: Row[]; act: (path: string, id: UserId) => Promise<void>; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState<UserId | null>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  const tap = async (path: string, id: UserId) => {
    if (busy) return;
    setBusy(id);
    await act(path, id);
    if (path === '/drop') await new Promise((ok) => setTimeout(ok, 400));   // на місці хрестика вже «+»: подвійний тап не кличе щойно відхиленого
    setBusy(null);
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus();
  };
  // порядок не міняється, поки аркуш відкритий: рядок не тікає з-під пальця
  const order = useRef<UserId[]>([]);
  for (const { m } of rows) if (!order.current.includes(m.id)) order.current.push(m.id);
  return (
    <dialog className="pm glass fr-d" ref={ref} tabIndex={-1} onClose={onClose} onCancel={softCancel} onClick={lightDismiss} aria-label={S.friends}>
      {[...rows].sort((a, b) => order.current.indexOf(a.m.id) - order.current.indexOf(b.m.id)).map(({ m, kind }) => (
        <div key={m.id} className="pm__pl pm__row" aria-busy={busy === m.id || undefined}>
          <Av a={m.avatar} /><b className="pm__n"><Nick name={m.name} /></b>
          {kind === 'played' && <button className="btn btn--secondary btn--sm btn--icon" type="button" aria-label={S.addFriend(m.name)} onClick={() => void tap('/ask', m.id)}><i className="i i-plus" /></button>}
          {kind === 'incoming' && <>
            <button className="btn btn--primary btn--sm" type="button" onClick={() => void tap('/accept', m.id)}>{S.accept}</button>
            <button className="btn btn--secondary btn--sm btn--icon" type="button" aria-label={S.declineAria(m.name)} onClick={() => void tap('/drop', m.id)}><i className="i i-close" /></button>
          </>}
          {kind === 'outgoing' && <span className="pm__w">{S.asked}</span>}
          {kind === 'friends' && <i className="i i-check" role="img" aria-label={S.friends} />}
        </div>
      ))}
    </dialog>
  );
}
