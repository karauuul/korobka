// Лендінг «Стіл» (spec 2): лампа й живі тіні, роздача раз за сесію, коробки ігор, квиток коду, швидкий ввід, створення кімнати.
import { S } from '../shared/strings/index.ts';
import { cssVar, quietPageTransitions } from '../shared/flip.ts';
import { isMuted, play, setMuted, unlock } from '../shared/audio.ts';
import { keyAction } from '../shared/keys.ts';
import { lamp } from '../shared/lamp.ts';
import { roomCode } from '../shared/text.ts';
quietPageTransitions();

type Word = { word: string; em: number };
type Boot = { stackWords: Word[]; discord: boolean };

const html = document.documentElement;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const table = $('table'), form = $<HTMLFormElement>('code-form'), code = $<HTMLInputElement>('code'), msg = $('msg');
const cells = [...form.querySelectorAll<HTMLElement>('.cells > span')], cellRow = cells[0].parentElement!;
const sound = $('sound'), soundIcon = sound.querySelector('use')!;
const games = [...document.querySelectorAll<HTMLElement>('.game')];
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const fine = matchMedia('(hover: hover) and (pointer: fine)');
// Усі помилки лягають одним рядком на стіл під квитком коду
const say = (text: string) => { msg.textContent = text; };
const done = (a: Animation) => a.finished.catch(() => {});

// Boot з HTML; без нього (dev, bfcache) питаємо сервер (spec 3.8)
const boot: Boot = JSON.parse($('boot')?.textContent ?? 'null') ?? await (await fetch('/api/boot')).json();
/** Слово на плитці стосу: кегль рахує CSS з його em (spec 4.6). */
const putWord = (tile: Element, w: Word) => {
  const el = tile.querySelector<HTMLElement>('.tile__word')!;
  el.textContent = w.word;
  el.style.setProperty('--max-em', String(w.em));
};
const stackGame = games.find((g) => g.dataset.game === 'codenames')!;
putWord(stackGame.querySelector('.stack__top')!, boot.stackWords[0]);
$('login').hidden = !boot.discord;

// ---------- Лампа ----------
const light = lamp(table);
light.sway();

// Інтро (раз за сесію, data-intro ставить сервер): чистий CSS, будь-який ввід ставить усе в кінцевий стан.
// Кнопки ігор не їдуть (їде лише те, що видно), тож тап під час інтро влучає туди, де коробка ляже
const skip = () => { delete html.dataset.intro; };
if (html.dataset.intro !== undefined) {
  for (const t of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(t, skip, { once: true, passive: true, capture: true });
  setTimeout(skip, 1400);
}
document.cookie = 'kb_dealt=1; Path=/; SameSite=Lax';
// Курсор, що лежав над коробкою під час завантаження, не піднімає її до першого руху миші
html.dataset.still = '';
addEventListener('pointermove', () => { delete html.dataset.still; }, { once: true, passive: true });

// Лампа хилиться до коробки під курсором, інакше до квитка у фокусі
let hovered: HTMLElement | null = null;
const lean = () => light.lean(hovered ?? (document.activeElement === code ? form : null), hovered ? 0.3 : 0.35);

// ---------- Звук (spec 1.7): фішка на столі і клавіша M ----------
const paintSound = () => {
  sound.setAttribute('aria-pressed', String(!isMuted()));
  soundIcon.setAttribute('href', `/icons.v2.svg#${isMuted() ? 'mute' : 'sound'}`);
};
const toggleSound = () => { setMuted(!isMuted()); paintSound(); };
paintSound();
sound.addEventListener('click', () => { void unlock(); toggleSound(); });

// ---------- Квиток коду (spec 2.6): поле прозоре, цифри друкують 4 клітинки під ним ----------
let timer: ReturnType<typeof setTimeout> | undefined, pending = '';

function paint() {
  const v = code.value;
  cells.forEach((c, i) => { c.textContent = v[i] ?? ''; c.classList.toggle('is-at', i === v.length); });
}

function onCode() {
  const v = roomCode(code.value);
  if (v !== code.value) code.value = v;
  paint();
  delete form.dataset.state;
  code.removeAttribute('aria-invalid');
  say('');
  clearTimeout(timer);
  if (v.length === 4) timer = setTimeout(check, 120, v); // 4-та цифра встигає надрукуватися
}

async function check(v: string) {
  if (pending === v) return;
  pending = v;
  let status = 0, game = '';
  try {
    const r = await fetch(`/api/rooms/${v}`, { signal: AbortSignal.timeout(8000) });
    status = r.status;
    if (r.ok) game = (await r.json()).game;
  } catch { /* мережа */ }
  pending = '';
  if (code.value !== v) return; // поки чекали, цифри змінилися
  if (status === 200) {
    form.dataset.state = 'ok'; // дірка пробивача в корінці
    play('stamp');
    // Перехід сторінок: квиток стає великим квитком кімнати, коробка її гри їде на своє місце
    const box = games.find((g) => g.dataset.game === game);
    if (box) box.style.viewTransitionName = 'game-box';
    setTimeout(() => location.assign(`/r/${v}`), reduced() ? 0 : 200);
  } else if (status === 404) {
    form.dataset.state = 'bad';
    code.setAttribute('aria-invalid', 'true');
    say(S.codeWrong);
    code.focus();
    code.select(); // наступна цифра замінить код
  } else {
    say(status === 429 ? S.codeTooMany : S.offline);
  }
}

// Повне поле: наступний ввід починає новий код, а не губиться за 4-ю цифрою (мертве посилання, 429, Назад з bfcache)
code.addEventListener('beforeinput', (e) => {
  if (e.inputType.startsWith('insert') && code.value.length >= 4 && code.selectionStart === code.selectionEnd) code.value = '';
});
code.addEventListener('input', onCode);
code.addEventListener('focus', () => { void unlock(); light.lift(form, 30); lean(); paint(); });
code.addEventListener('blur', () => { light.lift(form); lean(); fitKeyboard(); });
form.addEventListener('submit', (e) => {
  e.preventDefault();
  clearTimeout(timer);
  if (code.value.length === 4) return void check(code.value);
  // Менше 4 цифр: порожні клітинки здригаються на 2 px, без тексту
  cellRow.classList.add('is-nudge');
  setTimeout(() => cellRow.classList.remove('is-nudge'), 90);
});

// Мертве посилання: сервер шле /r/9999 на /?gone=9999
const gone = new URLSearchParams(location.search).get('gone');
if (gone !== null) {
  if (/^\d{4}$/.test(gone)) { code.value = gone; paint(); form.dataset.state = 'bad'; code.setAttribute('aria-invalid', 'true'); }
  say(S.gone);
  history.replaceState(null, '', '/');
}

// Відкрита клавіатура телефона: стіл з’їжджає вгору, доки квиток і рядок під ним не стануть над нею
const vv = visualViewport;
let shifted = 0;
function fitKeyboard() {
  const want = vv && document.activeElement === code
    ? Math.max(0, Math.round(form.getBoundingClientRect().bottom + shifted + 44 - (vv.offsetTop + vv.height))) : 0;
  if (want === shifted) return;
  shifted = want;
  table.style.translate = want ? `0 ${-want}px` : '';
}
vv?.addEventListener('resize', fitKeyboard);

// Гарячі клавіші (spec 4.9): цифра поза полем веде в квиток, M вмикає звук
addEventListener('keydown', (e) => {
  if (e.repeat && e.key === 'Enter') return e.preventDefault(); // затиснутий Enter не створює кімнату двічі
  const act = keyAction(e);
  if (act === 'sound') toggleSound();
  if (act !== 'digit') return;
  e.preventDefault();
  code.focus();
  code.value = (code.value.length < 4 ? code.value : '') + e.key;
  onCode();
});

// Вставка посилання чи коду, коли фокус не в полі: так само йде в квиток
addEventListener('paste', (e) => {
  if (e.target instanceof Element && e.target.closest('input, textarea, [contenteditable]')) return;
  const v = roomCode(e.clipboardData?.getData('text') ?? '');
  if (!v) return;
  e.preventDefault();
  code.focus();
  code.value = v;
  onCode();
});

// ---------- Коробки ігор: hover піднімає, натискання притискає, клік створює кімнату (spec 2.5, 2.7) ----------
// Ціль усього цього лише кнопка .play: фішка правил лежить на коробці, але коробку не піднімає
let creating = false;
for (const g of games) {
  const btn = g.querySelector<HTMLButtonElement>('[data-new]')!;
  const up = () => { hovered = g; light.lift(g, 44); lean(); if (g === stackGame) dealWord(); };
  const down = () => { if (hovered === g) hovered = null; light.lift(g); lean(); };
  btn.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && html.dataset.still === undefined) up(); });
  btn.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !creating) down(); });
  btn.addEventListener('focus', () => { if (btn.matches(':focus-visible')) up(); });
  btn.addEventListener('blur', () => { if (!creating) down(); });
  btn.addEventListener('pointerdown', (e) => {
    void unlock().then(() => play('wood'));
    if (e.pointerType !== 'mouse') hovered = g; // тап на телефоні теж тягне лампу до коробки
    light.lift(g, 6);
    lean();
  });
  const release = (e: PointerEvent) => {
    if (creating) return;
    if (e.pointerType === 'mouse' && btn.matches(':hover')) return light.lift(g, 44);
    down();
  };
  btn.addEventListener('pointerup', release);
  btn.addEventListener('pointercancel', release);

  btn.addEventListener('click', async () => {
    if (creating) return;
    creating = true;
    say('');
    // Очікування без тексту: коробка лишається притиснутою до столу, наліпка пульсує (CSS за aria-busy)
    btn.setAttribute('aria-busy', 'true');
    hovered = g;
    light.lift(g, 6);
    lean();
    let text: string = S.roomFailed;
    try {
      const r = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ game: btn.dataset.new }),
        signal: AbortSignal.timeout(8000),
      });
      if (r.status === 201) {
        const room: { code: string } = await r.json();
        // Перехід сторінок: ця коробка їде на своє місце в кімнаті, кришка «коробка» стоїть
        g.style.viewTransitionName = 'game-box';
        location.assign(`/r/${room.code}`);
        return;
      }
      if (r.status === 429) text = S.roomsTooMany;
      else if (r.status === 503) text = S.roomsFull;
    } catch { /* 8 с без відповіді або мережа */ }
    say(text);
    btn.removeAttribute('aria-busy');
    creating = false;
    // Миша ще над коробкою: тінь лишається піднятою, як і масштаб
    if (fine.matches && btn.matches(':hover')) light.lift(g, 44);
    else down();
  });
}

// ---------- Hover стосу (spec 2.5): одна роздача на кожен захід мишею чи фокусом, лише десктоп ----------
// Верхня плитка з’їжджає праворуч і гасне, з-під неї піднімається наступна з новим словом. Reduced motion: слово міняється миттєво.
let wordAt = 0, dealing = false;
function dealWord() {
  if (!fine.matches || dealing) return;
  const top = stackGame.querySelector('.stack__top')!;
  wordAt = (wordAt + 1) % boot.stackWords.length;
  const next = top.cloneNode(true) as HTMLElement;
  putWord(next, boot.stackWords[wordAt]);
  top.before(next); // під верхньою: пізніший сусід малюється згори
  if (reduced()) return top.remove();
  dealing = true;
  next.animate({ translate: ['2px 2px', '0 0'] }, { duration: 320, easing: cssVar('--ease-settle') });
  next.querySelector('.tile__word')!.animate({ opacity: [0, 0, 1], offset: [0, 0.85, 1] }, { duration: 320, easing: cssVar('--ease-out') });
  void done(top.animate([{ translate: '0 0', opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0, offset: 0.85 }, { translate: '40% 0', opacity: 0 }],
    { duration: 320, easing: cssVar('--ease-out'), fill: 'forwards' })).then(() => { top.remove(); dealing = false; });
}

// Квиток повернення: на переході він, а не квиток коду, стає квитком кімнати (дві однакові назви скасували б перехід)
document.querySelector<HTMLAnchorElement>('.ticket--back')?.addEventListener('click', (e) => {
  const back = e.currentTarget as HTMLElement;
  form.style.viewTransitionName = 'none';
  back.style.viewTransitionName = 'ticket';
  const box = games.find((g) => g.dataset.game === back.dataset.game);
  if (box) box.style.viewTransitionName = 'game-box';
});

// Повернення кнопкою «Назад» з bfcache: знімаємо стани очікування й ім’я переходу
addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  code.blur();
  code.value = '';
  paint();
  say('');
  shifted = 0;
  table.style.translate = '';
  delete form.dataset.state;
  code.removeAttribute('aria-invalid');
  for (const b of document.querySelectorAll('[aria-busy]')) b.removeAttribute('aria-busy');
  for (const g of games) { g.style.viewTransitionName = ''; light.lift(g); }
  form.style.viewTransitionName = '';
  document.querySelector<HTMLElement>('.ticket--back')?.style.removeProperty('view-transition-name');
  hovered = null;
  lean();
  creating = false;
});
