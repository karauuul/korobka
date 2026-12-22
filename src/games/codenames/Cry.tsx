// Клич (agent/design/v7/clue-*): нова підказка стрічкою кольору команди на всю ширину поверх поля, 1,1 с, далі слово й число летять у
// табличку під полем, а стрічка сходиться в її лінію. Тап крізь стрічку доходить до плитки, і тоді вона одразу їде на місце.
// Хто підказав сам, стрічки не бачить: слово й число з його поля й кнопки перелітають у табличку. Усе лише вигляд: слово оголошує табличка.
import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import type { MemberView } from '../../shared/protocol.ts';
import { upperEm } from '../../shared/fit.ts';
import { flyIn } from '../../shared/flip.ts';
import { A, EIN, EIO, EO, hop, off } from '../../shared/motion.ts';
import type { Team } from './types.ts';
import './cry.css';

const OUT = 800, CRY = 1100;   // стрічка стоїть до OUT, на місці все о CRY

/** Звідки летить своя підказка: слово в полі вводу й обране число, зміряні в мить «Надіслати». */
export type Sent = { word: DOMRect; em: number; num: DOMRect | null };
export function sentFrom(main: HTMLElement | null): Sent | null {
  const f = main?.querySelector<HTMLElement>('.cmp__word');
  if (!f) return null;
  const r = f.getBoundingClientRect(), cs = getComputedStyle(f), pad = parseFloat(cs.paddingLeft);
  return { word: new DOMRect(r.left + pad, r.top, r.width - pad, r.height), em: parseFloat(cs.fontSize), num: main!.querySelector('.cmp__num .is-on')?.getBoundingClientRect() ?? null };
}

type Props = {
  n: number;                              // лічильник підказок (useBeat): росте лише наживо, на тому самому сокеті й у тій самій партії
  cut: boolean;                           // нова подія (плитка перевертається): стрічки вже немає
  main: RefObject<HTMLElement | null>;    // екран гри: у ньому .cn-board і табличка з .clue__word і .clue__n
  clue: { team: Team; word: string } | null; num: string; by?: MemberView;
  mine: RefObject<Sent | null> | null;    // підказка моя: звідки їй летіти (null, якщо не моя)
};
/** Стоїть поруч з екраном гри. key: сокет і партія, тож перший знімок після перепідключення й нова партія рух обривають. */
export function Cry(p: Props) {
  const [done, setDone] = useState(p.n);
  if (done !== p.n && (p.cut || !p.clue)) setDone(p.n);
  return done === p.n || !p.clue ? null : <Band key={p.n} {...p} clue={p.clue} end={() => setDone(p.n)} />;
}

function Band({ main, clue, num, by, mine, end }: Props & { clue: NonNullable<Props['clue']>; end: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const own = !!mine;
  useLayoutEffect(() => {
    const el = ref.current, board = main.current?.querySelector('.cn-board'), w = main.current?.querySelector<HTMLElement>('.clue__word'), k = main.current?.querySelector<HTMLElement>('.clue__word+.clue__n');
    if (!w || !k || !board || document.hidden) return end();
    const from = mine?.current;
    if (off() || (own && !from)) { for (const x of [w, k]) A(x, [{ opacity: 0 }, { opacity: 1 }], 120); return end(); }
    const as: (Animation | null)[] = [], W = w.getBoundingClientRect(), K = k.getBoundingClientRect();
    if (from) {
      mine!.current = null;
      const s = from.em / parseFloat(getComputedStyle(w).fontSize);
      as.push(A(w, [{ transformOrigin: '0 50%', transform: `translate(${from.word.left - W.left}px,${from.word.top + from.word.height / 2 - W.top - W.height / 2}px) scale(${s})` }, { transformOrigin: '0 50%', transform: 'none' }], 360));
      if (from.num) void flyIn(k, from.num, { ms: 420, arc: 18 }).then(() => hop(k, 2));
      return end();
    }
    if (!el) return end();
    const B = board.getBoundingClientRect(), h = el.offsetHeight;
    el.style.top = `${Math.round(Math.max(8, Math.min(innerHeight - h - 8, B.top + B.height / 2 - h / 2)))}px`;
    const [band, word, sq] = el.children as unknown as HTMLElement[], C = el.getBoundingClientRect(), R = [word, sq].map((x) => x.getBoundingClientRect()), side = clue.team === 'a' ? -1 : 1;
    /** Летить у табличку: до місця t, масштабом до його висоти літер. */
    const land = (x: HTMLElement, r: DOMRect, t: DOMRect, s: number) =>
      A(x, [{ transform: 'none' }, { transform: `translate(${t.left + t.width / 2 - r.left - r.width / 2}px,${t.top + t.height / 2 - r.top - r.height / 2}px) scale(${s})` }],
        { duration: CRY - OUT, delay: OUT, easing: EIO, fill: 'forwards' });
    const px = (x: Element) => parseFloat(getComputedStyle(x).fontSize);
    as.push(
      A(el, [{ translate: `${side * 100}% 0` }, { translate: '0 0' }], { duration: 200, easing: EO }),
      A(word, [{ translate: `${-side * 80}px 0` }, { translate: '0 0' }], { duration: 180, delay: 120, easing: EO }),
      A(sq, [{ scale: '1.6', opacity: 0 }, { scale: '1.6', opacity: 1, offset: 0.01, easing: EIN }, { scale: '1', opacity: 1 }], { duration: 140, delay: 260, easing: 'linear' }),
      A(band, [{ transform: 'none' }, { transform: 'translateY(4px)' }, { transform: 'none' }], { duration: 160, delay: 396, easing: 'ease-out', fill: 'none' }),
      A(band, [{ transform: 'none' }, { transform: `translateY(${W.top + W.height / 2 - C.top - C.height / 2}px) scaleY(0)` }], { duration: CRY - OUT, delay: OUT, easing: EIO, fill: 'forwards' }),
      land(word, R[0], W, px(w) / px(word)), land(sq, R[1], K, K.height / sq.offsetHeight),
    );
    // слово в табличці чекає на своє з стрічки; кінець веде та сама шкала, тож сповільнений рух лишається одним рухом
    const wait = [w, k].map((x) => A(x, [{ opacity: 0 }, { opacity: 0 }], { duration: CRY, fill: 'both' }));
    as.push(...wait);
    if (wait[0]) wait[0].onfinish = () => { end(); hop(k, 3); };
    const skip = () => { for (const a of as) if (a) a.currentTime = Math.max(Number(a.currentTime ?? 0), OUT); };
    const hide = () => { if (document.hidden) end(); };
    addEventListener('pointerdown', skip, { capture: true, passive: true });
    addEventListener('keydown', skip, true);
    document.addEventListener('visibilitychange', hide);
    addEventListener('resize', end);
    return () => {
      for (const a of as) a?.cancel();
      removeEventListener('pointerdown', skip, true);
      removeEventListener('keydown', skip, true);
      document.removeEventListener('visibilitychange', hide);
      removeEventListener('resize', end);
    };
  }, []);
  return own ? null : (
    <div className={`cry is-${clue.team}`} aria-hidden="true" ref={ref} style={{ '--em': (upperEm(clue.word) || 1).toFixed(3) } as CSSProperties}>
      <div className="cry__b">{by && <i className="sign" data-shape={by.avatar.s} />}</div>
      <span className="cry__w">{clue.word}</span>
      <b className="cry__n">{num}</b>
    </div>
  );
}
