// Блоки головної: «Ти» з друзями (people), «Компанія» (invite), «Ігри» (games). Порядок блоків у кожного глядача свій (localStorage) і міняється
// перетягуванням, як панелі Rex (superlogical.com/rex): Cmd чи Ctrl і тягти мишкою, на телефоні довге натискання. Блок, на який
// кинули, міняється з тим, що тягли, місцями. Звичайні кліки не зачіпаються: без модифікатора нічого не відбувається.
export const BLOCKS = ['people', 'invite', 'games'] as const;
export type BlockId = (typeof BLOCKS)[number];

const KEY = 'kb-blocks';
export const validOrder = (v: unknown): v is BlockId[] =>
  Array.isArray(v) && v.length === BLOCKS.length && BLOCKS.every((b) => v.includes(b));
export function loadOrder(): BlockId[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (validOrder(v)) return v;
  } catch { /* приватний режим чи зіпсований запис: типовий порядок */ }
  return [...BLOCKS];
}
export function saveOrder(o: BlockId[]) {
  try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* приватний режим: порядок живе до перезавантаження */ }
}
export const swapped = (o: BlockId[], a: BlockId, b: BlockId) => o.map((x) => (x === a ? b : x === b ? a : x));

/** Сітка блоків з порядку (grid-template-areas). row: три колонки одного зросту зліва направо. stack: блоки стовпцем.
 *  pair (вужче за ряд, поки я сам): «Ти» й «Компанія» поруч, якщо стоять поруч у порядку, ігри на всю ширину. */
export function grid(order: BlockId[], mode: 'row' | 'pair' | 'stack') {
  if (mode === 'row') return `"${order.join(' ')}"`;
  if (mode === 'stack') return order.map((b) => `"${b}"`).join(' ');
  const i = order.indexOf('games'), row = (a: BlockId, b = a) => `"${a} ${b}"`;
  if (i === 1) return order.map((b) => row(b)).join(' ');
  const two = order.filter((b) => b !== 'games');
  return i === 0 ? `${row('games')} ${row(two[0], two[1])}` : `${row(two[0], two[1])} ${row('games')}`;
}

const HOLD = 450, SLOP = 6, SLOP_TOUCH = 8;

/** Перетягування блоків. name: підпис пігулки, що їде за курсором; swap: блоки міняються місцями (розкладку перебудовує сторінка). */
export function setupDrag(stage: HTMLElement, o: { name: (b: BlockId) => string; swap: (a: BlockId, b: BlockId) => void }) {
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const mod = (e: MouseEvent | KeyboardEvent) => (mac ? e.metaKey : e.ctrlKey);
  const mk = (cls: string) => {
    const el = Object.assign(document.createElement('div'), { className: cls, hidden: true });
    el.setAttribute('aria-hidden', 'true');
    document.body.append(el);
    return el;
  };
  const badge = mk('kbd-b'), pill = mk('drag-p');
  badge.textContent = mac ? '⌘' : 'Ctrl';
  const blocks = () => [...stage.querySelectorAll<HTMLElement>(':scope > [data-b]')];
  const at = (x: number, y: number) => blocks().find((b) => {
    const r = b.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  });

  let held = false;
  let arm: { el: HTMLElement; x: number; y: number; id: number; touch: boolean; timer?: ReturnType<typeof setTimeout> } | null = null;
  let drag: { el: HTMLElement; over: HTMLElement | null } | null = null;
  const show = () => {
    badge.hidden = !(held || drag);
    document.body.classList.toggle('is-mod', held);
  };
  const hold = (on: boolean) => { if (held !== on) { held = on; show(); } };
  function move(x: number, y: number) {
    pill.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
    if (!drag) return;
    const t = at(x, y), over = t && t !== drag.el ? t : null;
    if (over === drag.over) return;
    drag.over?.classList.remove('is-target');
    over?.classList.add('is-target');
    drag.over = over;
  }
  function begin(x: number, y: number) {
    if (!arm) return;
    clearTimeout(arm.timer);
    drag = { el: arm.el, over: null };
    arm.el.classList.add('is-src');
    document.body.classList.add('is-drag');
    pill.textContent = o.name(arm.el.dataset.b as BlockId);
    pill.hidden = false;
    getSelection()?.removeAllRanges();
    if (arm.touch) { try { navigator.vibrate?.(12); } catch { /* вібрацію вимкнено */ } }
    show();
    move(x, y);
  }
  function end(drop: boolean) {
    if (arm) clearTimeout(arm.timer);
    arm = null;
    if (!drag) return;
    const { el, over } = drag;
    drag = null;
    el.classList.remove('is-src');
    over?.classList.remove('is-target');
    document.body.classList.remove('is-drag');
    pill.hidden = true;
    show();
    if (drop && over) o.swap(el.dataset.b as BlockId, over.dataset.b as BlockId);
  }

  stage.addEventListener('pointerdown', (e) => {
    const t = e.target as Element, el = t.closest<HTMLElement>('[data-b]');
    if (!el || arm || drag || !e.isPrimary || t.closest('input, textarea')) return;
    const touch = e.pointerType !== 'mouse';
    if (touch ? false : e.button !== 0 || !mod(e)) return;
    arm = { el, x: e.clientX, y: e.clientY, id: e.pointerId, touch };
    // палець: блок береться довгим натисканням на місці; рух раніше це прокрутка
    if (touch) arm.timer = setTimeout(() => arm && begin(arm.x, arm.y), HOLD);
  });
  document.addEventListener('pointermove', (e) => {
    if (!arm || e.pointerId !== arm.id) return;
    if (drag) return move(e.clientX, e.clientY);
    const far = Math.hypot(e.clientX - arm.x, e.clientY - arm.y);
    if (arm.touch) { if (far > SLOP_TOUCH) end(false); } else if (far > SLOP) begin(e.clientX, e.clientY);
  });
  document.addEventListener('pointerup', (e) => {
    if (!arm || e.pointerId !== arm.id) return;
    if (drag) {
      // перетягування з’їдає клік, яким воно закінчилось; простий клік з модифікатором лишається кліком
      const eat = (c: Event) => { c.stopPropagation(); c.preventDefault(); };
      addEventListener('click', eat, { capture: true, once: true });
      setTimeout(() => removeEventListener('click', eat, { capture: true }), 80);
    }
    end(true);
  });
  document.addEventListener('pointercancel', (e) => { if (arm && e.pointerId === arm.id) end(false); });
  // палець тягне блок: сторінка не прокручується й не відкриває меню довгого натискання
  document.addEventListener('touchmove', (e) => { if (drag) e.preventDefault(); }, { passive: false });
  document.addEventListener('contextmenu', (e) => { if (drag || arm?.touch) e.preventDefault(); });
  document.addEventListener('dragstart', (e) => { if (drag || arm) e.preventDefault(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drag) { e.preventDefault(); end(false); } else if (e.key === (mac ? 'Meta' : 'Control')) hold(true);
  });
  document.addEventListener('keyup', (e) => { if (e.key === (mac ? 'Meta' : 'Control')) hold(false); });
  // Cmd+Tab забирає keyup: значок гасне, коли вікно втрачає фокус
  const drop = () => { hold(false); end(false); };
  addEventListener('blur', drop);
  document.addEventListener('visibilitychange', () => { if (document.hidden) drop(); });
}
