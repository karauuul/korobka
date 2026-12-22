// Гість сідає за стіл (v7 «гість летить у своє місце»): двері стоять, доки не прийде перший знімок кімнати й чанк гри, а тоді один
// перехід (shared/vt.ts) переносить усі фішки з намальованого стола на місця лобі, мою теж. Жодної сталої паузи: лише підйом фішки.
import { transition } from '../shared/vt.ts';
import { pending } from './games.ts';
import { CHUNK_WAIT, get, watch, type State } from './store.ts';

/** Підйом моєї фішки над столом (room.css .is-landing). */
export const RAISE = 240;
/** Довше за це двері не тримаємо: далі кімната сама показує очікування й зв’язок. */
const CAP = 3000;
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
/** Є що показати: знімок із грою чи причина, чому його не буде. */
const ready = (s: State) => !!s.room?.session || s.full || s.limited || s.offline || !s.me;

export async function arrive(since: number, swap: () => void) {
  await new Promise<void>((done) => {
    const end = () => { off(); clearTimeout(t); done(); };
    const off = watch((s) => { if (ready(s)) end(); }), t = setTimeout(end, CAP);
    if (ready(get())) end();
  });
  const game = get().room?.session?.game, chunk = game && pending(game);
  if (chunk) await Promise.race([chunk, sleep(CHUNK_WAIT)]);
  const left = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : since + RAISE - performance.now();
  if (left > 0) await sleep(left);
  name();
  transition(swap);
}

/** Фішки дверей дістають імена людей: у відповіді запрошення id немає (сторінка відкрита всім), тож за ніком і фішкою. */
function name() {
  const { room, me, present } = get();
  if (!room) return;
  const rest = room.members.filter((m) => m.id !== me?.id), set = (el: HTMLElement | null | undefined, id?: string) => {
    if (!el || !id) return;
    el.dataset.vt = '';
    el.style.setProperty('--vt', `av-${id}`);
  };
  document.querySelectorAll<HTMLElement>('.door__party .player').forEach((el, i) => {
    const p = present[i], at = p ? rest.findIndex((m) => m.name === p.name && (['c', 's', 'p'] as const).every((k) => m.avatar[k] === p.avatar[k])) : -1;
    if (at >= 0) set(el.querySelector<HTMLElement>('.av'), rest.splice(at, 1)[0].id);
  });
  set(document.querySelector<HTMLElement>('.door__mine .av'), me?.id);
}
