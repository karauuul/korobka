// «Хто я?» на головній: обкладинка (віяло карток, моя сорочкою) і прев’ю-хід. Прев’ю це шматочок, а не гра: друг питає про себе,
// його картку бачиш ти, відповідаєш «так», «ні» чи «вгадано». Три питання, на останньому друг вгадує, далі плита пропонує грати.
import { wellSize, type HomeGame, type Preview, type PreviewCtx } from '../home.ts';
import { A, EO, SOFT, SPR, shake } from '../../shared/motion.ts';
import { S } from '../../shared/strings/index.ts';
import type { Answer } from './types.ts';

type Round = { who: string; word: string; c: number; qs: [string, Answer][] };
const ROUNDS: Round[] = [
  { who: 'data-c="6" data-shape="plus" data-pat="split"', word: 'Пінгвін', c: 6, qs: [['Я вмію літати?', 'no'], ['Я люблю холод?', 'yes'], ['Я пінгвін?', 'got']] },
  { who: 'data-c="5" data-shape="leaf"', word: 'Шрек', c: 5, qs: [['Я людина?', 'no'], ['Я зелений?', 'yes'], ['Я Шрек?', 'got']] },
];
const BTNS: Answer[] = ['yes', 'no', 'got'];

const REDO = '<svg class="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4v4.5H15"/></svg>';

/** Картка обкладинки: лице кольору фішки зі словом або сорочка зі знаком питання (моя). */
function card(face: string, edge: string, word: string | null, r: number, x: number, y: number, tx = 85) {
  const inner = word
    ? `<rect width="170" height="226" rx="16" fill="${face}"/><rect x="12" y="12" width="146" height="202" rx="10" fill="none" stroke="rgb(16 17 20/.14)" stroke-width="3"/>` +
      `<text x="${tx}" y="62" text-anchor="middle" font-family="Unbounded,sans-serif" font-weight="700" font-size="${word.length > 3 ? 18 : 26}" fill="#101114">${word}</text>`
    : `<rect width="170" height="226" rx="16" fill="#24242e"/><rect x="12" y="12" width="146" height="202" rx="10" fill="none" stroke="rgb(255 255 255/.1)" stroke-width="3"/>` +
      `<text x="85" y="150" text-anchor="middle" font-family="Unbounded,sans-serif" font-weight="700" font-size="96" fill="#ffc24a">?</text>`;
  return `<svg viewBox="0 0 170 232" style="transform:translate(${x}px,${y}px) rotate(${r}deg)" aria-hidden="true"><rect y="6" width="170" height="226" rx="16" fill="${edge}"/>${inner}</svg>`;
}

function preview(ctx: PreviewCtx): Preview {
  const st = { round: 0, q: 0 };
  const el = document.createElement('div');
  el.className = 'well well-wh';
  el.innerHTML = `<div class="clue"><div class="clue-f"><span class="av" aria-hidden="true"></span><b class="clue-w"></b>` +
    `<span class="clue-s" aria-hidden="true"><i></i><i></i><i></i></span>` +
    `<button class="redo" type="button" aria-label="${S.again}" hidden>${REDO}</button></div></div>` +
    `<div class="whp"><div class="whp-c"><span class="whp-w"></span><b class="whp-st" hidden></b></div>` +
    `<div class="whp-a">${BTNS.map((a) => `<button class="whp-b is-${a}" type="button" data-a="${a}"><span>${S.whAnswer[a]}</span></button>`).join('')}</div></div>`;
  const clueF = el.querySelector<HTMLElement>('.clue-f')!, cardEl = el.querySelector<HTMLElement>('.whp-c')!, stamp = el.querySelector<HTMLElement>('.whp-st')!;
  const redoB = el.querySelector<HTMLButtonElement>('.redo')!;
  const done = () => st.q >= ROUNDS[st.round].qs.length;

  function paint(flip = false) {
    const r = ROUNDS[st.round];
    const av = el.querySelector<HTMLElement>('.clue-f .av')!;
    av.outerHTML = `<span class="av" ${r.who} aria-hidden="true"></span>`;
    el.querySelector('.clue-w')!.textContent = done() ? r.qs.at(-1)![0] : r.qs[st.q][0];
    el.querySelector('.whp-w')!.textContent = r.word;
    cardEl.dataset.c = String(r.c);
    el.querySelectorAll('.clue-s i').forEach((d, i) => d.classList.toggle('is-on', i < st.q));
    redoB.hidden = !done();
    el.classList.toggle('is-done', done());
    el.querySelectorAll<HTMLButtonElement>('.whp-b').forEach((b) => b.setAttribute('aria-disabled', String(done())));
    if (flip) A(clueF, [{ transform: 'rotateX(80deg)', opacity: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: SPR });
  }
  function tap(b: HTMLElement) {
    if (done()) return;
    const r = ROUNDS[st.round], [, truth] = r.qs[st.q], a = b.dataset.a as Answer;
    A(b, [{ transform: 'translateY(3px)' }, { transform: 'none' }], { duration: 160, easing: EO });
    if (a !== truth) return void shake(clueF, 0.6);
    stamp.hidden = false;
    stamp.textContent = S.whOut[a];
    stamp.className = `whp-st is-${a}`;
    A(stamp, [{ transform: 'rotate(-8deg) scale(1.5)', opacity: 0 }, { transform: 'rotate(-8deg)', opacity: 1, offset: 0.25 }, { transform: 'rotate(-8deg)', opacity: 1, offset: 0.8 }, { transform: 'rotate(-8deg)', opacity: 0 }],
      { duration: a === 'got' ? 1600 : 1100, easing: EO, fill: 'forwards' });
    st.q++;
    paint(!done());
    if (!done()) return;
    A(cardEl, [{ transform: 'none' }, { transform: 'translateY(-8px)', offset: 0.35 }, { transform: 'none' }], { duration: 340, easing: SOFT });
    A(redoB, [{ transform: 'scale(.4)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: SPR, delay: 300 });
    setTimeout(() => ctx.done(true), 520);
  }
  el.querySelector('.whp-a')!.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('.whp-b');
    if (b) tap(b);
  });
  function reset() {
    st.round = (st.round + 1) % ROUNDS.length;
    st.q = 0;
    stamp.hidden = true;
    ctx.done(false);
    paint(true);
    A(cardEl, [{ transform: 'rotateY(90deg)' }, { transform: 'none' }], { duration: 300, easing: EO });
  }
  redoB.addEventListener('click', reset);
  paint();
  return {
    el, reset,
    fit() { el.style.height = `${wellSize(el, el.querySelector<HTMLElement>('.clue')!, ctx.phone(), ctx.phone() ? 7 : 8).h}px`; },
    repaintMe() {},
  };
}

export const home: HomeGame = {
  icon: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.4 2.3c-.7.3-1 .8-1 1.5v.4"/><circle cx="12" cy="17" r=".9" fill="currentColor"/>',
  cover: () => card('#6fd8ae', '#2f7a5c', 'КІТ', -13, -56, 6, 48) + card('#ff8a73', '#a24a37', 'ШРЕК', 11, 54, 2, 132) + card('', '#14141a', null, -2, 0, -14),
  preview,
};
