// Профіль гостя (прототип home-pitch/zrist-v2, acctHtml): нік, знак, колір, візерунок, звук, вібрація на телефоні.
// На ПК віконце біля фішки в шапці, на телефоні аркуш знизу. Кожна зміна одразу (як на плиті), без «Зберегти».
import { COLORS, PATTERNS, SHAPES, type Avatar } from '../shared/avatar.ts';
import { GLYPH } from '../shared/glyph.ts';
import { A, EIN, EO, SPR, still } from '../shared/motion.ts';
import type { ProfileUpdate } from '../shared/protocol.ts';
import { S } from '../shared/strings/index.ts';
import { chip, ic } from './chips.ts';

type Toggle = { get(): boolean; set(v: boolean): void };
type Api = { phone(): boolean; me: ProfileUpdate; changed(spin?: boolean): void; sound: Toggle; vibration(): Toggle | null };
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
    `<div class="ac-h">${chip(me.avatar, 56)}<input class="ac-nick" id="acNick" maxlength="16" placeholder="${S.yourNick}" aria-label="${S.yourNick}" value="${esc(me.name)}" autocomplete="nickname" spellcheck="false" enterkeyhint="done">` +
    `<button class="x" type="button" data-x aria-label="${S.close}">${ic('x', 20, 2.2)}</button></div>` +
    `<div class="pk" role="group" aria-label="${S.avShape}">${SHAPES.map((s) => `<button type="button" data-k="s" data-v="${s}" class="${me.avatar.s === s ? 'is-on' : ''}" aria-pressed="${me.avatar.s === s}" aria-label="${S.shapeNames[s]}"><svg viewBox="0 0 100 100" aria-hidden="true">${GLYPH[s]}</svg></button>`).join('')}</div>` +
    `<div class="pk pk--c" role="group" aria-label="${S.avColor}">${COLORS.map((c) => `<button type="button" data-k="c" data-v="${c}" data-c="${c}" class="${me.avatar.c === c ? 'is-on' : ''}" aria-pressed="${me.avatar.c === c}" aria-label="${S.colorNames[c]}"></button>`).join('')}</div>` +
    `<div class="pk pk--p" role="group" aria-label="${S.avPattern}" data-c="${me.avatar.c}">${PATTERNS.map((p) => `<button type="button" data-k="p" data-v="${p}" class="${me.avatar.p === p ? 'is-on' : ''}" aria-pressed="${me.avatar.p === p}" aria-label="${S.patternNames[p]}"><span${p === 'solid' ? '' : ` data-pat="${p}"`}></span></button>`).join('')}</div>` +
    `<div class="ac-s">${toggle('sound', S.sound, 'sound', api.sound.get())}${vib ? toggle('vib', S.vibration, 'vib', vib.get()) : ''}</div>`;
}

export function openSheet(from: HTMLElement) {
  if (sheetOpen()) return;
  opener = from;
  root.innerHTML = `<div class="hscrim"></div><div class="panel acct" role="dialog" aria-modal="true" aria-label="${S.profile}">${html()}</div>`;
  const panel = root.querySelector<HTMLElement>('.panel')!, scrim = root.querySelector<HTMLElement>('.hscrim')!;
  if (api.phone()) document.body.classList.add('is-lock');
  A(scrim, [{ opacity: 0 }, { opacity: 1 }], { duration: 260 });
  A(panel, api.phone() ? [{ transform: 'translateY(100%)' }, { transform: 'none' }] : [{ transform: 'translateY(-12px) scale(.97)', opacity: 0 }, { transform: 'none', opacity: 1 }],
    { duration: api.phone() ? 520 : 360, easing: api.phone() ? SPR : EO });
  scrim.addEventListener('click', closeSheet);
  panel.addEventListener('click', onClick);
  panel.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.id !== 'acNick') return;
    api.me.name = t.value;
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
  const f = [...panel.querySelectorAll<HTMLElement>('button, input')].filter((x) => !x.hidden);
  const first = f[0], last = f.at(-1);
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
}

function onClick(e: MouseEvent) {
  const b = (e.target as Element).closest<HTMLElement>('button');
  if (!b) return;
  if (b.hasAttribute('data-x')) return closeSheet();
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
  A(document.querySelector('.panel .ac-h .av'), [{ transform: 'scale(.7) rotate(-12deg)' }, { transform: 'none' }], { duration: 520, easing: SPR });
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
  const a = A(panel, ph ? [{ transform: 'none' }, { transform: 'translateY(105%)' }] : [{ transform: 'none', opacity: 1 }, { transform: 'translateY(-10px) scale(.98)', opacity: 0 }],
    { duration: ph ? 320 : 220, easing: EIN, fill: 'forwards' });
  A(scrim, [{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: 'forwards' });
  const done = () => { if (root.contains(panel)) root.innerHTML = ''; };
  if (!a || still()) done();
  else a.finished.then(done, done);
}
