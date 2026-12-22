// Головна (/): три блоки, які глядач переставляє сам (blocks.ts). Картки людей у ряд на весь зріст (моя з ніком, що правиться
// на місці, і друзі чинної кімнати), під ними смуга коду із запрошенням (код рядком, «Покликати друзів» чи «Повернутися»,
// посилання, вихід), поруч ігри: одна вибрана гра з маніфесту на весь блок (прев’ю-хід, учасники, «Грати») або всі плитками.
// Головна кімнати не тримає й сокета не відкриває: «Покликати друзів», «Грати» і код ведуть туди, а повернення того самого
// вечора бере кімнату з boot.
import { COLORS, SHAPES, PATTERNS, type Avatar } from '../shared/avatar.ts';
import { canVibrate, isMuted, isStill, play as sfx, setMuted, setStill, wakeOnGesture, warmAudio } from '../shared/audio.ts';
import { randomAvatar, store, stored } from '../shared/me.ts';
import { A, bump, EIN, EIO, EO, pop, shake, SOFT, still, T } from '../shared/motion.ts';
import { stash } from '../shared/fly.ts';
import { holdDown, touchFeedback } from '../shared/press.ts';
import type { Friends, HomeMember, IndexBoot, ProfileUpdate } from '../shared/protocol.ts';
import { S } from '../shared/strings/index.ts';
import { watchHidden } from '../shared/hidden.ts';
import { keyAction } from '../shared/keys.ts';
import { cleanText, clipNick, isCode, nickParts, roomCode, roomLink } from '../shared/text.ts';
import { GAMES, GAME_IDS, isGame, type GameId, type GameMeta } from '../games/meta.ts';
import { homeOf, type Preview } from '../games/home.ts';
import { openRules, plainClick, rulesOpen } from '../shared/rules.ts';
import { chip, googleMark, ic, plateGlyph } from './chips.ts';
import { dropped, grid, loadLay, saveLay, setupDrag, type BlockId } from './blocks.ts';
import { layout, resetSafeX, type Layout } from './layout.ts';
import { linkRoom } from './live.ts';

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
    auth: () => st.auth,
    room: () => (st.room ? { url: `${location.origin}/r/${st.room.id}`, members: st.room.members.map((m) => m.id) } : null),
    async signOut() {
      try { await fetch('/auth/logout', { method: 'POST', signal: AbortSignal.timeout(8000) }); } catch { /* мережа: перезавантаження покаже, що вийшло */ }
      location.reload();
    },
  };
}
function openSheet(from: HTMLElement) {
  if (sheetMod) return sheetMod.openSheet(from);
  sheetLoad ??= import('./sheet.ts').then((m) => { m.setupSheet(sheetApi()); return (sheetMod = m); });
  void sheetLoad.then((m) => m.openSheet(from));
}

watchHidden();
touchFeedback();

const $ = <T extends HTMLElement = HTMLElement>(s: string, r: ParentNode = document) => r.querySelector<T>(s)!;
const $$ = <T extends HTMLElement = HTMLElement>(s: string, r: ParentNode = document) => [...r.querySelectorAll<T>(s)];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const later = (fn: () => void, ms: number) => setTimeout(fn, still() ? 0 : ms);

// У dev HTML віддає Vite без boot, тож той самий JSON беремо з GET /api/boot
const bootTag = document.getElementById('boot');
const boot: IndexBoot = { me: null, room: null, auth: 'off', champs: {}, film: {}, ...(bootTag ? JSON.parse(bootTag.textContent ?? '{}')
  : await fetch(`/api/boot${location.search}`).then((r) => r.json()).catch(() => ({}))) };

// ---------- стан ----------
const me: ProfileUpdate = boot.me ? { name: boot.me.name, avatar: boot.me.avatar } : stored() ?? { name: '', avatar: randomAvatar() };
const st = {
  room: boot.room,
  /** Google: чи є вхід і хто я (product-v3 розділ 2); champs: чемпіони на плитках ігор. Оновлюються разом з boot. */
  auth: boot.auth, champs: boot.champs, film: boot.film,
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
  done: false,                   // прев’ю-хід зіграно: плита пропонує грати з друзями
  /** Блок ігор: вибрана гра на весь блок; null показує всі плитками. */
  game: null as GameId | null,
};
let L: Layout;
/** Розкладка блоків цього глядача (blocks.ts). */
let lay = loadLay();
const phone = () => L?.M === 'phone';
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
/** Скільки плит людей видно (з моєю); решта числом на плиті «+N». Рахує plan() з розкладкою. */
let shown = 1;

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
  endSwap();
  // плита, з якої дошка кімнати полетить (shared/fly.ts): та сама, що під переходом між сторінками має ім’я table (home.css)
  stash(gamesBox.querySelector('.gbody.is-one .gs:not([hidden]), .gbody.is-all .gs[data-g="codenames"]'), url);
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
  const a = (e.target as Element).closest?.<HTMLElement>('[data-act=open],[data-act=go],[data-act=play-friends],[data-act=call],[data-act=back],#code,.nick');
  if (!a) return;
  const g = a.dataset.g ?? st.room?.pick ?? 'codenames';
  // плитка спершу росте: завантаження не забирає в неї кадрів
  setTimeout(warm, a.dataset.act === 'open' ? GROW + 100 : 0, g);
};

// ---------- плити людей ----------
const stage = $('#stage'), peopleBox = $('#people'), inviteBox = $('#invite'), gamesBox = $('#games');

function plateEl(p: Person) {
  const el = document.createElement('div');
  el.className = 'sl ps no-tr';
  el.dataset.k = p.key;
  later(() => el.classList.remove('no-tr'), 120);
  if (p.me) {
    el.innerHTML = `<div class="sl-f"><i class="pat"></i><button class="shuf" type="button" data-act="shuf" aria-label="${S.otherChip}">${ic('redo', 22, 2.2)}</button>` +
      `<i class="sp sp1"></i><button class="ps-g" type="button" data-act="glyph" aria-label="${S.otherSign}"><svg viewBox="0 0 100 100" aria-hidden="true"></svg></button>` +
      `<input class="nick" id="nick" placeholder="${S.yourNick}" aria-label="${S.yourNick}" maxlength="64" autocomplete="nickname" spellcheck="false" enterkeyhint="go">` +
      `<b class="ps-name nick-l" aria-hidden="true"></b>` +
      `<i class="sp sp2"></i>${WINS}${CROWN}</div>`;
  } else {
    el.innerHTML = `<div class="sl-f"><i class="pat"></i><i class="sp sp1"></i><span class="ps-g"><svg viewBox="0 0 100 100" aria-hidden="true"></svg></span>` +
      `<b class="ps-name"></b><i class="sp sp2"></i>${WINS}${CROWN}` +
      `<button class="ps-hit" type="button" data-act="all"></button></div>`;
  }
  return el;
}
const CROWN = '<i class="ps-k i i-crown" hidden></i>';
const WINS = '<span class="ps-w"><span class="bricks" aria-hidden="true"></span><b class="ps-n num"></b></span>';
/** Цеглинки вечора (прототип zrist-v2): одна на перемогу, кольору й зі значком гри. Лише на широкій плиті поза телефоном: на вузькій
 *  вони дублюють число тонкими смужками (council neon, polish 2.11), тож там лише число. */
const MAX_BRICKS = 5;
function paintBricks(el: HTMLElement, won: GameId[]) {
  const box = $('.bricks', el), show = !phone() && L.tw >= 96 ? won.slice(-MAX_BRICKS) : [];
  const sig = show.join();
  if (box.dataset.sig === sig) return;
  const had = box.childElementCount;
  box.dataset.sig = sig;
  box.innerHTML = show.map((g) => `<i class="br" style="--bf:${GAMES[g].paint.accent};--bg:${GAMES[g].paint.edge}">` +
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${homeOf(g)?.icon ?? ''}</svg></i>`).join('');
  // нова перемога: цеглинка падає згори й сідає на стос (лише transform/opacity)
  if (had && show.length > had) A(box.lastElementChild, [{ transform: 'translateY(-240%)', opacity: 0 }, { opacity: 1, offset: 0.3 }, { transform: 'none', opacity: 1 }], { duration: T.enter, easing: EO, delay: 120 });
}
/** Нік з дедуп-хвостом: основа обрізається трьома крапками, « 2» лишається видно. */
function nameInto(el: HTMLElement, name: string) {
  if (el.dataset.n === name) return;
  el.dataset.n = name;
  const [a, b] = nickParts(name), sp = (t: string) => Object.assign(document.createElement('span'), { textContent: t });
  el.replaceChildren(sp(a), ...(b ? [sp(b)] : []));
}
const nameHtml = (name: string) => { const [a, b] = nickParts(name); return `<span class="nm"><span>${esc(a)}</span>${b ? `<span>${esc(b)}</span>` : ''}</span>`; };

/** Ширина напису кеглем px шрифтом ніків (полотно міряє без розкладки). */
let meter: CanvasRenderingContext2D | null = null, nickFont = '', nickHead = '';
function textW(t: string, px: number, weight = 600, font = '') {
  meter ??= document.createElement('canvas').getContext('2d');
  if (!meter) return t.length * px * 0.6;
  nickFont ||= getComputedStyle(document.body).getPropertyValue('--font-body').trim() || 'sans-serif';
  meter.font = `${weight} 100px ${font || nickFont}`;
  return (meter.measureText(t).width * px) / 100;
}
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Сам на головній: нік у великому полі на плиті, Unbounded до 36 px, довгий нік меншає, доки влазить (не менше 16: iOS не наближає). */
function fitField(el: HTMLElement) {
  const inp = $<HTMLInputElement>('.nick', el), t = cleanText(me.name) || S.yourNick, max = Math.min(36, inp.offsetHeight * (phone() ? 0.34 : 0.4));
  nickHead ||= getComputedStyle(document.body).getPropertyValue('--font-display').trim() || 'sans-serif';
  el.style.setProperty('--nf', `${clamp((inp.clientWidth - 2 * parseFloat(getComputedStyle(inp).paddingLeft)) / (textW(t, 1, 600, nickHead) * 1.02), 16, max).toFixed(1)}px`);
}
const isSolo = () => people().length === 1;
function fitMe(el: HTMLElement) {
  if (peopleBox.classList.contains('is-solo') && el.isConnected) fitField(el);
  else fitName(el, cleanText(me.name) || S.yourNick);
}
/** Нік на картці завжди цілий, без трьох крапок: спершу кегль меншає (не більш як на п’яту частину), далі нік стає у два рядки.
 *  Нік стоїть поза потоком картки, тож другий рядок не зсуває знак: знаки всіх карток лишаються на одній лінії. */
function fitName(el: HTMLElement, name: string) {
  const ph = phone(), tw = L.tw, base = ph ? clamp(tw * 0.15, 10, 13) : clamp(tw * 0.13, 11, 18), top = ph ? 8 : clamp(tw * 0.12, 10, 20);
  const room = (tw - 10) * 0.97, w = textW(name, base);
  let size = base, lines = 1;
  if (w > room) {
    size = (base * room) / w;
    if (size < Math.max(9.5, base * 0.8)) {
      // два рядки: перенос на пробілі чи після дефіса, тож найдовша частина має влізти в рядок; суцільний нік ламається будь-де
      const part = Math.max(...name.split(/\s+|(?<=-)/).map((x) => textW(x, base)));
      lines = 2;
      size = clamp(Math.min((base * room * 1.84) / w, part < w ? (base * room) / part : base), 7, base);
    }
  }
  const s = el.style;
  s.setProperty('--ht', `${top.toFixed(1)}px`);
  s.setProperty('--nb', `${base.toFixed(1)}px`);
  s.setProperty('--nf', `${(Math.floor(size * 10) / 10).toFixed(1)}px`);
  s.setProperty('--nl', String(lines));
  el.dataset.nl = String(lines);
}

/** Знак на весь плакат міняється як річ: старий падає за нижній край плити, новий приходить згори. */
function dropSign(svg: SVGElement) {
  for (const o of $$('.is-old', svg.parentElement!)) o.remove();
  for (const a of svg.getAnimations()) a.cancel();
  if (still()) return;
  const old = svg.cloneNode(true) as SVGElement;
  old.classList.add('is-old');
  svg.after(old);
  A(old, [{ translate: '0 0' }, { translate: '0 130%' }], { duration: T.tap, easing: EIN, fill: 'forwards' })?.finished.then(() => old.remove(), () => old.remove());
  A(svg, [{ translate: '0 -130%' }, { translate: '0 0' }], { duration: 380, easing: SOFT, delay: 90 });
}
function paintPlate(el: HTMLElement, p: Person) {
  el.dataset.c = String(p.avatar.c);
  el.dataset.pat = p.avatar.p === 'solid' ? '' : p.avatar.p;
  const svg = $('.ps-g svg', el);
  if (svg.dataset.g !== p.avatar.s) {
    if (svg.dataset.g && p.me && isSolo()) dropSign(svg as Element as SVGElement);
    svg.innerHTML = plateGlyph(p.avatar.s);
    svg.dataset.g = p.avatar.s;
  }
  if (p.me) {
    const inp = $<HTMLInputElement>('.nick', el);
    if (document.activeElement !== inp && inp.value !== me.name) inp.value = me.name;
    text($('.nick-l', el), cleanText(me.name));
    fitMe(el);
    el.classList.toggle('is-ask', st.ask);
  } else {
    nameInto($('.ps-name', el), p.name);
    fitName(el, p.name);
    const label = [p.name, p.host ? S.hostTitle(p.name) : '', p.online ? '' : S.away, p.wins ? S.winsAria(p.wins) : ''].filter(Boolean).join(', ');
    $('.ps-hit', el).setAttribute('aria-label', label);
    el.classList.toggle('is-off', !p.online);
  }
  const k = $('.ps-k', el);
  k.hidden = !(inRoom() && p.host);
  k.setAttribute('aria-hidden', 'true');
  // перемоги вечора: число, а на широкій плиті ще й цеглинки ігор
  const w = p.wins;
  paintBricks(el, p.won);
  el.classList.toggle('has-w', w > 0);
  const n = $('.ps-n', el);
  text(n, w ? String(w) : '');
  n.setAttribute('aria-label', S.winsAria(w));
}

const PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 6v12M6 12h12"/></svg>';
const EXIT = '<svg class="ic" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4.5H7.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H14M10.5 12h10M17 8.5l3.5 3.5-3.5 3.5"/></svg>';
function slotEl() {
  const el = document.createElement('div');
  el.className = 'slot';
  el.id = 'slot';
  el.innerHTML = `<label class="hcode"><span class="code-l" id="code-l" aria-live="polite"></span><span class="hkeys">${'<i class="hkey"><b></b></i>'.repeat(4)}` +
    `<input class="code-in" id="code" inputmode="numeric" pattern="[0-9]*" autocomplete="off" enterkeyhint="go" aria-labelledby="code-l"></span></label>` +
    `<span class="sacts"><button class="call" type="button" data-act="call"><span></span></button>` +
    `<span class="racts"><button class="copy" type="button" data-act="copy" aria-label="${S.copyLink}"><span class="cp-a">${ic('link', 20)}<em class="cp-l">${S.copyLink}</em><em class="cp-s">${S.linkShort}</em></span>` +
    `<span class="cp-b">${ic('check', 20, 2.6)}<em>${S.copied}</em></span></button>` +
    `<input class="slot-url" readonly aria-label="${S.copyLink}" hidden>` +
    `<button class="leave" type="button" data-act="leave" aria-label="${S.leave}">${EXIT}<em>${S.leaveShort}</em><em class="lv-s">${S.leaveSure}</em></button></span></span>`;
  return el;
}
/** Плита «+N»: ті, хто не вліз у ряд; відкриває список усіх у кімнаті. */
function moreEl() {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'sl pm';
  el.dataset.k = 'more';
  el.dataset.act = 'all';
  el.innerHTML = '<span class="sl-f"><span class="pm-c"></span><b class="num"></b></span>';
  return el;
}
function paintMore(el: HTMLElement, rest: Person[]) {
  text($('b', el), `+${rest.length}`);
  const sig = rest.slice(0, 3).map((p) => p.key).join();
  const c = $('.pm-c', el);
  if (c.dataset.sig !== sig) { c.dataset.sig = sig; c.innerHTML = rest.slice(0, 3).map((p) => chip(p.avatar, 26)).join(''); }
  el.setAttribute('aria-label', S.moreAria(rest.length));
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
  if (!fresh && wasRoom !== r) A($('.sacts', el), [{ transform: 'translateY(6px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 200, easing: EO });
  else if (!fresh && wasAsk !== st.leaveAsk) A($('.racts', el), [{ transform: 'scale(.97)', opacity: 0.4 }, { transform: 'none', opacity: 1 }], { duration: T.tap, easing: EO });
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
  const call = $('.call', el);
  const label = r ? S.toRoom : typing() ? S.joinRoom : S.newRoom;
  text($('span', call), label);
  call.setAttribute('aria-label', r ? S.backRoomAria(code) : label);
  $('.hcode', el).toggleAttribute('aria-busy', !!pendingCode);
  $('.copy', el).classList.toggle('is-done', st.copied);
  el.classList.toggle('is-manual', !!st.manual);
  el.classList.toggle('is-leave', st.leaveAsk);
  const url = $<HTMLInputElement>('.slot-url', el);
  url.hidden = !st.manual;
  if (st.manual && url.value !== st.manual) { url.value = st.manual; url.focus(); url.select(); }
  $('.leave', el).setAttribute('aria-label', st.leaveAsk ? S.leaveSure : S.leave);
}

/** Картки під людей: нові й ті, що йдуть, повертаються; з рухом (anim) ті, що йдуть, лишаються в DOM, доки paintAll їх не проведе. */
function syncPeople(anim = false) {
  const all = people(), list = all.slice(0, shown), rest = all.slice(shown);
  const keys = new Set(list.map((p) => p.key));
  if (rest.length) keys.add('more');
  const gone: HTMLElement[] = [];
  for (const el of $$('.ps:not(.is-gone), .pm:not(.is-gone)', peopleBox)) if (!keys.has(el.dataset.k!)) {
    if (anim) { el.classList.add('is-gone'); el.inert = true; gone.push(el); } else el.remove();
  }
  const fresh: HTMLElement[] = [];
  const cells: [Person | null, string][] = [...list.map((p): [Person, string] => [p, p.key]), ...(rest.length ? [[null, 'more'] as [null, string]] : [])];
  cells.forEach(([p, key], i) => {
    let el = $$('.ps:not(.is-gone), .pm:not(.is-gone)', peopleBox).find((x) => x.dataset.k === key);
    if (!el) { el = p ? plateEl(p) : moreEl(); fresh.push(el); }
    const at = $$(':scope > :not(.is-gone)', peopleBox)[i];
    if (at !== el) peopleBox.insertBefore(el, at ?? null);
    if (p) paintPlate(el, p); else paintMore(el, rest);
  });
  if (!document.getElementById('slot')) inviteBox.appendChild(slotEl());
  paintSlot();
  if (listOpen()) paintList();
  return { fresh, gone };
}

// ---------- ігри: плита на весь зріст ----------
// статус читається як GameMeta: коли всі ігри готові, літеральний тип маніфесту не має 'soon'
const isSoon = (id: GameId) => (GAMES[id] as GameMeta).status === 'soon';
const ORDER = [...GAME_IDS].sort((a, b) => Number(isSoon(a)) - Number(isSoon(b)));
const previews = new Map<GameId, Preview>();
// поза кімнатою спершу всі ігри плитками; у кімнаті гра, яку обрав той, хто керує (вона спільна для всіх головних і кімнати)
st.game = st.room ? st.room.pick : null;

const meta = (id: GameId, rules: boolean) => {
  const g: GameMeta = GAMES[id];
  return `<span class="hmeta num"><span>${ic('users', 16)}${g.min === g.max ? g.min : `${g.min}–${g.max}`}</span><span>${ic('clock', 16)}${S.cnMinutes(g.minutes)}</span>` +
    // правила гри шторкою (у грі «скоро» кнопки на плиті немає; пряме /rules/<id> відкриває шторку поверх головної)
    (rules ? `<a class="hrules" href="/rules/${id}" data-rules="${id}" aria-label="${S.rulesAria(id)}"><i class="i i-rules" aria-hidden="true"></i>${S.rules}</a>` : '') + '</span>';
};
function slabEl(id: GameId) {
  const g = GAMES[id], h = homeOf(id), soon = isSoon(id);
  const el = document.createElement('section');
  el.className = `sl gs${soon ? ' is-soon' : ''}`;
  el.dataset.g = id;
  el.setAttribute('aria-labelledby', `g-${id}`);
  el.style.cssText = `--f:${g.paint.face};--g:${g.paint.edge};--ga:${g.paint.accent}`;
  const words = g.title.split(' '), title = g.title.length > 7 && words.length > 1 ? `${words.slice(0, -1).join(' ')}<br> ${words.at(-1)}` : g.title;
  // плівка до лиця: вона в формі плити й лягає під нього, як грань
  el.innerHTML = `<span class="wins" aria-hidden="true"></span><div class="sl-f"><button class="gs-open" type="button" data-act="open" data-g="${id}" aria-label="${g.title}"></button><div class="gs-h"><div><h3 class="gs-n" id="g-${id}">${title}</h3>${meta(id, !soon)}</div>` +
    `<div class="gs-r">${ORDER.length > 1 ? `<button class="gall" type="button" data-act="games">${ic('back', 20, 2.4)}<span>${S.allGames}</span></button>` : ''}` +
    `<button class="champ" type="button" data-act="rate" data-g="${id}" aria-haspopup="dialog" hidden><span class="cc"></span><i class="i i-cup" aria-hidden="true"></i><b class="num"></b></button></div></div>` +
    `<div class="hfan" aria-hidden="true">${h?.cover() ?? ''}</div>` +
    // гра «скоро»: ті самі місця й той самий низ, але на місці «Грати» вдавлена «Скоро»
    (soon ? `<div class="gs-b"><span class="seats"></span><i class="tag" data-act="soon">${S.soonTag}</i></div></div>`
      : `<div class="gs-b"><span class="seats"></span><button class="go" type="button" data-act="go" data-g="${id}"><span>${ic('play', 20)}<span class="go-t">${S.play}</span></span></button>` +
        `<button class="by" type="button" data-act="back" hidden><i class="i i-crown" aria-hidden="true"></i><span>${S.startsBy}</span><b class="by-n"></b></button></div>` +
        `<div class="wcta" hidden><button class="call" type="button" data-act="play-friends" data-g="${id}"><span>${S.playWithFriends}</span></button></div></div>`);
  return el;
}
/** Прев’ю-хід будуємо лише для гри, яку справді видно на весь блок: приховані ігри не створюють зайвий DOM на старті. */
function ensurePreview(id: GameId) {
  if (previews.has(id)) return previews.get(id)!;
  const h = homeOf(id);
  if (!h?.preview) return null;
  const el = $(`.gs[data-g="${id}"]`, gamesBox);
  if (!el) return null;
  const soon = isSoon(id);
  const pv = h.preview({ phone, meChip: (size) => chip(me.avatar, size, { me: true }), done: (d) => { if (!soon) previewDone(id, d); } });
  previews.set(id, pv);
  $('.sl-f', el).insertBefore(pv.el, $('.gs-b', el));
  return pv;
}
/** Обкладинки підганяються, щойно змінився розмір їхньої коробки (стилі плиток доїхали пізніше за перший підгін, поворот, шрифти):
 *  у Safari перший підгін бачив ще коробку однієї гри, і плитки перші секунди стояли з велетенськими обкладинками. clientWidth
 *  від scale не залежить, тож власний підгін спостерігача не будить. */
const fanFit = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => fitFans());
function buildGames() {
  previews.clear();
  fanFit?.disconnect();
  gamesBox.innerHTML = `<h2 class="sr-only" id="games-t">${S.games}</h2><div class="gbody"></div>`;
  const body = $('.gbody', gamesBox);
  for (const id of ORDER) body.appendChild(slabEl(id));
  for (const f of $$('.hfan', body)) fanFit?.observe(f);
}
/** Після ходу: віконце пропонує грати з друзями замість низу плити (лише поза кімнатою). */
function previewDone(id: GameId, done: boolean) {
  st.done = done;
  const slab = $(`.gs[data-g="${id}"]`, gamesBox), cta = $('.wcta', slab), gb = $('.gs-b', slab);
  const show = done && !inRoom(), was = !cta.hidden;
  cta.hidden = !show;
  gb.hidden = show;
  if (show && !was) {
    A(cta, [{ transform: 'translateY(24px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: T.enter, easing: EO });
  }
  if (!show && was) A(gb, [{ transform: 'translateY(16px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: T.state, easing: EO });
}

function paintSeats() {
  const size = phone() ? 30 : 36, ppl = people().filter((p) => p.online);
  const host = st.room?.members.find((m) => m.host), mine = !inRoom() || iHost();
  for (const el of $$('.gs:not(.is-under, .is-over)', gamesBox)) {
    const gc = Number($('.gbody', gamesBox).style.getPropertyValue('--gc')) || 1;
    const id = el.dataset.g as GameId, box = $('.seats', el), gw = st.game ? gamesW() : (gamesW() - (gc - 1) * L.pg) / gc;
    // поруч з пігулкою «Запускає <нік>» місць менше: пігулка не наїжджає на фішки
    const maxSeats = (phone() ? (L.W < 360 ? 4 : 5) : (gw < 420 ? 5 : 6)) - (mine ? 0 : phone() || gw < 420 ? 3 : 2);
    // гра «скоро»: місць стільки, скільки влазить поруч зі «Скоро», без «+N» (сідати ще нікуди)
    const soon = el.classList.contains('is-soon'), fitN = Math.floor((gw - 2 * (phone() ? 18 : 24) - (phone() ? 96 : 112) + 7) / (size + 7));
    const k = Math.max(GAMES[id].min, ppl.length), shown = Math.max(0, Math.min(k, soon ? Math.min(maxSeats, fitN) : maxSeats)), rest = !soon && ppl.length > shown ? 1 : 0;
    const lim = shown - rest;
    let h = '';
    // плитка без фішок: хто за столом, видно на плитах людей поруч, скільки треба, у рядку цифр, а внизу обкладинка
    if (st.game) for (let i = 0; i < lim; i++) h += i < ppl.length ? chip(ppl[i].avatar, size, { label: ppl[i].me ? me.name || S.you : ppl[i].name, key: ppl[i].key }) : '<i></i>';
    if (st.game && rest) h += `<em class="num">+${ppl.length - lim}</em>`;
    // за столом місць менше, ніж людей: решта дивиться (у кімнаті гра сама розсаджує перших max)
    const watch = GAMES[id].spectators && inRoom() && st.game ? ppl.length - GAMES[id].max : 0;
    if (watch > 0) h += `<em class="watch num" role="img" aria-label="${S.watching(watch)}"><i class="i i-eye" aria-hidden="true"></i>${watch}</em>`;
    if (box.dataset.sig === h) continue;
    const had = new Set($$('.av', box).map((a) => a.dataset.key));
    box.dataset.sig = h;
    box.innerHTML = h;
    for (const a of $$('.av', box)) if (!had.has(a.dataset.key)) pop(a);
  }
  // «Усі ігри» у кімнаті лише в того, хто керує: решта бачить спільну гру
  for (const b of $$('.gall', gamesBox)) b.hidden = inRoom() && !iHost();
  for (const el of $$('.gs:not(.is-soon)', gamesBox)) {
    const id = el.dataset.g as GameId;
    // у кімнаті гру запускає той, хто керує: решта бачить «Запускає <нік>», пігулка веде в кімнату
    // партія цієї гри вже йде: у всіх «Повернутися» веде в неї (раніше гість бачив «Запускає <нік>» посеред гри)
    const playing = inRoom() && st.room!.game === id;
    const by = $('.by', el);
    by.hidden = mine || playing;
    $('.go', el).hidden = !mine && !playing;
    if (!mine && !playing && host && !el.hidden) {
      nameInto($('.by-n', by), host.name);
      by.setAttribute('aria-label', `${S.startsBy} ${host.name}`);
      // довгий нік: пігулка бере все місце поруч з фішками, далі кегль меншає (до 12); не влазить і так: два рядки,
      // корона й «Запускає» над ніком, і нік знову крупніший (до 15, не менше 12). Лише тоді нік скорочується.
      // Ширину напису міряє полотно, а не сама пігулка: її кегль міняється з переходом, і посеред нього вимір був би старим
      // Ширина ряду теж з розкладки (плита гри мінус поля), бо сама плита посеред перебудови ще старої ширини
      const room = gamesW() - 2 * (phone() ? 18 : 24) - $('.seats', el).offsetWidth - 10, fixed = 64;   // поля, корона й проміжки не меншають разом з кеглем
      const nw = textW(host.name, 15, 700) * 1.03 + 2, text = textW(S.startsBy, 15) * 1.03 + nw, fit = (w: number, x: number) => Math.max(12, Math.min(15, Math.floor((15 * w * 10) / x) / 10));
      // полотно міряє на кілька відсотків вужче, ніж браузер малює дробовий кегль, звідси запас 3%
      const two = room > fixed && fixed + (text * 12) / 15 > room, pad = 30;   // у два рядки ліворуч і праворуч лише поля
      let px = room > fixed && fixed + text > room ? fit(room - fixed, text) : 15;
      if (two) px = fit(room - pad, nw);
      by.classList.toggle('is-2', two);
      by.style.fontSize = px < 15 ? `${px}px` : '';
    }
    // «Грати»: поза кімнатою створює її; у кімнаті, коли людей мало, на значку скільки бракує, а натиск веде в кімнату
    const go = $('.go', el), need = GAMES[id].min - ppl.length, off = inRoom() && need > 0 && !playing;
    const was = go.classList.contains('is-short');
    go.classList.toggle('is-short', off);
    go.classList.toggle('is-live', playing);
    text($('.go-t', go), playing ? S.goBack : S.play);
    let badge = go.querySelector('.need');
    if (off) {
      if (!badge) $('span', go).append(badge = Object.assign(document.createElement('i'), { className: 'need num' }));
      text(badge, S.need(need));
      go.setAttribute('aria-label', `${S.play}, ${S.needAria(need)}`);
    } else {
      badge?.remove();
      go.removeAttribute('aria-label');
      if (was) bump($('span', go), 5);
    }
  }
}

// ---------- шапка ----------
/** Вбудовані браузери месенджерів: Google там вхід блокує (disallowed_useragent), тож кнопку не показуємо. */
const IN_APP = /FBAN|FBAV|Instagram|Line\/|Telegram|; wv\)|MicroMessenger/.test(navigator.userAgent);
function paintTop() {
  const r = $('#topR'), name = cleanText(me.name);
  const sig = `${name}|${me.avatar.c}${me.avatar.s}${me.avatar.p}|${phone()}|${st.auth}`;
  if (r.dataset.sig === sig) return;
  r.dataset.sig = sig;
  // вхід Google лише гостю і лише коли його налаштовано; повертає туди ж, де людина була
  r.innerHTML = (st.auth === 'guest' && !IN_APP ? `<a class="bt" href="/auth/google?next=%2F">${googleMark()}${phone() ? S.google : S.signInGoogle}</a>` : '') + `<button class="meb${name && !phone() ? '' : ' is-bare'}" type="button" data-act="acct" aria-label="${S.profile}" aria-haspopup="dialog">` +
    `${name && !phone() ? `<span></span>` : ''}${chip(me.avatar, phone() ? 34 : name ? 30 : 38)}</button>`;
  const span = r.querySelector('.meb > span');
  if (span) span.textContent = name;
}

function repaintMe(spin = false) {
  const el = $$('.ps', peopleBox).find((x) => x.dataset.k === 'me');
  if (el) paintPlate(el, people()[0]);
  if (el && spin && !isSolo()) A($('.ps-g svg', el), [{ transform: 'scale(.7) rotate(-20deg)', opacity: 0.3 }, { transform: 'none', opacity: 1 }], { duration: T.state, easing: EO });
  paintTop();
  paintSeats();
  for (const pv of previews.values()) pv.repaintMe();
  if (sheetOpen()) paintSheet();
}

// ---------- розкладка ----------
/** Розкладка й стеля плит: усі люди, якщо влазять не вужчими за мінімум, інакше стільки, скільки влазить, і плита «+N». */
function plan() {
  const n = people().length;
  L = layout(n, inRoom());
  shown = n;
  // не влазять: показуємо v людей і картку «+N»
  for (let v = n - 1; !L.fit && v >= 1; v--) { L = layout(v + 1, inRoom()); shown = v; }
}
/** Ширина блоку ігор з розкладки, а не з DOM: посеред руху колонок DOM ще показує стару. */
const gamesW = () => (L.side ? L.Aw - L.Lw - L.gap : L.Aw);
const prevRoot = new Map<string, string>();
let prevGridKey = '', prevPeopleKey = '';
function setRootVar(k: string, v: string) {
  if (prevRoot.get(k) === v) return;
  prevRoot.set(k, v);
  document.documentElement.style.setProperty(k, v);
}
function applyLayout() {
  endSwap();
  const wide = L.side;
  const b = document.body;
  if (b.dataset.m !== L.M) b.dataset.m = L.M;
  b.classList.toggle('is-land', !!L.land);
  b.classList.toggle('is-side', wide);
  for (const [k, v] of Object.entries({ pad: L.pad, gap: L.gap, pg: L.pg, top: L.top, H: L.H, GB: L.GB })) setRootVar(`--${k}`, `${v}px`);
  // області з розкладки глядача (blocks.ts), розміри з layout.ts
  const g = grid(lay, wide), ss = stage.style, fr = 'minmax(0,1fr)';
  const cols = g.cols.map((c) => (c === 'left' ? `${L.Lw}px` : fr)).join(' ');
  const rows = g.rows.map((r) => (r === 'invite' ? `${L.SH}px` : wide ? fr : 'auto')).join(' ');
  const gk = `${g.areas}|${cols}|${rows}`;
  if (gk !== prevGridKey) {
    prevGridKey = gk;
    ss.gridTemplateAreas = g.areas;
    ss.gridTemplateColumns = cols;
    ss.gridTemplateRows = rows;
  }
  // картки всі високі й однакові: нік угорі (свій правиться на місці), знак по центру
  const pk = `${L.th}|${L.tw}`;
  if (pk !== prevPeopleKey) {
    prevPeopleKey = pk;
    peopleBox.style.setProperty('--H', `${L.th}px`);
    peopleBox.style.setProperty('--pw', `${L.tw}px`);
  }
  peopleBox.classList.toggle('is-row1', L.rows === 1);
  // сам: мій знак плакатом і справжнє поле ніка; поруч з іграми (is-poster) поле під знаком, рядами воно праворуч від нього
  peopleBox.classList.toggle('is-solo', isSolo());
  peopleBox.classList.toggle('is-poster', isSolo() && L.side);
  for (const el of $$('.ps, .pm', peopleBox)) el.classList.add('is-flat');
  for (const el of $$('.ps:not(.is-gone)', peopleBox)) if (el.dataset.k === 'me') fitMe(el); else fitName(el, $('.ps-name', el).dataset.n ?? '');
  // смуга коду: напис на кнопці посилання лише коли смуга досить широка (або стовпчиком на телефоні)
  document.getElementById('slot')?.classList.toggle('is-lbl', L.M === 'phone' || (wide ? L.Lw : L.Aw) >= 700);
  // ігри: одна вибрана на весь блок або всі плитками в тому самому блоці (рядками, від чотирьох у дві колонки)
  const slabs = $$('.gs:not(.is-under)', gamesBox), body = $('.gbody', gamesBox), one = st.game;
  body.classList.toggle('is-one', !!one);
  body.classList.toggle('is-all', !one);
  body.classList.toggle('is-many', slabs.length >= 4);
  // усі ігри: до трьох плиток стовпчиком, від чотирьох дві колонки на будь-якій ширині (обкладинка на всю плиту, чотири гри на екрані),
  // а коли ігор багато й місця досить, три; блок росте вниз разом зі сторінкою
  body.style.setProperty('--gc', String(ORDER.length > 6 && gamesW() >= 960 ? 3 : ORDER.length > 3 ? 2 : 1));
  b.classList.toggle('is-allg', !one);
  for (const el of slabs) {
    el.hidden = !!one && el.dataset.g !== one;
    el.classList.toggle('is-tile', !one);
    el.classList.toggle('is-big', !!one && L.side && gamesW() >= 1000);
    paintFilm(el, !one);
  }
  // спершу віконце прев’ю видимої гри бере свою висоту, потім обкладинка підганяється під те, що лишилось
  if (one) ensurePreview(one)?.fit();
  fitFans();
}
/** Плівка вечора під плитою гри (прототип zrist-v2, stripesHtml): рядок кольорів переможців на кожну партію вечора, в акаунта зверху
 *  смуга рейтингу серед друзів. Плівка стає гранню плити й росте до стелі; лице над нею коротшає, прев’ю потім підганяється (fit).
 *  Лише на плитах на весь зріст: у сітці 3+ ігор плита мала, і смуги лише з’їдали б її (council neon). */
const ROW = { phone: 6, wide: 8 }, CAP = { phone: 4, wide: 5 };
function paintFilm(el: HTMLElement, many: boolean) {
  const box = el.querySelector<HTMLElement>('.wins');
  if (!box) return;
  const f = many ? undefined : st.film[el.dataset.g as GameId], ph = phone();
  const rows = [...(f?.rows ?? []).map((r) => r.map((c) => `<b data-c="${c}"></b>`).join('')),
    ...(f?.band ? [f.band.map((x) => `<b data-c="${x.c}" style="flex-grow:${x.n}"></b>`).join('')] : [])];
  const shown = rows.slice(-(ph ? CAP.phone : CAP.wide)), sig = shown.join('|');
  el.classList.toggle('has-wins', shown.length > 0);
  el.style.setProperty('--e', shown.length ? `${Math.max(ph ? 3 : 4, shown.length * (ph ? ROW.phone : ROW.wide))}px` : '');
  el.style.setProperty('--fr', shown.length ? String(shown.length) : '');
  if (box.dataset.sig === sig) return;
  const had = box.childElementCount;
  box.dataset.sig = sig;
  // рядки знизу вгору від найдавнішої (column-reverse): свіжа партія сідає нагору стосу
  box.innerHTML = shown.map((r, i) => `<i${f?.band && i === shown.length - 1 ? ' class="is-band"' : ''}>${r}</i>`).join('');
  const fresh = f?.band ? box.children[box.childElementCount - 2] : box.lastElementChild;
  if (had && shown.length > had && fresh) A(fresh, [{ transform: 'scaleX(0)' }, { transform: 'none' }], { duration: T.enter, easing: EO, delay: 80 });
}
/** Обкладинка на плитці w×h: [масштаб, центр x, центр y]. Передня картка (150×200) на дві третини ширини, на вузькій плитці майже
 *  на всю, зрізана правим і нижнім краєм. Верх під назвою, а коли картка заходить під цифри, то під ними. fs: кегль назви, top: її
 *  верх, meta і metaR: низ і правий край цифр під назвою у два рядки (назва в один рядок обкладинку не зсуває: вони на одній лінії). */
function tileFan(w: number, h: number, fs: number, top: number, meta: number, metaR: number): [number, number, number] {
  // вузька плитка: картка майже на всю ширину, але зсунута праворуч настільки, щоб слово на лівій бічній не різав край (122k)
  const at = (y: number, dy: number): [number, number, number] => {
    const k = Math.max(0.6, Math.min((h - y) / 144, Math.max(w * 0.667 / 150, Math.min((w + 14) / 197, 1.3))));
    return [k, Math.max(122 * k + 4, Math.min(w * 0.71, w - 68 * k)), y + dy * k];
  };
  const t = at(top + 2.08 * fs, 108);
  return t[1] - 86 * t[0] > metaR + 6 ? t : at(meta, 116);
}
function fitFans() {
  // clientWidth/clientHeight не залежать від CSS scale: читаємо всі видимі обкладинки одним пакетом, потім пишемо стилі
  const fans = $$('.gs:not([hidden]) .hfan', gamesBox);
  const dims = fans.map((f) => {
    const w = f.clientWidth, h = f.clientHeight;
    if (!w || !h) return [f, h, 0, ''] as const;
    if (f.closest('.is-big')) {
      // дуже широка плита: обкладинка плакатом праворуч, під кнопкою «Усі ігри», зрізана низом; хід гри ліворуч
      const k = Math.min((h - 104) / 180, (w * 0.42) / 150);
      return [f, h, k, `${(w * 0.26).toFixed(1)}px ${(104 + 114 * k - h / 2).toFixed(1)}px`] as const;
    }
    if (!f.closest('.is-tile')) return [f, h, Math.min(2, w / 320, h / 250), ''] as const;
    const n = $('.gs-n', f.parentElement!), m = n.nextElementSibling as HTMLElement, last = m.children[1] as HTMLElement;
    const fs = parseFloat(getComputedStyle(n).fontSize), two = Math.max(0, 2.08 * fs - n.offsetHeight);
    const [k, x, y] = tileFan(w, h, fs, n.offsetTop, m.offsetTop + m.offsetHeight + two, last.offsetLeft + last.offsetWidth);
    return [f, h, k, `${(x - w / 2).toFixed(1)}px ${(y - h / 2).toFixed(1)}px`] as const;
  });
  for (const [f, h, k, at] of dims) {
    f.style.visibility = h < 90 ? 'hidden' : '';
    f.style.scale = k ? k.toFixed(3) : '';
    f.style.translate = at;
    f.style.setProperty('--k', (k || 1).toFixed(3));
  }
}

/** Поки колонки їдуть, обкладинка й віконце прев’ю підганяються щокадру, а не стрибком наприкінці. */
let settling = 0;
function settle(ms: number) {
  const end = performance.now() + ms;
  cancelAnimationFrame(settling);
  const step = () => {
    if (st.game) previews.get(st.game)?.fit();
    fitFans();
    if (performance.now() < end) settling = requestAnimationFrame(step);
  };
  settling = requestAnimationFrame(step);
}
const MOVE = 280;
/** Мій знак до зміни складу: плакат і картка це та сама річ. */
type Mine = { solo: boolean; card: DOMRect; sign: DOMRect };
type Snap = { mine: Mine | null; M: Layout['M']; side: boolean; rows: number; cols: string; blocks: Map<HTMLElement, DOMRect>; cards: Map<HTMLElement, DOMRect> };
const myPlate = () => $$('.ps:not(.is-gone)', peopleBox).find((x) => x.dataset.k === 'me');
function mineNow(): Mine | null {
  const el = myPlate();
  return el ? { solo: peopleBox.classList.contains('is-solo'), card: el.getBoundingClientRect(), sign: $('.ps-g svg:not(.is-old)', el).getBoundingClientRect() } : null;
}
/** Прийшов друг: мій знак одним рухом стискається з плаката на картку, нік стає підписом угорі. Лишився сам: знак виростає назад,
 *  поле заходить знизу. */
function moveSign(was: Mine | null) {
  const el = myPlate(), now = mineNow();
  if (!el || !was || !now || was.solo === now.solo) return;
  const c = (a: DOMRect, b: DOMRect) => [a.left + a.width / 2 - b.left - b.width / 2, a.top + a.height / 2 - b.top - b.height / 2];
  const [ax, ay] = c(was.sign, was.card), [bx, by] = c(now.sign, now.card), o = { duration: MOVE + 80, easing: EO };
  A($('.ps-g svg:not(.is-old)', el), [{ translate: `${ax - bx}px ${ay - by}px`, scale: String(was.sign.width / now.sign.width) }, { translate: '0 0', scale: '1' }], o);
  if (now.solo) A($('.nick', el), [{ translate: '0 160%' }, { translate: '0 0' }], o);
  else A($('.nick-l', el), [{ translate: '0 -200%' }, { translate: '0 0' }], o);
}
const snap = (): Snap => ({
  mine: mineNow(),
  M: L.M, side: L.side, rows: L.rows, cols: getComputedStyle(stage).gridTemplateColumns,
  blocks: new Map($$(':scope > [data-b]', stage).map((el) => [el, el.getBoundingClientRect()])),
  cards: new Map($$(':scope > .sl:not(.is-gone)', peopleBox).map((el) => [el, el.getBoundingClientRect()])),
});
/** Склад компанії змінився (друг зайшов чи пішов, я вийшов з кімнати). Поки картки лишаються в один ряд, це один плавний рух:
 *  нова картка виростає завширшки з нуля, сусіди посуваються, колонка людей росте, а гра вужчає (ширини їдуть самою розкладкою,
 *  бо масштаб розтягнув би знаки й написи). Той, хто йде, так само згортається. Коли ряд ламається (два ряди, інша розкладка),
 *  блоки й картки доїжджають на нові місця зсувом, нові картки виростають з точки, ті, що йдуть, у неї згортаються. */
function movePeople(was: Snap, fresh: HTMLElement[], gone: HTMLElement[]) {
  const done = (el: HTMLElement, a: Animation | null) => { if (a) a.finished.then(() => el.remove(), () => el.remove()); else el.remove(); };
  const grow = was.M === L.M && was.side === L.side && was.rows === 1 && L.rows === 1;
  const o = { duration: MOVE, easing: EO }, pg = `${-L.pg}px`;
  if (grow) {
    const cols = getComputedStyle(stage).gridTemplateColumns;
    if (cols !== was.cols) A(stage, [{ gridTemplateColumns: was.cols }, { gridTemplateColumns: cols }], o);
    for (const el of fresh) A(el, [{ flexGrow: 0, marginInlineStart: pg }, { flexGrow: 1, marginInlineStart: '0px' }], o);
    for (const el of gone) done(el, A(el, [{ flexGrow: 1, marginInlineStart: '0px' }, { flexGrow: 0, marginInlineStart: pg }], { ...o, fill: 'forwards' }));
    if (!L.side) flip(was.blocks);
    settle(MOVE + 40);
    return;
  }
  flip(was.blocks);
  flip(was.cards);
  for (const el of fresh) A(el, [{ transform: 'scale(0)' }, { transform: 'none' }], o);
  for (const el of gone) done(el, A(el, [{ transform: 'none' }, { transform: 'scale(0)' }], { duration: 200, easing: EIN, fill: 'forwards' }));
}
/** Елементи доїжджають зі старих місць на нові (лише transform). */
function flip(was: Map<HTMLElement, DOMRect>, ms = MOVE) {
  for (const [el, a] of was) {
    if (!el.isConnected || el.classList.contains('is-gone')) continue;
    const r = el.getBoundingClientRect(), dx = a.left - r.left, dy = a.top - r.top;
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) A(el, [{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: ms, easing: EO });
  }
}

let mode = '';
function paintAll(anim = false) {
  const was = anim && L && !still() ? snap() : null;
  plan();
  const { fresh, gone } = syncPeople(!!was);
  // ряд ламається: ті, що йдуть, лишаються на старому місці поверх ряду й місця в ньому вже не займають
  if (was && gone.length && !(was.M === L.M && was.side === L.side && was.rows === 1 && L.rows === 1)) {
    const box = peopleBox.getBoundingClientRect();
    for (const el of gone) {
      const r = was.cards.get(el);
      if (r) el.style.cssText = `position:absolute;left:${r.left - box.left}px;top:${r.top - box.top}px;width:${r.width}px;height:${r.height}px`;
    }
  }
  applyLayout();
  if (mode && (mode === 'phone') !== (L.M === 'phone')) { buildGames(); applyLayout(); }   // телефон і ширше: плити ігор інші
  mode = L.M;
  paintSeats();
  paintChamps();
  paintTop();
  if (was && (fresh.length || gone.length)) { movePeople(was, fresh, gone); moveSign(was.mine); }
}

// ---------- чемпіони на плитках і рейтинг (home-final PR 2) ----------
/** Фішка чемпіона замість значка гри: в акаунта лідер серед мене й друзів, у гостя переможці вечора. Понад дві числом. */
function paintChamps() {
  for (const el of $$('.gs', gamesBox)) {
    const id = el.dataset.g as GameId, c = st.champs[id], b = el.querySelector<HTMLElement>('.champ');
    if (!b) continue;
    b.hidden = !c?.length;
    if (!c?.length) continue;
    const size = phone() ? 30 : 36, sig = JSON.stringify([c, size]);
    if (b.dataset.sig === sig) continue;
    const fresh = !b.dataset.sig;
    b.dataset.sig = sig;
    $('.cc', b).innerHTML = c.slice(0, 2).map((x) => chip(x.avatar, size, { me: x.me })).join('') + (c.length > 2 ? `<em class="num">+${c.length - 2}</em>` : '');
    text($('b', b), String(c[0].wins));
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
  // профіль і створення кімнати летять паралельно (sid уже в cookie з GET /), а не двома послідовними запитами
  void push();
  let err: string = S.roomFailed;
  try {
    const r = await fetch('/api/rooms', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: game ? JSON.stringify({ game }) : '', signal: AbortSignal.timeout(8000),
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

let leaving = false, leaveTimer: ReturnType<typeof setTimeout> | undefined;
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
  st.game = null;   // поза кімнатою знову всі ігри, як з холодного завантаження
  paintAll(true);
  if (st.done) for (const id of previews.keys()) previewDone(id, true);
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

// ---------- одна гра ↔ усі ігри: тапнута плитка сама виростає в плиту й назад ----------
/** Рух, що триває: зняти його сліди й стати в кінцевий стан. Кличуть нова зміна, розкладка й вихід зі сторінки. */
let swap: { end: () => void; done: Promise<unknown> } | null = null;
function endSwap() {
  const s = swap;
  swap = null;
  s?.end();
}
/** Те, що переїжджає між плиткою й плитою, у вікні: лице, обкладинка (центр, масштаб, нахил), назва й цифри (верхній лівий кут, кегль). */
type Spot = { f: DOMRect; a: [number, number, number, string]; n: [number, number, number]; m: [number, number, number] };
function spot(el: HTMLElement): Spot {
  const fan = $('.hfan', el), a = fan.getBoundingClientRect(), cs = getComputedStyle(fan);
  const at = (x: HTMLElement): [number, number, number] => { const r = x.getBoundingClientRect(); return [r.left, r.top, parseFloat(getComputedStyle(x).fontSize)]; };
  return { f: $('.sl-f', el).getBoundingClientRect(), a: [a.left + a.width / 2, a.top + a.height / 2, parseFloat(cs.scale) || 1, cs.rotate === 'none' ? '0deg' : cs.rotate], n: at($('.gs-n', el)), m: at($('.hmeta', el)) };
}
/** Кладе плиту гри чи сусіда на місце r поверх сітки (b: сам блок): сітка під ним уже інша. */
function pin(el: HTMLElement, r: DOMRect, b: DOMRect, cls: string) {
  el.hidden = false;
  el.classList.add(cls);
  for (const [k, v] of Object.entries({ left: r.left - b.left, top: r.top - b.top, width: r.width, height: r.height })) el.style.setProperty(k, `${v}px`);
}
function unpin(el: HTMLElement) {
  el.classList.remove('is-under', 'is-over');
  for (const k of ['left', 'top', 'width', 'height']) el.style.removeProperty(k);
}
const PIN = [{ outlineOffset: '0px' }, { outlineOffset: '1px' }];
const GROW = 420, FOLD = 300, MORPH = 'cubic-bezier(.3,.1,.15,1)';
/** Плита el між плиткою t і собою n: лице й грань відкриваються вікном (clip-path), обкладинка, назва й цифри їдуть ті самі, низ із ходом
 *  гри виїжджає з-за краю плити. open: з плитки в плиту, інакше навпаки. */
function morph(el: HTMLElement, t: Spot, n: Spot, open: boolean): (Animation | null)[] {
  const o = { duration: open ? GROW : FOLD, easing: open ? MORPH : EIO, fill: 'both' } as const;
  // outlineOffset тримає рух у головному потоці: transform на композиторі випереджав би clip-path на кадр-два, і вікно різало б назву
  const run = (x: Element | null, tile: Keyframe, full: Keyframe, more: KeyframeAnimationOptions = {}) => A(x, open ? [{ ...tile, ...PIN[0] }, { ...full, ...PIN[1] }] : [{ ...full, ...PIN[0] }, { ...tile, ...PIN[1] }], { ...o, ...more });
  const clip = { clipPath: `inset(${t.f.top - n.f.top}px ${n.f.right - t.f.right}px ${n.f.bottom - t.f.bottom}px ${t.f.left - n.f.left}px round var(--r))` }, all = { clipPath: 'inset(0px 0px 0px 0px round var(--r))' };
  const text = (x: HTMLElement, a: number[], b: number[]) => run(x, { transformOrigin: '0 0', transform: `translate(${a[0] - b[0]}px,${a[1] - b[1]}px) scale(${a[2] / b[2]})` }, { transformOrigin: '0 0', transform: 'none' });
  const fan = $('.hfan', el), at = getComputedStyle(fan).translate, [x0, y0] = (at === 'none' ? '0 0' : at).split(' ').map(parseFloat);
  const low = $$(':scope > .well, :scope > .gs-b:not([hidden]), :scope > .wcta:not([hidden])', $('.sl-f', el)), floor = n.f.bottom - Math.min(n.f.bottom, ...low.map((x) => x.getBoundingClientRect().top));
  return [
    run($('.sl-f', el), clip, all),
    run(el, clip, all, { pseudoElement: '::before' }),
    run($('.wins', el), clip, all),
    run(fan, { translate: `${x0 + t.a[0] - n.a[0]}px ${(y0 || 0) + t.a[1] - n.a[1]}px`, scale: String(t.a[2]), rotate: t.a[3] }, { translate: `${x0}px ${y0 || 0}px`, scale: String(n.a[2]), rotate: n.a[3] }),
    text($('.gs-n', el), t.n, n.n),
    text($('.hmeta', el), t.m, n.m),
    run(el.querySelector('.hrules'), { clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }, open ? { duration: 120, delay: 200 } : { duration: 60 }),
    run($('.gs-r', el), { translate: '0 -160%' }, { translate: '0 0' }, open ? { duration: 280, delay: 140, easing: EO } : { duration: 160, easing: EIN }),
    ...low.map((x, i) => run(x, { translate: `0 ${floor + 12}px` }, { translate: '0 0' }, open ? { duration: 340, delay: 90 + i * 40, easing: EO } : { duration: 180, easing: EIN })),
  ];
}
/** Плитка вибраної гри, поки на екрані інша гра (гість за ведучим): розкладка на мить стає плитками й назад, усе до першого кадру. */
function tileSpot(id: GameId): Spot {
  const now = st.game;
  st.game = null;
  applyLayout();
  const t = spot($(`.gs[data-g="${id}"]`, gamesBox));
  st.game = now;
  return t;
}
function switchGames(id: GameId | null, tapped = false) {
  if (st.game === id) return;
  endSwap();
  const from = st.game, body = $('.gbody', gamesBox), hero = $(`.gs[data-g="${id ?? from}"]`, gamesBox), y0 = scrollY;
  const focus = () => $(id ? '.gall' : '.gs-open', hero).focus({ preventScroll: true });
  if (still() || document.hidden) {
    st.game = id;
    applyLayout();
    paintSeats();
    focus();
    if (tapped) reveal(id);   // лише свій тап: зміна гри хостом не крутить сторінку гостя
    return;
  }
  const under = $$('.gs:not([hidden])', body).filter((x) => x !== hero), rects = under.map((x) => x.getBoundingClientRect()), box = body.getBoundingClientRect();
  let as: (Animation | null)[], hole: HTMLElement | null = null;
  body.classList.add('is-swap');   // нахил обкладинки міряємо в кінцевому стані, а не посеред CSS-переходу наведення
  if (id) {
    // сусіди (чи плита попередньої гри) стоять, де стояли, і плита просто накриває їх
    const t = from ? tileSpot(id) : spot(hero);
    under.forEach((x, i) => {
      if (from) { x.classList.remove('is-tile'); x.classList.toggle('is-big', L.side && gamesW() >= 1000); paintFilm(x, false); }
      pin(x, rects[i], box, 'is-under');
      x.inert = true;
    });
    st.game = id;
    swap = null;
    applyLayout();
    paintSeats();
    if (tapped) reveal(id);
    const n = spot(hero), dy = scrollY - y0, up = (r: DOMRect) => new DOMRect(r.left, r.top - dy, r.width, r.height);
    as = morph(hero, { f: up(t.f), a: [t.a[0], t.a[1] - dy, t.a[2], t.a[3]], n: [t.n[0], t.n[1] - dy, t.n[2]], m: [t.m[0], t.m[1] - dy, t.m[2]] }, n, true);
    // плита лягає: лице на 2 px у грань
    as.push(A($('.sl-f', hero), [{ translate: '0 0' }, { translate: '0 2px', offset: 0.4 }, { translate: '0 0' }], { duration: 160, delay: GROW - 60, easing: EO }));
  } else {
    // плитки вже на місцях, а плита ще лежить поверх і складається у свою; місце в сітці тримає hole
    const r = hero.getBoundingClientRect();
    st.game = null;
    applyLayout();
    const t = spot(hero);
    hole = document.createElement('button');
    hole.className = 'gs-hole';
    hole.dataset.act = 'open';
    hole.dataset.g = hero.dataset.g;
    hole.tabIndex = -1;
    hole.setAttribute('aria-hidden', 'true');
    hero.before(hole);
    hero.classList.remove('is-tile');
    hero.classList.toggle('is-big', L.side && gamesW() >= 1000);
    paintFilm(hero, false);
    pin(hero, r, box, 'is-over');
    fitFans();
    paintSeats();
    as = morph(hero, t, spot(hero), false);
  }
  // телефон: сторінку докручено одразу, а доїжджає вона тим самим рухом, що й плита
  const dy = scrollY - y0;
  if (dy) for (const x of [$('.top'), stage]) as.push(A(x, [{ translate: `0 ${dy}px`, ...PIN[0] }, { translate: '0 0', ...PIN[1] }], { duration: id ? GROW : FOLD, easing: id ? MORPH : EIO }));
  if (id) focus();
  const live = as.filter((a) => !!a), thaw = () => { void getComputedStyle($('.hfan', hero)).rotate; body.classList.remove('is-swap'); };
  const me = {
    end() {
      for (const a of live) a.cancel();
      for (const x of under) { unpin(x); x.inert = false; if (id) x.hidden = true; }
      if (!hole) return thaw();
      const back = document.activeElement !== document.body && hero.contains(document.activeElement);
      hole.remove();
      unpin(hero);
      hero.classList.remove('is-big');
      hero.classList.add('is-tile');
      paintFilm(hero, true);
      fitFans();
      paintSeats();
      if (back) focus();
      thaw();
    },
    done: Promise.allSettled(live.map((a) => a.finished)),
  };
  swap = me;
  void me.done.then(() => { if (swap === me) endSwap(); });
}
/** Телефон: низ плити з «Грати» стає в кадр, але верх із назвою не йде за край. Прокрутка миттєва: рух веде switchGames. */
function reveal(id: GameId | null) {
  if (!id || !phone()) return;
  const r = $(`.gs[data-g="${id}"]`, gamesBox).getBoundingClientRect(), by = Math.min(r.bottom - innerHeight + 16, r.top - 12);
  if (by > 0) scrollBy({ top: by, behavior: 'instant' });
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
  if (act === 'go' || act === 'open' || act === 'play-friends') sfx('wood');   // натиск на плиту гри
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
      needNick(() => holdDown(a, createRoom()));
    }
  } else if (act === 'play-friends') needNick(() => holdDown(a, createRoom(a.dataset.g as GameId)));
  else if (act === 'go') {
    const id = a.dataset.g as GameId;
    if (!inRoom()) return needNick(() => holdDown(a, createRoom(id)));
    // людей бракує: «Грати» веде в кімнату, де кличуть друзів (раніше лише здригалась, і з головної не було дороги назад)
    if (a.classList.contains('is-short') || a.classList.contains('is-live')) return holdDown(a, go(`/r/${st.room!.id}`));
    holdDown(a, play(id));
  } else if (act === 'back') holdDown(a, go(`/r/${st.room!.id}`));
  else if (act === 'copy') void copyLink();
  else if (act === 'leave') {
    // перший тап питає «Так, вийти», другий виходить; сам питання знімається за 4 с
    if (!st.leaveAsk) {
      st.leaveAsk = true;
      paintSlot();
      clearTimeout(leaveTimer);
      leaveTimer = setTimeout(() => { st.leaveAsk = false; paintSlot(); }, 4000);
    } else { st.leaveAsk = false; clearTimeout(leaveTimer); void leaveRoom(); }
  } else if (act === 'all') openAll(a.closest<HTMLElement>('.ps')?.dataset.k);
  else if (act === 'acct') openSheet(a);
  else if (act === 'rate') {
    const id = a.dataset.g as GameId;
    if (st.pop === id) closePop(); else void openPop(id, a);
  }
  else if (act === 'soon') bump(a, 8);
  else if (act === 'open' || act === 'games') {
    // у кімнаті гру обирає лише той, хто керує, і вибір одразу спільний; решта бачить обрану, без плиток
    if (inRoom() && !iHost()) return;
    const id = act === 'open' ? a.dataset.g as GameId : null;
    // кадр дотику зайнятий втиском і пробудженням звуку, плита починає рости з наступного
    requestAnimationFrame(() => switchGames(id, true));
    if (id && inRoom()) void pickGame(id);
  }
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
// Палець уже на плитці: хід гри будується зараз, а не в кадрі, з якого плита починає рости
document.addEventListener('pointerdown', (e) => {
  const a = (e.target as Element).closest<HTMLElement>('.gs-open');
  if (a) ensurePreview(a.dataset.g as GameId);
}, { passive: true });
document.addEventListener('input', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id === 'nick') {
    const v = clipNick(t.value);
    if (v !== t.value) t.value = v;
    me.name = v;
    changed();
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
/** Від чого залежить розкладка: телефон лише від ширини (layout.ts), тож адресний рядок і клавіатура нічого не перемальовують і руху не рвуть. */
const sizeKey = () => `${document.documentElement.clientWidth}${phone() ? '' : `x${innerHeight}`}`;
addEventListener('resize', () => {
  clearTimeout(rz);
  rz = setTimeout(() => {
    if (sizeKey() !== sized) { resetSafeX(); paintAll(); sized = sizeKey(); }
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
/** У кімнаті плита гри показує спільну гру: у решти завжди, у того, хто керує, коли він не гортає всі ігри. */
function followPick() {
  const r = st.room;
  if (!r || picking || (iHost() && st.game === null) || st.game === r.pick) return;
  switchGames(r.pick);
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
  const request = ++refreshId;
  try {
    const reply = await fetch('/api/boot', { signal: AbortSignal.timeout(8000) });
    if (!reply.ok) throw new Error('boot');
    const b = await reply.json() as IndexBoot, wasRoom = !!st.room;
    if (request !== refreshId) return;
    // свій вибір гри повертається свіжим boot ще посеред руху: зміна кімнати стає на екран, щойно плита лягла
    if (swap) { await swap.done; if (request !== refreshId) return; }
    retryBoot = false;
    const sig = (x: Pick<IndexBoot, 'room' | 'auth' | 'champs' | 'film'>) => JSON.stringify([x.room, x.auth, x.champs, x.film]);
    if (sig(b) === sig(st)) return;
    st.room = b.room;
    st.auth = b.auth ?? 'off';
    st.champs = b.champs ?? {};
    st.film = b.film ?? {};
    // кімнату закрили чи мене прибрали: плита гри повертається до всіх ігор
    if (!st.room && wasRoom) st.game = null;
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
// «назад» з кімнати без bfcache: браузер міг узяти сторінку з кешу історії зі старим boot, свіжий стан одразу, а не за 10 с
if ((performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type === 'back_forward') void refresh(true);
wakeOnGesture();   // звук з першого тапу (audio.ts); синтез вантажиться лише тоді
gone();
buildGames();
paintAll();
sized = sizeKey();
syncLink();
// вхід: плити ігор роздаються з однієї колоди, раз за сесію вкладки (повернення з кімнати без роздачі)
const directRulesMatch = location.pathname.match(/^\/rules\/(\w+)$/);
const directRules: GameId | null = directRulesMatch && isGame(directRulesMatch[1]) ? directRulesMatch[1] : null;
let seen = false;
try { seen = sessionStorage.getItem('kb-in') === '1'; sessionStorage.setItem('kb-in', '1'); } catch { /* приватний режим */ }
const refitNames = () => {
  for (const el of $$('.ps:not(.is-gone)', peopleBox)) if (el.dataset.k === 'me') fitMe(el); else fitName(el, $('.ps-name', el).dataset.n ?? '');
  if (inRoom() && !iHost()) paintSeats();
};
void document.fonts?.ready.then(refitNames);
/** Блоки міняються місцями: розкладка перебудовується, блоки доїжджають на нові місця (лише transform). */
function swapBlocks(a: BlockId, b: BlockId) {
  const was = new Map($$(':scope > [data-b]', stage).map((el) => [el, el.getBoundingClientRect()]));
  lay = dropped(lay, a, b);
  saveLay(lay);
  paintAll();
  flip(was);
}
setupDrag(stage, { name: (b) => ({ people: S.friends, invite: S.callFriends, games: S.games })[b], swap: swapBlocks });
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
if (!seen && !directRules && !inRoom()) deal();
// після власного фокуса поля коду вище: він не намір
for (const t of ['pointerover', 'pointerdown', 'focusin']) document.addEventListener(t, warmFor, { passive: true });
const idle = (self as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
setTimeout(() => (idle ? idle(warmAudio, { timeout: 1500 }) : warmAudio()), 900);   // після роздачі, як у кімнаті: перший тап не чекає запуску аудіосистеми
// перше відкриття кожної плити будувало її хід і вперше міряло шрифти в тому самому кадрі, що починає рух: робимо це заздалегідь, по одній грі за раз
if (idle) setTimeout(() => {
  const todo = ORDER.filter((id) => !previews.has(id));
  const next = () => {
    const id = todo.shift(), pv = id && !document.hidden && !st.game && ensurePreview(id);
    if (pv) {
      pv.el.style.cssText = 'display:flex;position:absolute;visibility:hidden';
      pv.fit();
      void pv.el.offsetHeight;
      for (const k of ['display', 'position', 'visibility']) pv.el.style.removeProperty(k);
    }
    if (todo.length) idle(next, { timeout: 2000 });
  };
  idle(next, { timeout: 2000 });
}, 1000);
if (cleanText(me.name)) setTimeout(() => warm(st.room?.pick), 1000);   // свій: кімната вже під рукою, хоч би звідки він у неї пішов
/** Коробку відкрито: чотири плити лежать колодою посеред блоку (на телефоні на місці першої), «Кодові імена» зверху, і розлітаються на
 *  свої місця. Непрозорі з першого кадру; моя плита й смуга коду стоять. Тап посеред роздачі одразу відкриває плиту (endSwap). */
function deal() {
  const body = $('.gbody', gamesBox), tiles = $$('.gs:not([hidden])', body), ph = phone();
  if (still() || document.hidden || tiles.length < 2) return;
  const box = (ph ? tiles[0] : body).getBoundingClientRect(), cx = box.left + box.width / 2, cy = box.top + box.height / 2;
  const rects = tiles.map((t) => t.getBoundingClientRect()), tilt = [-6, -2, 2, 5];
  body.classList.add('is-deal');
  const as = tiles.flatMap((t, i) => {
    const r = rects[i], k = 4 * i, o = { delay: 60 + i * 45, duration: 380, easing: SOFT };
    t.style.zIndex = String(tiles.length - i);
    return [
      A(t, [{ translate: `${cx - r.left - r.width / 2 + k}px ${cy - r.top - r.height / 2 + k}px`, rotate: ph ? '0deg' : `${tilt[i % 4]}deg` }, { translate: '0 0', rotate: '0deg' }], o),
      // приземлення: лице на 2 px у грань
      A($('.sl-f', t), [{ translate: '0 0' }, { translate: '0 2px', offset: 0.4 }, { translate: '0 0' }], { delay: o.delay + 150, duration: 180, easing: EO }),
    ];
  }).filter((a) => !!a);
  const me = {
    end() { for (const a of as) a.cancel(); for (const t of tiles) t.style.zIndex = ''; body.classList.remove('is-deal'); },
    done: Promise.allSettled(as.map((a) => a.finished)),
  };
  swap = me;
  void me.done.then(() => { if (swap === me) endSwap(); });
}
