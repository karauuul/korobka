// Дуель (agent/design/v7/brief.md «Бал масок»): заперечені маски з’їжджаються посеред столу, відкриваються по одній (хто заперечив, тоді
// хто оголосив), тиша, вирок, назад на місця. До вироку екран стоїть на попередньому знімку (shared/hold.ts), тож held рахується вже в
// першому рендері знімка з відкриттям, а не ефектом після нього. Дії завжди йдуть за живим знімком.
import { useLayoutEffect, useState } from 'react';
import { off, still } from '../../shared/motion.ts';
import { sfx } from './sfx.ts';

const TRAVEL = 340, FLIP = 380, STILL = 420, STAY = 700;
/** Крок між переворотами: 520 мс, а великий гурт не довше 1040 на всіх. */
const stepOf = (k: number) => Math.min(520, 1040 / Math.max(1, k - 1));
/** Від знімка до вироку й до мить, коли картки йдуть назад і летять дукати. */
export const judgeMs = (k: number) => TRAVEL + stepOf(k) * (k - 1) + FLIP + STILL;
export const homeMs = (k: number) => judgeMs(k) + STAY;

export type Duel = {
  out: boolean;      // картки посеред столу
  held: boolean;     // вироку ще немає: решта екрана мовчить
  step: number;      // скільки масок уже відкривається
};
const REST: Duel = { out: false, held: false, step: Infinity };

/** n: номер запису reveal у лозі (0: немає), k: скільки масок, live: прийшло на очах, а не з першим знімком. Знімок без відкриття (хтось
 *  уже походив) кінчає дуель одразу; прихована вкладка теж. */
export function useDuel(n: number, k: number, live: boolean): Duel {
  const [st, set] = useState({ n: 0, step: 0, judged: false, home: false });
  const cur = st.n === n ? st : { n, step: 0, judged: false, home: false };
  const run = n > 0 && live && !still();
  useLayoutEffect(() => {
    if (!run) return;
    const put = (p: Partial<typeof st>) => set((s) => ({ ...(s.n === n ? s : { n, step: 0, judged: false, home: false }), ...p }));
    const end = () => { ts.forEach(clearTimeout); put({ step: k, judged: true, home: true }); };
    const ts = [
      ...Array.from({ length: k }, (_, i) => setTimeout(() => { put({ step: i + 1 }); sfx.open(i); }, TRAVEL + stepOf(k) * i)),
      setTimeout(() => { put({ judged: true }); sfx.stamp(); }, judgeMs(k)),
      setTimeout(() => put({ home: true }), homeMs(k)),
    ];
    const hide = () => { if (document.hidden) end(); };
    if (off()) end();
    document.addEventListener('visibilitychange', hide);
    return () => { ts.forEach(clearTimeout); document.removeEventListener('visibilitychange', hide); };
  }, [run, n]);
  return run && !cur.home ? { out: true, held: !cur.judged, step: cur.step } : REST;
}
