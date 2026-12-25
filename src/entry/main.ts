// Головна (/): картонна коробка, з якої визирають герої ігор, і світ обраної гри за нею (stage.ts). На передньому клапані ігри, під ними
// нік, код і «Створити кімнату»; у кімнаті на краю коробки сидять люди, на клапані їхні ніки, під ними код, посилання, вихід і «Грати».
// Головна кімнати не тримає, лише слухає її сигнали (live.ts): «Створити кімнату», «Грати» і код ведуть туди, а повернення того
// самого вечора бере кімнату з boot.
import { COLORS, SHAPES, PATTERNS, type Avatar } from '../shared/avatar.ts';
import { canVibrate, isMuted, isStill, play as sfx, setMuted, setStill, wakeOnGesture, warmAudio } from '../shared/audio.ts';
import { randomAvatar, store, stored } from '../shared/me.ts';
import { A, bump, EIN, EO, pop, shake, SPR, still, T } from '../shared/motion.ts';
import { carryTap, holdDown, touchFeedback } from '../shared/press.ts';
import type { Friends, HomeMember, IndexBoot, ProfileUpdate } from '../shared/protocol.ts';
import { S } from '../shared/strings/index.ts';
import { watchHidden } from '../shared/hidden.ts';
import { styled } from '../shared/styled.ts';
import { keyAction } from '../shared/keys.ts';
import { cleanText, clipNick, isCode, nickParts, roomCode, roomLink } from '../shared/text.ts';
import { GAMES, GAME_IDS, isGame, type GameId, type GameMeta } from '../games/meta.ts';
import { openRules, plainClick, revive, rulesOpen } from '../shared/rules.ts';
import { chip, googleMark, ic } from './chips.ts';
import { layout, SEATS, seats, type View } from './layout.ts';
import { linkRoom } from './live.ts';
import { act, hop, refit, setupStage, show, thud } from './stage.ts';

type SheetMod = typeof import('./sheet.ts');
let sheetMod: SheetMod | null = null, sheetLoad: Promise<SheetMod> | null = null;
const sheetOpen = () => !!sheetMod?.sheetOpen();
const paintSheet = () => { sheetMod?.paintSheet(); };
const closeSheet = () => { sheetMod?.closeSheet(); };
function sheetApi() {
  return {
    phone, me, changed,
    sound: { get: () => !isMuted(), set: (v: boolean) => setMuted(!v) },
    vibration: () => (phone() && canVibrate() ? { get: () => !isStill(), set: (v: boolean) => setStill(!v) } : null),
    auth: () => (IN_APP && st.auth === 'guest' ? 'off' as const : st.auth),
    game: () => st.game,
    asks: (n: number) => { st.asks = n; paintTop(); },
    room: () => (st.room ? { url: `${location.origin}/r/${st.room.id}`, members: st.room.members.map((m) => m.id) } : null),
    async signOut() {
      try { await fetch('/auth/logout', { method: 'POST', signal: AbortSignal.timeout(8000) }); } catch { /* мережа: перезавантаження покаже, що вийшло */ }
      location.reload();
    },
  };
}
const sheetChunk = () => import('./sheet.ts');
const loadSheet = () => (sheetLoad ??= sheetChunk().then((m) => { m.setupSheet(sheetApi()); return (sheetMod = m); }));
function openSheet(from: HTMLElement) {
  if (sheetMod) return sheetMod.openSheet(from);
  void loadSheet().then((m) => m.openSheet(from), () => revive(sheetChunk, () => location.reload()));
}
/** Друзі акаунта наперед, щоб профіль відкрився одразу на них. */
const loadFriends = () => void loadSheet().then((m) => m.loadFriends(), () => {});

watchHidden();
touchFeedback();

const $ = <T extends HTMLElement = HTMLElement>(s: string, r: ParentNode = document) => r.querySelector<T>(s)!;
const $$ = <T extends HTMLElement = HTMLElement>(s: string, r: ParentNode = document) => [...r.querySelectorAll<T>(s)];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// У dev HTML віддає Vite без boot, тож той самий JSON беремо з GET /api/boot
const bootTag = document.getElementById('boot');
const boot: IndexBoot = { me: null, room: null, auth: 'off', champs: {}, film: {}, ...(bootTag ? JSON.parse(bootTag.textContent ?? '{}')
  : await fetch(`/api/boot${location.search}`).then((r) => r.json()).catch(() => ({}))) };

// ---------- стан ----------
const me: ProfileUpdate = boot.me ? { name: boot.me.name, avatar: boot.me.avatar } : stored() ?? { name: '', avatar: randomAvatar() };
const st = {
  room: boot.room,
  /** Google: чи є вхід і хто я (product-v3 розділ 2); champs: чемпіони на плитках ігор. Оновлюються разом з boot. */
  auth: boot.auth, champs: boot.champs,
  /** Запити в друзі, що чекають на мене. */
  asks: boot.asks ?? 0,
  /** Відкритий поповер рейтингу: гра. */
  pop: null as GameId | null,
  digits: '', err: '', copied: false,
  /** Копіювання не вдалося: посилання стоїть виділеним полем, його копіюють руками. */
  manual: '',
  /** Перший тап «Вийти» питає вдруге. */
  leaveAsk: false,
  ask: false, pending: null as null | (() => void),
  /** Живий код, що чекає ніка: помаранчева кнопка тоді «Зайти» в неї, а не нова кімната (council fable 11). */
  join: '', joinId: '',
  /** Обрана гра: її герой і світ на екрані. У кімнаті вона спільна. */
  game: boot.room?.pick ?? GAME_IDS[0] as GameId,
  /** У кімнаті на клапані ніки; той, хто керує, розгортає там ігри. */
  tabs: false,
};
let L: View;
const phone = () => !!L?.phone;
const inRoom = () => !!st.room;

type Person = { key: string; id: string; name: string; avatar: Avatar; me: boolean; wins: number; won: GameId[]; online: boolean; host: boolean };
/** Я першим, далі ті, хто на зв’язку, у кінці ті, хто відійшов (притьмарені). */
function people(): Person[] {
  const mine = st.room?.members.find((m) => m.me);
  const meP: Person = { key: 'me', id: mine?.id ?? '', name: me.name, avatar: me.avatar, me: true, wins: mine?.wins ?? 0, won: mine?.won ?? [], online: true, host: !!mine?.host };
  const others = (st.room?.members ?? []).filter((m) => !m.me)
    .map((m: HomeMember): Person => ({ key: m.id, id: m.id, name: m.name, avatar: m.avatar, me: false, wins: m.wins, won: m.won ?? [], online: m.online, host: m.host }))
    .sort((a, b) => Number(b.online) - Number(a.online));
  return [meP, ...others];
}
/** Я керую кімнатою (меню гравця, вибір гри); власник ще й передає корону (ті самі правила, що й у сокета). */
const iHost = () => !!st.room?.host;
const iOwn = () => !!st.room?.owner;
// ---------- профіль: localStorage зараз, POST /api/profile з debounce 400 мс (В17) ----------
/** edits: скільки правок тут було, saved: яка з них уже на сервері. */
let edits = 0, saved = 0;
let synced = !!boot.me, saveTimer: ReturnType<typeof setTimeout> | undefined, saving: Promise<void> = Promise.resolve();
function push() {
  clearTimeout(saveTimer);
  const name = cleanText(me.name);
  if (synced || !name) return saving;
  synced = true;
  return (saving = save(name));
}
async function save(name: string) {
  const n = edits;
  try {
    const r = await fetch('/api/profile', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, avatar: me.avatar } satisfies ProfileUpdate), signal: AbortSignal.timeout(8000), keepalive: true,
    });
    if (!r.ok) throw new Error(String(r.status));
    saved = Math.max(saved, n);   // старіша відповідь може прийти останньою
  } catch {
    synced = false;
  }
}
/** Профіль змінився (нік, знак, колір): усе «моє» на сторінці, сховище, сервер з debounce. */
function changed(spin = false) {
  store({ name: cleanText(me.name), avatar: me.avatar });
  synced = false;
  edits++;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(push, 400);
  repaintMe(spin);
}

/** Профіль з boot: його могли змінити за столом чи на іншому пристрої. */
function adopt(p: ProfileUpdate) {
  const named = p.name === cleanText(me.name);   // у полі може стояти ще й пробіл перед наступним словом: його не чіпаємо
  if (named && p.avatar.c === me.avatar.c && p.avatar.s === me.avatar.s && p.avatar.p === me.avatar.p) return;
  me.avatar = p.avatar;
  if (!named) {
    me.name = p.name;
    for (const id of ['nick', 'acNick']) {
      const inp = document.getElementById(id) as HTMLInputElement | null;
      if (inp) inp.value = p.name;   // і у фокусі: незбереженого тут немає
    }
  }
  store({ name: p.name, avatar: p.avatar });
  repaintMe();
  fitNick();
}

/** Перехід у кімнату: спершу профіль на сервер, щоб кімната не питала його вдруге (не довше 2 с). */
async function go(url: string) {
  await Promise.race([push(), wait(2000)]);
  carryTap();
  location.assign(url);
  await wait(8000);   // сторінка вже йде; якщо перехід обірвався, кнопка відпускається
}
// Кімната й гра дотягуються за наміром (палець чи миша на грі, поле ніка чи коду), щоб перехід узяв їх з кешу. Перелік дає сервер (boot.ts, warmAttr)
const WARM = JSON.parse(bootTag?.dataset.warm ?? '{}') as Record<string, string[] | undefined>;
const warmed = new Set<string>();
function warm(game?: string) {
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
  for (const f of [...WARM.room ?? [], ...WARM[game ?? ''] ?? []]) {
    if (warmed.has(f)) continue;
    warmed.add(f);
    fetch(f, { priority: 'low' }).then((r) => r.blob()).catch(() => warmed.delete(f));
  }
}
const warmFor = (e: Event) => {
  const a = (e.target as Element).closest?.<HTMLElement>('[data-act=open],[data-act=go],[data-act=call],#code,.nick');
  if (!a) return;
  // світ гри спершу відкривається: завантаження не забирає в нього кадрів
  setTimeout(warm, a.dataset.act === 'open' ? 700 : 0, a.dataset.g ?? st.game);
};

// ---------- люди, нік, код ----------
const peopleBox = $('#people'), inviteBox = $('#invite'), gamesBox = $('#games'), meBox = $('#me'), headBox = $('#head');
const REDO = `<i>${ic('redo', 13, 2.8)}</i>`;
const CROWN = '<svg class="ps-k" viewBox="0 0 60 36" aria-hidden="true"><path fill="#fff6e0" stroke="#fff6e0" stroke-width="6" stroke-linejoin="round" d="M3 6L17 17L30 2L43 17L57 6L51 34H9Z"/><path fill="#ffb93b" d="M3 6L17 17L30 2L43 17L57 6L51 34H9Z"/></svg>';

/** Нік з дедуп-хвостом: основа обрізається трьома крапками, « 2» лишається видно. */
function nameInto(el: HTMLElement, name: string) {
  if (el.dataset.n === name) return;
  el.dataset.n = name;
  const [a, b] = nickParts(name), sp = (t: string) => Object.assign(document.createElement('span'), { textContent: t });
  el.replaceChildren(sp(a), ...(b ? [sp(b)] : []));
}
const nameHtml = (name: string) => { const [a, b] = nickParts(name); return `<span class="nm"><span>${esc(a)}</span>${b ? `<span>${esc(b)}</span>` : ''}</span>`; };

const EXIT = '<svg class="ic" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4.5H7.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H14M10.5 12h10M17 8.5l3.5 3.5-3.5 3.5"/></svg>';
function slotEl() {
  const el = document.createElement('div');
  el.className = 'slot';
  el.id = 'slot';
  el.innerHTML = `<label class="hcode"><span class="code-l" id="code-l" aria-live="polite"></span><span class="hkeys">${'<i class="hkey"><b></b></i>'.repeat(4)}` +
    `<input class="code-in" id="code" inputmode="numeric" pattern="[0-9]*" autocomplete="off" enterkeyhint="go" aria-labelledby="code-l"></span></label>` +
    `<span class="sacts"><span class="racts"><button class="copy k" type="button" data-act="copy" aria-label="${S.copyLink}"><span class="cp-a">${ic('link', 20)}<em>${S.linkShort}</em></span>` +
    `<span class="cp-b">${ic('check', 20, 2.6)}<em>${S.copied}</em></span></button>` +
    `<input class="slot-url" readonly aria-label="${S.copyLink}" hidden>` +
    `<button class="leave k" type="button" data-act="leave" aria-label="${S.leave}">${EXIT}<em>${S.leaveShort}</em><em class="lv-s">${S.leaveSure}</em></button></span>` +
    `<button class="call k" type="button" data-act="call"><span><span class="go-t"></span></span></button></span>`;
  return el;
}
/** Текст лише коли він інший. Запис того самого міняє текстовий вузол, а WebKit (Safari, усі браузери iPhone), у якого вузол
 *  під натиском зник до відпускання, click не дає: так поле коду, що втрачало фокус на натиску «Покликати друзів», перемальовувало
 *  смугу, і кнопка мовчала. */
function text(el: Element, s: string) {
  if (el.textContent !== s) el.textContent = s;
}
function paintSlot() {
  const el = document.getElementById('slot');
  if (!el) return;
  const r = inRoom(), code = st.room?.code ?? '';
  // смуга перебудовується (зайшов у кімнату чи вийшов; «Так, вийти» й назад): нове проступає тим самим коротким рухом в обидва боки
  const fresh = !el.dataset.on, wasRoom = el.classList.contains('is-room'), wasAsk = el.classList.contains('is-leave');
  el.dataset.on = '1';
  if (!fresh && wasRoom === r && wasAsk !== st.leaveAsk) A($('.racts', el), [{ transform: 'scale(.97)', opacity: 0.4 }, { transform: 'none', opacity: 1 }], { duration: T.tap, easing: EO });
  el.classList.toggle('is-room', r);
  el.classList.toggle('is-err', !!st.err);
  text($('.code-l', el), st.err || (r ? S.roomLabel : S.codeLabel));
  const d = r ? code : st.digits, input = $<HTMLInputElement>('#code', el), focused = document.activeElement === input;
  input.readOnly = r;
  input.tabIndex = r ? -1 : 0;
  input.setAttribute('aria-invalid', String(!!st.err));
  $$('.hkey', el).forEach((k, i) => {
    k.classList.toggle('is-on', !!d[i]);
    k.classList.toggle('is-cur', !r && focused && i === d.length && !st.err);
    if (d[i]) text($('b', k), d[i]);   // стерта цифра гасне зі своїм знаком, а не порожньою клавішею
  });
  $('.hkeys', el).setAttribute('aria-label', r ? S.roomAria(code) : '');
  paintCall($('.call', el));
  $('.hcode', el).toggleAttribute('aria-busy', !!pendingCode);
  $('.copy', el).classList.toggle('is-done', st.copied);
  el.classList.toggle('is-manual', !!st.manual);
  el.classList.toggle('is-leave', st.leaveAsk);
  const url = $<HTMLInputElement>('.slot-url', el);
  url.hidden = !st.manual;
  if (st.manual && url.value !== st.manual) { url.value = st.manual; url.focus(); url.select(); }
  $('.leave', el).setAttribute('aria-label', st.leaveAsk ? S.leaveSure : S.leave);
}

/** Головна кнопка: поза кімнатою «Створити кімнату» чи «Зайти»; у кімнаті той, хто керує, кличе всіх у гру, решта просто заходить. */
function paintCall(call: HTMLElement) {
  const r = st.room, on = people().filter((p) => p.online).length, need = r ? GAMES[st.game].min - on : 0;
  // партія вже йде: у всіх «Повернутися»; людей бракує: на кнопці скільки, а натиск веде в кімнату, де кличуть друзів
  const playing = !!r && r.game !== null, host = !!r && iHost() && !playing, short = host && need > 0;
  call.dataset.act = host && !short ? 'go' : 'call';
  call.classList.toggle('is-short', short);
  call.classList.toggle('is-live', playing);
  const label = !r ? (typing() ? S.joinRoom : S.newRoom) : playing ? S.goBack : host ? S.play : S.toRoom;
  text($('.go-t', call), label);
  let badge = call.querySelector('.need');
  if (short) {
    if (!badge) $('span', call).append(badge = Object.assign(document.createElement('i'), { className: 'need num' }));
    text(badge, S.need(need));
  } else if (badge) { badge.remove(); bump($('span', call), 5); }
  call.setAttribute('aria-label', short ? `${S.play}, ${S.needAria(need)}` : r && !host ? S.backRoomAria(r.code) : label);
}

/** Мій нік і фішка в рядку під іграми (поза кімнатою). */
function paintMe(spin = false) {
  if (!meBox.childElementCount) {
    meBox.innerHTML = `<button class="shuf" type="button" data-act="shuf" aria-label="${S.otherChip}"><span></span>${REDO}</button>` +
      `<input class="nick" id="nick" placeholder="${S.yourNick}" aria-label="${S.yourNick}" maxlength="64" autocomplete="nickname" spellcheck="false" enterkeyhint="go">`;
  }
  const sig = `${me.avatar.c}${me.avatar.s}${me.avatar.p}`, c = $('.shuf > span', meBox), inp = $<HTMLInputElement>('.nick', meBox);
  if (c.dataset.sig !== sig) { c.dataset.sig = sig; c.innerHTML = chip(me.avatar, 44); }
  if (spin) A(c, [{ transform: 'scale(.7) rotate(-20deg)' }, { transform: 'none' }], { duration: T.enter, easing: SPR });
  if (document.activeElement !== inp && inp.value !== me.name) inp.value = me.name;
  meBox.classList.toggle('is-ask', st.ask);
}

function personEl(key: string) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = key === 'more' ? 'ps pm' : 'ps';
  el.dataset.k = key;
  el.dataset.act = key === 'me' ? 'acct' : 'all';
  el.innerHTML = '<span class="ps-c"><span class="ps-a"></span></span><b class="ps-name"></b>';
  return el;
}
/** Людина на краю коробки: фішка, корона, перемоги вечора, нік на клапані. p === null: «+N», ті, хто не вліз. */
function paintPerson(el: HTMLElement, p: Person | null, rest: number) {
  const a = $('.ps-a', el), box = $('.ps-c', el);
  if (!p) {
    if (a.textContent !== `+${rest}`) a.innerHTML = `<b class="num">+${rest}</b>`;
    return el.setAttribute('aria-label', S.moreAria(rest));
  }
  const sig = `${p.avatar.c}${p.avatar.s}${p.avatar.p}`;
  if (a.dataset.sig !== sig) { a.dataset.sig = sig; a.innerHTML = chip(p.avatar, 44); }
  nameInto($('.ps-name', el), p.me ? cleanText(p.name) || S.you : p.name);
  el.classList.toggle('is-off', !p.online);
  const crown = box.querySelector('.ps-k');
  if (p.host && !crown) { box.insertAdjacentHTML('beforeend', CROWN); A(box.querySelector('.ps-k'), [{ scale: '0' }, { scale: '1' }], { duration: 380, easing: SPR }); } else if (!p.host) crown?.remove();
  let n = box.querySelector<HTMLElement>('.ps-n');
  if (p.wins) {
    if (!n) box.append(n = Object.assign(document.createElement('b'), { className: 'ps-n num' }));
    if (n.textContent !== String(p.wins)) { text(n, String(p.wins)); pop(n); }
  } else n?.remove();
  el.setAttribute('aria-label', [p.me ? S.profile : p.name, p.host ? S.hostTitle(p.name) : '', p.online ? '' : S.away, p.wins ? S.winsAria(p.wins) : ''].filter(Boolean).join(', '));
}
/** Хто сидить на краю коробки: до SEATS людей, решта числом. Прийшов друг: його фішка падає на край, коробка здригається. */
function paintPeople(anim: boolean) {
  const all = inRoom() ? people() : [], cut = all.length > SEATS ? SEATS - 1 : all.length, rest = all.length - cut;
  const cells: [string, Person | null][] = [...all.slice(0, cut).map((p): [string, Person] => [p.key, p]), ...(rest ? [['more', null] as [string, null]] : [])];
  const pos = seats(cells.length, L), keys = new Set(cells.map(([k]) => k));
  peopleBox.classList.toggle('is-two', L.phone && cells.length > 6);
  for (const el of $$('.ps:not(.is-gone)', peopleBox)) if (!keys.has(el.dataset.k!)) {
    el.classList.add('is-gone');
    el.inert = true;
    const a = anim ? A(el, [{ translate: '0 0', opacity: 1 }, { translate: '0 -40%', opacity: 0 }], { duration: 200, easing: EIN, fill: 'forwards' }) : null, end = () => el.remove();
    if (a) a.finished.then(end, end); else end();
  }
  cells.forEach(([key, p], i) => {
    let el = $$('.ps:not(.is-gone)', peopleBox).find((x) => x.dataset.k === key);
    const fresh = !el, s = pos[i];
    el ??= personEl(key);
    if (fresh || $$('.ps:not(.is-gone)', peopleBox)[i] !== el) peopleBox.insertBefore(el, $$('.ps:not(.is-gone)', peopleBox)[i] ?? null);
    el.style.cssText = `--x:${s.x.toFixed(1)};--w:${(s.w - 6).toFixed(1)};--zz:${s.z.toFixed(3)};--row:${s.row};--r:${key === 'more' ? 0 : i % 2 ? 2.5 : -3}deg`;
    el.classList.toggle('is-back', s.row > 0);
    paintPerson(el, p, rest);
    if (!fresh || !anim) return;
    const delay = i * (cells.length > 6 ? 50 : 90);
    A($('.ps-c', el), [{ transform: `translateY(${-innerHeight * 0.9}px) rotate(-24deg)`, easing: 'cubic-bezier(.45,0,.95,.6)' }, { transform: 'scale(1.12,.8)', offset: 0.5, easing: EO },
      { transform: 'translateY(-14%) scale(.96,1.05)', offset: 0.7, easing: 'ease-in' }, { transform: 'scale(1.04,.95)', offset: 0.88 }, { transform: 'none' }], { duration: 640, delay });
    if (!still()) setTimeout(thud, delay + 320);
  });
}

// ---------- ігри на клапані ----------
// статус читається як GameMeta: коли всі ігри готові, літеральний тип маніфесту не має 'soon'
const isSoon = (id: GameId) => (GAMES[id] as GameMeta).status === 'soon';
const ORDER = [...GAME_IDS].sort((a, b) => Number(isSoon(a)) - Number(isSoon(b)));
const meta = (id: GameId) => {
  const g: GameMeta = GAMES[id];
  return `<span>${ic('users', 16)}${g.min === g.max ? g.min : `${g.min}–${g.max}`}</span><span>${ic('clock', 16)}${S.cnMinutes(g.minutes)}</span>`;
};
function buildGames() {
  gamesBox.innerHTML = `<div class="tabs" role="radiogroup" aria-label="${S.games}">${ORDER.map((id) =>
    `<button class="tab" type="button" role="radio" data-act="${isSoon(id) ? 'soon' : 'open'}" data-g="${id}"${isSoon(id) ? ' aria-disabled="true"' : ''}><b>${GAMES[id].title}</b><span class="num">${isSoon(id) ? S.soonTag : meta(id)}</span></button>`).join('')}</div>`;
}
/** Довга назва чи нік: спершу менший кегль, три крапки лише в крайньому разі. */
function tight() {
  // нік обрізає не сам рядок, а його перша частина (хвіст « 2» лишається цілим)
  const room = (e: HTMLElement) => { const x = e.matches('.ps-name') ? e.firstElementChild! : e; return e.clientWidth / (e.clientWidth + x.scrollWidth - x.clientWidth); };
  const all = $$('.tab b, .ps-name:not(:empty)', $('#desk')).filter((e) => e.clientWidth);
  for (const e of all) { e.style.fontSize = ''; e.classList.remove('is-wrap'); }
  for (const [e, k, f] of all.map((e) => [e, room(e), parseFloat(getComputedStyle(e).fontSize)] as const)) if (k < 1) {
    // нік, якому замало й 9,5 px, стає у два рядки: інакше останній літері діставався свій рядок
    const two = f * k * 0.98 < 9.5 && k < 0.8 && e.matches('.ps-name') && !peopleBox.classList.contains('is-two');
    e.classList.toggle('is-wrap', two);
    e.style.fontSize = `${(two ? f * 0.8 : Math.max(f * k * 0.98, Math.min(f, e.matches('.ps-name') ? 9.5 : Math.max(11, f * 0.75)))).toFixed(1)}px`;
  }
}
/** Довгий нік у полі меншає, але не нижче 16 px: з меншим кеглем iOS наближає сторінку. */
function fitNick() {
  const e = $<HTMLInputElement>('#nick');
  e.style.fontSize = '';
  if (e.scrollWidth > e.clientWidth) e.style.fontSize = `${Math.max(16, parseFloat(getComputedStyle(e).fontSize) * e.clientWidth / e.scrollWidth * 0.98)}px`;
}
/** Під назвою: гравці, хвилини, правила, чемпіон, скільки дивиться, а в того, хто керує кімнатою, ще й «Усі ігри». */
function paintHead() {
  const id = st.game, c = st.champs[id] ?? [], box = $('.gm', headBox);
  const watch = inRoom() && GAMES[id].spectators ? people().filter((p) => p.online).length - GAMES[id].max : 0;
  const h = meta(id) + (watch > 0 ? `<span class="watch" role="img" aria-label="${S.watching(watch)}"><i class="i i-eye" aria-hidden="true"></i>${watch}</span>` : '') +
    // правила гри шторкою; пряме /rules/<id> відкриває шторку поверх головної
    (isSoon(id) ? '' : `<a class="hrules tagb" href="/rules/${id}" data-rules="${id}" aria-label="${S.rulesAria(id)}"><i class="i i-rules" aria-hidden="true"></i>${S.rules}</a>`) +
    (c.length ? `<button class="champ tagb" type="button" data-act="rate" data-g="${id}" aria-haspopup="dialog" aria-label="${S.champAria(GAMES[id].title, c[0].wins)}"><span class="cc">${c.slice(0, 2).map((x) => chip(x.avatar, 26)).join('')}${c.length > 2 ? `<em class="num">+${c.length - 2}</em>` : ''}</span><i class="i i-cup" aria-hidden="true"></i><b class="num">${c[0].wins}</b></button>` : '') +
    (inRoom() && iHost() && ORDER.length > 1 ? `<button class="gall tagb" type="button" data-act="games" aria-expanded="${st.tabs}">${S.allGames}</button>` : '');
  if (box.dataset.sig === h) return;
  const focus = box.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.act : undefined;
  box.dataset.sig = h;
  box.innerHTML = h;
  if (focus) box.querySelector<HTMLElement>(`[data-act="${focus}"]`)?.focus();
}

// ---------- шапка ----------
/** Вбудовані браузери месенджерів: Google там вхід блокує (disallowed_useragent), тож кнопку не показуємо. */
const IN_APP = /FBAN|FBAV|Instagram|Line\/|Telegram|; wv\)|MicroMessenger/.test(navigator.userAgent);
function paintTop() {
  const r = $('#topR'), sig = `${me.avatar.c}${me.avatar.s}${me.avatar.p}|${phone()}|${st.auth}|${st.asks}`;
  if (r.dataset.sig === sig) return;
  r.dataset.sig = sig;
  // вхід Google лише гостю і лише коли його налаштовано; повертає туди ж, де людина була
  r.innerHTML = (st.auth === 'guest' && !IN_APP ? `<a class="bt" href="/auth/google?next=%2F">${googleMark()}${phone() ? S.google : S.signInGoogle}</a>` : '') +
    `<button class="meb" type="button" data-act="acct" aria-label="${st.asks ? S.profileAsks(st.asks) : S.profile}" aria-haspopup="dialog">${chip(me.avatar, 34)}${st.asks ? `<i class="num" aria-hidden="true">${st.asks}</i>` : ''}</button>`;
}

function repaintMe(spin = false) {
  paintMe(spin);
  if (inRoom()) paintPeople(false);
  paintTop();
  if (sheetOpen()) paintSheet();
}

// ---------- екран цілком ----------
const stage = $('#stage');
let safe: HTMLElement | null = null;
/** Виріз телефона боком: env() читається лише з CSS, тож пробою. */
function safeX() {
  if (!safe) {
    safe = Object.assign(document.createElement('div'), { ariaHidden: 'true' });
    safe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding-left:env(safe-area-inset-left,0px);padding-right:env(safe-area-inset-right,0px)';
    document.body.append(safe);
  }
  const cs = getComputedStyle(safe);
  return Math.max(parseFloat(cs.paddingLeft) || 0, parseFloat(cs.paddingRight) || 0);
}
/** anim: склад чи гра змінились, поки людина дивиться; from: точка, з якої відкривається світ гри. */
function paintAll(anim = false, from: { x: number; y: number } | null = null) {
  const room = inRoom(), tabs = !room || st.tabs, n = people().length, b = document.body, first = !L;
  L = layout(stage.clientWidth, stage.clientHeight, { games: ORDER.length, tabs, room, people: Math.min(n, SEATS), safe: safeX() });
  b.dataset.m = L.phone ? 'phone' : 'wide';
  const was = b.classList.contains('is-in');
  for (const [k, on] of Object.entries({ 'is-in': room, 'is-tabs': room && tabs, 'is-short': L.short })) b.classList.toggle(k, on);
  gamesBox.hidden = !tabs;
  $('.tabs', gamesBox).classList.toggle('is-lite', L.lite);
  for (const t of $$('.tab', gamesBox)) {
    const on = t.dataset.g === st.game;
    t.setAttribute('aria-checked', String(on));
    t.tabIndex = on ? 0 : -1;
  }
  show(L, st.game, { room, from, first });
  if (!document.getElementById('slot')) inviteBox.append(slotEl());
  paintMe();
  paintPeople(anim || first);
  paintSlot();
  paintHead();
  paintTop();
  tight();
  fitNick();
  if (listOpen()) paintList();
  if (!first && was !== room) A($('.row'), [{ opacity: 0 }, { opacity: 1 }], 220);
}
/** Обрати гру: світ відкривається з точки натиску. Та сама гра: її герой робить свій рух. */
function showGame(id: GameId, from: { x: number; y: number } | null = null) {
  if (id === st.game) hop();
  st.game = id;
  paintAll(true, from);
}

// ---------- рейтинг ----------
const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
function rateRow(r: { name: string; avatar: Avatar; wins: number; place: number; me: boolean; plays?: number }) {
  return `<div class="rr${r.me ? ' is-me' : ''}"><span class="rk num">${r.place}</span>${chip(r.avatar, 32)}<span>${esc(r.name)}</span>` +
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
    rows = (f?.rating[id] ?? []).filter((r, i) => i < 6 || r.me).map(rateRow).join('');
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
  el.style.top = `${Math.max(12, Math.min(r.bottom + 10, innerHeight - 12 - el.offsetHeight)) + scrollY}px`;
  A(el, [{ transform: 'translateY(-8px) scale(.97)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: T.state, easing: EO });
}
function closePop() {
  st.pop = null;
  const el = document.getElementById('pop');
  if (!el) return;
  // іде тим самим шляхом назад; id знімаємо одразу, щоб нове відкриття не знайшло те, що зникає
  el.removeAttribute('id');
  el.inert = true;
  const a = A(el, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(-8px) scale(.97)', opacity: 0 }], { duration: T.tap, easing: EIN, fill: 'forwards' });
  if (a) a.finished.then(() => el.remove(), () => el.remove()); else el.remove();
}

// ---------- дії ----------
function needNick(fn: () => void) {
  if (cleanText(me.name)) return fn();
  st.ask = true;
  st.pending = fn;
  meBox.classList.add('is-ask');
  const inp = $<HTMLInputElement>('.nick', meBox);
  inp.focus({ preventScroll: true });
  shake(meBox, 0.8);
}
function nickDone(run: boolean) {
  st.ask = false;
  const fn = st.pending;
  st.pending = null;
  repaintMe();
  if (run && fn) fn();
}

let creating = false;
async function createRoom(game: GameId) {
  if (creating) return;
  creating = true;
  // профіль і створення кімнати летять паралельно (sid уже в cookie з GET /), а не двома послідовними запитами
  void push();
  let err: string = S.roomFailed;
  try {
    const r = await fetch('/api/rooms', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ game }), signal: AbortSignal.timeout(8000),
    });
    if (r.status === 201) {
      await go(`/r/${((await r.json()) as { id: string }).id}`);   // creating лишається: повільний перехід не створить другу кімнату
      return;
    }
    if (r.status === 429) err = S.roomsTooMany;
    else if (r.status === 503) err = S.roomsFull;
  } catch { /* 8 с без відповіді або мережа */ }
  creating = false;
  st.err = err;
  paintSlot();
  shake($('#slot .hkeys'), 0.6);
}

async function copyLink() {
  if (!st.room) return;
  const url = `${location.origin}/r/${st.room.id}`;
  // телефон: системне «Поділитися» (месенджер одразу); скасування теж відповідь, копіювати тоді не треба
  if (phone() && typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ url }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  // «Скопійовано» лише після успіху; інакше посилання виділеним полем, і код стоїть поруч
  try {
    await navigator.clipboard.writeText(url);
    st.copied = true;
    st.manual = '';
  } catch {
    st.manual = url;
  }
  paintSlot();
  clearTimeout(copyTimer);
  if (st.copied) copyTimer = setTimeout(() => { st.copied = false; paintSlot(); }, 2400);
}
let copyTimer: ReturnType<typeof setTimeout> | undefined;

/** «Грати» того, хто керує, у кімнаті: гра обирається на сервері (ті самі правила, що й room.pick), далі кімната.
 *  Посеред партії вибір не проходить, і кімната просто відкривається на ній. */
async function play(game: GameId) {
  const room = st.room!;
  void push();
  try {
    // go: головні решти учасників ідуть слідом у лобі (live.ts, gather)
    await fetch(`/api/rooms/${room.id}/pick`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ game, go: true }), signal: AbortSignal.timeout(8000),
    });
  } catch { /* мережа: кімната однаково відкриється */ }
  await go(`/r/${room.id}`);
}

// ---------- усі в кімнаті: список з «+N» чи плити; у того, хто керує, ще й корона й «Прибрати» ----------
let list: HTMLDialogElement | null = null, kickAsk = '';
const listOpen = () => !!list?.open;
function openAll(focus?: string) {
  if (!st.room) return;
  list?.remove();
  list = document.createElement('dialog');
  list.className = 'plist';
  list.setAttribute('aria-labelledby', 'pl-t');
  document.body.append(list);
  const d = list;
  d.addEventListener('close', () => { d.remove(); if (list === d) list = null; kickAsk = ''; });
  // Escape, хрестик і тап по тлу закривають тим самим рухом назад
  d.addEventListener('cancel', (e) => { e.preventDefault(); shutList(); });
  d.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t === d) return shutList();   // тап по тлу
    const b = t.closest<HTMLButtonElement>('[data-pm]');
    if (b) void manage(b.dataset.pm as 'crown' | 'kick', b.dataset.u!, b);
    else if (t.closest('.x')) shutList();
  });
  paintList();
  list.showModal();
  const row = focus && focus !== 'more' ? list.querySelector<HTMLElement>(`[data-u="${CSS.escape(focus)}"] button`) : null;
  (row ?? list.querySelector<HTMLElement>('.x'))?.focus();
  A(list, [{ transform: 'translateY(12px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: EO });
  if (!still()) list.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, pseudoElement: '::backdrop' });
}
/** Список закривається дзеркально до відкриття: опускається й гасне разом з тлом, тоді dialog закривається. */
function shutList() {
  const d = list;
  if (!d?.open || d.classList.contains('is-out')) return;
  if (still()) return d.close();
  d.classList.add('is-out');
  d.animate([{ opacity: 1 }, { opacity: 0 }], { duration: T.tap, pseudoElement: '::backdrop', fill: 'forwards' });
  const a = A(d, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(12px)', opacity: 0 }], { duration: T.tap, easing: EIN, fill: 'forwards' });
  if (a) a.finished.then(() => d.close(), () => d.close()); else d.close();
}
function paintList() {
  if (!list || !st.room) return;
  const all = people(), host = iHost(), own = iOwn();
  const rows = all.map((p) => {
    let acts = '';
    if (host && !p.me) {
      if (own && p.online) acts += `<button class="pl-b" type="button" data-pm="crown" data-u="${esc(p.id)}" aria-label="${esc(`${S.crown}: ${p.name}`)}"><i class="i i-crown" aria-hidden="true"></i></button>`;
      acts += kickAsk === p.id
        ? `<button class="pl-b is-sure" type="button" data-pm="kick" data-u="${esc(p.id)}">${S.kickSure}</button>`
        : `<button class="pl-b" type="button" data-pm="kick" data-u="${esc(p.id)}" aria-label="${esc(`${S.kick}: ${p.name}`)}">${ic('x', 18, 2.4)}</button>`;
    }
    return `<div class="pl-r${p.online ? '' : ' is-off'}${p.me ? ' is-me' : ''}" data-u="${esc(p.id)}">${chip(p.avatar, 34)}${nameHtml(p.me ? cleanText(me.name) || S.you : p.name)}` +
      `${inRoom() && p.host ? `<i class="i i-crown pl-k" role="img" aria-label="${esc(S.hostTitle(p.name))}"></i>` : ''}` +
      `${p.online ? '' : `<small>${S.away}</small>`}${p.wins ? `<b class="num" aria-label="${S.winsAria(p.wins)}">${p.wins}</b>` : ''}${acts}</div>`;
  }).join('');
  const had = document.activeElement instanceof HTMLElement && list.contains(document.activeElement) ? document.activeElement.closest<HTMLElement>('[data-u]')?.dataset.u : undefined;
  list.innerHTML = `<div class="pl-h"><h3 id="pl-t">${S.inRoom(all.filter((p) => p.online).length)}</h3>` +
    `<button class="x" type="button" aria-label="${S.close}">${ic('x', 20, 2.4)}</button></div><div class="pl-l">${rows}</div>`;
  if (had) list.querySelector<HTMLElement>(`[data-u="${CSS.escape(had)}"] button`)?.focus();
}
async function manage(t: 'crown' | 'kick', user: string, b: HTMLElement) {
  if (!st.room) return;
  if (t === 'kick' && kickAsk !== user) { kickAsk = user; paintList(); list?.querySelector<HTMLElement>(`[data-u="${CSS.escape(user)}"] .is-sure`)?.focus(); return; }
  kickAsk = '';
  b.setAttribute('aria-busy', 'true');
  let ok = false;
  try {
    ok = (await fetch(`/api/rooms/${st.room.id}/${t}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user }), signal: AbortSignal.timeout(8000),
    })).ok;
  } catch { /* мережа */ }
  b.removeAttribute('aria-busy');
  if (!ok) { shake(b); return; }
  await refresh(true);
  paintList();
}

let leaving = false, leaveAt = 0, leaveTimer: ReturnType<typeof setTimeout> | undefined;
async function leaveRoom() {
  const room = st.room;
  if (!room || leaving) return;
  leaving = true;
  const btn = $('#slot .leave');
  btn.setAttribute('aria-busy', 'true');
  let status = 0;
  try { status = (await fetch(`/api/rooms/${room.id}/leave`, { method: 'POST', signal: AbortSignal.timeout(8000) })).status; } catch { /* мережа */ }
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
  syncLink();
  st.copied = false;
  st.manual = '';
  st.leaveAsk = false;
  st.tabs = false;
  paintAll(true);
}

// ---------- код кімнати (spec v2 2.4): одне поле над 4 клавішами ----------
/** Набрані цифри означають «зайти»: кнопка не створює нову кімнату, поки в полі чужий код (скрін власника 06.12: «створити код чи кімнату?»).
 *  Мертве посилання (?gone=) лишає цифри червоними, але кнопка там створює нову: туди вже не зайти. */
const typing = () => !!st.join || (!!st.digits && st.err !== S.codeClosed);
let pendingCode = '', codeTimer: ReturnType<typeof setTimeout> | undefined;
function onCode(input: HTMLInputElement) {
  const link = roomLink(input.value);
  if (link && !isCode(link)) { input.value = ''; return void openLink(link); }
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
/** Вставлене посилання /r/<id>: код кімнати з boot стає на клавіші, далі як з набраним кодом. Мертве посилання: «Кімната закрита». */
async function openLink(id: string) {
  let b: { code?: string } | null = null, status = 0;
  try { const r = await fetch(`/api/boot?room=${id}`, { signal: AbortSignal.timeout(8000) }); status = r.status; b = r.ok ? await r.json() : null; } catch { /* мережа */ }
  if (b?.code) {
    sfx('stamp');
    st.digits = b.code;
    $<HTMLInputElement>('#code').value = b.code;
    $<HTMLInputElement>('#code').blur();
    return join(b.code, id);
  }
  st.digits = '';
  st.err = status === 404 ? S.codeClosed : status === 429 ? S.codeTooMany : S.offline;
  paintSlot();
  shake($('#slot .hkeys'));
}
async function check(v: string) {
  if (pendingCode === v) return;
  pendingCode = v;
  paintSlot();
  let status = 0, found: { id: string; full: boolean } | null = null;
  try {
    const r = await fetch(`/api/rooms/${v}`, { signal: AbortSignal.timeout(8000) });
    status = r.status;
    if (r.ok) found = await r.json();
  } catch { /* мережа */ }
  pendingCode = '';
  paintSlot();
  if (st.digits !== v) return;   // поки чекали, цифри змінилися
  if (found && !found.full) {
    sfx('stamp');   // пробивач у квитку: код правильний
    $<HTMLInputElement>('#code').blur();
    return join(v, found.id);
  }
  st.err = found ? S.roomFull : status === 404 ? S.codeNone : status === 429 ? S.codeTooMany : S.offline;
  paintSlot();
  shake($('#slot .hkeys'), 1.1);
}
function join(v: string, id: string) {
  st.join = v;
  st.joinId = id;
  paintSlot();
  needNick(() => holdDown($('#slot .call'), go(`/r/${id}`)));
}
/** Мертве посилання: сервер шле /r/<id> на /?gone=; старе цифрове посилання показує свої цифри червоними, нове лише «Кімната закрита». */
function gone() {
  const q = new URLSearchParams(location.search);
  if (q.get('out') === '1') {
    history.replaceState(null, '', '/');
    if (!inRoom()) st.err = S.kickedOut;   // прибрали з кімнати: над порожніми клавішами коду, кнопка лишається «Створити кімнату»
    return;
  }
  const g = boot.gone ?? q.get('gone');
  if (g === null || g === undefined || (g && !isCode(g)) || inRoom()) return;
  st.digits = g;
  st.err = S.codeClosed;
  history.replaceState(null, '', '/');
}

// ---------- події ----------
document.addEventListener('click', (e) => {
  const rulesLink = (e.target as Element).closest<HTMLAnchorElement>('a.hrules');
  if (rulesLink && plainClick(e)) {
    const id = rulesLink.dataset.rules;
    if (isGame(id)) {
      e.preventDefault();
      openRules(id, rulesLink);
      return;
    }
  }
  const a = (e.target as Element).closest<HTMLElement>('[data-act]');
  if (st.pop && !(e.target as Element).closest('#pop') && a?.dataset.act !== 'rate') closePop();
  if (!a || a.closest('.panel')) return;
  const act = a.dataset.act;
  if (act === 'go' || act === 'open' || (act === 'call' && !typing())) sfx('wood');   // натиск на гру й на головну кнопку
  if (act !== 'leave' && st.leaveAsk) { st.leaveAsk = false; paintSlot(); }
  if (act === 'call') {
    if (inRoom()) holdDown(a, go(`/r/${st.room!.id}`));
    else if (st.join) join(st.join, st.joinId);
    else if (typing()) {
      // кімнати немає чи вона повна: помилка лишається, клавіші здригаються (фокус поля стер би код разом з помилкою);
      // без зв’язку повний код перевіряється ще раз; неповний код: курсор у поле
      const final = st.err === S.codeNone || st.err === S.roomFull;
      if (st.digits.length === 4 && !final) { st.err = ''; void check(st.digits); }
      else shake($('#slot .hkeys'), 0.8);
      if (st.digits.length < 4) $<HTMLInputElement>('#code').focus();
    } else {
      if (st.digits) { st.digits = ''; st.err = ''; $<HTMLInputElement>('#code').value = ''; paintSlot(); }
      needNick(() => holdDown(a, createRoom(st.game)));
    }
  } else if (act === 'go') { if (inRoom()) holdDown(a, play(st.game)); }
  else if (act === 'copy') void copyLink();
  else if (act === 'leave') {
    // перший тап питає «Так, вийти», другий виходить; сам питання знімається за 4 с
    if (!st.leaveAsk) {
      st.leaveAsk = true;
      leaveAt = e.timeStamp;
      paintSlot();
      clearTimeout(leaveTimer);
      leaveTimer = setTimeout(() => { st.leaveAsk = false; paintSlot(); }, 4000);
    } else if (e.timeStamp - leaveAt > 400) { st.leaveAsk = false; clearTimeout(leaveTimer); void leaveRoom(); }   // подвійний тап не підтверджує сам себе
  } else if (act === 'all') openAll(a.dataset.k);
  else if (act === 'acct') openSheet(a);
  else if (act === 'rate') {
    const id = a.dataset.g as GameId;
    if (st.pop === id) closePop(); else void openPop(id, a);
  }
  else if (act === 'soon') bump(a, 8);
  else if (act === 'open') {
    const id = a.dataset.g as GameId, m = e as MouseEvent, r = a.getBoundingClientRect();
    // у кімнаті гру обирає лише той, хто керує, і вибір одразу спільний; решті герой просто відповідає рухом
    if (inRoom() && !iHost()) return hop();
    if (inRoom() && id === st.game && !st.tabs) return hop();
    st.tabs = false;
    // з клавіатури точки натиску немає: світ відкривається з середини кнопки
    showGame(id, m.detail ? { x: m.clientX, y: m.clientY } : { x: r.left + r.width / 2, y: r.top });
    if (inRoom()) { if (id !== st.room!.pick) void pickGame(id); $('.gall', headBox).focus({ preventScroll: true }); }
  } else if (act === 'games') {
    st.tabs = !st.tabs;
    paintAll();
    if (st.tabs) $('.tab[aria-checked=true]', gamesBox).focus({ preventScroll: true });
  }
  else if (act === 'shuf') {
    // інша фішка: наступний колір, знак і візерунок, як кубик, але без повтору щойно бачених
    const c = COLORS[(COLORS.indexOf(me.avatar.c) + 3) % COLORS.length], s = SHAPES[(SHAPES.indexOf(me.avatar.s) + 3) % SHAPES.length];
    me.avatar = { c, s, p: PATTERNS[(PATTERNS.indexOf(me.avatar.p) + 1) % PATTERNS.length] };
    changed(true);
  }
});
document.addEventListener('input', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id === 'nick') {
    const v = clipNick(t.value);
    if (v !== t.value) t.value = v;
    me.name = v;
    changed();
    fitNick();
  }
  if (t.id === 'code') onCode(t);
});
document.addEventListener('beforeinput', (e) => {
  const t = e.target as HTMLInputElement;
  // повне чи помилкове поле: наступна цифра починає новий код, а не губиться за четвертою
  if (t.id === 'code' && e.inputType.startsWith('insert') && (t.value.length >= 4 || st.err) && t.selectionStart === t.selectionEnd) t.value = '';
});
document.addEventListener('keydown', (e) => {
  const t = e.target as HTMLElement;
  if (t.classList.contains('tab')) {
    // стрілки в сітці ігор: поза кімнатою обирають одразу, у кімнаті лише пересувають фокус (вибір там спільний)
    const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: L.cols, ArrowUp: -L.cols }[e.key], n = ORDER.length;
    if (e.key === 'Escape' && st.tabs) { st.tabs = false; paintAll(); return $('.gall', headBox).focus({ preventScroll: true }); }
    if (!d) return;
    e.preventDefault();
    const to = $$('.tab', gamesBox)[(ORDER.indexOf(t.dataset.g as GameId) + d + n * 2) % n];
    to.focus();
    if (!inRoom() && to.dataset.act === 'open') to.click();
    return;
  }
  if (t.id === 'nick') {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!cleanText(me.name)) return void shake(meBox, 0.6);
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
  if (e.key === 'Escape' && t.classList.contains('slot-url')) { st.manual = ''; paintSlot(); return; }
  if (e.key === 'Escape' && sheetOpen()) return closeSheet();
  if (e.key === 'Escape' && st.pop) return closePop();
  // цифра поза полем веде в код (spec 4.9)
  if (keyAction(e) !== 'digit' || sheetOpen() || rulesOpen() || inRoom() || document.querySelector('dialog:modal') || t.closest('input, textarea, [contenteditable]')) return;
  e.preventDefault();
  const code = $<HTMLInputElement>('#code');
  code.focus();
  code.value = (st.digits.length < 4 && !st.err ? st.digits : '') + e.key;
  onCode(code);
});
addEventListener('paste', (e) => {
  if (inRoom() || (e.target instanceof Element && e.target.closest('input, textarea, [contenteditable]'))) return;
  const text = e.clipboardData?.getData('text') ?? '', link = roomLink(text);
  if (link && !isCode(link)) { e.preventDefault(); return void openLink(link); }
  const v = roomCode(text);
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
  // поле посилання після невдалого копіювання: пішли з нього, і воно ховається
  if (t.classList.contains('slot-url')) setTimeout(() => { st.manual = ''; paintSlot(); }, 0);
  // нік так і не ввели й пішли з поля: прохання знімається
  if (t.id === 'nick') setTimeout(() => { if (st.ask && !cleanText(me.name) && document.activeElement !== t) nickDone(false); }, 160);
});

let rz: ReturnType<typeof setTimeout> | undefined, sized = '';
/** Сцена заввишки 100svh, тож адресний рядок і клавіатура телефона нічого не перемальовують. */
const sizeKey = () => `${stage.clientWidth}x${stage.clientHeight}`;
addEventListener('resize', () => {
  clearTimeout(rz);
  rz = setTimeout(() => {
    if (sizeKey() !== sized) { closePop(); paintAll(); sized = sizeKey(); }
    if (sheetOpen()) paintSheet();
  }, 60);
});

// ---------- спільний вибір гри в кімнаті ----------
/** Гра, яку той, хто керує, щойно обрав і запит ще в дорозі: свіжий boot зі старою грою не повертає плиту назад. */
let picking: GameId | null = null;
async function pickGame(game: GameId) {
  const room = st.room;
  if (!room) return;
  picking = game;
  try {
    await fetch(`/api/rooms/${room.id}/pick`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ game }), signal: AbortSignal.timeout(8000),
    });
  } catch { /* мережа: нижче плита однаково повертається до спільної гри */ }
  if (picking === game) picking = null;
  // відмова (посеред партії IN_SESSION) чи мережа: boot може не змінитись, тож плита звіряється зі спільною грою й без нього
  await refresh(true);
  followPick();
}
/** У кімнаті на екрані спільна гра, хоч би хто її обрав. */
function followPick() {
  const r = st.room;
  if (r && !picking && st.game !== r.pick) showGame(r.pick);
}

// ---------- сокет кімнати з головної (live.ts): присутність, зміни кімнати, «усі в кімнату» ----------
let linked = '', link: ReturnType<typeof linkRoom> | null = null, entering = false;
let refreshId = 0, retryBoot = false;
let changedTimer: ReturnType<typeof setTimeout> | undefined;
function syncLink() {
  const id = st.room?.id ?? '';
  if (id === linked) return;
  link?.close();
  link = null;
  clearTimeout(changedTimer);
  refreshId++;
  linked = id;
  if (!id) return;
  link = linkRoom(id, {
    changed: () => { clearTimeout(changedTimer); changedTimer = setTimeout(() => void refresh(true), 120); },
    enter: () => { if (!entering && st.room?.id === id) { entering = true; void go(`/r/${id}`); } },
    gone: () => void refresh(true),
  });
}

// ---------- компанія вечора: boot за сигналом з кімнати ----------
async function refresh(force = false) {
  if (document.hidden && !force) return;
  const request = ++refreshId, at = saved === edits ? edits : -1;   // незбережену правку відповідь не чіпає
  try {
    const reply = await fetch('/api/boot', { signal: AbortSignal.timeout(8000) });
    if (!reply.ok) throw new Error('boot');
    const b = await reply.json() as IndexBoot;
    if (request !== refreshId) return;
    retryBoot = false;
    if (b.me && at === edits) adopt(b.me);
    const sig = (x: Pick<IndexBoot, 'room' | 'auth' | 'champs' | 'asks'>) => JSON.stringify([x.room, x.auth, x.champs, x.asks ?? 0]);
    if (sig(b) === sig(st)) return;
    st.room = b.room;
    st.auth = b.auth ?? 'off';
    st.champs = b.champs ?? {};
    if ((b.asks ?? 0) !== st.asks) { st.asks = b.asks ?? 0; loadFriends(); }
    if (!st.room || !iHost()) st.tabs = false;
    paintAll(true);
    followPick();
    syncLink();
  } catch { if (request === refreshId) retryBoot = true; }
}
// У кімнаті запасне опитування лише без сигналів або після помилки. Акаунт без сокета позначається «на сайті» кожні 20 с.
let tick = 0;
setInterval(() => {
  tick++;
  if (!document.hidden && (retryBoot || (inRoom() ? !link?.fresh() : st.auth === 'account' && tick % 2 === 0))) void refresh();
}, 10_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh(); });
// Назад з bfcache: знімаємо очікування й беремо свіжий стан
addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  creating = false;
  entering = false;
  for (const b of $$('[aria-busy]')) b.removeAttribute('aria-busy');
  st.digits = '';
  st.err = '';
  st.leaveAsk = false;
  st.manual = '';
  const code = document.getElementById('code') as HTMLInputElement | null;
  if (code) code.value = '';
  void refresh(true);
});

// ---------- старт ----------
await styled();   // далі все міряється
// «назад» з кімнати без bfcache: браузер міг узяти сторінку з кешу історії зі старим boot, свіжий стан одразу, а не за 10 с
if ((performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type === 'back_forward') void refresh(true);
wakeOnGesture();   // звук з першого тапу (audio.ts); синтез вантажиться лише тоді
gone();
setupStage(ORDER.filter((id) => !isSoon(id)));
buildGames();
paintAll();
sized = sizeKey();
syncLink();
const directRulesMatch = location.pathname.match(/^\/rules\/(\w+)$/);
const directRules: GameId | null = directRulesMatch && isGame(directRulesMatch[1]) ? directRulesMatch[1] : null;
void document.fonts?.ready.then(() => { refit(); tight(); fitNick(); });
if (st.err) shake($('#slot .hkeys'), 1.1);
else if (!directRules && !inRoom() && matchMedia('(hover: hover) and (pointer: fine)').matches && cleanText(me.name)) {
  $<HTMLInputElement>('#code').focus({ preventScroll: true });   // десктоп з ніком: каретка вже в першій вільній клавіші
}
if (directRules) {
  openRules(directRules, null, () => {
    if (location.pathname.startsWith('/rules/')) history.replaceState(null, '', '/');
    document.title = 'коробка';
  }, { topic: decodeURIComponent(location.hash.slice(1)) || undefined });   // /rules/codenames#tries: одразу ця відповідь
}
// після власного фокуса поля коду вище: він не намір
for (const t of ['pointerover', 'pointerdown', 'focusin']) document.addEventListener(t, warmFor, { passive: true });
const idle = (self as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
setTimeout(() => (idle ? idle(warmAudio, { timeout: 1500 }) : warmAudio()), 900);   // перший тап не чекає запуску аудіосистеми
// герой час від часу нагадує про себе сам, на рух миші він не зважає
setInterval(() => { if (!document.hidden && !sheetOpen() && !rulesOpen()) act(); }, 9000);
if (st.auth === 'account') setTimeout(loadFriends, 600);
if (cleanText(me.name)) setTimeout(() => warm(st.game), 1000);   // свій: кімната вже під рукою, хоч би звідки він у неї пішов
