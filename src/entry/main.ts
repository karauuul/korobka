// Головна (/): «Друзі на весь зріст» (home-final, порт прототипу home-pitch/zrist-v2). Зліва плити людей: моя з ніком і
// кольором, далі друзі чинної кімнати, у кінці місце для друга з кодом кімнати й «Покликати друзів». Справа ігри з маніфесту:
// плита на весь зріст, у Кодових іменах прев’ю-хід. Повна гра лише в кімнаті (/r/:code); головна сама кімнати не тримає й
// сокета не відкриває: «Покликати друзів», «Грати» і код ведуть туди, а повернення того самого вечора бере кімнату з boot.
import { COLORS, SHAPES, PATTERNS, type Avatar } from '../shared/avatar.ts';
import { canVibrate, isMuted, isStill, setMuted, setStill } from '../shared/audio.ts';
import { randomAvatar, store, stored } from '../shared/me.ts';
import { A, bump, EIN, EO, pop, shake, SOFT, SPR, still } from '../shared/motion.ts';
import type { Friends, HomeMember, IndexBoot, ProfileUpdate } from '../shared/protocol.ts';
import { S } from '../shared/strings/index.ts';
import { watchHidden } from '../shared/hidden.ts';
import { keyAction } from '../shared/keys.ts';
import { cleanText, roomCode } from '../shared/text.ts';
import { GAMES, GAME_IDS, type GameId, type GameMeta } from '../games/meta.ts';
import { homeOf, type Preview } from '../games/home.ts';
import { chip, googleMark, ic, plateGlyph } from './chips.ts';
import { layout, type Layout } from './layout.ts';
import { closeSheet, openSheet, paintSheet, setupSheet, sheetOpen } from './sheet.ts';

watchHidden();

const $ = <T extends HTMLElement = HTMLElement>(s: string, r: ParentNode = document) => r.querySelector<T>(s)!;
const $$ = <T extends HTMLElement = HTMLElement>(s: string, r: ParentNode = document) => [...r.querySelectorAll<T>(s)];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const later = (fn: () => void, ms: number) => setTimeout(fn, still() ? 0 : ms);

// У dev HTML віддає Vite без boot, тож той самий JSON беремо з GET /api/boot
const bootTag = document.getElementById('boot');
const boot: IndexBoot = { me: null, room: null, auth: 'off', champs: {}, ...(bootTag ? JSON.parse(bootTag.textContent ?? '{}')
  : await fetch(`/api/boot${location.search}`).then((r) => r.json()).catch(() => ({}))) };

// ---------- стан ----------
const me: ProfileUpdate = boot.me ? { name: boot.me.name, avatar: boot.me.avatar } : stored() ?? { name: '', avatar: randomAvatar() };
const st = {
  room: boot.room,
  /** Google: чи є вхід і хто я (product-v3 розділ 2); champs: чемпіони на плитках ігор. Оновлюються разом з boot. */
  auth: boot.auth, champs: boot.champs,
  /** Відкритий поповер рейтингу: гра. */
  pop: null as GameId | null,
  digits: '', err: '', copied: false,
  ask: false, pending: null as null | (() => void),
  /** Живий код, що чекає ніка: помаранчева кнопка тоді «Зайти» в неї, а не нова кімната (council fable 11). */
  join: '',
  done: false,                   // прев’ю-хід зіграно: плита пропонує грати з друзями
};
let L: Layout;
const phone = () => L?.M === 'phone';
const inRoom = () => !!st.room;

type Person = { key: string; name: string; avatar: Avatar; me: boolean; wins: number };
/** Більше плит не влазить у ряд: решта числом на місці для друга. */
const MAX_PLATES = 8;
/** Я першим, далі ті, хто зараз у кімнаті (офлайн учасників не показуємо, spec 1.2). */
function people(): { list: Person[]; more: number } {
  const meP: Person = { key: 'me', name: me.name, avatar: me.avatar, me: true, wins: st.room?.members.find((m) => m.me)?.wins ?? 0 };
  const others = (st.room?.members ?? []).filter((m) => !m.me && m.online)
    .map((m: HomeMember, i): Person => ({ key: `p${i}:${m.name}`, name: m.name, avatar: m.avatar, me: false, wins: m.wins }));
  const list = [meP, ...others];
  return { list: list.slice(0, MAX_PLATES), more: Math.max(0, list.length - MAX_PLATES) };
}

// ---------- профіль: localStorage зараз, POST /api/profile з debounce 400 мс (В17) ----------
let synced = !!boot.me, saveTimer: ReturnType<typeof setTimeout> | undefined, saving: Promise<void> = Promise.resolve();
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
      body: JSON.stringify({ name, avatar: me.avatar } satisfies ProfileUpdate), signal: AbortSignal.timeout(8000), keepalive: true,
    });
    if (!r.ok) throw new Error(String(r.status));
  } catch {
    synced = false;
  }
}
/** Профіль змінився (нік, знак, колір): усе «моє» на сторінці, сховище, сервер з debounce. */
function changed(spin = false) {
  store({ name: cleanText(me.name), avatar: me.avatar });
  synced = false;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(push, 400);
  repaintMe(spin);
}

/** Перехід у кімнату: спершу профіль на сервер, щоб кімната не питала його вдруге (не довше 2 с). */
async function go(url: string) {
  await Promise.race([push(), wait(2000)]);
  location.assign(url);
}

// ---------- плити людей ----------
const peopleBox = $('#people'), gamesBox = $('#games');

function plateEl(p: Person) {
  const el = document.createElement('div');
  el.className = 'sl ps no-tr';
  el.dataset.k = p.key;
  later(() => el.classList.remove('no-tr'), 120);
  if (p.me) {
    el.innerHTML = `<div class="sl-f"><i class="pat"></i><button class="shuf" type="button" data-act="shuf" aria-label="${S.otherChip}">${ic('redo', 22, 2.2)}</button>` +
      `<i class="sp sp1"></i><button class="ps-g" type="button" data-act="glyph" aria-label="${S.otherSign}"><svg viewBox="0 0 100 100" aria-hidden="true"></svg></button>` +
      `<input class="nick" id="nick" placeholder="${S.yourNick}" aria-label="${S.yourNick}" maxlength="16" autocomplete="nickname" spellcheck="false" enterkeyhint="go">` +
      `<i class="sp sp2"></i><span class="cols" role="group" aria-label="${S.avColor}">${COLORS.map((c) => `<button class="sw" type="button" data-act="col" data-c="${c}" aria-label="${S.colorNames[c]}" aria-pressed="false"></button>`).join('')}</span>` +
      `<span class="ps-w"><span class="bricks" aria-hidden="true"></span><b class="ps-n num"></b></span></div>`;
  } else {
    el.innerHTML = `<div class="sl-f"><i class="pat"></i><i class="sp sp1"></i><span class="ps-g" role="img"><svg viewBox="0 0 100 100" aria-hidden="true"></svg></span>` +
      `<b class="ps-name"></b><i class="sp sp2"></i><span class="ps-w"><span class="bricks" aria-hidden="true"></span><b class="ps-n num"></b></span></div>`;
  }
  return el;
}

function paintPlate(el: HTMLElement, p: Person) {
  el.dataset.c = String(p.avatar.c);
  el.dataset.pat = p.avatar.p === 'solid' ? '' : p.avatar.p;
  const svg = $('.ps-g svg', el);
  if (svg.dataset.g !== p.avatar.s) { svg.innerHTML = plateGlyph(p.avatar.s); svg.dataset.g = p.avatar.s; }
  if (p.me) {
    const inp = $<HTMLInputElement>('.nick', el);
    if (document.activeElement !== inp && inp.value !== me.name) inp.value = me.name;
    el.classList.toggle('is-ask', st.ask);
    for (const b of $$('.sw', el)) {
      const on = b.dataset.c === String(me.avatar.c);
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', String(on));
    }
  } else {
    $('.ps-name', el).textContent = p.name;
    $('.ps-g', el).setAttribute('aria-label', p.name);
  }
  // перемоги вечора: цеглинки зі значком гри й число
  const w = p.wins, br = $('.bricks', el), maxB = phone() ? 3 : 5;
  for (let i = br.children.length; i < Math.min(w, maxB); i++) {
    const b = document.createElement('i');
    b.className = 'br';
    b.innerHTML = ic('cn', 24);
    br.appendChild(b);
  }
  while (br.children.length > Math.min(w, maxB)) br.lastChild!.remove();
  el.classList.toggle('has-w', w > 0);
  const n = $('.ps-n', el);
  n.textContent = w ? String(w) : '';
  n.setAttribute('aria-label', S.winsAria(w));
}

const PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M12 4v16M4 12h16"/></svg>';
const EXIT = '<svg class="ic" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4.5H7.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H14M10.5 12h10M17 8.5l3.5 3.5-3.5 3.5"/></svg>';
function slotEl() {
  const el = document.createElement('div');
  el.className = 'slot';
  el.id = 'slot';
  el.innerHTML = `<div class="slot-top"><span class="hole">${PLUS}</span><b class="more num" hidden></b></div>` +
    `<label class="hcode"><span class="code-l" id="code-l"></span><span class="hkeys">${'<i class="hkey"><b></b></i>'.repeat(4)}` +
    `<input class="code-in" id="code" inputmode="numeric" pattern="[0-9]*" autocomplete="off" enterkeyhint="go" aria-labelledby="code-l"></span></label>` +
    `<button class="call" type="button" data-act="call"><span></span></button>` +
    `<span class="racts"><button class="copy" type="button" data-act="copy" aria-label="${S.copyLink}"><span class="cp-a">${ic('link', 20)}<em>${S.copyLink}</em></span>` +
    `<span class="cp-b">${ic('check', 20, 2.6)}<em>${S.copied}</em></span></button>` +
    `<button class="leave" type="button" data-act="leave" aria-label="${S.leave}" title="${S.leave}">${EXIT}</button></span>`;
  return el;
}

function paintSlot() {
  const el = document.getElementById('slot');
  if (!el) return;
  const r = inRoom(), code = st.room?.code ?? '';
  el.classList.toggle('is-room', r);
  el.classList.toggle('is-err', !!st.err);
  $('.code-l', el).textContent = st.err || (r ? S.roomLabel : S.codeLabel);
  const d = r ? code : st.digits, input = $<HTMLInputElement>('#code', el), focused = document.activeElement === input;
  input.readOnly = r;
  input.tabIndex = r ? -1 : 0;
  input.setAttribute('aria-invalid', String(!!st.err));
  $$('.hkey', el).forEach((k, i) => {
    k.classList.toggle('is-on', !!d[i]);
    k.classList.toggle('is-cur', !r && focused && i === d.length && !st.err);
    $('b', k).textContent = d[i] ?? '';
  });
  $('.hkeys', el).setAttribute('aria-label', r ? S.roomAria(code) : '');
  const call = $('.call', el);
  const label = r ? S.goBack : st.join ? S.joinRoom : S.callFriends;
  $('span', call).textContent = label;
  call.setAttribute('aria-label', r ? S.backRoomAria(code) : label);
  $('.hcode', el).toggleAttribute('aria-busy', !!pendingCode);
  $('.copy', el).classList.toggle('is-done', st.copied);
  const more = $('.more', el), n = people().more;
  more.hidden = !n;
  more.textContent = n ? `+${n}` : '';
  $('.hole', el).hidden = !!n;
}

function syncPeople(anim = false) {
  const { list } = people();
  const keys = new Set(list.map((p) => p.key));
  for (const el of $$('.ps', peopleBox)) if (!keys.has(el.dataset.k!)) {
    if (anim && !still()) {
      el.classList.add('is-gone');
      A(el, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(-40%)', opacity: 0 }], { duration: 300, easing: EIN, fill: 'forwards' })
        ?.finished.then(() => el.remove(), () => el.remove());
    } else el.remove();
  }
  const fresh: HTMLElement[] = [];
  list.forEach((p, i) => {
    let el = $$('.ps:not(.is-gone)', peopleBox).find((x) => x.dataset.k === p.key);
    if (!el) { el = plateEl(p); fresh.push(el); }
    const at = $$(':scope > :not(.is-gone)', peopleBox)[i];
    if (at !== el) peopleBox.insertBefore(el, at ?? null);
    paintPlate(el, p);
  });
  let slot = document.getElementById('slot');
  if (!slot) slot = slotEl();
  if (peopleBox.lastElementChild !== slot) peopleBox.appendChild(slot);
  paintSlot();
  // друг заходить: плита падає згори й сідає з легким осіданням
  if (anim) for (const el of fresh) {
    A(el, [{ transform: 'translateY(-55%)', opacity: 0 }, { opacity: 1, offset: 0.25 }, { transform: 'none', opacity: 1 }], { duration: 760, easing: SOFT });
    A($('.sl-f', el), [{ transform: 'none' }, { transform: 'none', offset: 0.62 }, { transform: 'translateY(5px)', offset: 0.74 }, { transform: 'none' }], { duration: 760, easing: 'ease-out' });
  }
}

// ---------- ігри: плита на весь зріст ----------
const ORDER = [...GAME_IDS].sort((a, b) => Number(GAMES[a].status === 'soon') - Number(GAMES[b].status === 'soon'));
const previews = new Map<GameId, Preview>();

const meta = (id: GameId) => {
  const g: GameMeta = GAMES[id];
  return `<span class="hmeta num"><span>${ic('users', 16)}${g.min === g.max ? g.min : `${g.min}–${g.max}`}</span><span>${ic('clock', 16)}${S.cnMinutes(g.minutes)}</span></span>`;
};
function slabEl(id: GameId) {
  const g = GAMES[id], h = homeOf(id), soon = g.status === 'soon';
  const el = document.createElement('section');
  el.className = `sl gs${soon ? ' is-low' : ''}`;
  el.dataset.g = id;
  el.setAttribute('aria-labelledby', `g-${id}`);
  el.style.cssText = `--f:${g.paint.face};--g:${g.paint.edge};--ga:${g.paint.accent}`;
  const words = g.title.split(' '), title = words.length > 1 ? `${words.slice(0, -1).join(' ')}<br> ${words.at(-1)}` : g.title;
  el.innerHTML = `<div class="sl-f"><div class="gs-h"><div><h3 class="gs-n" id="g-${id}">${title}</h3>${meta(id)}</div>` +
    `<i class="ik" aria-hidden="true"><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${h?.icon ?? ''}</svg></i>` +
    `<button class="champ" type="button" data-act="rate" data-g="${id}" aria-haspopup="dialog" hidden><span class="cc"></span><b class="num"></b></button></div>` +
    `<div class="hfan" aria-hidden="true">${h?.cover() ?? ''}</div>` +
    (soon ? `<i class="tag" data-act="soon">${S.soonTag}</i></div>`
      : `<div class="gs-b"><span class="seats"></span><button class="go" type="button" data-act="go" data-g="${id}"><span>${ic('play', 20)}${S.play}</span></button></div>` +
        `<div class="wcta" hidden><button class="call" type="button" data-act="play-friends" data-g="${id}"><span>${S.playWithFriends}</span></button></div></div>`);
  if (!soon && h?.preview) {
    const pv = h.preview({ phone, meChip: (size) => chip(me.avatar, size, { me: true }), done: (d) => previewDone(id, d) });
    previews.set(id, pv);
    $('.sl-f', el).insertBefore(pv.el, $('.gs-b', el));
  }
  return el;
}
function buildGames() {
  previews.clear();
  gamesBox.innerHTML = `<div class="gh"><h2 id="games-t">${S.games}</h2><i class="num" aria-label="${S.gamesN(ORDER.length)}">${ORDER.length}</i></div><div class="gbody"></div>`;
  const body = $('.gbody', gamesBox);
  for (const id of ORDER) body.appendChild(slabEl(id));
}

/** Після ходу: віконце пропонує грати з друзями замість низу плити (лише поза кімнатою). */
function previewDone(id: GameId, done: boolean) {
  st.done = done;
  const slab = $(`.gs[data-g="${id}"]`, gamesBox), cta = $('.wcta', slab), gb = $('.gs-b', slab);
  const show = done && !inRoom(), was = !cta.hidden;
  cta.hidden = !show;
  gb.hidden = show;
  if (show && !was) {
    A(cta, [{ transform: 'translateY(40px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 680, easing: SPR, delay: 80 });
    A($('.call span', cta), [{ transform: 'translateY(6px)' }, { transform: 'translateY(-4px)', offset: 0.5 }, { transform: 'none' }], { duration: 640, easing: SOFT, delay: 700 });
  }
  if (!show && was) A(gb, [{ transform: 'translateY(30px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 560, easing: SPR });
}

function paintSeats() {
  const size = phone() ? 30 : 36, ppl = people().list;
  for (const el of $$('.gs:not(.is-low)', gamesBox)) {
    const id = el.dataset.g as GameId, box = $('.seats', el), cn = el === $('.gs', gamesBox);
    const maxSeats = phone() ? (L.W < 360 ? 4 : 5) : ((cn ? L.cn : L.det) < 420 ? 5 : 6);
    const k = Math.max(GAMES[id].min, ppl.length), shown = Math.min(k, maxSeats), rest = ppl.length > shown ? 1 : 0;
    const lim = shown - rest;
    let h = '';
    for (let i = 0; i < lim; i++) h += i < ppl.length ? chip(ppl[i].avatar, size, { label: ppl[i].me ? me.name || S.you : ppl[i].name, key: ppl[i].key }) : '<i></i>';
    if (rest) h += `<em class="num">+${ppl.length - lim}</em>`;
    if (box.dataset.sig === h) continue;
    const had = new Set($$('.av', box).map((a) => a.dataset.key));
    box.dataset.sig = h;
    box.innerHTML = h;
    for (const a of $$('.av', box)) if (!had.has(a.dataset.key)) pop(a, 200);
    // «Грати»: поза кімною веде створити її; у кімнаті, коли людей мало, лише показує, скільки бракує
    const go = $('.go', el), need = GAMES[id].min - ppl.length, off = inRoom() && need > 0;
    const was = go.classList.contains('is-off');
    go.classList.toggle('is-off', off);
    let badge = go.querySelector('.need');
    if (off) {
      if (!badge) $('span', go).append(badge = Object.assign(document.createElement('i'), { className: 'need num' }));
      badge.textContent = S.need(need);
      go.setAttribute('aria-label', `${S.play}, ${S.needAria(need)}`);
    } else {
      badge?.remove();
      go.removeAttribute('aria-label');
      if (was) A($('span', go), [{ transform: 'translateY(6px)' }, { transform: 'translateY(-5px)', offset: 0.45 }, { transform: 'none' }], { duration: 700, easing: SOFT, delay: 250 });
    }
  }
}

// ---------- шапка ----------
function paintTop() {
  const r = $('#topR'), name = cleanText(me.name);
  const sig = `${name}|${me.avatar.c}${me.avatar.s}${me.avatar.p}|${phone()}|${st.auth}`;
  if (r.dataset.sig === sig) return;
  r.dataset.sig = sig;
  // вхід Google лише гостю і лише коли його налаштовано; повертає туди ж, де людина була
  r.innerHTML = (st.auth === 'guest' ? `<a class="bt" href="/auth/google?next=%2F">${googleMark()}${phone() ? S.google : S.signInGoogle}</a>` : '') + `<button class="meb${name && !phone() ? '' : ' is-bare'}" type="button" data-act="acct" aria-label="${S.profile}" aria-haspopup="dialog">` +
    `${name && !phone() ? `<span></span>` : ''}${chip(me.avatar, phone() ? 34 : 38)}</button>`;
  const span = r.querySelector('.meb > span');
  if (span) span.textContent = name;
}

function repaintMe(spin = false) {
  const el = $$('.ps', peopleBox).find((x) => x.dataset.k === 'me');
  if (el) paintPlate(el, people().list[0]);
  if (el && spin) A($('.ps-g svg', el), [{ transform: 'scale(.55) rotate(-25deg)', opacity: 0.3 }, { transform: 'none', opacity: 1 }], { duration: 620, easing: SPR });
  paintTop();
  paintSeats();
  for (const pv of previews.values()) pv.repaintMe();
  if (sheetOpen()) paintSheet();
}

// ---------- розкладка ----------
function applyLayout() {
  const n = people().list.length;
  L = layout(n, inRoom());
  const b = document.body;
  if (b.dataset.m !== L.M) b.dataset.m = L.M;
  const s = document.documentElement.style;
  for (const [k, v] of Object.entries({ pw: L.pw, pad: L.pad, gap: L.gap, pg: L.pg, top: L.top, H: L.H, GH: L.GH, ph: L.ph ?? 0 })) s.setProperty(`--${k}`, `${v}px`);
  peopleBox.classList.toggle('is-2r', !!L.two);
  for (const el of $$('.ps', peopleBox)) {
    el.style.width = `${L.pw}px`;
    el.classList.toggle('is-flat', n > 1);
    el.classList.toggle('is-wide', n === 1 && L.M !== 'phone' && L.pw >= 240);
  }
  const slot = document.getElementById('slot');
  if (slot) {
    slot.style.width = `${L.slot}px`;
    slot.classList.toggle('k-mini', n > 1);
    slot.classList.toggle('k-big', n === 1);
    slot.classList.toggle('is-thin', L.slot < 170);
  }
  gamesBox.style.width = `${L.M === 'row' ? L.Aw - L.R - L.gap : L.Aw}px`;
  const slabs = $$('.gs', gamesBox);
  slabs.forEach((el, i) => {
    const w = i === 0 ? L.cn : L.det;
    el.style.width = `${w}px`;
    el.classList.toggle('is-narrow', w < 250);
  });
  fitFans();
  for (const pv of previews.values()) pv.fit();
}
function fitFans() {
  for (const f of $$('.hfan', gamesBox)) {
    f.style.scale = '';
    const w = f.clientWidth, h = f.clientHeight;
    if (w && h) f.style.scale = Math.min(1, w / 320, h / 250).toFixed(3);
  }
}

let mode = '';
function paintAll(anim = false) {
  syncPeople(anim);
  applyLayout();
  if (mode && mode !== L.M) { buildGames(); applyLayout(); }   // інша ширина: плити ігор інші
  mode = L.M;
  paintSeats();
  paintChamps();
  paintTop();
}

// ---------- чемпіони на плитках і рейтинг (home-final PR 2) ----------
/** Фішка чемпіона замість значка гри: в акаунта лідер серед мене й друзів, у гостя переможці вечора. Понад дві числом. */
function paintChamps() {
  for (const el of $$('.gs', gamesBox)) {
    const id = el.dataset.g as GameId, c = st.champs[id], b = el.querySelector<HTMLElement>('.champ');
    if (!b) continue;
    const ik = el.querySelector<HTMLElement>('.ik')!;
    b.hidden = !c?.length;
    ik.hidden = !b.hidden;
    if (!c?.length) continue;
    const size = phone() ? 30 : 36, sig = JSON.stringify([c, size]);
    if (b.dataset.sig === sig) continue;
    const fresh = !b.dataset.sig;
    b.dataset.sig = sig;
    $('.cc', b).innerHTML = c.slice(0, 2).map((x) => chip(x.avatar, size, { me: x.me })).join('') + (c.length > 2 ? `<em class="num">+${c.length - 2}</em>` : '');
    $('b', b).textContent = String(c[0].wins);
    b.setAttribute('aria-label', S.champAria(GAMES[id].title, c[0].wins));
    if (fresh) pop(b);
  }
}
const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
function rateRow(r: { name: string; avatar: Avatar; wins: number; place: number; me: boolean; plays?: number }) {
  return `<div class="rr${r.me ? ' is-me' : ''}"><span class="k num">${r.place}</span>${chip(r.avatar, 32)}<span>${esc(r.name)}</span>` +
    `<b class="num">${r.wins}</b>${r.plays !== undefined ? `<small class="num">${S.ofPlays(r.plays)}</small>` : ''}</div>`;
}
/** Поповер рейтингу з фішки чемпіона: в акаунта таблиця серед мене й друзів (GET /api/friends), у гостя переможці вечора. */
async function openPop(id: GameId, from: HTMLElement) {
  closePop();
  st.pop = id;
  let rows: string;
  if (st.auth === 'account') {
    const f = await fetch('/api/friends', { signal: AbortSignal.timeout(8000) }).then((r) => (r.ok ? r.json() as Promise<Friends> : null)).catch(() => null);
    if (st.pop !== id) return;
    rows = (f?.rating[id] ?? []).slice(0, 6).map(rateRow).join('');
  } else rows = (st.champs[id] ?? []).map((c) => rateRow({ ...c, place: 1 })).join('');
  if (!rows) return closePop();
  const el = document.createElement('div');
  el.className = 'pop';
  el.id = 'pop';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', GAMES[id].title);
  el.innerHTML = `<h3>${GAMES[id].title}<span>${st.auth === 'account' ? S.friends : S.evening}</span></h3>${rows}`;
  document.body.append(el);
  const r = from.getBoundingClientRect(), pw = el.offsetWidth;
  const x = Math.max(12, Math.min(r.right - pw, innerWidth - 12 - pw));
  el.style.left = `${x + scrollX}px`;
  el.style.top = `${r.bottom + 10 + scrollY}px`;
  A(el, [{ transform: 'translateY(-8px) scale(.97)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: EO });
}
function closePop() {
  st.pop = null;
  document.getElementById('pop')?.remove();
}

// ---------- дії ----------
function needNick(fn: () => void) {
  if (cleanText(me.name)) return fn();
  st.ask = true;
  st.pending = fn;
  const el = $$('.ps', peopleBox).find((x) => x.dataset.k === 'me')!;
  el.classList.add('is-ask');
  const inp = $<HTMLInputElement>('.nick', el);
  inp.focus({ preventScroll: true });
  if (phone()) { const r = el.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight) scrollTo({ top: 0, behavior: still() ? 'auto' : 'smooth' }); }
  shake(inp, 0.8);
}
function nickDone(run: boolean) {
  st.ask = false;
  const fn = st.pending;
  st.pending = null;
  repaintMe();
  if (run && fn) fn();
}

let creating = false;
async function createRoom(game?: GameId) {
  if (creating) return;
  creating = true;
  const call = $('#slot .call');
  call.setAttribute('aria-busy', 'true');
  let err: string = S.roomFailed;
  try {
    const r = await fetch('/api/rooms', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: game ? JSON.stringify({ game }) : '', signal: AbortSignal.timeout(8000),
    });
    if (r.status === 201) return void go(`/r/${((await r.json()) as { code: string }).code}`);
    if (r.status === 429) err = S.roomsTooMany;
    else if (r.status === 503) err = S.roomsFull;
  } catch { /* 8 с без відповіді або мережа */ }
  creating = false;
  call.removeAttribute('aria-busy');
  st.err = err;
  paintSlot();
  shake($('#slot .hkeys'), 0.6);
}

async function copyLink() {
  if (!st.room) return;
  try {
    await navigator.clipboard.writeText(`${location.origin}/r/${st.room.code}`);
    st.copied = true;
  } catch {
    st.err = S.copyFailed;
  }
  paintSlot();
  clearTimeout(copyTimer);
  copyTimer = setTimeout(() => { st.copied = false; if (st.err === S.copyFailed) st.err = ''; paintSlot(); }, 2400);
}
let copyTimer: ReturnType<typeof setTimeout> | undefined;

let leaving = false;
async function leaveRoom() {
  const room = st.room;
  if (!room || leaving) return;
  leaving = true;
  const btn = $('#slot .leave');
  btn.setAttribute('aria-busy', 'true');
  let status = 0;
  try { status = (await fetch(`/api/rooms/${room.code}/leave`, { method: 'POST', signal: AbortSignal.timeout(8000) })).status; } catch { /* мережа */ }
  leaving = false;
  btn.removeAttribute('aria-busy');
  // 404: мене там уже немає (вийшов з іншої вкладки), це теж вихід. Інакше кімната лишається, і вихід можна повторити (рев’ю #34)
  if (status !== 204 && status !== 404) {
    st.err = status === 429 ? S.codeTooMany : S.offline;
    paintSlot();
    shake($('#slot .hkeys'), 0.8);
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => { st.err = ''; paintSlot(); }, 2400);
    return;
  }
  st.room = null;
  st.copied = false;
  paintAll(true);
  if (st.done) for (const id of previews.keys()) previewDone(id, true);
}

// ---------- код кімнати (spec v2 2.4): одне поле над 4 клавішами ----------
let pendingCode = '', codeTimer: ReturnType<typeof setTimeout> | undefined;
function onCode(input: HTMLInputElement) {
  const v = roomCode(input.value);
  if (v !== input.value) input.value = v;
  const grew = v.length > st.digits.length;
  st.digits = v;
  st.err = '';
  st.join = '';
  paintSlot();
  if (grew) pop($$('#slot .hkey b')[v.length - 1]);
  clearTimeout(codeTimer);
  if (v.length === 4) codeTimer = setTimeout(check, still() ? 0 : 260, v);   // 4-та цифра встигає з’явитися на клавіші
}
async function check(v: string) {
  if (pendingCode === v) return;
  pendingCode = v;
  paintSlot();
  let status = 0;
  try { status = (await fetch(`/api/rooms/${v}`, { signal: AbortSignal.timeout(8000) })).status; } catch { /* мережа */ }
  pendingCode = '';
  paintSlot();
  if (st.digits !== v) return;   // поки чекали, цифри змінилися
  if (status === 200) {
    $<HTMLInputElement>('#code').blur();
    return join(v);
  }
  st.err = status === 404 ? S.codeNone : status === 429 ? S.codeTooMany : S.offline;
  paintSlot();
  shake($('#slot .hkeys'), 1.1);
}
/** Мертве посилання: сервер шле /r/9999 на /?gone=9999, цифри стоять червоними з «Кімната закрита». */
function join(v: string) {
  st.join = v;
  paintSlot();
  needNick(() => void go(`/r/${v}`));
}
function gone() {
  const g = boot.gone ?? new URLSearchParams(location.search).get('gone');
  if (!g || !/^\d{4}$/.test(g) || inRoom()) return;
  st.digits = g;
  st.err = S.codeClosed;
  history.replaceState(null, '', '/');
}

// ---------- події ----------
document.addEventListener('click', (e) => {
  const a = (e.target as Element).closest<HTMLElement>('[data-act]');
  if (st.pop && !(e.target as Element).closest('#pop') && a?.dataset.act !== 'rate') closePop();
  if (!a || a.closest('.panel')) return;
  const act = a.dataset.act;
  if (act === 'call') {
    if (inRoom()) void go(`/r/${st.room!.code}`);
    else if (st.join) join(st.join);
    else needNick(() => void createRoom());
  } else if (act === 'play-friends') needNick(() => void createRoom(a.dataset.g as GameId));
  else if (act === 'go') {
    const id = a.dataset.g as GameId;
    if (!inRoom()) return needNick(() => void createRoom(id));
    if (a.classList.contains('is-off')) {
      bump($('#slot .copy'), 9);
      for (const s of $$(`.gs[data-g="${id}"] .seats > i`)) bump(s, 6);
      bump(a.querySelector('.need'), 6);
      return;
    }
    void go(`/r/${st.room!.code}`);
  } else if (act === 'copy') void copyLink();
  else if (act === 'leave') void leaveRoom();
  else if (act === 'acct') openSheet(a);
  else if (act === 'rate') {
    const id = a.dataset.g as GameId;
    if (st.pop === id) closePop(); else void openPop(id, a);
  }
  else if (act === 'soon') bump(a, 8);
  else if (act === 'shuf') {
    // інша фішка: наступний колір, знак і візерунок, як кубик, але без повтору щойно бачених
    const c = COLORS[(COLORS.indexOf(me.avatar.c) + 3) % COLORS.length], s = SHAPES[(SHAPES.indexOf(me.avatar.s) + 3) % SHAPES.length];
    me.avatar = { c, s, p: PATTERNS[(PATTERNS.indexOf(me.avatar.p) + 1) % PATTERNS.length] };
    changed(true);
  } else if (act === 'glyph') {
    me.avatar = { ...me.avatar, s: SHAPES[(SHAPES.indexOf(me.avatar.s) + 1) % SHAPES.length] };
    changed(true);
  } else if (act === 'col') {
    me.avatar = { ...me.avatar, c: Number(a.dataset.c) as Avatar['c'] };
    changed();
  }
});
document.addEventListener('input', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id === 'nick') { me.name = t.value; changed(); }
  if (t.id === 'code') onCode(t);
});
document.addEventListener('beforeinput', (e) => {
  const t = e.target as HTMLInputElement;
  // повне чи помилкове поле: наступна цифра починає новий код, а не губиться за четвертою
  if (t.id === 'code' && e.inputType.startsWith('insert') && (t.value.length >= 4 || st.err) && t.selectionStart === t.selectionEnd) t.value = '';
});
document.addEventListener('keydown', (e) => {
  const t = e.target as HTMLElement;
  if (t.id === 'nick') {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!cleanText(me.name)) return void shake(t, 0.6);
      t.blur();
      nickDone(true);
    }
    if (e.key === 'Escape' && st.ask) { t.blur(); nickDone(false); }
    return;
  }
  if (t.id === 'code') {
    if (e.key === 'Enter') { e.preventDefault(); clearTimeout(codeTimer); if (st.digits.length === 4 && !st.err) void check(st.digits); else shake($('#slot .hkeys'), 0.8); }
    if (e.key === 'Backspace' && st.err) { st.digits = ''; st.err = ''; (t as HTMLInputElement).value = ''; paintSlot(); }
    return;
  }
  if (e.key === 'Escape' && sheetOpen()) return closeSheet();
  if (e.key === 'Escape' && st.pop) return closePop();
  // цифра поза полем веде в код (spec 4.9)
  if (keyAction(e) !== 'digit' || sheetOpen() || inRoom() || t.closest('input, textarea, [contenteditable]')) return;
  e.preventDefault();
  const code = $<HTMLInputElement>('#code');
  code.focus();
  code.value = (st.digits.length < 4 && !st.err ? st.digits : '') + e.key;
  onCode(code);
});
addEventListener('paste', (e) => {
  if (inRoom() || (e.target instanceof Element && e.target.closest('input, textarea, [contenteditable]'))) return;
  const v = roomCode(e.clipboardData?.getData('text') ?? '');
  if (!v) return;
  e.preventDefault();
  const code = $<HTMLInputElement>('#code');
  code.focus();
  code.value = v;
  onCode(code);
});
document.addEventListener('focusin', (e) => {
  if ((e.target as HTMLElement).id !== 'code') return;
  if (st.err && !inRoom()) { st.err = ''; st.digits = ''; (e.target as HTMLInputElement).value = ''; }
  paintSlot();
});
document.addEventListener('focusout', (e) => {
  const t = e.target as HTMLElement;
  if (t.id === 'code') setTimeout(paintSlot, 0);
  // нік так і не ввели й пішли з поля: прохання знімається
  if (t.id === 'nick') setTimeout(() => { if (st.ask && !cleanText(me.name) && document.activeElement !== t) nickDone(false); }, 160);
});

let rz: ReturnType<typeof setTimeout> | undefined;
addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { paintAll(); if (sheetOpen()) paintSheet(); }, 60); });

// ---------- компанія вечора: сайт рахує, хто зараз у кімнаті (boot кожні 10 с, поки вкладку видно) ----------
async function refresh() {
  if (document.hidden) return;
  try {
    const b = (await (await fetch('/api/boot', { signal: AbortSignal.timeout(8000) })).json()) as IndexBoot;
    const sig = (x: Pick<IndexBoot, 'room' | 'auth' | 'champs'>) => JSON.stringify([x.room, x.auth, x.champs]);
    if (sig(b) === sig(st)) return;
    st.room = b.room;
    st.auth = b.auth ?? 'off';
    st.champs = b.champs ?? {};
    paintAll(true);
  } catch { /* мережа: лишаємо, що було */ }
}
setInterval(() => { if (inRoom()) void refresh(); }, 10_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh(); });
// Назад з bfcache: знімаємо очікування й беремо свіжий стан
addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  creating = false;
  for (const b of $$('[aria-busy]')) b.removeAttribute('aria-busy');
  st.digits = '';
  st.err = '';
  const code = document.getElementById('code') as HTMLInputElement | null;
  if (code) code.value = '';
  void refresh();
});

// ---------- старт ----------
setupSheet({
  phone, me, changed,
  sound: { get: () => !isMuted(), set: (v: boolean) => setMuted(!v) },
  vibration: () => (phone() && canVibrate() ? { get: () => !isStill(), set: (v: boolean) => setStill(!v) } : null),
  auth: () => st.auth,
  async signOut() {
    try { await fetch('/auth/logout', { method: 'POST', signal: AbortSignal.timeout(8000) }); } catch { /* мережа: перезавантаження покаже, що вийшло */ }
    location.reload();
  },
});
gone();
buildGames();
paintAll();
if (st.err) shake($('#slot .hkeys'), 1.1);
else if (!inRoom() && matchMedia('(hover: hover) and (pointer: fine)').matches && cleanText(me.name)) {
  $<HTMLInputElement>('#code').focus({ preventScroll: true });   // десктоп з ніком: каретка вже в першій вільній клавіші
}
// вхід: плити піднімаються по черзі (лише перший показ, не з bfcache)
const parts = [...$$(':scope > *', peopleBox), $('.gh', gamesBox), ...$$('.gbody > *', gamesBox)];
parts.forEach((p, i) => A(p, [{ transform: 'translateY(60px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 800, easing: SPR, delay: 80 + i * 90 }));
