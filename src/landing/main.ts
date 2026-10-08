// Лендінг (spec 2): пропуск інтро, кришка (FLIP-док і закриття з повітряною подушкою), роздача, квитки, швидкий ввід, створення кімнати.
import { S } from '../shared/strings.uk.ts';
import { cssVar, quietPageTransitions } from '../shared/flip.ts';
import { isMuted, play, setMuted, unlock } from '../shared/audio.ts';
import { keyAction } from '../shared/keys.ts';
import { roomCode } from '../shared/text.ts';
quietPageTransitions();

type Word = { word: string; em: number };
type Boot = { stackWords: Word[]; discord: boolean };

const html = document.documentElement;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const lid = $('lid'), insert = $('insert'), openBtn = $('open'), closeBtn = $('close'), plate = $('plate-pink');
const below = document.querySelector<HTMLElement>('.below')!, foot = document.querySelector<HTMLElement>('.foot')!;
const form = $<HTMLFormElement>('code-form'), code = $<HTMLInputElement>('code'), msg = $('msg');
const sound = $('sound'), soundIcon = sound.querySelector('use')!;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const say = (text: string) => { msg.textContent = text; };

// Boot з HTML; без нього (dev, bfcache) питаємо сервер (spec 3.8)
const boot: Boot = JSON.parse($('boot')?.textContent ?? 'null') ?? await (await fetch('/api/boot')).json();
/** Слово на плитці стосу: кегль рахує CSS з його em (spec 4.6). */
const putWord = (tile: Element, w: Word) => {
  const el = tile.querySelector<HTMLElement>('.tile__word')!;
  el.textContent = w.word;
  el.style.setProperty('--max-em', String(w.em));
};
const stackWell = document.querySelector<HTMLElement>('.well[data-game=codenames]')!;
putWord(stackWell.querySelector('.stack__top')!, boot.stackWords[0]);
$('login').hidden = !boot.discord;

// Інтро: чистий CSS під data-intro; будь-який ввід ставить усе в кінцевий стан
const skip = () => { delete html.dataset.intro; };
if (html.dataset.intro !== undefined) {
  for (const t of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(t, skip, { once: true, passive: true, capture: true });
  setTimeout(skip, 1000);
}

// Роздача повторного візиту лише раз за сесію: сесійне cookie читає сервер і ставить data-dealt уже в HTML,
// тож роздача не стартує на першому кадрі, щоб обірватися, коли доїде модуль
document.cookie = 'kb_dealt=1; Path=/; SameSite=Lax';
insert.inert = html.dataset.lid !== 'open';
openBtn.setAttribute('aria-expanded', String(!insert.inert));

// ---------- Кришка (spec 2.4) ----------
let moving = false;
const done = (a: Animation) => a.finished.catch(() => {});
const top = (el: Element) => el.getBoundingClientRect().top;
const moved = [below, foot];
/** Фокус переносимо, лише якщо він лишився на тригері: поки йшла анімація, людина могла почати вводити код. */
const focusFrom = (from: HTMLElement, to: HTMLElement | null) => {
  if (document.activeElement === from || document.activeElement === document.body) to?.focus({ preventScroll: true });
};
/** Reduced motion: кросфейд ≈ 120 мс (2 × 50 мс і кадр на перемикання): кришка гасне на місці й проявляється в новому стані. */
async function fade(swap: () => void) {
  const out = lid.animate({ opacity: [1, 0] }, { duration: 50, fill: 'forwards' });
  await done(out);
  swap();
  out.cancel();
  await done(lid.animate({ opacity: [0, 1] }, 50));
}

/* Телефон: відсіки довші за кришку, тож під закритою кришкою вкладка обрізана до її висоти (cut px ховає обрізка).
   Край вкладки (clip-path), квитки й футер (translate) їдуть в одному таймлайні з кришкою, тож квиток не ховається під крафт.
   Збоку кліп виходить на 40 px за коробку, щоб тінь не зникала; знизу він ріже й власний край основи вкладки,
   тож на ходу край основи малює .below::before, який їде з квитками, а в ландшафті, де квитки збоку, ::after колонки коробки (landing.css).
   Поза ландшафтом цього ::after немає, і його анімація нічого не робить. */
const clip = (cut: number) => `inset(-40px -40px ${cut}px)`;
const main = insert.parentElement!, LIP = { pseudoElement: '::after' };

function open() {
  if (moving || html.dataset.lid === 'open') return;
  moving = true;
  skip();
  void unlock().then(() => play('whff'));
  document.cookie = 'kb_seen=1; Max-Age=31536000; Path=/; SameSite=Lax';
  insert.inert = false;
  openBtn.setAttribute('aria-expanded', 'true');
  html.dataset.dealt = '';
  html.dataset.opening = ''; // CSS: вкладка не ловить тапи, поки кришка їде (другий тап по «Відкрити» інакше влучав у «Нова кімната»)
  html.dataset.still = ''; // CSS: курсор лишився там, де була «Відкрити», і hover відсіків чекає першого руху миші
  const finish = () => {
    delete html.dataset.opening;
    focusFrom(openBtn, document.querySelector<HTMLElement>('[data-new]')); // ще під moving, тож програмний фокус не роздає слово стосу
    moving = false;
    addEventListener('pointermove', () => { delete html.dataset.still; }, { once: true });
  };
  if (reduced()) {
    void fade(() => { html.dataset.lid = 'open'; }).then(finish);
    return;
  }
  const lidTop = top(lid), from = moved.map(top);
  html.dataset.lid = 'open';
  const heavy = cssVar('--ease-heavy');
  const dock: KeyframeAnimationOptions = { duration: 650, delay: 80, easing: heavy, fill: 'backwards' };
  const anim = lid.animate([{ translate: `0 ${lidTop - top(lid)}px` }, { translate: '0 0' }], dock);
  lid.animate([{ scale: 1, easing: cssVar('--ease-out') }, { scale: 1.008, offset: 80 / 730, easing: heavy }, { scale: 1 }], 730);
  lid.animate([{ scale: 1, opacity: 0.9 }, { scale: 1.18, opacity: 0.5 }], { duration: 80, easing: cssVar('--ease-out'), pseudoElement: '::before' });
  const cut = insert.offsetHeight - lid.offsetHeight;
  if (cut) {
    insert.animate({ clipPath: [clip(cut), clip(0)] }, dock);
    main.animate({ translate: ['0 0', `0 ${cut}px`] }, { ...dock, ...LIP });
  }
  moved.forEach((el, i) => {
    const dy = from[i] - top(el);
    if (dy) el.animate({ translate: [`0 ${dy}px`, '0 0'] }, dock);
  });
  void done(anim).then(finish);
}

function close() {
  if (moving || html.dataset.lid !== 'open') return;
  moving = true;
  void unlock(); // повторний візит починається відкритим, тож AudioContext ще немає, а thup має прозвучати
  openBtn.setAttribute('aria-expanded', 'false');
  const finish = () => {
    const inside = insert.contains(document.activeElement); // Safari не фокусує кнопку кліком: фокус лишився у вкладці, а inert скинув би його в body
    insert.inert = true;
    moving = false;
    if (inside) openBtn.focus({ preventScroll: true });
    else focusFrom(closeBtn, openBtn);
  };
  // Зі скроленої сторінки стрибок нагору ховає FLIP кожного блока на його власний зсув: sticky-квитки в ландшафті стоять на місці
  const slid = [insert, below, foot], pre = slid.map(top);
  scrollTo(0, 0);
  if (reduced()) {
    setTimeout(() => play('thup'), 100);
    void fade(() => { html.dataset.lid = 'closed'; }).then(finish);
    return;
  }
  const fall = 'cubic-bezier(.4,0,1,1)', cushion = 'cubic-bezier(0,0,.2,1)';
  const lift = pre[0] - top(insert); // ::after колонки коробки їде разом з вкладкою
  slid.forEach((el, i) => {
    const dy = pre[i] - top(el);
    if (dy) el.animate({ translate: [`0 ${dy}px`, '0 0'] }, { duration: 450, easing: fall });
  });
  if (lift) main.animate({ translate: [`0 ${lift}px`, '0 0'] }, { duration: 450, easing: fall, ...LIP });
  const lidTop = top(lid), from = moved.map(top), cut = insert.offsetHeight - lid.offsetHeight;
  html.dataset.lid = 'closed';
  const to = moved.map(top); // де квитки й футер стануть, коли вкладку обріже
  html.dataset.closing = ''; // а поки кришка падає, вкладка лишається на всю висоту
  // Повітряна подушка: з дока розгін, на півдорозі кришка за 18 px над місцем, далі повільно сідає
  const start = lidTop - top(lid), half = 1 - 18 / Math.max(18, Math.abs(start));
  const anim = lid.animate([
    { translate: `0 ${start}px`, easing: fall },
    { translate: '0 -18px', offset: 0.5, easing: cushion },
    { translate: '0 0' },
  ], 900);
  lid.animate([
    { scale: 1.18, opacity: 0.5, easing: fall },
    { scale: 1.1, opacity: 0.6, offset: 0.5, easing: cushion },
    { scale: 1, opacity: 0.9 },
  ], { duration: 900, pseudoElement: '::before' });
  // Край вкладки, квитки й футер сідають тими ж ключами, що й кришка; на 900 мс обрізку перебирає CSS
  const held: Animation[] = [];
  const land = (el: Element, prop: 'clipPath' | 'translate', a: string, b: string, c: string, opts = {}) => held.push(el.animate([
    { [prop]: a, easing: fall }, { [prop]: b, offset: 0.5, easing: cushion }, { [prop]: c },
  ], { duration: 900, fill: 'forwards', composite: prop === 'translate' ? 'add' : 'replace', ...opts }));
  // На подушці край крафту йде рівно з низом кришки (вона за 18 px над місцем), тож з-під неї видно стіл, а не ряд фішок.
  // Ландшафт: край основи вже на столі, коли кришка зависла, і папір стінки над ним закриває ці 18 px
  if (cut) {
    land(insert, 'clipPath', clip(0), clip(cut + 18), clip(cut));
    land(main, 'translate', `0 ${cut}px`, '0 0', '0 0', LIP);
  }
  moved.forEach((el, i) => {
    const dy = to[i] - from[i];
    if (dy) land(el, 'translate', '0 0', `0 ${dy * half}px`, `0 ${dy}px`);
  });
  setTimeout(() => {
    play('thup');
    plate.animate([{ translate: '0 0' }, { translate: '1px 0' }, { translate: '0 0' }], { duration: 120, easing: cssVar('--ease-out') });
  }, 880);
  void done(anim).then(() => {
    delete html.dataset.closing;
    for (const a of held) a.cancel();
    finish();
  });
}

openBtn.addEventListener('click', open);
closeBtn.addEventListener('click', close);

// ---------- Звук (spec 1.7): фішка в хедері і клавіша M ----------
const paintSound = () => {
  sound.setAttribute('aria-pressed', String(!isMuted()));
  soundIcon.setAttribute('href', `/icons.v1.svg#${isMuted() ? 'mute' : 'sound'}`);
};
const toggleSound = () => { setMuted(!isMuted()); paintSound(); };
paintSound();
sound.addEventListener('click', () => { void unlock(); toggleSound(); });

// ---------- Квиток коду (spec 2.6) ----------
let timer: ReturnType<typeof setTimeout> | undefined, pending = '';

function onCode() {
  const v = roomCode(code.value);
  if (v !== code.value) code.value = v;
  delete form.dataset.state;
  code.removeAttribute('aria-invalid');
  say('');
  clearTimeout(timer);
  if (v.length === 4) timer = setTimeout(check, 120, v); // 4-та цифра встигає намалюватися
}

async function check(v: string) {
  if (pending === v) return;
  pending = v;
  html.classList.add('is-loading');
  let status = 0;
  try { status = (await fetch(`/api/rooms/${v}`, { signal: AbortSignal.timeout(8000) })).status; } catch { /* мережа */ }
  html.classList.remove('is-loading');
  pending = '';
  if (code.value !== v) return; // поки чекали, цифри змінилися
  if (status === 200) {
    form.dataset.state = 'ok';
    html.classList.add('is-closed');
    location.assign(`/r/${v}`);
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

code.addEventListener('input', onCode);
form.addEventListener('submit', (e) => {
  e.preventDefault();
  clearTimeout(timer);
  if (code.value.length < 4) say(S.codeShort);
  else void check(code.value);
});

// Мертве посилання: сервер шле /r/9999 на /?gone=9999
const gone = new URLSearchParams(location.search).get('gone');
if (gone !== null) {
  if (/^\d{4}$/.test(gone)) { code.value = gone; form.dataset.state = 'bad'; code.setAttribute('aria-invalid', 'true'); }
  say(S.gone);
  history.replaceState(null, '', '/');
  below.scrollIntoView({ block: 'nearest' }); // відкрита коробка повторного візиту лишає квиток і рядок під згином
}

// Відкрита клавіатура: квиток у центр видимої області
visualViewport?.addEventListener('resize', () => { if (document.activeElement === code) form.scrollIntoView({ block: 'center' }); });

// Гарячі клавіші (spec 4.9): цифра поза полем веде в квиток, M вмикає звук
addEventListener('keydown', (e) => {
  // Затиснутий Enter не натискає далі: автоповтор з «Відкрити» інакше влучав у «Нова кімната», щойно туди переходив фокус
  if (e.repeat && e.key === 'Enter') return e.preventDefault();
  const act = keyAction(e);
  if (act === 'sound') toggleSound();
  if (act !== 'digit') return;
  e.preventDefault();
  code.focus();
  code.value = (code.value.length < 4 ? code.value : '') + e.key;
  onCode();
});

// ---------- Створення кімнати (spec 2.7) ----------
let creating = false;
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-new]')) {
  b.addEventListener('click', async () => {
    if (creating) return;
    creating = true;
    const err = $(b.getAttribute('aria-describedby')!);
    err.textContent = '';
    b.setAttribute('aria-busy', 'true');
    html.classList.add('is-loading');
    let text: string = S.roomFailed;
    try {
      const r = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ game: b.dataset.new }),
        signal: AbortSignal.timeout(8000),
      });
      if (r.status === 201) {
        const room: { code: string } = await r.json();
        html.classList.replace('is-loading', 'is-closed'); // кришка знака клацає за 120 мс
        setTimeout(() => location.assign(`/r/${room.code}`), 120);
        return;
      }
      if (r.status === 429) text = S.roomsTooMany;
      else if (r.status === 503) text = S.roomsFull;
    } catch { /* 8 с без відповіді або мережа */ }
    err.textContent = text;
    html.classList.remove('is-loading');
    b.removeAttribute('aria-busy');
    creating = false;
  });
}

// ---------- Hover стосу (spec 2.5): одна роздача на кожен захід мишею чи фокусом, лише десктоп ----------
// Верхня плитка з’їжджає праворуч і гасне, з-під неї піднімається наступна з новим словом. Reduced motion: слово міняється миттєво.
const fine = matchMedia('(hover: hover) and (pointer: fine)');
let wordAt = 0, dealing = false;
function dealWord() {
  if (!fine.matches || dealing || moving) return;
  const top = stackWell.querySelector('.stack__top')!;
  wordAt = (wordAt + 1) % boot.stackWords.length;
  const next = top.cloneNode(true) as HTMLElement;
  putWord(next, boot.stackWords[wordAt]);
  top.before(next); // під верхньою: пізніший сусід малюється згори
  if (reduced()) return top.remove();
  dealing = true;
  next.animate({ translate: ['2px 2px', '0 0'] }, { duration: 320, easing: cssVar('--ease-settle') }); // з місця шару під нею
  // половину шляху плитка ще ціла, далі швидко гасне (≈ 90 мс); слово під нею проступає, лише коли вона погасла (ті самі 320 мс і крива),
  // тож два слова ніколи не друкуються одне на одному
  next.querySelector('.tile__word')!.animate({ opacity: [0, 0, 1], offset: [0, 0.85, 1] }, { duration: 320, easing: cssVar('--ease-out') });
  void done(top.animate([{ translate: '0 0', opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0, offset: 0.85 }, { translate: '40% 0', opacity: 0 }],
    { duration: 320, easing: cssVar('--ease-out'), fill: 'forwards' })).then(() => { top.remove(); dealing = false; });
}
stackWell.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && html.dataset.still === undefined) dealWord(); });
stackWell.addEventListener('focusin', (e) => {
  if (!stackWell.contains(e.relatedTarget as Node | null) && (e.target as Element).matches(':focus-visible')) dealWord();
});

// Повернення кнопкою «Назад» з bfcache: знімаємо стани очікування
addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  html.classList.remove('is-loading', 'is-closed');
  delete form.dataset.state;
  code.removeAttribute('aria-invalid');
  for (const b of document.querySelectorAll('[aria-busy]')) b.removeAttribute('aria-busy');
  creating = false;
});
