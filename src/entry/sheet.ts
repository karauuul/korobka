// Профіль гостя (прототип home-pitch/zrist-v2, acctHtml): нік, знак, колір, візерунок, звук, вібрація на телефоні.
// На ПК віконце біля фішки в шапці, на телефоні аркуш знизу. Кожна зміна одразу (як на плиті), без «Зберегти».
import { play } from '../shared/audio.ts';
import { COLORS, PATTERNS, SHAPES, type Avatar } from '../shared/avatar.ts';
import { GLYPH } from '../shared/glyph.ts';
import { A, EIN, EO, SPR, still } from '../shared/motion.ts';
import type { Friends, IndexBoot, PastMatch, Person, ProfileUpdate } from '../shared/protocol.ts';
import { GAMES, type GameId, type GameMeta } from '../games/meta.ts';
import { S } from '../shared/strings/index.ts';
import { clipNick } from '../shared/text.ts';
import { chip, googleMark, ic } from './chips.ts';

type Toggle = { get(): boolean; set(v: boolean): void };
type Api = {
  phone(): boolean; me: ProfileUpdate; changed(spin?: boolean): void; sound: Toggle; vibration(): Toggle | null;
  auth(): IndexBoot['auth']; signOut(): Promise<void>;
  /** Чинна кімната цього вечора: посилання, щоб покликати друга, і хто вже там. */
  room(): { url: string; members: string[] } | null;
};
let api: Api;
export const setupSheet = (a: Api) => { api = a; };

const root = document.getElementById('sheetRoot')!;
let opener: HTMLElement | null = null;
export const sheetOpen = () => !!root.querySelector('.panel:not(.is-closing)');

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const toggle = (k: string, label: string, icon: 'sound' | 'vib', on: boolean) =>
  `<button class="tg${on ? ' is-on' : ''}" type="button" data-tg="${k}" role="switch" aria-checked="${on}">${ic(icon, 20)}${label}<i aria-hidden="true"></i></button>`;

function html() {
  const { me } = api, vib = api.vibration();
  return `<i class="grab" aria-hidden="true"></i>` +
    `<div class="ac-h">${chip(me.avatar, 56)}<input class="ac-nick" id="acNick" maxlength="64" placeholder="${S.yourNick}" aria-label="${S.yourNick}" value="${esc(me.name)}" autocomplete="nickname" spellcheck="false" enterkeyhint="done">` +
    `<button class="x" type="button" data-x aria-label="${S.close}">${ic('x', 20, 2.2)}</button></div>` +
    `<div class="pk" role="group" aria-label="${S.avShape}">${SHAPES.map((s) => `<button type="button" data-k="s" data-v="${s}" class="${me.avatar.s === s ? 'is-on' : ''}" aria-pressed="${me.avatar.s === s}" aria-label="${S.shapeNames[s]}"><svg viewBox="0 0 100 100" aria-hidden="true">${GLYPH[s]}</svg></button>`).join('')}</div>` +
    `<div class="pk pk--c" role="group" aria-label="${S.avColor}">${COLORS.map((c) => `<button type="button" data-k="c" data-v="${c}" data-c="${c}" class="${me.avatar.c === c ? 'is-on' : ''}" aria-pressed="${me.avatar.c === c}" aria-label="${S.colorNames[c]}"></button>`).join('')}</div>` +
    `<div class="pk pk--p" role="group" aria-label="${S.avPattern}" data-c="${me.avatar.c}">${PATTERNS.map((p) => `<button type="button" data-k="p" data-v="${p}" class="${me.avatar.p === p ? 'is-on' : ''}" aria-pressed="${me.avatar.p === p}" aria-label="${S.patternNames[p]}"><span${p === 'solid' ? '' : ` data-pat="${p}"`}></span></button>`).join('')}</div>` +
    (api.auth() === 'guest' ? `<div class="ac-s"><a class="gbtn" href="/auth/google?next=%2F">${googleMark()}${S.signInGoogle}</a></div>` : '') +
    (api.auth() === 'account' ? '<div class="ac-s ac-in" id="acFriends" aria-busy="true"></div>' : '') +
    `<div class="ac-s">${toggle('sound', S.sound, 'sound', api.sound.get())}${vib ? toggle('vib', S.vibration, 'vib', vib.get()) : ''}</div>` +
    (api.auth() === 'account' ? `<div class="ac-s ac-in"><div class="ac-g">${googleMark()}${S.google}<button class="bt" type="button" data-out>${S.signOut}</button></div></div>` : '');
}

// ---------- друзі й рейтинг акаунта (product-v3 розділ 2): з GET /api/friends, дії POST /api/friends/{ask,accept} ----------
let friends: Friends | null = null, rateG: GameId | null = null;
const who = (p: Person, tail: string, act = '') =>
  `<div class="fr-r"${act}>${chip(p.avatar, 34)}<span>${esc(p.name)}</span>${tail}</div>`;
const DAY = new Intl.DateTimeFormat('uk', { day: 'numeric', month: 'short' });
/** Своя участь у партії: перемога, місце (гра з місцями), поразка або лише зіграно (гра без переможця). */
const outcome = (m: PastMatch) => (m.won ? S.won : m.place === null ? S.playedOnly : (GAMES[m.game] as GameMeta).result === 'places' ? S.place(m.place) : S.lost);
function friendsHtml(f: Friends) {
  const games = (Object.keys(f.rating) as GameId[]).filter((g) => f.rating[g]?.length);
  if (!rateG || !games.includes(rateG)) rateG = games[0] ?? null;
  const room = api.room();
  // друг на зв’язку: де він; покликати можна лише в чинну кімнату, посиланням (model розділ 2: без сповіщень-запрошень)
  const friend = (p: Friends['friends'][number]) => {
    if (room?.members.includes(p.id)) return `<small class="is-on">${S.friendWithMe}</small>`;
    const on = p.on ? `<small class="is-on">${p.on === 'room' ? S.friendHere : S.friendSite}</small>` : '';
    return on + (room ? `<button class="bt inv" type="button" data-fi="${esc(p.id)}" aria-label="${esc(S.inviteAria(p.name))}"><span>${S.invite}</span><span>${S.copied}</span></button>` : '');
  };
  const list = [
    ...f.incoming.map((p) => who(p, `<button class="bt" type="button" data-fa="${p.id}">${S.accept}</button>`)),
    ...f.friends.map((p) => who(p, friend(p))),
    ...f.outgoing.map((p) => who(p, `<small>${S.asked}</small>`)),
  ].join('');
  const past = f.history.slice(0, 8).map((m) => `<div class="hi-r${m.won ? ' is-won' : ''}"><span>${GAMES[m.game].title}</span>` +
    `<small class="num">${DAY.format(m.at)}</small><b>${outcome(m)}</b></div>`).join('');
  const played = f.played.map((p) => who(p, `<button class="add" type="button" data-fq="${p.id}" aria-label="${esc(S.addFriend(p.name))}">${ic('plus', 18, 2.4)}</button>`)).join('');
  const rows = rateG ? (f.rating[rateG] ?? []).slice(0, 5).map((r) =>
    `<div class="rr${r.me ? ' is-me' : ''}"><span class="k num">${r.place}</span>${chip(r.avatar, 32)}<span>${esc(r.name)}</span><b class="num">${r.wins}</b><small class="num">${S.ofPlays(r.plays)}</small></div>`).join('') : '';
  return (list ? `<div class="ac-t">${S.friends}<i class="num">${f.friends.length}</i></div><div class="fl">${list}</div>` : '') +
    (played ? `<div class="ac-t">${S.playedWith}</div><div class="fl">${played}</div>` : '') +
    (rows ? `<div class="ac-t">${S.rating}</div>` +
      (games.length > 1 ? `<div class="seg" role="group" aria-label="${S.rating}">${games.map((g) => `<button type="button" data-rg="${g}" class="${g === rateG ? 'is-on' : ''}" aria-pressed="${g === rateG}">${GAMES[g].title}</button>`).join('')}</div>` : '') +
      `<div class="rt">${rows}</div>` : '') +
    (past ? `<div class="ac-t">${S.history}<i class="num">${f.history.length}</i></div><div class="hl">${past}</div>` : '');
}
/** Покликати друга: на сенсорному телефоні системне «Поділитися», інакше посилання в буфер («Скопійовано» лише після успіху).
 *  Не вийшло: посилання виділеним полем на місці кнопки, його копіюють руками. */
async function invite(b: HTMLElement) {
  const room = api.room();
  if (!room) return;
  if (api.phone() && typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ url: room.url }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  try {
    await navigator.clipboard.writeText(room.url);
    b.classList.add('is-done');
    setTimeout(() => b.classList.remove('is-done'), 2400);
  } catch {
    const inp = Object.assign(document.createElement('input'), { className: 'inv-url', readOnly: true, value: room.url });
    inp.setAttribute('aria-label', S.copyLink);
    b.replaceWith(inp);
    inp.focus();
    inp.select();
  }
}
function paintFriends() {
  const box = root.querySelector<HTMLElement>('#acFriends');
  if (!box || !friends) return;
  box.removeAttribute('aria-busy');
  box.innerHTML = friendsHtml(friends);
  box.hidden = !box.innerHTML;
}
async function loadFriends(path = '/api/friends', body?: object) {
  try {
    const r = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) } : { signal: AbortSignal.timeout(8000) });
    if (r.ok) friends = await r.json() as Friends;
  } catch { /* мережа: лишаємо, що було */ }
  paintFriends();
}

export function openSheet(from: HTMLElement) {
  if (sheetOpen()) return;
  opener = from;
  root.innerHTML = `<div class="hscrim"></div><div class="panel acct" role="dialog" aria-modal="true" aria-label="${S.profile}">${html()}</div>`;
  const panel = root.querySelector<HTMLElement>('.panel')!, scrim = root.querySelector<HTMLElement>('.hscrim')!;
  // аркуш знизу на телефоні шурхотить папером; віконце біля фішки на ПК це меню, воно німе
  if (api.phone()) { document.body.classList.add('is-lock'); play('whff'); }
  A(scrim, [{ opacity: 0 }, { opacity: 1 }], { duration: 260 });
  A(panel, api.phone() ? [{ transform: 'translateY(100%)' }, { transform: 'none' }] : [{ transform: 'translateY(-12px) scale(.97)', opacity: 0 }, { transform: 'none', opacity: 1 }],
    { duration: api.phone() ? 300 : 280, easing: api.phone() ? SPR : EO });
  scrim.addEventListener('click', closeSheet);
  panel.addEventListener('click', onClick);
  if (api.auth() === 'account') { paintFriends(); void loadFriends(); }
  panel.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.id !== 'acNick') return;
    const v = clipNick(t.value);
    if (v !== t.value) t.value = v;
    api.me.name = v;
    api.changed();
  });
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.target as HTMLElement).id === 'acNick') (e.target as HTMLElement).blur();
    if (e.key === 'Tab') trap(e, panel);
  });
  (api.phone() ? panel.querySelector<HTMLElement>('.x') : panel.querySelector<HTMLElement>('#acNick'))?.focus({ preventScroll: true });
}

/** Фокус лишається в аркуші, доки він відкритий (aria-modal). */
function trap(e: KeyboardEvent, panel: HTMLElement) {
  const f = [...panel.querySelectorAll<HTMLElement>('a[href], button, input')].filter((x) => !x.hidden);
  const first = f[0], last = f.at(-1);
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
}

function onClick(e: MouseEvent) {
  const b = (e.target as Element).closest<HTMLElement>('button');
  if (!b) return;
  if (b.hasAttribute('data-x')) return closeSheet();
  if (b.hasAttribute('data-out')) { b.setAttribute('aria-busy', 'true'); return void api.signOut(); }
  if (b.dataset.fa) return void loadFriends('/api/friends/accept', { id: b.dataset.fa });
  if (b.dataset.fi) return void invite(b);
  if (b.dataset.fq) { b.setAttribute('aria-busy', 'true'); return void loadFriends('/api/friends/ask', { id: b.dataset.fq }); }
  if (b.dataset.rg) {
    rateG = b.dataset.rg as GameId;
    paintFriends();
    A(root.querySelector('.rt'), [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 300 });
    return;
  }
  if (b.dataset.tg) {
    const t = b.dataset.tg === 'sound' ? api.sound : api.vibration();
    if (!t) return;
    t.set(!t.get());
    b.classList.toggle('is-on', t.get());
    b.setAttribute('aria-checked', String(t.get()));
    return;
  }
  const k = b.dataset.k as keyof Avatar | undefined;
  if (!k) return;
  const v = b.dataset.v!;
  api.me.avatar = { ...api.me.avatar, [k]: k === 'c' ? Number(v) : v };
  api.changed(k === 's');
  A(document.querySelector('.panel .ac-h .av'), [{ transform: 'scale(.7) rotate(-12deg)' }, { transform: 'none' }], { duration: 300, easing: SPR });
}

/** Профіль змінився (тут, на плиті чи в шапці): фішка й позначки обраного. Поле ніка, у якому людина пише, не чіпаємо. */
export function paintSheet() {
  const panel = root.querySelector<HTMLElement>('.panel');
  if (!panel) return;
  const { me } = api;
  panel.querySelector('.ac-h .av')!.outerHTML = chip(me.avatar, 56);
  for (const b of panel.querySelectorAll<HTMLElement>('[data-k]')) {
    const on = String(me.avatar[b.dataset.k as keyof Avatar]) === b.dataset.v;
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-pressed', String(on));
  }
  panel.querySelector<HTMLElement>('.pk--p')!.dataset.c = String(me.avatar.c);
  const nick = panel.querySelector<HTMLInputElement>('#acNick')!;
  if (document.activeElement !== nick && nick.value !== me.name) nick.value = me.name;
}

export function closeSheet() {
  const panel = root.querySelector<HTMLElement>('.panel:not(.is-closing)'), scrim = root.querySelector<HTMLElement>('.hscrim');
  if (!panel) return;
  panel.classList.add('is-closing');
  document.body.classList.remove('is-lock');
  opener?.focus({ preventScroll: true });
  const ph = api.phone();
  if (ph) play('thup');
  const a = A(panel, ph ? [{ transform: 'none' }, { transform: 'translateY(105%)' }] : [{ transform: 'none', opacity: 1 }, { transform: 'translateY(-10px) scale(.98)', opacity: 0 }],
    { duration: ph ? 240 : 200, easing: EIN, fill: 'forwards' });
  A(scrim, [{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: 'forwards' });
  const done = () => { if (root.contains(panel)) root.innerHTML = ''; };
  if (!a || still()) done();
  else a.finished.then(done, done);
}
