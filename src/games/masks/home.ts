// Бал масок на головній: обкладинка (три маски віялом) і прев’ю-хід. Прев’ю це шматочок, а не гра: три маски лицем догори, далі
// вони лягають і двічі міняються місцями під столом; тап це «Я Лев!» на одну з них: відкриваються всі, влучив чи ні.
import { wellSize, type HomeGame, type Preview, type PreviewCtx } from '../home.ts';
import { A, EIO, EO, drop, shake, SPR, still } from '../../shared/motion.ts';
import { S } from '../../shared/strings/index.ts';
import { cardSvg, maskSvg } from './art.ts';
import type { Mask } from './types.ts';

/** Раунди: що шукаємо, три маски по місцях і обміни (пари місць). */
const ROUNDS: { want: Mask; masks: Mask[]; swaps: [number, number][] }[] = [
  { want: 'lion', masks: ['fox', 'lion', 'cat'], swaps: [[1, 2], [0, 2]] },
  { want: 'owl', masks: ['owl', 'moth', 'peacock'], swaps: [[0, 1], [1, 2]] },
];
/** Чиї маски: три постійні фішки (не я). */
const WHO = ['data-c="6" data-shape="plus" data-pat="split"', 'data-c="4" data-shape="tri"', 'data-c="2" data-shape="drop" data-pat="dots"'];
const REDO = '<svg class="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4v4.5H15"/></svg>';

function preview(ctx: PreviewCtx): Preview {
  // order[k]: індекс маски раунду на місці k; phase: показ → танець → вибір → відкрито
  const st = { round: 0, order: [0, 1, 2], pick: -1, phase: 'show' as 'show' | 'dance' | 'pick' | 'open', gen: 0 };
  const el = document.createElement('div');
  el.className = 'well well-mk';
  el.innerHTML = `<div class="clue"><div class="clue-f"><span class="mkw-ic"></span><b class="clue-w"></b>` +
    `<span class="clue-s" aria-hidden="true"><i></i></span>` +
    `<button class="redo" type="button" aria-label="${S.again}" hidden>${REDO}</button></div></div><div class="mkw"></div>`;
  const clueF = el.querySelector<HTMLElement>('.clue-f')!, row = el.querySelector<HTMLElement>('.mkw')!, redoB = el.querySelector<HTMLButtonElement>('.redo')!;
  const R = () => ROUNDS[st.round];
  const slots = () => [...row.querySelectorAll<HTMLElement>('.mkc')];

  function build() {
    const r = R();
    el.querySelector('.clue-w')!.textContent = S.mkMask[r.want];
    el.querySelector('.mkw-ic')!.innerHTML = maskSvg(r.want, false);
    row.innerHTML = [0, 1, 2].map((k) => `<button class="mkc" type="button" data-k="${k}" aria-label="${S.mkMask[r.masks[k]]}" aria-disabled="true">` +
      `<span class="mkc-f">${cardSvg(r.masks[k])}</span><span class="mkc-b">${cardSvg('back')}</span><span class="av mkc-by" ${WHO[k]} aria-hidden="true"></span></button>`).join('');
    paint();
  }
  function paint() {
    const r = R(), open = st.phase === 'show' || st.phase === 'open';
    slots().forEach((b, k) => {
      const m = r.masks[st.order[k]];
      b.classList.toggle('is-down', !open);
      b.classList.toggle('is-hit', st.phase === 'open' && m === r.want);
      b.classList.toggle('is-out', st.phase === 'open' && m !== r.want);
      b.setAttribute('aria-disabled', String(st.phase !== 'pick'));
      b.setAttribute('aria-label', open ? S.mkMask[m] : S.mkUnknown);
      const mine = b.querySelector('.is-me');
      if (mine && st.pick !== k) mine.remove();
      if (st.pick === k && !mine) b.insertAdjacentHTML('beforeend', ctx.meChip(ctx.phone() ? 20 : 22));
    });
    const dot = el.querySelector('.clue-s i')!, hit = st.pick >= 0 && r.masks[st.order[st.pick]] === r.want;
    dot.classList.toggle('is-on', st.phase === 'open' && hit);
    dot.classList.toggle('is-bad', st.phase === 'open' && !hit);
    redoB.hidden = st.phase !== 'open';
    el.classList.toggle('is-done', st.phase === 'open');
  }
  /** Обмін під столом: дві маски їдуть одна до одної з підскоком, далі міняються місцями в DOM без руху. */
  async function swap(a: number, b: number, gen: number) {
    const s = slots(), A1 = s[a].querySelector<HTMLElement>('.mkc-b')!, B1 = s[b].querySelector<HTMLElement>('.mkc-b')!;
    const dx = s[b].offsetLeft - s[a].offsetLeft;
    if (!still()) {
      const o = { duration: 520, easing: EIO };
      const x = A(A1, [{ transform: 'none' }, { transform: `translate(${dx / 2}px,-16px) rotate(6deg)`, offset: 0.5 }, { transform: `translateX(${dx}px)` }], o);
      A(B1, [{ transform: 'none' }, { transform: `translate(${-dx / 2}px,12px) rotate(-6deg)`, offset: 0.5 }, { transform: `translateX(${-dx}px)` }], o);
      await x?.finished.catch(() => {});
    }
    if (gen !== st.gen) return;
    [st.order[a], st.order[b]] = [st.order[b], st.order[a]];
    // лице й сорочка лишаються на місці: міняються маски, що під ними
    const fa = s[a].querySelector('.mkc-f')!, fb = s[b].querySelector('.mkc-f')!;
    [fa.innerHTML, fb.innerHTML] = [fb.innerHTML, fa.innerHTML];
  }
  const wait = (ms: number) => new Promise((r) => setTimeout(r, still() ? Math.min(ms, 200) : ms));
  async function dance() {
    const gen = st.gen;
    await wait(1100);
    if (gen !== st.gen) return;
    st.phase = 'dance';
    paint();
    await wait(420);
    for (const [a, b] of R().swaps) {
      if (gen !== st.gen) return;
      await swap(a, b, gen);
      await wait(140);
    }
    if (gen !== st.gen) return;
    st.phase = 'pick';
    paint();
  }
  function tap(b: HTMLElement) {
    if (st.phase !== 'pick') return;
    st.pick = Number(b.dataset.k);
    st.phase = 'open';
    paint();
    drop(b.querySelector('.is-me'), 60);
    const hit = R().masks[st.order[st.pick]] === R().want;
    if (hit) A(b, [{ transform: 'none' }, { transform: 'translateY(-7px)', offset: 0.35 }, { transform: 'none' }], { duration: 320, easing: SPR, delay: 200 });
    else shake(clueF, 0.6);
    A(redoB, [{ transform: 'scale(.4)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: SPR, delay: 300 });
    setTimeout(() => ctx.done(true), 420);
  }
  row.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('.mkc');
    if (b) tap(b);
  });
  // танець починається, коли віконце видно: інакше обмін минув би непоміченим
  let seen = false;
  const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver((es) => {
    if (seen || !es.some((x) => x.isIntersecting)) return;
    seen = true;
    void dance();
  }, { threshold: 0.6 }) : null;
  if (io) io.observe(el);
  else { seen = true; void dance(); }
  function reset() {
    st.gen++;
    st.round = (st.round + 1) % ROUNDS.length;
    st.order = [0, 1, 2];
    st.pick = -1;
    st.phase = 'show';
    build();
    A(clueF, [{ transform: 'rotateX(80deg)', opacity: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: SPR });
    slots().forEach((b, i) => A(b.querySelector('.mkc-f'), [{ transform: 'rotateY(90deg)' }, { transform: 'none' }], { duration: 280, easing: EO, delay: i * 60 }));
    ctx.done(false);
    void dance();
  }
  redoB.addEventListener('click', reset);
  build();
  return {
    el, reset,
    /** Та сама висота, що й у віконця сусідньої гри: планки й низ віконець стоять на одних лініях. */
    fit() { el.style.height = `${wellSize(el, el.querySelector<HTMLElement>('.clue')!, ctx.phone(), ctx.phone() ? 7 : 8).h}px`; },
    repaintMe() {
      row.querySelector('.is-me')?.remove();
      paint();
    },
  };
}

export const home: HomeGame = {
  icon: '<path d="M3 9.5C3 6.5 7 5.5 12 7.5 17 5.5 21 6.5 21 9.5 21 14 18 16.5 15.5 15.5 14 15 13.5 13.5 12 13.5 10.5 13.5 10 15 8.5 15.5 6 16.5 3 14 3 9.5z"/><path d="M6.5 10.5c1-1 2.5-1 3.5 0M14 10.5c1-1 2.5-1 3.5 0"/>',
  cover: () => cardSvg('fox', 'transform:translate(-56px,6px) rotate(-13deg)') + cardSvg('cat', 'transform:translate(54px,2px) rotate(11deg)') +
    cardSvg('lion', 'transform:translate(0,-14px) rotate(-2deg)'),
  preview,
};
