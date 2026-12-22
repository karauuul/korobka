// Один переворот картки на весь сайт: стара сторона до ребра, нова з того самого кадру, посадка. Порожнього гнізда між ними немає.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { EIN, EO, still } from './motion.ts';

type Turn = { axis?: 'x' | 'y'; ms?: number; delay?: number; ready?: Promise<unknown> | null };

/** shown малюємо, ref на вузол, що крутиться (його власний transform на цей час перекрито). Нова side: чекає ready (decode() малюнка)
 *  і delay, 150 мс до ребра, там shown стає новою, 230 мс на місце. side змінилась посеред руху: скінчиться на найновішій.
 *  Перший рендер, ms: 0, reduced motion і прихована вкладка: одразу. */
export function useTurn<T>(side: T, o: Turn = {}): { shown: T; ref: RefObject<any> } {   // any: той самий ref стає на div, button і span
  const [shown, setShown] = useState(side);
  const [, again] = useState(0);
  const ref = useRef<HTMLElement | null>(null);
  const now = useRef({ side, shown, o });
  now.current = { side, shown, o };
  const stop = useRef<(() => void) | null>(null);   // переворот триває

  useLayoutEffect(() => {
    if (stop.current || Object.is(side, shown)) return;
    const { axis = 'y', ms = 380, delay = 0, ready } = o, t0 = performance.now();
    const node = () => (ms && !still() && !document.hidden ? ref.current : null);
    let live = true, a: Animation | undefined;
    stop.current = () => { live = false; a?.cancel(); };
    const swap = () => setShown(now.current.side);
    const go = () => {
      if (!live) return;
      const el = node();
      if (!el) { stop.current = null; return swap(); }
      const at = (deg: number) => `perspective(${Math.max(el.offsetWidth, el.offsetHeight) * 3}px) translateY(-5px) rotate${axis.toUpperCase()}(${deg}deg)`;
      const up = a = el.animate([{ transform: 'none' }, { transform: at(90) }],
        { duration: ms * 150 / 380, easing: EIN, delay: Math.max(0, delay - (performance.now() - t0)), fill: 'forwards' });
      up.onfinish = () => {
        flushSync(swap);   // той самий кадр: ребро ще не намальовано
        up.cancel();
        // запізнілу side (після ребра) підхопить цей самий ефект новим переворотом
        const end = () => { stop.current = null; if (live) again((n) => n + 1); };
        a = node()?.animate([{ transform: at(-90) }, { transform: 'none' }], { duration: ms * 230 / 380, easing: EO });
        if (a) a.onfinish = end; else end();
      };
    };
    if (ready && node()) ready.then(go, go); else go();
  });
  useEffect(() => () => stop.current?.(), []);
  return { shown, ref };
}
