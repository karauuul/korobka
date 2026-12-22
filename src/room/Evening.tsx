// Вечір картинкою: хто скільки виграв і в що грали. Кімната зникає після вечора, картинка лишається в чаті друзів.
// Малює сам браузер на canvas (1080×1350, формат стрічки), сервер про неї не знає; дані ті самі, що в RoomView.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GAMES } from '../games/meta.ts';
import type { Avatar } from '../shared/avatar.ts';
import { spanMin, standings } from '../shared/evening.ts';
import { GLYPH } from '../shared/glyph.ts';
import type { MemberView, RoomView } from '../shared/protocol.ts';
import { S } from '../shared/strings/index.ts';
import { lightDismiss, softCancel } from './ui.tsx';

const W = 1080, H = 1350, PAD = 56, IN = W - 2 * PAD, INK = '#101114', T1 = '#f4f2ec', T2 = '#a9a8b4';
const BODY = 'Onest, system-ui, sans-serif', DISPLAY = 'Unbounded, system-ui, sans-serif';
const STAR = 'M98 19C106 5 121 9 125 24L130 49C132 57 138 60 145 57L169 47C184 41 194 55 184 67L168 89C163 96 165 101 173 105L189 113C204 121 199 138 181 138L154 139C145 139 142 144 144 152L149 174C153 191 137 198 127 184L111 164C106 157 100 157 94 164L77 186C66 199 50 190 56 174L63 151C65 144 61 139 53 139L26 141C8 142 4 126 19 117L40 105C47 101 48 95 42 89L24 70C12 57 23 43 39 49L65 59C72 62 78 59 81 51ZM97 82C86 82 78 91 79 103C80 115 90 122 102 120C114 118 121 108 118 97C116 88 108 81 97 82Z';
const COLS = 12, TILES = 16;   // ponytail: стільки влазить читно; на більшому столі картинка несе найкращих і останні партії

type Ctx = CanvasRenderingContext2D;

/** Текст не ширший за max: спершу менший кегль (до min), далі три крапки. */
function text(c: Ctx, s: string, x: number, y: number, max: number, size: number, min: number, font: string, color: string, align: CanvasTextAlign = 'left') {
  c.fillStyle = color;
  c.textAlign = align;
  const set = (px: number) => { c.font = `600 ${px}px ${font}`; return c.measureText(s).width; };
  let px = size;
  while (set(px) > max && px > min) px--;
  if (c.measureText(s).width > max) {
    const g = [...s];
    while (g.length > 1 && c.measureText(`${g.join('')}…`).width > max) g.pop();
    s = `${g.join('')}…`;
  }
  c.fillText(s, x, y);
}

/** Плита з гранню: темніший низ, лице кольору, візерунок фішки. */
function slab(c: Ctx, x: number, y: number, w: number, h: number, r: number, e: number, face: string, edge?: string, pat?: Avatar['p']) {
  const box = (yy: number, hh: number) => { c.beginPath(); c.roundRect(x, yy, w, hh, r); };
  box(y + r, h - r + e);
  c.fillStyle = edge ?? face;
  c.fill();
  if (!edge) { c.fillStyle = 'rgb(0 0 0/.46)'; c.fill(); }
  box(y, h);
  c.fillStyle = face;
  c.fill();
  if (!pat || pat === 'solid') return;
  c.save();
  c.clip();
  c.fillStyle = 'rgb(16 17 20/.16)';
  if (pat === 'dots') {
    const s = w / 4;
    for (let yy = y + s / 2; yy < y + h; yy += s) for (let k = 0; k < 4; k++) { c.beginPath(); c.arc(x + s * (k + .5), yy, s * .144, 0, 7); c.fill(); }
  } else {
    const L = w + h, s = Math.max(5, w * .36);
    c.translate(x + w / 2, y + h / 2);
    c.rotate(Math.PI / 4);
    if (pat === 'split') c.fillRect(0, -L, L, 2 * L);
    else for (let k = -Math.ceil(L / s); k < L / s; k += 2) c.fillRect(k * s, -L, s, 2 * L);
  }
  c.restore();
}

/** Знак фішки в квадраті size з центром (x, y); конюшина в GLYPH з кіл, решта одним контуром. */
function glyph(c: Ctx, s: Avatar['s'], x: number, y: number, size: number) {
  c.save();
  c.translate(x - size / 2, y - size / 2);
  c.scale(size / 100, size / 100);
  c.fillStyle = INK;
  const d = / d="([^"]+)"/.exec(GLYPH[s])?.[1];
  if (d) c.fill(new Path2D(d), 'evenodd');
  else {
    for (const [cx, cy] of [[50, 27], [73, 50], [50, 73], [27, 50]]) { c.beginPath(); c.arc(cx, cy, 23, 0, 7); c.fill(); }
    c.fillRect(30, 30, 40, 40);
  }
  c.restore();
}

async function draw(cv: HTMLCanvasElement, room: RoomView) {
  const css = getComputedStyle(document.documentElement), av = (m: MemberView) => css.getPropertyValue(`--av-${m.avatar.c}`).trim();
  const ev = room.evening, all = standings(ev, room.members), top = all.slice(0, COLS), last = ev.slice(-TILES), who = new Map(room.members.map((m) => [m.id, m]));
  const words = `${all.map((x) => x.m.name).join('')}коробка0123456789…`;
  await Promise.all([document.fonts.load(`600 40px ${BODY}`, words), document.fonts.load(`600 40px ${DISPLAY}`, words)]);
  const c = cv.getContext('2d')!;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.textBaseline = 'alphabetic';
  c.fillStyle = css.getPropertyValue('--bg').trim();
  c.fillRect(0, 0, W, H);

  c.save();
  c.translate(PAD, 56);
  c.scale(.29, .29);
  c.fillStyle = '#ff6b3d';
  c.fill(new Path2D(STAR), 'evenodd');
  c.restore();
  text(c, 'коробка', PAD + 80, 102, 400, 46, 46, DISPLAY, T1);
  text(c, new Date(ev[0].startedAt).toLocaleDateString('uk', { day: 'numeric', month: 'long' }), W - PAD, 97, 400, 32, 32, BODY, T2, 'right');

  // стовпці: висота від перемог, нуль теж має місце на нік, знак і число
  const base = 998, gap = top.length > 6 ? 12 : 20, w = Math.min(300, (IN - gap * (top.length - 1)) / top.length), max = Math.max(1, ...top.map((x) => x.wins));
  const x0 = (W - w * top.length - gap * (top.length - 1)) / 2;
  top.forEach(({ m, wins }, i) => {
    const h = 286 + 548 * wins / max, x = x0 + i * (w + gap), y = base - h, mid = x + w / 2;
    slab(c, x, y, w, h, Math.min(40, w * .28), 10, av(m), undefined, m.avatar.p);
    text(c, m.name, mid, y + 52, w - 16, 30, 17, BODY, INK, 'center');
    glyph(c, m.avatar.s, mid, (y + 52 + base - 104) / 2 + 4, Math.min(72, w * .5));
    text(c, `${wins}`, mid, base - 30, w - 16, 80, 30, DISPLAY, INK, 'center');
  });

  // партії за порядком: плитка кольору гри, на ній фішки переможців
  const rows = last.length > 8 ? 2 : 1, n = Math.ceil(last.length / rows), tg = 12, tw = Math.min(240, (IN - tg * (n - 1)) / n), th = rows > 1 ? 82 : 184;
  last.forEach((p, i) => {
    const g = GAMES[p.game], x = PAD + (i % n) * (tw + tg), y = 1038 + Math.floor(i / n) * (th + 20), size = rows > 1 ? 17 : 23, inn = tw - 20;
    slab(c, x, y, tw, th, 20, 8, g.paint.face, g.paint.edge);
    g.title.split(' ').forEach((t, k) => text(c, t, x + 11, y + size + 10 + k * size * 1.12, inn, size, 13, BODY, '#fff'));
    const won = p.winners.flatMap((id) => who.get(id) ?? []), s = rows > 1 ? 24 : 34, step = won.length > 1 ? Math.min(s + 4, (inn - s) / (won.length - 1)) : 0;
    won.forEach((m, k) => {
      const ax = x + 10 + k * step, ay = y + th - s - (rows > 1 ? 7 : 16);
      slab(c, ax, ay, s, s, s * .3, 2, av(m), undefined, m.avatar.p);
      glyph(c, m.avatar.s, ax + s / 2, ay + s / 2, s * .56);
    });
  });

  text(c, S.eveningMeta(ev.length, spanMin(ev)), PAD, 1288, 560, 32, 24, BODY, T2);
  text(c, location.host, W - PAD, 1288, 400, 32, 20, BODY, T2, 'right');
}

/** Кнопка в підсумках і в кімнаті: після «До кімнати» підсумків уже немає, а розходяться саме звідти. */
export function Evening({ room, className }: { room: RoomView; className: string }) {
  const [open, setOpen] = useState(false);
  if (room.evening.length < 2) return null;   // одну партію вже показують самі підсумки
  return (
    <>
      <button className={className} type="button" aria-haspopup="dialog" aria-label={S.eveningCard} title={S.eveningCard} onClick={() => setOpen(true)}><i className="i i-image" /></button>
      {open && createPortal(<Sheet room={room} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function Sheet({ room, onClose }: { room: RoomView; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null), cv = useRef<HTMLCanvasElement>(null);
  const [file, setFile] = useState<File | null>(null);   // готовий до натиску: Safari ділиться файлом лише одразу під пальцем
  const [snap] = useState(room);                         // картинка це знімок: хто вийшов, поки аркуш відкритий, з неї не зникає
  useEffect(() => {
    ref.current?.showModal();
    let off = false;
    void draw(cv.current!, snap).then(() => cv.current?.toBlob((b) => {
      if (b && !off) setFile(new File([b], `korobka-${new Date(snap.evening[0].startedAt).toLocaleDateString('sv')}.png`, { type: 'image/png' }));
    }, 'image/png')).catch(onClose);   // старий браузер без roundRect: аркуш закривається, а не лишає вимкнену кнопку
    return () => { off = true; };
  }, []);
  const shares = !!file && matchMedia('(pointer: coarse)').matches && !!navigator.canShare?.({ files: [file] });
  const save = () => {
    const url = URL.createObjectURL(file!);
    Object.assign(document.createElement('a'), { href: url, download: file!.name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  const go = () => (shares ? navigator.share({ files: [file!] }).catch((e: Error) => { if (e.name !== 'AbortError') save(); }) : save());
  return (
    <dialog className="pm glass evc" ref={ref} onClose={onClose} onCancel={softCancel} onClick={lightDismiss} aria-label={S.eveningCard}>
      <canvas ref={cv} width={W} height={H} role="img" aria-label={standings(snap.evening, snap.members).map(({ m, wins }) => `${m.name}: ${S.winsN(wins)}`).join(', ')} />
      <button className="btn btn--primary btn--lg" type="button" disabled={!file} onClick={go}>{shares ? S.eveningShare : S.eveningSave}</button>
    </dialog>
  );
}
