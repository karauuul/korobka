// Сцена головної: світ гри за коробкою, герої, що з неї визирають, назва гри й сама коробка. Стану не тримає, крім того, яку гру
// показано: що й коли показувати, каже main.ts. Рух миші сцена не слухає (рішення власника), рухається лише у відповідь на вибір.
import { drawHero, drawWorld, sceneOf, SUN } from '../games/scene.ts';
import { GAMES, type GameId } from '../games/meta.ts';
import { carton } from '../shared/carton.ts';
import { A, still } from '../shared/motion.ts';
import type { View } from './layout.ts';

const OUT = 'cubic-bezier(.2,.9,.25,1)';
const $ = <T extends Element = HTMLElement>(s: string, r: ParentNode = document) => r.querySelector<T>(s)!;
const $$ = <T extends Element = HTMLElement>(s: string, r: ParentNode = document) => [...r.querySelectorAll<T>(s)];
const root = document.documentElement.style;
const world = $('#world'), head = $('#head'), cast = $('#cast'), back = $('#back'), front = $('#front');

let v: View, cur: GameId, ids: GameId[] = [], left = false;
/** Ширина героя, u: малюнок заввишки hs. */
const wide = (g: GameId) => { const [, , w, h] = sceneOf(g).hero.vb; return (w / h) * v.hs; };
/** Стоячий екран: герой не ширший за отвір коробки (на високих телефонах він ховав її всю). */
const fit = (g: GameId) => {
  const { vb: [x, , w, h], base: [l, r] = [x, x + w] } = sceneOf(g).hero;
  return v.phone ? Math.min(1, (2 * v.half - 26) / Math.max(wide(g), ((r - l) / h) * v.hs)) : 1;
};
/** Зсув, з яким тулуб героя на телефоні цілком у коробці, u. */
const nudge = (g: GameId) => {
  const { vb: [x, , w, h], base: [l, r] = [x, x + w] } = sceneOf(g).hero, k = (v.hs / h) * fit(g), m = v.half - 13;
  return v.phone ? Math.max(0, (x + w / 2 - l) * k - m) - Math.max(0, (r - x - w / 2) * k - m) : 0;
};
/** Герой стоїть біля одного краю коробки, назва навпроти; у кімнаті завжди праворуч. */
const at = () => (v.phone ? 0 : (left ? -1 : 1) * (v.half - 54 - wide(cur) / 2));

export function setupStage(games: GameId[]) {
  ids = games;
  cast.innerHTML = ids.map((g) => {
    const { hero } = sceneOf(g);
    return `<div class="hero" data-act="open" data-g="${g}" style="--ar:${hero.vb[2] / hero.vb[3]};--x:0;--y:62;--s:.42">${drawHero(hero)}</div>`;
  }).join('');
}

/** Герой робить свій рух: капелюх, картка, око, пір’я. */
export function act() {
  const h = $(`.hero[data-g="${cur}"]`, cast), a = sceneOf(cur).hero.act;
  if (a && !still() && !document.hidden) for (const t of $$('.tilt', h)) a(t);
}
export function hop() {
  act();
  A($(`.hero[data-g="${cur}"] svg`, cast), [{ translate: '0 0' }, { translate: '0 -4%', offset: 0.35 }, { translate: '0 0' }], { duration: 420, easing: OUT });
}

/** Світ гри: небо кругом від точки натиску, шари встають з-за коробки один за одним, як у книжці-розкладці. */
function openWorld(from: { x: number; y: number } | null, first: boolean) {
  const w = sceneOf(cur).world, old = $$('.world', world), el = document.createElement('div');
  el.className = 'world';
  el.style.setProperty('--fit', fit(cur).toFixed(3));   // коло лишається за головою меншого героя
  el.style.background = `linear-gradient(${w.sky})`;
  el.innerHTML = drawWorld(w);
  world.append(el);
  root.setProperty('--fg', w.fg);
  root.setProperty('--on', w.on);
  root.setProperty('--sun', w.sun ?? SUN);
  $<HTMLMetaElement>('meta[name=theme-color]').content = w.sky[0];
  const wipe = first ? null : from ? A(el, [{ clipPath: `circle(0 at ${from.x}px ${from.y}px)` }, { clipPath: `circle(150% at ${from.x}px ${from.y}px)` }], { duration: 520, easing: 'cubic-bezier(.4,0,.2,1)' })
    : A(el, [{ opacity: 0 }, { opacity: 1 }], 300);
  $$('.ly', el).forEach((l, i) => {
    const kf: Keyframe[] = !i ? [{ opacity: 0 }, { opacity: 1 }] : $('.disc', l) ? [{ transform: 'translateY(22%)' }, { transform: 'none' }] : [{ transform: `translateY(${l.classList.length > 1 ? -45 : 9}%)` }, { transform: 'none' }];
    A(l, kf, { duration: i ? 640 : 400, delay: (first ? 80 : 20) + i * 50, easing: OUT });
  });
  const clear = () => { for (const o of old) o.remove(); };
  if (wipe) wipe.finished.then(clear, clear); else clear();
}

const put = (h: HTMLElement, l: string[]) => {
  if (h.dataset.sig === l.join('|')) return;
  h.dataset.sig = l.join('|');
  h.replaceChildren(...l.map((t, i) => { const s = document.createElement('span'), k = document.createElement('i'); k.textContent = t; s.append(i ? ' ' : '', k); return s; }));
};
/** Назва в один рядок чи у два найрівніші: береться те, де літери більші. На стоячому екрані завжди один. */
function fitTitle() {
  const t: string = GAMES[cur].title, w = t.split(' '), ways = [[t]], len = (l: string[]) => Math.max(...l.map((x) => x.length));
  if (!v.phone && w.length > 1) ways.push(w.slice(1).map((_, i) => [w.slice(0, i + 1).join(' '), w.slice(i + 1).join(' ')]).reduce((a, b) => (len(b) < len(a) ? b : a)));
  // місце: по ширині від героя до краю коробки, по висоті від лого до рядка з гравцями
  const h = $('.gt', head), room = v.phone ? 2 * v.half - 18 : 2 * v.half - wide(cur) - 140, tall = v.H / v.u - v.fh - v.low - Math.max(46, 44 / v.u) - 24 - 88;
  h.style.setProperty('--fs', '100');
  h.style.width = 'max-content';
  const sizes = ways.map((l) => { put(h, l); return Math.min(v.phone ? 46 : 112, v.phone ? 46 : tall / (l.length * 1.02 + 0.08), (room * 100 * v.u) / (h.offsetWidth || 1)); });
  h.style.width = '';
  const best = sizes.length > 1 && sizes[1] > sizes[0] ? 1 : 0;
  put(h, ways[best]);
  h.style.setProperty('--fs', sizes[best].toFixed(1));
}
function paintTitle(anim: boolean) {
  head.style.setProperty('--tx', String(v.phone ? 0 : left ? at() + wide(cur) / 2 + 76 : -(v.half - 10)));
  fitTitle();
  if (!anim) return;
  $$('.gt i', head).forEach((e, k) => A(e, [{ transform: 'translateY(135%)' }, { transform: 'none' }], { duration: 560, delay: 140 + k * 70, easing: OUT }));
  A($('.gm', head), [{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 380 });
}

/** Обраний герой на повен зріст, до трьох інших визирають з вільного місця; усе рахується з розмірів малюнка. */
function placeHeroes() {
  const hx = at(), i = ids.indexOf(cur), N = ids.length;
  root.setProperty('--hx', ((hx * 500) / v.hs).toFixed(1));   // світ масштабується разом з героєм
  const show = !v.peeks ? [] : ids.map((_, k) => k).filter((k) => k !== i).sort((a, b) => ((a - i + N) % N) - ((b - i + N) % N)).slice(0, 3).sort((a, b) => a - b).map((k) => ids[k]);
  const lo = left ? hx + wide(cur) / 2 - 6 : -(v.half - 72), hi = left ? v.half - 72 : hx - wide(cur) / 2 + 6;
  const head = (g: GameId) => { const q = sceneOf(g).hero; return ((q.hw + 12) / q.vb[3]) * v.hs; }, sum = show.reduce((a, g) => a + head(g), 0);
  const s = Math.min(0.42, (hi - lo - 12 * (show.length + 1)) / (sum || 1)), gap = (hi - lo - sum * s) / (show.length + 1), pos = new Map<GameId, number[]>([[cur, [hx + nudge(cur), 0, fit(cur)]]]);
  let x = lo;
  for (const g of show) {
    const q = sceneOf(g).hero, [bx, by, bw, bh] = q.vb;
    x += gap;
    pos.set(g, [x + (head(g) * s) / 2 - ((q.hc - bx - bw / 2) / bh) * v.hs * s, (1 - (q.eye - by) / bh) * s * 100, s]);
    x += head(g) * s;
  }
  for (const e of $$('.hero', cast)) {
    const g = e.dataset.g as GameId, p = pos.get(g);
    e.classList.toggle('is-on', g === cur);
    e.inert = !p;
    e.style.zIndex = g === cur ? '2' : '3';
    if (p) ['--x', '--y', '--s'].forEach((k, j) => e.style.setProperty(k, p[j].toFixed(3))); else e.style.setProperty('--y', '104');
  }
}

let drawn = '', timer: ReturnType<typeof setTimeout> | undefined;
/** Показати гру g на розкладці view. from: звідки відкривається світ (точка натиску); first: перший кадр сторінки. */
export function show(view: View, g: GameId, o: { room: boolean; from?: { x: number; y: number } | null; first?: boolean }) {
  const fresh = g !== cur || !!o.first;
  v = view;
  cur = g;
  left = !o.room && ids.indexOf(g) < ids.length / 2;
  for (const [k, x] of Object.entries({ '--u': `${v.u.toFixed(4)}px`, '--fhn': v.fh, '--thn': v.flap, '--cols': v.cols, '--hsn': v.hs, '--low': v.low, '--half': v.half.toFixed(1) })) root.setProperty(k, String(x));
  const sig = [v.W, v.H, v.fh, v.flap, v.half].join();
  if (sig !== drawn) {
    drawn = sig;
    const c = carton({ w: v.W, h: v.H, bw: 2 * v.half * v.u, fh: v.fh * v.u, flap: v.flap * v.u, u: v.u, phone: v.phone });
    back.innerHTML = c.back;
    front.innerHTML = c.front;
  }
  placeHeroes();
  if (fresh) openWorld(o.from ?? null, !!o.first); else (world.lastElementChild as HTMLElement).style.setProperty('--fit', fit(cur).toFixed(3));
  paintTitle(fresh);
  if (!fresh) return;
  clearTimeout(timer);
  timer = setTimeout(act, o.first ? 900 : 520);
}
export const refit = () => { if (v) fitTitle(); };
/** Коробка здригається, коли в неї сідає людина. */
export const thud = () => { for (const e of [back, cast, front, $('#desk')]) A(e, [{ transform: 'none' }, { transform: `translateY(${5 * v.u}px)`, offset: 0.3 }, { transform: 'none' }], 240); };
