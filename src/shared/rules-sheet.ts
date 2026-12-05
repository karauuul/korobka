// Спільна шторка правил для головної (vanilla TS), кімнати й ігор (React): один DOM і CSS без React.
// На телефоні (<= 767 px): bottom sheet зі свайпом униз. На ширших екранах: бічна панель праворуч.
// Вихід дзеркалить вхід; фокус-пастка, aria-modal, Esc і тап поза межами закривають, сокет під нею не рветься.
import { play } from './audio.ts';
import { loadGuide, type GameGuide, type GuideBlock, type GuideItem } from '../games/guide.ts';
import { GAMES, type GameId } from '../games/meta.ts';
import { A, EIN, EO, still } from './motion.ts';
import { S } from './strings/index.ts';
import { nb } from './text.ts';
import '../styles/rules-sheet.css';

const PHONE = '(max-width: 767px)';
const isPhone = () => typeof matchMedia === 'function' && matchMedia(PHONE).matches;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};

let active: HTMLDialogElement | null = null;
let closing = false;
let opener: HTMLElement | null = null;
let closeCb: (() => void) | undefined;
let seq = 0;

export const isRulesOpen = () => !!active?.open && !closing;

function animateBackdrop(d: HTMLDialogElement, kf: Keyframe[], duration: number) {
  if (still() || typeof d.animate !== 'function') return null;
  try {
    return d.animate(kf, { duration, fill: 'forwards', pseudoElement: '::backdrop' });
  } catch {
    return null;
  }
}

function renderItem(item: GuideItem, ordered: boolean): HTMLLIElement {
  const li = el('li');
  if (typeof item === 'string') {
    li.append(ordered ? el('span', 'rs__it', nb(item)) : document.createTextNode(nb(item)));
    return li;
  }
  if (!ordered && item.tone) {
    li.className = `rs__tone is-${item.tone}`;
    li.append(el('i', 'rs__dot'));
  }
  const wrap = el('span', 'rs__it');
  const b = el('b', '', `${nb(item.head)} `);
  wrap.append(b, document.createTextNode(nb(item.text)));
  li.append(wrap);
  return li;
}

function renderBlock(block: GuideBlock): HTMLElement {
  if (block.kind === 'p') return el('p', 'rs__p', nb(block.text));
  if (block.kind === 'facts') {
    const grid = el('div', 'rs__facts');
    for (const f of block.items) {
      const card = el('div', `rs__fact${f.tone ? ` is-${f.tone}` : ''}`);
      card.append(el('b', 'rs__fval num', f.value), el('span', 'rs__flbl', nb(f.label)));
      grid.append(card);
    }
    return grid;
  }
  if (block.kind === 'steps') {
    const ol = el('ol', 'rs__steps');
    for (const item of block.items) ol.append(renderItem(item, true));
    return ol;
  }
  if (block.kind === 'list') {
    const ul = el('ul', 'rs__list');
    for (const item of block.items) ul.append(renderItem(item, false));
    return ul;
  }
  const box = el('div', 'rs__ex');
  if (block.label) box.append(el('span', 'rs__ex-l', nb(block.label)));
  for (const line of block.lines) {
    const row = el('p', 'rs__ex-r');
    if (line.tag) row.append(el('span', `rs__tag${line.tone ? ` is-${line.tone}` : ''}`, nb(line.tag)));
    row.append(el('span', '', nb(line.text)));
    box.append(row);
  }
  return box;
}

function renderGuide(body: HTMLElement, guide: GameGuide) {
  const frag = document.createDocumentFragment();
  frag.append(el('p', 'rs__lead', nb(guide.lead)));
  for (const sec of guide.sections) {
    const s = el('section', 'rs__sec');
    const hid = `rs-s-${sec.id}`;
    s.setAttribute('aria-labelledby', hid);
    const h = el('h3', 'rs__h', nb(sec.title));
    h.id = hid;
    s.append(h);
    for (const b of sec.blocks) s.append(renderBlock(b));
    frag.append(s);
  }
  if (guide.credit) frag.append(el('p', 'rs__credit', nb(guide.credit)));
  body.replaceChildren(frag);
}

function renderError(body: HTMLElement, retry: () => void) {
  const wrap = el('div', 'rs__err');
  wrap.append(el('p', 'rs__p', S.offline));
  const btn = el('button', 'btn btn--secondary btn--sm', S.retry);
  btn.type = 'button';
  btn.addEventListener('click', retry);
  wrap.append(btn);
  body.replaceChildren(wrap);
}

/** Фокус-пастка усередині шторки: Tab і Shift+Tab ходять по колу між інтерактивними елементами та зоною прокрутки. */
function trapFocus(e: KeyboardEvent, d: HTMLDialogElement) {
  if (e.key !== 'Tab') return;
  const nodes = [...d.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')]
    .filter((n) => !n.hidden && n.offsetParent !== null);
  if (!nodes.length) return;
  const first = nodes[0], last = nodes[nodes.length - 1];
  if (e.shiftKey) {
    if (document.activeElement === first || !d.contains(document.activeElement)) {
      e.preventDefault();
      last.focus();
    }
  } else if (document.activeElement === last || !d.contains(document.activeElement)) {
    e.preventDefault();
    first.focus();
  }
}

/** Драг униз для закриття bottom sheet на телефоні: за шапку завжди, за вміст коли прокручено в самий верх. */
function attachSwipe(d: HTMLDialogElement, body: HTMLElement, onDragEnd: () => void) {
  let tracking = false, dragging = false, inHead = false;
  let startX = 0, startY = 0, startT = 0, curY = 0, pid = -1;

  const setDrag = (y: number) => {
    curY = Math.max(0, y);
    d.style.transform = curY > 0 ? `translateY(${curY}px)` : '';
    const ratio = Math.max(0, 1 - curY / Math.max(d.offsetHeight, 300));
    d.style.setProperty('--rs-bg', ratio.toFixed(3));
  };

  const reset = () => {
    tracking = false;
    dragging = false;
    pid = -1;
    curY = 0;
  };

  d.addEventListener('pointerdown', (e) => {
    if (closing || !isPhone() || e.button !== 0) return;
    const t = e.target as Element;
    if (t.closest('button, a')) return;
    inHead = !!t.closest('.rs__head');
    if (!inHead && body.scrollTop > 0) return;
    tracking = true;
    dragging = false;
    startX = e.clientX;
    startY = e.clientY;
    startT = performance.now();
    curY = 0;
    pid = e.pointerId;
  });

  d.addEventListener('pointermove', (e) => {
    if (!tracking || e.pointerId !== pid || closing) return;
    const dy = e.clientY - startY, dx = e.clientX - startX;
    if (!dragging) {
      if (dy > 8 && dy > Math.abs(dx)) {
        if (!inHead && body.scrollTop > 0) { reset(); return; }
        dragging = true;
        d.classList.add('is-drag');
        try { d.setPointerCapture(e.pointerId); } catch { /* синтетична подія */ }
      } else if (Math.abs(dx) > 10 || dy < -8) {
        if (!inHead) reset();
        return;
      } else {
        return;
      }
    }
    setDrag(dy);
  });

  // Мобільні браузери на touch-action: pan-y інакше забирають вертикальний жест у нативний скрол і шлють pointercancel
  d.addEventListener('touchmove', (e) => {
    if (!tracking || !e.touches.length) return;
    const dy = e.touches[0].clientY - startY;
    if (dragging || (dy > 6 && (inHead || body.scrollTop <= 0))) e.preventDefault();
  }, { passive: false });

  const finish = (e: PointerEvent) => {
    if (!tracking || e.pointerId !== pid) return;
    const wasDragging = dragging, y = curY, elapsed = Math.max(1, performance.now() - startT);
    if (dragging) {
      try { if (d.hasPointerCapture(e.pointerId)) d.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    }
    d.classList.remove('is-drag');
    reset();
    if (!wasDragging) return;
    onDragEnd();
    const threshold = Math.min(110, d.offsetHeight * 0.25);
    const velocity = y / elapsed;
    if (y >= threshold || (y > 32 && velocity > 0.45)) {
      closeRulesSheet(y);
      return;
    }
    // недотягнули: м’яко повертаємо на місце
    const back = A(d, [{ transform: `translateY(${y}px)` }, { transform: 'none' }], { duration: 200, easing: EO });
    d.style.transform = '';
    d.style.removeProperty('--rs-bg');
    if (back) back.finished.then(() => back.cancel(), () => {});
  };

  d.addEventListener('pointerup', finish);
  d.addEventListener('pointercancel', finish);
}

export function closeRulesSheet(fromY = 0) {
  const d = active;
  if (!d || closing) return;
  closing = true;
  seq++;
  play('thup');
  const ret = opener;
  const cb = closeCb;
  opener = null;
  closeCb = undefined;

  const done = () => {
    if (d.open) d.close();
    d.remove();
    if (active === d) {
      active = null;
      closing = false;
      document.documentElement.classList.remove('is-rules-open');
      if (ret?.isConnected) ret.focus({ preventScroll: true });
    }
    cb?.();
  };

  if (still() || typeof d.animate !== 'function') {
    d.style.transform = '';
    d.style.removeProperty('--rs-bg');
    const fade = still() ? A(d, [{ opacity: 1 }, { opacity: 0 }], { duration: 100, fill: 'forwards' }) : null;
    if (fade) fade.finished.then(done, done);
    else done();
    return;
  }

  const ph = isPhone();
  const ratio = fromY > 0 ? Math.max(0, 1 - fromY / Math.max(d.offsetHeight, 300)) : 1;
  const fromTransform = fromY > 0 ? `translateY(${fromY}px)` : 'none';
  const toTransform = ph ? 'translateY(100%)' : 'translateX(calc(100% + 24px))';
  const dur = ph ? (fromY > 0 ? 180 : 240) : 220;

  d.style.transform = '';
  d.style.removeProperty('--rs-bg');
  const a = d.animate([{ transform: fromTransform }, { transform: toTransform }], { duration: dur, easing: EIN, fill: 'forwards' });
  const back = animateBackdrop(d, [{ opacity: ratio }, { opacity: 0 }], dur);
  const end = () => { a.cancel(); back?.cancel(); done(); };
  a.finished.then(end, end);
}

export function openRulesSheet(id: GameId, from?: HTMLElement | null, onClose?: () => void) {
  if (active) {
    // вже відкрита ця сама гра: нічого не дублюємо
    if (!closing && active.dataset.game === id) return;
    if (active.open) active.close();
    active.remove();
    active = null;
    closing = false;
  }

  const g = GAMES[id];
  const mySeq = ++seq;
  opener = from ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  closeCb = onClose;

  const d = el('dialog', 'rs');
  // фокус на самій шторці, а не на хрестику: showModal інакше ставить його на першу кнопку, і Safari й Chrome малюють кільце на кожному відкритті
  d.tabIndex = -1;
  d.autofocus = true;
  d.dataset.game = id;
  d.setAttribute('aria-modal', 'true');
  d.setAttribute('aria-labelledby', 'rs-title');
  d.style.setProperty('--rs-acc', g.paint.accent);

  const head = el('header', 'rs__head');
  head.append(el('i', 'rs__grab'));
  const topRow = el('div', 'rs__top');
  const titleWrap = el('div', 'rs__tw');
  const eyebrow = el('div', 'rs__eye');
  eyebrow.append(
    el('i', 'rs__mark'),
    el('span', '', S.rules),
    el('span', 'rs__meta num', S.gameMeta(id)),
  );
  const title = el('h2', 'rs__title', g.title);
  title.id = 'rs-title';
  titleWrap.append(eyebrow, title);

  const closeBtn = el('button', 'btn btn--secondary btn--icon btn--sm rs__close');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', S.close);
  closeBtn.append(el('i', 'i i-close'));
  closeBtn.addEventListener('click', () => closeRulesSheet());

  topRow.append(titleWrap, closeBtn);
  head.append(topRow);

  const body = el('div', 'rs__body');
  body.tabIndex = 0;
  body.setAttribute('aria-busy', 'true');
  const wait = el('div', 'rs__wait');
  wait.append(el('i', 'spark spark--load'));
  body.append(wait);

  d.append(head, body);
  document.body.append(d);
  document.documentElement.classList.add('is-rules-open');
  active = d;

  let suppressClickUntil = 0;
  attachSwipe(d, body, () => { suppressClickUntil = performance.now() + 260; });

  d.addEventListener('cancel', (e) => {
    e.preventDefault();
    closeRulesSheet();
  });
  d.addEventListener('keydown', (e) => trapFocus(e, d));
  d.addEventListener('click', (e) => {
    if (performance.now() < suppressClickUntil) return;
    if (e.target !== d) return;
    const r = d.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
      closeRulesSheet();
    }
  });

  d.showModal();
  play('whff');
  d.focus({ preventScroll: true });

  // Вхід: на телефоні знизу, на ширших екранах праворуч; reduced-motion лише короткий фейд
  if (still()) {
    A(d, [{ opacity: 0 }, { opacity: 1 }], { duration: 120 });
  } else {
    const fromTransform = isPhone() ? 'translateY(100%)' : 'translateX(calc(100% + 24px))';
    A(d, [{ transform: fromTransform }, { transform: 'none' }], { duration: 280, easing: EO });
    animateBackdrop(d, [{ opacity: 0 }, { opacity: 1 }], 240);
  }

  const fetchContent = () => {
    body.setAttribute('aria-busy', 'true');
    loadGuide(id).then(
      (guide) => {
        if (seq !== mySeq || active !== d) return;
        body.removeAttribute('aria-busy');
        if (!guide) return renderError(body, fetchContent);
        renderGuide(body, guide);
      },
      () => {
        if (seq !== mySeq || active !== d) return;
        body.removeAttribute('aria-busy');
        renderError(body, fetchContent);
      },
    );
  };
  fetchContent();
}
