// Лендінг (spec 2): пропуск інтро, кришка (FLIP-док і закриття з повітряною подушкою), роздача, квитки, швидкий ввід, створення кімнати.
import { S } from '../shared/strings.uk.ts';
import { cssVar } from '../shared/flip.ts';
import { isMuted, play, setMuted, unlock } from '../shared/audio.ts';
import { keyAction } from '../shared/keys.ts';
import { roomCode } from '../shared/text.ts';

type Boot = { stackWord: { word: string; em: number }; discord: boolean };

const html = document.documentElement;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const lid = $('lid'), insert = $('insert'), openBtn = $('open'), plate = $('plate-pink');
const below = document.querySelector<HTMLElement>('.below')!, foot = document.querySelector<HTMLElement>('.foot')!;
const form = $<HTMLFormElement>('code-form'), code = $<HTMLInputElement>('code'), msg = $('msg');
const sound = $('sound'), soundIcon = sound.querySelector('use')!;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const store = (fn: () => void) => { try { fn(); } catch { /* сторінка працює і без сховища */ } };
const say = (text: string) => { msg.textContent = text; };

// Boot з HTML; без нього (dev, bfcache) питаємо сервер (spec 3.8)
const boot: Boot = JSON.parse($('boot')?.textContent ?? 'null') ?? await (await fetch('/api/boot')).json();
const word = $('stack-word');
word.textContent = boot.stackWord.word;
word.style.setProperty('--max-em', String(boot.stackWord.em));
$('login').hidden = !boot.discord;

// Інтро: чистий CSS під data-intro; будь-який ввід ставить усе в кінцевий стан
const skip = () => { delete html.dataset.intro; };
if (html.dataset.intro !== undefined) {
  for (const t of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(t, skip, { once: true, passive: true, capture: true });
  setTimeout(skip, 1000);
}

// Роздача повторного візиту лише раз за сесію
store(() => {
  if (sessionStorage.getItem('kb_dealt')) html.dataset.dealt = '';
  sessionStorage.setItem('kb_dealt', '1');
});
insert.inert = html.dataset.lid !== 'open';
openBtn.setAttribute('aria-expanded', String(!insert.inert));

// ---------- Кришка (spec 2.4) ----------
let moving = false;
const done = (a: Animation) => a.finished.catch(() => {});
/** FLIP квитків і футера, якщо вкладка під кришкою змінила висоту (телефон: відсіки довші за кришку). */
function follow(top: number, opts: KeyframeAnimationOptions) {
  const dy = top - below.getBoundingClientRect().top;
  if (dy && !reduced()) for (const el of [below, foot]) el.animate([{ translate: `0 ${dy}px` }, { translate: '0 0' }], opts);
}

function open() {
  if (moving || html.dataset.lid === 'open') return;
  moving = true;
  skip();
  void unlock().then(() => play('whff'));
  document.cookie = 'kb_seen=1; Max-Age=31536000; Path=/; SameSite=Lax';
  insert.inert = false;
  openBtn.setAttribute('aria-expanded', 'true');
  const lidTop = lid.getBoundingClientRect().top, belowTop = below.getBoundingClientRect().top;
  html.dataset.dealt = '';
  if (!reduced()) html.dataset.opening = '';
  html.dataset.lid = 'open';
  let anim: Animation;
  if (reduced()) {
    anim = lid.animate({ opacity: [0, 1] }, 120);
  } else {
    const heavy = cssVar('--ease-heavy');
    const dock: KeyframeAnimationOptions = { duration: 650, delay: 80, easing: heavy, fill: 'backwards' };
    anim = lid.animate([{ translate: `0 ${lidTop - lid.getBoundingClientRect().top}px` }, { translate: '0 0' }], dock);
    lid.animate([{ scale: 1, easing: cssVar('--ease-out') }, { scale: 1.008, offset: 80 / 730, easing: heavy }, { scale: 1 }], 730);
    lid.animate([{ scale: 1, opacity: 0.9 }, { scale: 1.18, opacity: 0.5 }], { duration: 80, easing: cssVar('--ease-out'), pseudoElement: '::before' });
    follow(belowTop, dock);
  }
  void done(anim).then(() => {
    delete html.dataset.opening;
    moving = false;
    document.querySelector<HTMLElement>('[data-new]')?.focus();
  });
}

function close() {
  if (moving || html.dataset.lid !== 'open') return;
  moving = true;
  scrollTo(0, 0);
  const lidTop = lid.getBoundingClientRect().top;
  openBtn.setAttribute('aria-expanded', 'false');
  html.dataset.closing = '';
  html.dataset.lid = 'closed';
  let anim: Animation;
  if (reduced()) {
    anim = lid.animate({ opacity: [0, 1] }, 120);
    setTimeout(() => play('thup'), 100);
  } else {
    // Повітряна подушка: з дока розгін, на півдорозі кришка за 18 px над місцем, далі повільно сідає
    const fall = 'cubic-bezier(.4,0,1,1)', cushion = 'cubic-bezier(0,0,.2,1)';
    anim = lid.animate([
      { translate: `0 ${lidTop - lid.getBoundingClientRect().top}px`, easing: fall },
      { translate: '0 -18px', offset: 0.5, easing: cushion },
      { translate: '0 0' },
    ], 900);
    lid.animate([
      { scale: 1.18, opacity: 0.5, easing: fall },
      { scale: 1.1, opacity: 0.6, offset: 0.5, easing: cushion },
      { scale: 1, opacity: 0.9 },
    ], { duration: 900, pseudoElement: '::before' });
    setTimeout(() => {
      play('thup');
      plate.animate([{ translate: '0 0' }, { translate: '1px 0' }, { translate: '0 0' }], { duration: 120, easing: cssVar('--ease-out') });
    }, 880);
  }
  void done(anim).then(() => {
    insert.inert = true;
    const top = below.getBoundingClientRect().top;
    delete html.dataset.closing;
    follow(top, { duration: 320, easing: cssVar('--ease-settle') });
    moving = false;
    openBtn.focus();
  });
}

openBtn.addEventListener('click', open);
$('close').addEventListener('click', close);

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
  if (/^\d{4}$/.test(gone)) { code.value = gone; form.dataset.state = 'bad'; }
  say(S.gone);
  history.replaceState(null, '', '/');
}

// Відкрита клавіатура: квиток у центр видимої області
visualViewport?.addEventListener('resize', () => { if (document.activeElement === code) form.scrollIntoView({ block: 'center' }); });

// Гарячі клавіші (spec 4.9): цифра поза полем веде в квиток, M вмикає звук
addEventListener('keydown', (e) => {
  const act = keyAction(e);
  if (act === 'sound') toggleSound();
  if (act !== 'digit') return;
  e.preventDefault();
  code.focus();
  code.value = (code.value.length < 4 ? code.value : '') + e.code.slice(5);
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

// Повернення кнопкою «Назад» з bfcache: знімаємо стани очікування
addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  html.classList.remove('is-loading', 'is-closed');
  delete form.dataset.state;
  for (const b of document.querySelectorAll('[aria-busy]')) b.removeAttribute('aria-busy');
  creating = false;
});
