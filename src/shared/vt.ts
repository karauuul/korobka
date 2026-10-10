// Перехід між екранами всередині сторінки (View Transitions API, system.md «Рух»): кімната, лобі, гра, підсумки.
// Прогресивно: без API, у прихованій вкладці, під prefers-reduced-motion чи поверх переходу, що ще йде, зміна просто стається.
// Імена переходу є лише під html.is-vt (room.css, codenames.css): поза переходом нічого не сплющено й не відрізано від натисків.
import { flushSync } from 'react-dom';

type T = { ready: Promise<unknown>; finished: Promise<unknown>; updateCallbackDone: Promise<unknown> };
export type Doc = {
  hidden: boolean;
  startViewTransition?: (update: () => void) => T;
  documentElement: { classList: { add(c: string): void; remove(c: string): void } };
};
export type Env = { doc: Doc; still: () => boolean; flush: (f: () => void) => void };

const env = (): Env => ({
  doc: document as unknown as Doc,
  still: () => matchMedia('(prefers-reduced-motion: reduce)').matches,
  flush: flushSync,
});

let running = false;
/** Перехід цього модуля ще йде (від виклику до finished): FLIP поверх нього не стартує. */
export const busy = () => running;

/**
 * update застосовує новий екран. З переходом браузер спершу знімає старий кадр, далі update синхронно (flushSync, щоб React
 * встиг до нового знімка); без переходу update одразу, у тому самому завданні. true, якщо перехід почався.
 */
export function transition(update: () => void, e: Env = env()): boolean {
  const d = e.doc;
  if (running || !d.startViewTransition || d.hidden || e.still()) {
    update();
    return false;
  }
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    e.flush(update);
  };
  const root = d.documentElement.classList;
  root.add('is-vt');
  let t: T;
  try {
    t = d.startViewTransition.call(d, run);
  } catch {
    root.remove('is-vt');
    run();
    return false;
  }
  running = true;
  // пропущений чи обірваний перехід (вкладку сховали, дубль імені) не падає в консоль; update однаково відбудеться
  t.ready.catch(() => {});
  t.updateCallbackDone.catch(run);
  t.finished.catch(() => {}).finally(() => {
    run();
    running = false;
    root.remove('is-vt');
  });
  return true;
}
