// Сцена гри: герой, що визирає з коробки, і світ за нею (макет agent/design/v7/box). Малюнок своєї гри лежить у src/games/<id>/scene.ts;
// без нього герой і світ малюються самі з назви й кольору paint.face маніфесту, тож новій грі досить рядка в meta.ts.
import { GAMES, type GameId, type GameMeta } from './meta.ts';
import { clouds, P, stars } from './scenery.ts';

export type Hero = {
  svg: string;
  /** viewBox: x, y, ширина, висота; низ малюнка ховає край коробки. */
  vb: [number, number, number, number];
  /** Голова в координатах малюнка: лінія очей (по неї герой визирає), ширина й середина. */
  eye: number; hw: number; hc: number;
  /** Де тулуб перетинає край коробки (ліворуч, праворуч), якщо він там ширший за viewBox чи стоїть не посередині. */
  base?: [number, number];
  /** Рух у відповідь на вибір чи дотик; el це група з малюнком (їх дві: сам герой і його світлий контур). */
  act?: (el: Element) => void;
};
/** Шар світу: малюнок, притиснутий до краю екрана малюнок (на телефоні ховається) або коло за героєм. */
export type Layer = string | { top: string } | { left: string } | { right: string } | 'disc';
export type World = {
  sky: [string, string];
  /** Текст на небі й підкладка обраної гри на клапані. */
  fg: string; on: string;
  disc: [string, string, string];
  /** Відтінок ночі під час партії, якщо on для неї затемний (styles/box.css, --hue). */
  night?: string;
  /** Знак лого, якщо звичайний помаранчевий губиться на небі. */
  sun?: string;
  layers: () => Layer[];
};
export const SUN = '#ff6b3d';
export type Scene = { hero: Hero; world: World };

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** Без свого героя: фішка кольору гри з очима й першою літерою назви. */
const autoHero = (title: string, c: string): Hero => ({
  vb: [134, -6, 224, 250], eye: 190, hw: 200, hc: 246,
  svg: `<g transform="rotate(-7 246 130)"><rect class="crd" x="150" y="14" width="192" height="330" rx="44" fill="color-mix(in oklch,${c} 45%,#ffd9b0)"/>` +
    `<text x="246" y="112" text-anchor="middle" font-family="Unbounded" font-weight="700" font-size="92" fill="#1a1233">${esc(title[0])}</text>` +
    '<g class="lids"><ellipse cx="208" cy="158" rx="23" ry="27" fill="#fffae8"/><ellipse cx="284" cy="158" rx="23" ry="27" fill="#fffae8"/><circle cx="213" cy="162" r="12" fill="#1a1233"/><circle cx="289" cy="162" r="12" fill="#1a1233"/></g>' +
    '<path d="M226 200Q246 218 266 200" stroke="#1a1233" stroke-width="8" stroke-linecap="round" fill="none"/></g>',
});
/** Без свого світу: небо, коло й три пагорби з одного кольору. */
function autoWorld(c: string): World {
  const m = (p: number, k: string) => `color-mix(in oklch,${c} ${p}%,${k})`, dk = '#0d0820', lt = '#fff3d8';
  return {
    sky: [m(62, dk), m(96, dk)], fg: '#fff6e0', on: m(82, dk), disc: [m(88, lt), m(76, lt), m(62, lt)],
    layers: () => [stars(m(40, lt)) + clouds(m(78, dk)), 'disc',
      P('M-800 1600V600Q-420 500 -60 560T520 590T1080 580T1560 540T2240 600V1600Z', m(74, dk)),
      P('M-800 1600V660Q-200 590 260 640T900 650T1500 620T2240 660V1600Z', m(54, dk)),
      P('M-800 1600V712Q0 668 640 706T2240 700V1600Z', m(34, dk))],
  };
}

const MODS = import.meta.glob<Partial<Scene>>('./*/scene.ts', { eager: true, import: 'scene' });
const made = new Map<GameId, Scene>();
export function sceneOf(id: GameId): Scene {
  let s = made.get(id);
  if (!s) {
    const g: GameMeta = GAMES[id], own = MODS[`./${id}/scene.ts`];
    made.set(id, s = { hero: own?.hero ?? autoHero(g.title, g.paint.face), world: own?.world ?? autoWorld(g.paint.face) });
  }
  return s;
}

/** Шари світу; стилі у styles/scene.css. */
export const drawWorld = (w: World) => w.layers().map((l) => {
  const [side, svg] = typeof l === 'string' ? ['', l] : Object.entries(l)[0] as [string, string];
  const body = svg === 'disc' ? `<g class="disc">${[320, 260, 200].map((r, i) => `<circle r="${r}" fill="${w.disc[i]}"/>`).join('')}</g>` : svg;
  return `<div class="ly ${side}"><svg viewBox="-780 -600 3000 1600">${body}</svg></div>`;
}).join('');
/** Герой у світлому контурі: той самий малюнок під низом, обведений. */
export const drawHero = (h: Hero) => `<svg viewBox="${h.vb.join(' ')}"><g class="tilt cut">${h.svg.replace(/<g class="look">[\s\S]*?<\/g>/g, '').replace(/<path class="glint"[^>]*>/g, '')}</g><g class="tilt">${h.svg}</g></svg>`;
/** Кольори світу для кімнати: небо згори й знизу, текст на небі, підкладка (styles/box.css). */
export const worldVars = (w: World) => ({ '--sky': w.sky[0], '--sky2': w.sky[1], '--wfg': w.fg, '--won': w.on, '--wsun': w.sun ?? SUN, '--d1': w.disc[0], '--d2': w.disc[1], '--d3': w.disc[2] });
