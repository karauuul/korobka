// Кодові імена на головній: обкладинка (ключ капітана між двома картками слів) і прев’ю-хід. Прев’ю це шматочок, а не гра:
// одна підказка, два видимі ряди по три слова й зріз третього; один хід відкриває до двох слів, далі плита пропонує грати з друзями.
// Повна партія лише в кімнаті (Game.tsx). Порт з прототипу home-pitch/zrist-v2 (cnEl, fitWell, tapWord, redo, wave).
import { wellSize, type HomeGame, type Preview, type PreviewCtx } from '../home.ts';
import { A, EO, drop, shake, SOFT, SPR } from '../../shared/motion.ts';
import { S } from '../../shared/strings/index.ts';

type Kind = 'b' | 'o' | 's';
/** Ключ прев’ю: сині наші, помаранчеві чужі, світлі мирні. */
const KEY: Record<string, Kind> = {
  Хвиля: 'b', Якір: 'b', Сова: 'b', Лев: 'b', Корона: 'b', Зірка: 'o', Міст: 'o', Мед: 's', Пісок: 's',
};
const WORDS = ['Хвиля', 'Зірка', 'Лев', 'Пісок', 'Якір', 'Корона', 'Міст', 'Мед', 'Сова'];
/** Підказки, чиї слова стоять у двох видимих рядах. */
const CLUES: [string, string[]][] = [['Море', ['Хвиля', 'Якір']], ['Цар', ['Лев', 'Корона']]];
/** Відкриті до ходу: видно, як виглядає відкрите слово. */
const PRE: Record<string, Kind> = { Зірка: 'o', Пісок: 's' };
const ROWS = 2, COLS = 3;

const REDO = '<svg class="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4v4.5H15"/></svg>';
const ICON = '<g fill="currentColor" stroke="none"><rect x="3.5" y="3.5" width="7.5" height="7.5" rx="2"/><rect x="13" y="3.5" width="7.5" height="7.5" rx="2"/><rect x="3.5" y="13" width="7.5" height="7.5" rx="2"/><rect x="13" y="13" width="7.5" height="7.5" rx="2" opacity=".45"/></g>';

const CN_KEY = 'bobsbosbkbsbobsobsobbosbo';
function card(kind: 'key' | 'b' | 'o', r: number, x: number, y: number) {
  let inner: string;
  if (kind === 'key') {
    let g = '';
    for (let i = 0; i < 25; i++) {
      const t = CN_KEY[i], cx = 17 + (i % 5) * 28, cy = 62 + Math.floor(i / 5) * 28;
      const f = ({ b: '#5b82ff', o: '#ff6b3d', s: '#e8e1d0', k: '#f3f1ec' } as Record<string, string>)[t];
      g += `<rect x="${cx}" y="${cy}" width="24" height="24" rx="6" fill="${f}"${t === 'k' ? ' stroke="#101114" stroke-width="5"' : ''}/>`;
    }
    inner = `<rect width="170" height="226" fill="#16182a"/><rect x="17" y="22" width="56" height="16" rx="8" fill="#ff6b3d"/><rect x="97" y="22" width="56" height="16" rx="8" fill="#5b82ff"/>${g}`;
  } else {
    const c = kind === 'b' ? '#5b82ff' : '#ff6b3d', w = kind === 'b' ? 'ХВИЛЯ' : 'ЗІРКА';
    inner = `<rect width="170" height="226" fill="#ece5d6"/><rect x="14" y="14" width="142" height="198" rx="10" fill="none" stroke="#c9c0ab" stroke-width="3"/>` +
      `<rect x="30" y="134" width="110" height="52" rx="10" fill="${c}"/><text x="85" y="168" text-anchor="middle" font-family="Unbounded,sans-serif" font-weight="700" font-size="19" fill="#101114">${w}</text>` +
      `<text x="85" y="62" text-anchor="middle" font-family="Unbounded,sans-serif" font-weight="700" font-size="15" fill="#9d968a" transform="rotate(180 85 56)">${w}</text>`;
  }
  return `<svg viewBox="0 0 170 226" style="transform:translate(${x}px,${y}px) rotate(${r}deg)" aria-hidden="true">${inner}</svg>`;
}

function preview(ctx: PreviewCtx): Preview {
  const st = { open: { ...PRE } as Record<string, Kind>, who: {} as Record<string, true>, clue: 0, done: false, miss: false };
  const el = document.createElement('div');
  el.className = 'well';
  el.innerHTML = `<div class="clue"><div class="clue-f"><span class="av" data-shape="ring" style="--av:var(--acc)" aria-hidden="true"></span><b class="clue-w"></b>` +
    `<span class="clue-n"><b class="num"></b></span><span class="clue-s" aria-hidden="true"><i></i><i></i></span>` +
    `<button class="redo" type="button" aria-label="${S.again}" hidden>${REDO}</button></div></div><div class="bd"></div>`;
  const clueF = el.querySelector<HTMLElement>('.clue-f')!, bd = el.querySelector<HTMLElement>('.bd')!, redoB = el.querySelector<HTMLButtonElement>('.redo')!;
  bd.innerHTML = WORDS.slice(0, (ROWS + 1) * COLS).map((w, i) => {
    const cut = i >= ROWS * COLS;
    return `<button class="w" type="button" data-w="${w}"${cut ? ' data-cut="1" tabindex="-1" aria-hidden="true"' : ''}><span class="w-f">${w}</span></button>`;
  }).join('');

  const chipSize = () => (ctx.phone() ? 20 : 22);
  function paintWord(b: HTMLElement, anim = false) {
    const t = b.dataset.w!, k = st.open[t];
    b.classList.remove('is-b', 'is-o', 'is-s');
    if (k) b.classList.add(`is-${k}`);
    if (!b.dataset.cut) b.setAttribute('aria-disabled', String(!!k || st.done));
    const has = b.querySelector('.av');
    if (has && !st.who[t]) has.remove();
    if (st.who[t] && !has) {
      b.insertAdjacentHTML('beforeend', ctx.meChip(chipSize()));
      if (anim) drop(b.querySelector('.av'), 60);
    }
    if (anim) A(b.querySelector('.w-f'), [{ transform: 'translateY(-4px)' }, { transform: 'translateY(var(--e2))' }], { duration: 260, easing: EO });
  }
  function paintClue(flip = false) {
    const [word, targets] = CLUES[st.clue];
    const wEl = el.querySelector('.clue-w')!, changed = !!wEl.textContent && wEl.textContent !== word;
    wEl.textContent = word;
    el.querySelector('.clue-n b')!.textContent = String(targets.length);
    const found = targets.filter((x) => st.open[x] && st.who[x]).length;
    el.querySelectorAll('.clue-s i').forEach((d, i) => {
      d.classList.toggle('is-on', i < found);
      d.classList.toggle('is-bad', st.miss && i === found);
    });
    redoB.hidden = !st.done;
    el.classList.toggle('is-done', st.done);
    if (changed || flip) A(clueF, [{ transform: 'rotateX(80deg)', opacity: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: SPR });
  }
  function paintBoard(flip = false) {
    bd.querySelectorAll<HTMLElement>('.w').forEach((b, i) => {
      paintWord(b);
      if (flip) A(b.querySelector('.w-f'), [{ transform: 'rotateX(90deg)' }, { transform: 'rotateX(0)' }], { duration: 280, easing: EO, delay: (i % COLS) * 40 + Math.floor(i / COLS) * 45 });
    });
    paintClue();
  }
  function wave() {
    bd.querySelectorAll('.w').forEach((b, i) => A(b, [{ transform: 'none' }, { transform: 'translateY(-7px)', offset: 0.35 }, { transform: 'none' }],
      { duration: 300, easing: SOFT, delay: (i % COLS) * 50 + Math.floor(i / COLS) * 50 }));
  }
  function tap(b: HTMLElement) {
    const t = b.dataset.w!;
    if (b.dataset.cut || st.open[t] || st.done) return;
    const [, targets] = CLUES[st.clue];
    st.open[t] = KEY[t] ?? 's';
    st.who[t] = true;
    paintWord(b, true);
    // як у грі: своє синє слово, навіть не з цієї підказки, не промах, хід триває (council astra 9); промах лише чуже чи нейтральне
    const own = st.open[t] === 'b', all = targets.every((x) => st.open[x]);
    if (!own) st.miss = true;
    if (all || !own) st.done = true;
    paintClue();
    if (!st.done) return;
    if (all) wave(); else shake(clueF, 0.6);
    if (st.done) A(redoB, [{ transform: 'scale(.4)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: SPR, delay: 300 });
    setTimeout(() => ctx.done(true), all ? 520 : 380);
  }
  function reset() {
    st.clue = (st.clue + 1) % CLUES.length;
    st.open = { ...PRE };
    st.who = {};
    st.done = false;
    st.miss = false;
    ctx.done(false);
    paintBoard(true);
  }
  bd.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('.w');
    if (b) tap(b);
  });
  redoB.addEventListener('click', reset);

  /** Два цілі ряди слів: віконце закінчується рівно під другим рядом, нічого не обрізано. */
  let fitKey = '';
  function fit() {
    const ph = ctx.phone(), k = `${ph}|${ph && innerWidth < 360}`;
    if (fitKey === k) return;
    fitKey = k;
    const gap = parseFloat(getComputedStyle(bd).rowGap) || 8, { r, h } = wellSize(el, el.querySelector<HTMLElement>('.clue')!, ph, gap);
    el.style.height = `${h - 0.45 * r - gap + parseFloat(getComputedStyle(el).paddingTop)}px`;
    bd.style.setProperty('--rowh', `${r}px`);
  }
  paintBoard();
  return {
    el, fit, reset,
    repaintMe() {
      bd.querySelectorAll('.w .av').forEach((c) => c.remove());
      paintBoard();
    },
  };
}

export const home: HomeGame = {
  icon: ICON,
  cover: () => card('o', -12, -58, 8) + card('b', 11, 56, 4) + card('key', -2, 0, -10),
  preview,
};
