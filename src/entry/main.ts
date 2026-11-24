// Вхід (/, spec v2 2.1–2.5, макети 01-entry*): нова кімната або повернення в свою, код з 4 клавіш, швидкий профіль.
import { COLORS, PATTERNS, SHAPES, type Avatar } from '../shared/avatar.ts';
import { isMuted, setMuted } from '../shared/audio.ts';
import { randomAvatar, store, stored } from '../shared/me.ts';
import type { IndexBoot, ProfileUpdate } from '../shared/protocol.ts';
import { players } from '../shared/strings/common.ts';
import { S } from '../shared/strings/index.ts';
import { watchHidden } from '../shared/hidden.ts';
import { keyAction } from '../shared/keys.ts';
import { cleanText, roomCode } from '../shared/text.ts';

watchHidden();

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
// У dev HTML віддає Vite без boot, тож той самий JSON беремо з GET /api/boot
const bootTag = $('boot');
const boot: IndexBoot = { me: null, rooms: [], ...(bootTag ? JSON.parse(bootTag.textContent ?? '{}')
  : await fetch(`/api/boot${location.search}`).then((r) => r.json()).catch(() => ({}))) };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------- профіль: localStorage зараз, POST /api/profile з debounce 400 мс (В17) ----------
const me: ProfileUpdate = boot.me ? { name: boot.me.name, avatar: boot.me.avatar } : stored() ?? { name: '', avatar: randomAvatar() };
let synced = !!boot.me, saveTimer: ReturnType<typeof setTimeout> | undefined;

const nick = $<HTMLInputElement>('nick'), mk = $('mk'), meMsg = $('me-msg');
nick.value = me.name;

const setAv = (el: HTMLElement, a: Avatar) => {
  el.dataset.c = String(a.c);
  el.dataset.shape = a.s;
  if (a.p === 'solid') delete el.dataset.pat; else el.dataset.pat = a.p; // суцільний = без атрибута (system.md)
};

// Конструктор з тих самих списків, що й zod (src/shared/avatar.ts). Лише наші сталі, жодного вводу користувача.
const NAMES = { c: S.colorNames, s: S.shapeNames, p: S.patternNames } as Record<keyof Avatar, Record<string, string>>;
const opt = (k: keyof Avatar, v: string, inner = '') =>
  `<button class="${k === 'c' ? 'swatch' : 'opt'}" type="button" data-k="${k}" data-v="${v}"${k === 'c' ? ` data-c="${v}"` : ''}` +
  ` aria-label="${NAMES[k][v]}" aria-pressed="false">${inner}</button>`;
const row = (k: keyof Avatar, label: string, grid: string, opts: string[]) =>
  `<div class="mk-row" role="group" aria-label="${label}"><div class="mk-grid ${grid}">${opts.join('')}</div></div>`;
mk.innerHTML = row('c', S.avColor, 'mk-grid--sw', COLORS.map((c) => opt('c', String(c)))) +
  row('s', S.avShape, '', SHAPES.map((s) => opt('s', s, `<i class="glyph" data-shape="${s}"></i>`))) +
  row('p', S.avPattern, 'mk-grid--pat', PATTERNS.map((p) => opt('p', p, `<i class="patch"${p === 'solid' ? '' : ` data-pat="${p}"`}></i>`)));

/** Один вибір міняє одразу всі «мої» аватари (maker.js): data-me бере весь аватар, data-me-c лише колір. */
function paintMe() {
  for (const a of document.querySelectorAll<HTMLElement>('[data-me]')) setAv(a, me.avatar);
  for (const a of document.querySelectorAll<HTMLElement>('[data-me-c]')) a.dataset.c = String(me.avatar.c);
  for (const n of document.querySelectorAll('[data-me-name]')) n.textContent = cleanText(me.name) || (n.closest('.me-chip') ? S.profile : '');   // без ніка фішка в шапці називає дію, решта місць порожні
  for (const b of mk.querySelectorAll<HTMLElement>('[data-k]')) {
    const on = String(me.avatar[b.dataset.k as keyof Avatar]) === b.dataset.v;
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-pressed', String(on));
  }
}

// Збереження, що вже в дорозі (з debounce): перехід у кімнату чекає саме його, а не обриває навігацією
let saving: Promise<void> = Promise.resolve();
function push() {
  clearTimeout(saveTimer);
  const name = cleanText(me.name);
  if (synced || !name) return saving;
  synced = true;
  return (saving = save(name));
}

async function save(name: string) {
  try {
    const r = await fetch('/api/profile', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, avatar: me.avatar } satisfies ProfileUpdate), signal: AbortSignal.timeout(8000), keepalive: true,   // переживе й перехід у кімнату після 2 с
    });
    // ponytail: 404 мовчки, поки сервер без маршруту; профіль лишається в localStorage
    if (!r.ok && r.status !== 404) throw new Error(String(r.status));
    meMsg.textContent = '';
  } catch {
    synced = false;
    meMsg.textContent = S.saveFailed;
  }
}

function changed() {
  paintMe();
  store({ name: cleanText(me.name), avatar: me.avatar });
  synced = false;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(push, 400);
}

mk.addEventListener('click', (e) => {
  const b = (e.target as Element).closest<HTMLElement>('[data-k]');
  if (!b) return;
  const k = b.dataset.k as keyof Avatar, v = b.dataset.v!;
  me.avatar = { ...me.avatar, [k]: k === 'c' ? Number(v) : v };
  changed();
});
document.querySelector('[data-dice]')!.addEventListener('click', () => { me.avatar = randomAvatar(); changed(); });
nick.addEventListener('input', () => { me.name = nick.value; changed(); });
paintMe();

/** Перехід у кімнату: спершу профіль на сервер, щоб кімната не питала його вдруге (не довше 2 с). */
async function go(url: string) {
  await Promise.race([push(), wait(2000)]);
  location.assign(url);
}
// Посилання на кімнати (повернення й інші кімнати) теж ідуть через go; клік з модифікатором лишаємо браузеру
document.addEventListener('click', (e) => {
  const a = (e.target as Element).closest<HTMLAnchorElement>('a[href^="/r/"]');
  if (!a || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  void go(a.href);
});

// ---------- панель профілю: тап по фішці в шапці відкриває конструктор (бриф v5: він не висить на сторінці) ----------
// Нік новачка стоїть на сторінці (короткий крок перед входом); у того, хто вже має профіль, він у панелі поруч з конструктором
const sheet = $<HTMLDialogElement>('sheet');
if (boot.me) sheet.insertBefore($('me'), mk);
$('me-stage').addEventListener('click', () => sheet.showModal());
// звук: перемикач у шапці, той самий стан, що в кімнаті (audio.ts)
const snd = $('snd');
const paintSnd = () => {
  snd.setAttribute('aria-checked', String(!isMuted()));
  snd.firstElementChild!.className = isMuted() ? 'i i-mute' : 'i i-sound';
};
snd.addEventListener('click', () => { setMuted(!isMuted()); paintSnd(); });
paintSnd();
$('sheet-close').addEventListener('click', () => sheet.close());
sheet.addEventListener('click', (e) => {
  const r = sheet.getBoundingClientRect();
  if (e.target === sheet && (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right)) sheet.close();
});

// ---------- сцена: нова кімната або перша з моїх кімнат (01-entry-back) ----------
const door = $('door'), doorMsg = $('door-msg');
const [room, ...others] = boot.rooms;
if (room) {
  door.classList.add('door--room');
  door.setAttribute('aria-labelledby', 'back-code');
  $('door-new').hidden = true;
  $('door-back').hidden = false;
  $('back-code').textContent = room.code;
  $('back-code').setAttribute('aria-label', S.roomCodeAria(room.code));
  $('create-2').hidden = false;
  if (room.game) {
    $('back-live').hidden = false;
    $('back-game').textContent = S.title(room.game);
  }
  const go = $<HTMLAnchorElement>('back-go'), online = room.members.filter((m) => m.online).length;
  go.href = `/r/${room.code}`;
  go.setAttribute('aria-label', room.game ? S.backAria(room.code, room.game, online) : S.backRoomAria(room.code));   // spec 2.9: куди веде

  // Інші учасники: онлайн першими й яскраві; моє місце на колі (світле) лишається порожнім
  const mine = (m: { name: string; avatar: Avatar }) =>
    boot.me?.name === m.name && (Object.keys(m.avatar) as (keyof Avatar)[]).every((k) => m.avatar[k] === boot.me!.avatar[k]);
  // ponytail: 8 перших; більша компанія видна в самій кімнаті
  const people = room.members.filter((m) => !mine(m)).sort((a, b) => Number(b.online) - Number(a.online)).slice(0, 8);
  // заголовок: хто там зараз, а не код кімнати
  const here = people.filter((m) => m.online);
  const [l1, l2] = S.here(here.length, here[0]?.name ?? '');
  $('back-t').append(l1, document.createElement('br'), l2);
  const party = $('party');
  party.setAttribute('role', 'group');
  party.setAttribute('aria-label', S.inRoom(people.length));   // стільки, скільки в переліку, разом з офлайн
  people.forEach((m) => {
    const player = document.createElement('div'), wrap = document.createElement('span'), av = document.createElement('span');
    const name = document.createElement('span');
    player.className = m.online ? 'player' : 'player is-off';
    wrap.className = 'av-wrap';
    av.className = m.online ? 'av' : 'av is-off';
    setAv(av, m.avatar);
    name.className = 'player__n';
    name.textContent = m.name;
    if (!m.online) name.append(Object.assign(document.createElement('small'), { textContent: S.away }));
    wrap.append(av);
    player.append(wrap, name);
    party.append(player);
  });

  // «Запросити»: посилання на кімнату в буфер, як у шапці кімнати
  $('back-invite').addEventListener('click', async () => {
    const out = $('back-copied'), icon = $('back-invite').firstElementChild!;
    try {
      await navigator.clipboard.writeText(`${location.origin}/r/${room.code}`);
      out.textContent = S.copied;
      icon.className = 'i i-check';
      setTimeout(() => { out.textContent = ''; icon.className = 'i i-link'; }, 1200);
    } catch { out.textContent = S.copyFailed; }
  });

  const more = $('more');
  // інші кімнати: картка з фішками друзів і хто там зараз, а не голий код
  for (const r of others.slice(0, 2)) {
    const a = document.createElement('a'), chips = document.createElement('span'), t = document.createElement('span');
    const names = document.createElement('span'), sub = document.createElement('small');
    a.className = 'rcard';
    a.href = `/r/${r.code}`;
    a.setAttribute('aria-label', S.roomAria(r.code));
    chips.className = 'rcard__av';
    const ppl = r.members.filter((m) => !mine(m)).sort((x, y) => Number(y.online) - Number(x.online));
    for (const m of ppl.slice(0, 4)) {
      const av = document.createElement('span');
      av.className = m.online ? 'av' : 'av is-off';
      setAv(av, m.avatar);
      chips.append(av);
    }
    t.className = 'rcard__t';
    names.textContent = ppl.map((m) => m.name).join(', ') || S.roomAria(r.code);
    const on = ppl.filter((m) => m.online).length;
    sub.className = 'num';
    if (on) {
      const dot = document.createElement('i');
      dot.className = 'dot dot--live';
      sub.append(dot, S.onlineN(on));
    } else sub.textContent = players(ppl.length + 1);   // нікого онлайн: скільки людей у кімнаті разом зі мною
    t.append(names, sub);
    a.append(chips, t);
    more.append(a);
  }
  more.hidden = !others.length;
}

let creating = false;
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-create]')) {
  b.addEventListener('click', async () => {
    if (creating) return;
    creating = true;
    doorMsg.textContent = '';
    b.setAttribute('aria-busy', 'true');
    let text: string = S.roomFailed;
    try {
      // spec v2 2.2: без тіла, 201 { code }
      const r = await fetch('/api/rooms', { method: 'POST', signal: AbortSignal.timeout(8000) });
      if (r.status === 201) return void go(`/r/${((await r.json()) as { code: string }).code}`);
      if (r.status === 429) text = S.roomsTooMany;
      else if (r.status === 503) text = S.roomsFull;
    } catch { /* 8 с без відповіді або мережа */ }
    doorMsg.textContent = text;
    b.removeAttribute('aria-busy');
    creating = false;
  });
}

// ---------- код кімнати (spec v2 2.4): одне поле над 4 клавішами ----------
const form = $<HTMLFormElement>('join'), code = $<HTMLInputElement>('code'), enter = $<HTMLButtonElement>('join-go');
const keys = $('keys'), keyEls = [...keys.children] as HTMLElement[], joinMsg = $('join-msg');
let bad = false, pending = '', codeTimer: ReturnType<typeof setTimeout> | undefined;

function paint() {
  const v = code.value, focused = document.activeElement === code;
  keyEls.forEach((k, i) => {
    k.textContent = v[i] ?? '';
    k.classList.toggle('is-empty', !v[i]);
    k.classList.toggle('is-focus', focused && !bad && i === v.length);
  });
  keys.classList.toggle('is-bad', bad);
  enter.disabled = v.length < 4 || bad;
}

/** Невідомий код: закреслені цифри й рядок; наступна цифра починає новий код. */
function fail(v: string) {
  bad = true;
  code.setAttribute('aria-invalid', 'true');
  joinMsg.textContent = S.codeWrong(v);
  paint();
}
const nudge = () => keys.classList.add('is-nudge');
keys.addEventListener('animationend', () => keys.classList.remove('is-nudge'));

function onCode() {
  const v = roomCode(code.value);
  if (v !== code.value) code.value = v;
  bad = false;
  code.removeAttribute('aria-invalid');
  joinMsg.textContent = '';
  paint();
  clearTimeout(codeTimer);
  if (v.length === 4) codeTimer = setTimeout(check, 120, v); // 4-та цифра встигає з’явитися на клавіші
}

async function check(v: string) {
  if (pending === v) return;
  pending = v;
  let status = 0;
  try { status = (await fetch(`/api/rooms/${v}`, { signal: AbortSignal.timeout(8000) })).status; } catch { /* мережа */ }
  pending = '';
  if (code.value !== v) return; // поки чекали, цифри змінилися
  if (status === 200) return void go(`/r/${v}`);
  if (status !== 404) return void (joinMsg.textContent = status === 429 ? S.codeTooMany : S.offline);
  fail(v);
  nudge();
  code.select();
}

// Повне поле: наступна цифра починає новий код, а не губиться за четвертою
code.addEventListener('beforeinput', (e) => {
  if (e.inputType.startsWith('insert') && (code.value.length >= 4 || bad) && code.selectionStart === code.selectionEnd) code.value = '';
});
code.addEventListener('input', onCode);
code.addEventListener('focus', paint);
code.addEventListener('blur', paint);
form.addEventListener('submit', (e) => {
  e.preventDefault();
  clearTimeout(codeTimer);
  if (code.value.length === 4 && !bad) void check(code.value);
  else nudge();
});

// Цифра поза полем веде в код (spec 4.9), вставлене посилання чи код теж
addEventListener('keydown', (e) => {
  if (keyAction(e) !== 'digit' || sheet.open) return;
  e.preventDefault();
  code.focus();
  code.value = (code.value.length < 4 && !bad ? code.value : '') + e.key;
  onCode();
});
addEventListener('paste', (e) => {
  if (e.target instanceof Element && e.target.closest('input, textarea, [contenteditable]')) return;
  const v = roomCode(e.clipboardData?.getData('text') ?? '');
  if (!v) return;
  e.preventDefault();
  code.focus();
  code.value = v;
  onCode();
});

// Мертве посилання: сервер шле /r/9999 на /?gone=9999, цифри стоять закресленими
const gone = boot.gone ?? new URLSearchParams(location.search).get('gone');
if (gone && /^\d{4}$/.test(gone)) {
  code.value = gone;
  fail(gone);
  history.replaceState(null, '', '/');
} else if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
  code.focus({ preventScroll: true }); // десктоп: каретка вже в першій вільній клавіші, як на макеті
}
paint();

// Назад з bfcache: знімаємо очікування
addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  creating = false;
  for (const b of document.querySelectorAll('[aria-busy]')) b.removeAttribute('aria-busy');
  code.value = '';
  onCode();
});
