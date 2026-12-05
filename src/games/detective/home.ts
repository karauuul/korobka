// Детектив клуб на головній: стос карток з оком і прев’ю-хід (гра ще «скоро»). Прев’ю це шматочок, а не гра: слово ведучого й три
// картки-асоціації, одну поклав змовник, що слова не знав. Тап це голос: вгадав чи ні, змовника видно, далі «Ще раз» з іншим словом.
// Обкладинка: порт з прототипу home-pitch/zrist-v2.
import { wellSize, type HomeGame, type Preview, type PreviewCtx } from '../home.ts';
import { A, EO, drop, shake, SOFT, SPR } from '../../shared/motion.ts';
import { S } from '../../shared/strings/index.ts';

const CARDS: [string, string][] = [
  ['#18214a', '<circle cx="112" cy="62" r="36" fill="#ffc24a"/><circle cx="128" cy="50" r="32" fill="#18214a"/><g stroke="#ece5d6" stroke-width="5" stroke-linecap="round"><path d="M44 226 78 96M78 226l30-122M52 196h32M59 166h32M66 136h31"/></g><g fill="#ece5d6"><rect x="34" y="40" width="6" height="6" rx="1"/><rect x="58" y="74" width="5" height="5" rx="1"/><rect x="140" y="118" width="6" height="6" rx="1"/></g>'],
  ['#ffb547', '<path d="M20 113c22-34 44-50 65-50s43 16 65 50c-22 34-44 50-65 50s-43-16-65-50z" fill="#f3f1ec" stroke="#1d1005" stroke-width="7" stroke-linejoin="round"/><circle cx="85" cy="113" r="27" fill="#1d1005"/><circle cx="94" cy="104" r="8" fill="#ffb547"/><g stroke="#1d1005" stroke-width="6" stroke-linecap="round"><path d="M85 40v-16M48 52l-9-13M122 52l9-13"/></g>'],
  ['#b7a6ff', '<path d="M-10 226v-48c18-12 34-12 52 0s34 12 52 0 34-12 52 0 22 6 34 0v48z" fill="#7d6bd0"/><ellipse cx="80" cy="96" rx="46" ry="29" fill="#ff8a73"/><path d="M118 96l34-26v52z" fill="#ff8a73"/><circle cx="58" cy="88" r="6" fill="#1d1005"/><g fill="#f3f1ec"><circle cx="36" cy="44" r="7"/><circle cx="52" cy="24" r="4.5"/><circle cx="126" cy="150" r="5"/></g>'],
];
const card = (i: number, r: number, x: number, y: number) =>
  `<svg viewBox="0 0 170 226" style="transform:translate(${x}px,${y}px) rotate(${r}deg)" aria-hidden="true"><rect width="170" height="226" fill="${CARDS[i][0]}"/>${CARDS[i][1]}</svg>`;

/** Картка прев’ю: назва для скрінрідера, тло, малюнок у сітці 60×80 (обрізається по центру, коли картка вужча). */
type Art = { name: string; bg: string; art: string };
const ART = {
  moon: { name: 'Місяць', bg: '#18214a', art: '<circle cx="31" cy="34" r="17" fill="#ffc24a"/><circle cx="39" cy="28" r="15" fill="#18214a"/><g fill="#ece5d6"><rect x="12" y="12" width="4" height="4" rx="1"/><rect x="44" y="56" width="4" height="4" rx="1"/><rect x="17" y="62" width="3" height="3" rx="1"/></g>' },
  candle: { name: 'Свічка', bg: '#3b2a63', art: '<rect x="23" y="38" width="14" height="30" rx="3" fill="#ece5d6"/><path d="M30 14c5 7 8 11 8 15a8 8 0 0 1-16 0c0-4 3-8 8-15z" fill="#ffb547"/><rect x="16" y="66" width="28" height="5" rx="2.5" fill="#b7a6ff"/>' },
  sun: { name: 'Сонце', bg: '#8db2ff', art: '<circle cx="30" cy="36" r="13" fill="#ffc24a"/><g stroke="#ffc24a" stroke-width="4" stroke-linecap="round"><path d="M30 11v5M30 56v5M5 36h5M50 36h5M12.5 18.5l3.5 3.5M44 50l3.5 3.5M47.5 18.5 44 22M16 50l-3.5 3.5"/></g>' },
  wave: { name: 'Хвиля', bg: '#2a43c4', art: '<g fill="none" stroke="#ece5d6" stroke-width="5" stroke-linecap="round"><path d="M8 30c7-8 15-8 22 0s15 8 22 0"/><path d="M8 46c7-8 15-8 22 0s15 8 22 0" stroke="#8db2ff"/><path d="M8 62c7-8 15-8 22 0s15 8 22 0" stroke="#5b82ff"/></g>' },
  sail: { name: 'Вітрило', bg: '#6fd8ae', art: '<path d="M31 12v38h-17z" fill="#f3f1ec"/><path d="M35 22v28h13z" fill="#ff8a73"/><path d="M10 54h40l-6 10H16z" fill="#16182a"/><path d="M4 71c7-5 12-5 19 0s12 5 19 0 10-4 14-1" fill="none" stroke="#2a43c4" stroke-width="4" stroke-linecap="round"/>' },
  cactus: { name: 'Кактус', bg: '#ffc24a', art: '<g fill="none" stroke="#1f7a55" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"><path d="M30 68V22"/><path d="M30 50H18V38M30 42h12V30"/></g><rect x="0" y="68" width="60" height="12" fill="#d98a2b"/>' },
} satisfies Record<string, Art>;
/** Раунди прев’ю: слово ведучого й три картки, одна з них (x) не про слово: її поклав змовник. */
const ROUNDS: { word: string; cards: Art[]; x: number }[] = [
  { word: 'Ніч', cards: [ART.moon, ART.sun, ART.candle], x: 1 },
  { word: 'Море', cards: [ART.wave, ART.sail, ART.cactus], x: 2 },
];
/** Хто поклав картки: три постійні фішки (не я). */
const WHO = ['data-c="6" data-shape="plus" data-pat="split"', 'data-c="4" data-shape="tri"', 'data-c="2" data-shape="drop" data-pat="dots"'];

const REDO = '<svg class="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4v4.5H15"/></svg>';

function preview(ctx: PreviewCtx): Preview {
  const st = { round: 0, pick: -1 };
  const el = document.createElement('div');
  el.className = 'well well-dc';
  el.innerHTML = `<div class="clue"><div class="clue-f"><span class="av" data-shape="ring" style="--av:var(--dc-amber)" aria-hidden="true"></span><b class="clue-w"></b>` +
    `<span class="clue-s" aria-hidden="true"><i></i></span>` +
    `<button class="redo" type="button" aria-label="${S.again}" hidden>${REDO}</button></div></div><div class="dc"></div>`;
  const clueF = el.querySelector<HTMLElement>('.clue-f')!, row = el.querySelector<HTMLElement>('.dc')!, redoB = el.querySelector<HTMLButtonElement>('.redo')!;
  const done = () => st.pick >= 0;

  function build(flip = false) {
    const r = ROUNDS[st.round];
    el.querySelector('.clue-w')!.textContent = r.word;
    row.innerHTML = r.cards.map((c, i) => `<button class="dcc" type="button" data-i="${i}" aria-label="${c.name}"><span class="dcc-f" style="background:${c.bg}">` +
      `<svg viewBox="0 0 60 80" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${c.art}</svg></span><span class="av dcc-by" ${WHO[i]} aria-hidden="true"></span></button>`).join('');
    paint();
    if (flip) {
      A(clueF, [{ transform: 'rotateX(80deg)', opacity: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: SPR });
      row.querySelectorAll('.dcc-f').forEach((f, i) => A(f, [{ transform: 'rotateY(90deg)' }, { transform: 'none' }], { duration: 280, easing: EO, delay: i * 60 }));
    }
  }
  function paint() {
    const r = ROUNDS[st.round], hit = st.pick === r.x;
    row.querySelectorAll<HTMLElement>('.dcc').forEach((b, i) => {
      // після голосу: картка змовника лишається піднятою в бурштиновій рамці, решта лягає
      b.classList.toggle('is-x', done() && i === r.x);
      b.classList.toggle('is-out', done() && i !== r.x);
      b.setAttribute('aria-disabled', String(done()));
      const mine = b.querySelector('.is-me');
      if (mine && st.pick !== i) mine.remove();
      if (st.pick === i && !mine) b.insertAdjacentHTML('beforeend', ctx.meChip(ctx.phone() ? 20 : 22));
    });
    const dot = el.querySelector('.clue-s i')!;
    dot.classList.toggle('is-on', done() && hit);
    dot.classList.toggle('is-bad', done() && !hit);
    redoB.hidden = !done();
    el.classList.toggle('is-done', done());
  }
  function tap(b: HTMLElement) {
    if (done()) return;
    st.pick = Number(b.dataset.i);
    paint();
    drop(b.querySelector('.is-me'), 60);
    const x = row.querySelectorAll('.dcc')[ROUNDS[st.round].x];
    if (st.pick === ROUNDS[st.round].x) A(x, [{ transform: 'none' }, { transform: 'translateY(-7px)', offset: 0.35 }, { transform: 'none' }], { duration: 300, easing: SOFT });
    else shake(clueF, 0.6);
    A(redoB, [{ transform: 'scale(.4)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: SPR, delay: 300 });
  }
  row.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('.dcc');
    if (b) tap(b);
  });
  function reset() {
    st.round = (st.round + 1) % ROUNDS.length;
    st.pick = -1;
    build(true);
  }
  redoB.addEventListener('click', reset);
  build();
  let fitKey = '';
  return {
    el, reset,
    /** Та сама висота, що й у віконця сусідньої гри: планки й низ віконець стоять на одних лініях. */
    fit() {
      const ph = ctx.phone(), k = `${ph}|${ph && innerWidth < 360}`;
      if (fitKey === k) return;
      fitKey = k;
      el.style.height = `${wellSize(el, el.querySelector<HTMLElement>('.clue')!, ph, ph ? 7 : 8).h}px`;
    },
    repaintMe() {
      row.querySelector('.is-me')?.remove();
      paint();
    },
  };
}

export const home: HomeGame = {
  icon: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3" fill="currentColor"/>',
  cover: () => card(2, -13, -56, 6) + card(0, 11, 54, 2) + card(1, -2, 0, -14),
  preview,
};
