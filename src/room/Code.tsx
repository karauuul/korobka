// Код кімнати в шапці: тап показує його великим разом з QR посилання, щоб той, хто поруч, навів камеру, а не набирав адресу.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { qr } from '../shared/qr.ts';
import { S } from '../shared/strings/index.ts';
import { lightDismiss, softCancel, useShare } from './ui.tsx';

export function Code({ id, code }: { id: string; code: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="code-inline" type="button" aria-haspopup="dialog" aria-label={S.roomCodeAria(code)} onClick={() => setOpen(true)}><i className="i i-qr" />{code}</button>
      {/* портал: у партії .invite схована, а стилі її кнопок аркушу чужі */}
      {open && createPortal(<Sheet id={id} code={code} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function Sheet({ id, code, onClose }: { id: string; code: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null), sh = useShare(id);
  useEffect(() => { ref.current?.showModal(); }, []);
  const m = qr(sh.link), n = m ? m.length + 8 : 0;
  // темні модулі рядка одним відрізком: без щілин між сусідніми на дробовому масштабі
  const d = m?.flatMap((row, y) => row.flatMap((on, x) => (on && !row[x - 1] ? [`M${x + 4} ${y + 4}h${(row.indexOf(false, x) + 1 || row.length + 1) - 1 - x}v1H${x + 4}z`] : []))).join('');
  return (
    <dialog className="pm glass rcode" ref={ref} onClose={onClose} onCancel={softCancel} onClick={lightDismiss} aria-label={S.roomCodeAria(code)}>
      <div className="rcode__d" aria-hidden="true">{[...code].map((c, i) => <span key={i}>{c}</span>)}</div>
      {d && <svg className="rcode__q" viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges" role="img" aria-label={S.linkAria}><path d={d} fill="#101114" /></svg>}
      <button className="btn btn--primary btn--lg" type="button" onClick={sh.click}>{sh.icon}{S.invite}</button>
      {sh.status}
      {sh.field}
    </dialog>
  );
}
