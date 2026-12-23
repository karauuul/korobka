// Аркуш «Каляк»: малюнок (canvas, штрихи з ink.ts) або фраза плакатом. Той самий пензель малює під пальцем, на показі й у книжці.
import { useEffect, useLayoutEffect, useRef, type CSSProperties, type PointerEvent, type RefObject } from 'react';
import { off } from '../../shared/motion.ts';
import { upperEm } from '../../shared/fit.ts';
import { cls } from '../../room/ui.tsx';
import { COLORS, FIELD, PAPER, SIZES, thin, unpack, type Stroke } from './ink.ts';

const blank = (g: CanvasRenderingContext2D) => { g.fillStyle = PAPER; g.fillRect(0, 0, g.canvas.width, g.canvas.height); };
/** Штрих від точки from до to (дробові: на показі лінія росте й усередині відрізка). */
function trace(g: CanvasRenderingContext2D, { c, s, p }: Stroke, from = 0, to = p.length / 2 - 1) {
  const k = g.canvas.width / FIELD, at = (t: number): [number, number] => {
    const i = Math.min(Math.floor(t), p.length / 2 - 1), j = Math.min(i + 1, p.length / 2 - 1), f = t - i;
    return [(p[i * 2] + (p[j * 2] - p[i * 2]) * f) * k, (p[i * 2 + 1] + (p[j * 2 + 1] - p[i * 2 + 1]) * f) * k];
  };
  g.strokeStyle = COLORS[c];
  g.lineWidth = SIZES[s] * k;
  g.lineCap = g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(...at(from));
  for (let i = Math.floor(from) + 1; i < to; i++) g.lineTo(p[i * 2] * k, p[i * 2 + 1] * k);
  g.lineTo(...at(to));   // крапка: той самий відрізок нульової довжини з круглим кінцем
  g.stroke();
}
const paint = (g: CanvasRenderingContext2D, strokes: readonly Stroke[]) => { blank(g); for (const s of strokes) trace(g, s); };
const pen = (c: HTMLCanvasElement) => c.getContext('2d')!;

/** Малюнок. replay: перемальовується на очах, штрих за штрихом, у тому порядку, як його малювали. px: сторона полотна. */
export function Drawing({ ink, label, replay, px = 1200 }: { ink: string; label: string; replay?: boolean; px?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const g = pen(ref.current!), strokes = unpack(ink);
    if (!replay || off()) return paint(g, strokes);
    blank(g);
    // довжина штриха це його час; коротка крапка теж займає мить
    const lens = strokes.map(({ p }) => { let l = 40; for (let i = 2; i < p.length; i += 2) l += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return l; });
    const all = lens.reduce((a, b) => a + b, 0), ms = Math.max(700, Math.min(2600, 500 + all * 0.16));
    let raf = 0, start = 0, i = 0, done = 0, was = 0;
    const tick = (now: number) => {
      start ||= now;
      const goal = Math.min(1, (now - start) / ms) * all;
      while (i < strokes.length) {
        const s = strokes[i], last = s.p.length / 2 - 1, t = Math.min(1, (goal - done) / lens[i]) * last;
        trace(g, s, was, t);
        if (goal < done + lens[i]) { was = t; break; }
        done += lens[i++];
        was = 0;
      }
      if (i < strokes.length) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [ink]);
  return <canvas className="dl-ink" width={px} height={px} role="img" aria-label={label} ref={ref} />;
}

/** Полотно під пальцем. strokes: готові штрихи; живий штрих малюється одразу, без React, і приходить у onStroke вже проріджений. */
export function Canvas({ strokes, color, size, disabled, label, onStroke }: { strokes: readonly Stroke[]; color: number; size: number; disabled: boolean; label: string; onStroke: (s: Stroke) => void }) {
  const ref = useRef<HTMLCanvasElement>(null), now = useRef<{ id: number; s: Stroke } | null>(null), tip = useRef<HTMLElement>(null);
  useLayoutEffect(() => paint(pen(ref.current!), strokes), [strokes]);
  const finish = () => {
    const d = now.current;
    now.current = null;
    if (d) onStroke({ ...d.s, p: thin(d.s.p) });
  };
  useEffect(() => { if (disabled) finish(); }, [disabled]);   // час скінчився посеред штриха: він теж рахується
  const points = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = ref.current!.getBoundingClientRect(), all = e.nativeEvent.getCoalescedEvents?.() ?? [];
    return (all.length ? all : [e.nativeEvent]).flatMap((x) => [(x.clientX - r.left) / r.width * FIELD, (x.clientY - r.top) / r.height * FIELD]);
  };
  const hover = (e: PointerEvent<HTMLCanvasElement>) => {
    const t = tip.current!, r = ref.current!.getBoundingClientRect();
    t.style.translate = `${e.clientX - r.left}px ${e.clientY - r.top}px`;
  };
  const end = (e: PointerEvent<HTMLCanvasElement>) => { if (now.current?.id === e.pointerId) finish(); };
  return (
    <span className="dl-pad" style={{ '--tip': SIZES[size] / FIELD, '--c': COLORS[color] } as CSSProperties}>
      <canvas className="dl-ink" width={1200} height={1200} role="img" aria-label={label} ref={ref}
        onPointerDown={(e) => {
          if (disabled || now.current || e.button > 0) return;   // поки йде штрих, другий палець і долоня не малюють; палець, що тримає край екрана, не заважає
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          const s = { c: color, s: size, p: points(e).slice(-2) };
          now.current = { id: e.pointerId, s };
          trace(pen(e.currentTarget), s);
        }}
        onPointerMove={(e) => {
          hover(e);
          const d = now.current;
          if (d?.id !== e.pointerId) return;
          const from = d.s.p.length / 2 - 1;
          d.s.p.push(...points(e));
          trace(pen(e.currentTarget), d.s, from);
        }}
        onPointerUp={end} onPointerCancel={end} />
      <i className="dl-tip" ref={tip} aria-hidden="true" />
    </span>
  );
}

/** Ширини слів фрази, em (Unbounded): рядок рветься по пробілах і після дефіса. */
export const wordEms = (text: string) => text.split(/\s+|(?<=-)/).map((w) => upperEm(w) * 0.95);
/** Кегль фрази на аркуші завширшки 100cqi й заввишки h його ширин: найдовше слово вміщається в рядок, усі рядки в аркуш. */
export function phraseSize(text: string, h = 1) {
  const words = wordEms(text), all = words.reduce((a, b) => a + b + 0.3, 0);
  return Math.min(0.17, 0.84 / Math.max(1, ...words), Math.sqrt(0.84 * h * 0.62 / (Math.max(all, 1) * 1.16)));
}
/** Фраза плакатом на аркуші. */
export const Phrase = ({ text, h, className, of }: { text: string; h?: number; className?: string; of?: RefObject<any> }) =>
  <span className={cls('dl-phrase', className)} style={{ '--k': phraseSize(text, h).toFixed(4) } as CSSProperties} ref={of}>{text}</span>;
