// Vite збирає той самий JSX у Door.tsx один раз. Тут немає ні React, ні правил гри.
// У HTML тільки статика зі збірки. Імена, аватари і дані кімнати додаємо через DOM.
import { COLORS, PATTERNS, SHAPES, type Avatar } from '../shared/avatar.ts';
import { randomAvatar, saveProfile, store, stored } from '../shared/me.ts';
import type { Profile, ProfileUpdate, RoomBoot } from '../shared/protocol.ts';
import { S } from '../shared/strings/index.ts';
import { cleanText, clipNick, nickParts } from '../shared/text.ts';
import type { GameId } from '../games/meta.ts';
import { drawHero, drawWorld, sceneOf, worldVars } from '../games/scene.ts';
import { boxUp } from './box.ts';

declare const __DOOR__: string;

type Info = { code: string; present: RoomBoot['present']; pick: GameId | null; game: { id: GameId; since: number } | null };
type Join = (me: Profile, since: number) => Promise<void>;
function avatar(el: HTMLElement, a: Avatar) {
  el.dataset.c = String(a.c);
  el.dataset.shape = a.s;
  if (a.p === 'solid') delete el.dataset.pat;
  else el.dataset.pat = a.p;
}

export function invite(root: HTMLElement, { code, present, pick, game }: Info, join: Join) {
  // Зняти геометрію до вставки форми, щоб не вимагати від браузера зайвого layout.
  const vv = window.visualViewport, phone = matchMedia('(max-width: 767px) and (min-height: 500.02px), (max-width: 559.98px)');
  const inset = () => {
    if (vv) document.documentElement.style.setProperty('--kb', Math.max(0, innerHeight - vv.height - vv.offsetTop) + 'px');
  };
  inset();
  root.innerHTML = __DOOR__;
  const $ = <T extends HTMLElement = HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const app = $('.app'), door = $('.door'), party = $('.door__party'), player = $('.player');
  const input = $<HTMLInputElement>('#nick'), go = $<HTMLButtonElement>('.door__cta button');
  const roll = () => randomAvatar(present.map(m => m.avatar.c));
  const p: ProfileUpdate = stored() ?? { name: '', avatar: roll() };
  const [first, last] = S.here(present.length, present[0]?.name ?? '');
  $('#door-t').replaceChildren(first + ' ', document.createElement('br'), last);
  $('#door-t').classList.toggle('is-long', first.length > 9);
  $('.door__room').textContent = S.roomAria(code);
  const live = $('.door__live');
  let tick: ReturnType<typeof setTimeout> | undefined;
  if (game) {
    $('.door__live b').textContent = S.title(game.id);
    const minutes = $('.door__live span').appendChild(document.createTextNode(''));
    const update = () => {
      const elapsed = Math.max(0, Date.now() - game.since);
      minutes.data = ' · ' + S.minutesN(1 + Math.floor(elapsed / 60000));
      tick = setTimeout(update, 60050 - elapsed % 60000);
    };
    update();
  } else if (pick) {
    const b = $('.door__live b');
    b.textContent = S.title(pick);
    live.replaceChildren(b);
  } else live.remove();
  // за коробкою світ обраної гри, як на головній
  const { hero, world } = sceneOf(pick ?? 'codenames'), theme = document.querySelector<HTMLMetaElement>('meta[name=theme-color]');
  for (const [k, v] of Object.entries(worldVars(world))) app.style.setProperty(k, v);
  if (theme) theme.content = world.sky[0];
  $('.rw').innerHTML = drawWorld(world);
  $('.door__hero').innerHTML = drawHero(hero);
  $('.door__hero').style.aspectRatio = String(hero.vb[2] / hero.vb[3]);
  door.style.setProperty('--n', String(present.length + 1));
  door.classList.toggle('is-many', present.length > 5);
  party.setAttribute('aria-label', S.inRoom(present.length));
  player.remove();
  function add(name: string, a: Avatar, host = false) {
    const item = player.cloneNode(true) as HTMLElement;
    avatar(item.querySelector('.av')!, a);
    const crown = item.querySelector('.host')!;
    if (host) for (const attr of ['aria-label', 'title']) crown.setAttribute(attr, S.hostTitle(name));
    else crown.remove();
    const label = item.querySelector('.player__n')!;
    const [base, tail] = nickParts(name);
    if (tail) {
      const parts = label.appendChild(document.createElement('span'));
      parts.className = 'nk';
      for (const text of [base, tail]) parts.appendChild(document.createElement('span')).textContent = text;
    } else label.textContent = name;
    return party.appendChild(item);
  }
  for (const m of present) add(m.name, m.avatar, m.host);

  function options<K extends keyof Avatar>(key: K, choices: readonly Avatar[K][]) {
    const row = $(`.mk-row[data-field="${key}"]`);
    const buttons = row.querySelectorAll('button');
    const label = row.querySelector('em')!;
    buttons.forEach((b, j) => { b.onclick = () => { p.avatar[key] = choices[j]; paint(); }; });
    return () => buttons.forEach((b, j) => {
      const on = choices[j] === p.avatar[key];
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', String(on));
      if (on) label.textContent = b.getAttribute('aria-label')!.toLocaleLowerCase('uk');
    });
  }
  const rows = [options('c', COLORS), options('s', SHAPES), options('p', PATTERNS)];
  function paint() {
    avatar($('.door__mine .av'), p.avatar);
    $('.maker').dataset.c = String(p.avatar.c);
    for (const row of rows) row();
  }
  $('.namebar button').onclick = () => { p.avatar = roll(); paint(); };
  paint();

  function edit() {
    const clipped = clipNick(input.value);
    if (input.value !== clipped) input.value = clipped;
    const name = cleanText(clipped);
    $('.door__mine .player__n').textContent = name || S.you;
    go.disabled = !name;
    go.textContent = name ? S.enter : S.needNick;
  }
  input.value = p.name;
  input.oninput = edit;
  edit();
  if (!p.name && matchMedia('(hover: hover) and (pointer: fine)').matches) input.focus({ preventScroll: true });

  async function enter() {
    const name = cleanText(input.value);
    if (!name || go.hasAttribute('aria-busy')) return;
    const since = performance.now();
    go.setAttribute('aria-busy', 'true');
    input.readOnly = true;
    $('.door__msg').textContent = '';
    door.classList.add('is-landing');
    try {
      const me = await saveProfile({ name, avatar: p.avatar });
      store({ name: me.name, avatar: me.avatar });
      await join(me, since);
    } catch {
      go.removeAttribute('aria-busy');
      input.readOnly = false;
      door.classList.remove('is-landing');
      $('.door__msg').textContent = S.saveFailed;
    }
  }
  go.onclick = enter;
  input.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) void enter(); };

  const dock = $('.dock'), holder = $('.dock__in'), cta = $('.door__cta');
  let unbox: (() => void) | undefined;
  function layout() {
    if (phone.matches) { cta.remove(); holder.append(go); app.append(dock); }
    else { dock.remove(); cta.append(go); $('.door__msg').before(cta); }
    unbox?.();
    unbox = boxUp($('.door__box'), $('.ct--back'), { phone: phone.matches, flap: phone.matches ? 30 : 42 });
  }
  phone.addEventListener('change', layout);
  vv?.addEventListener('resize', inset);
  vv?.addEventListener('scroll', inset);
  layout();
  return () => {
    clearTimeout(tick);
    unbox?.();
    phone.removeEventListener('change', layout);
    vv?.removeEventListener('resize', inset);
    vv?.removeEventListener('scroll', inset);
    document.documentElement.style.removeProperty('--kb');
  };
}
