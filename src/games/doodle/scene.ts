// Сцена гри: крейда з аркушем, а за нею світ, намальований крейдами на папері.
import { A } from '../../shared/motion.ts';
import type { Scene } from '../scene.ts';
import { P, R } from '../scenery.ts';

const L = (d: string, c: string, w = 9) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const at = (x: number, y: number, k: number, svg: string) => `<g transform="translate(${x} ${y}) scale(${k})">${svg}</g>`;
/** Дерево: стовбур і крона одним закрутом. */
const tree = (x: number, y: number, k: number, c: string, s: string) => at(x, y, k, P('M0 -150C52 -150 76 -112 66 -76C62 -40 32 -26 0 -28C-36 -26 -66 -44 -68 -80C-72 -118 -44 -150 0 -150Z', c) + L('M0 6V-72M0 -46L22 -66', '#7a4a2a', 11) + L('M-40 -98Q-16 -136 14 -116T46 -84Q22 -58 -8 -72T-34 -72', s, 7));
const house = (x: number, y: number, k: number) => at(x, y, k, P('M-56 0V-78H56V0Z', '#fff3d6') + P('M-74 -74L0 -138L74 -74Z', '#ff7a5c') + L('M-56 0V-78M56 -78V0M-74 -74L0 -138L74 -74Z', '#0d4a44', 8) + L('M-14 0V-44H16V0M30 -58H40', '#0d4a44', 7) + L('M34 -108V-134H48V-96', '#0d4a44', 8));
const flower = (x: number, y: number, c: string) => at(x, y, 1, L('M0 0V-34M0 -12Q12 -14 16 -24', '#1d7a4f', 6) + [0, 72, 144, 216, 288].map((r) => `<circle r="8" cx="0" cy="-12" fill="${c}" transform="translate(0 -42) rotate(${r})"/>`).join('') + '<circle cy="-42" r="6" fill="#ffd43a"/>');
const cloud = (x: number, y: number, k: number) => at(x, y, k, `<path d="M-84 0C-116 -2 -116 -44 -80 -44C-78 -84 -22 -92 -8 -62C14 -86 62 -72 56 -38C92 -42 98 0 66 0Z" fill="#fffaf0" stroke="#3d9c93" stroke-width="7" stroke-linejoin="round"/>` + L('M-46 -26Q-34 -44 -16 -34', '#a8d8cd', 6));
/** Штриховка крейдою вздовж схилу. */
const hatch = (x0: number, x1: number, y: number, c: string) => L(`M${x0} ${y}` + Array.from({ length: Math.round((x1 - x0) / 34) }, (_, i) => `L${x0 + 34 * i + 26} ${y - 34 - (i * 37 % 13)}L${x0 + 34 * (i + 1)} ${y + (i * 23 % 9)}`).join(''), c, 7);

export const scene: Scene = {
  hero: {
    vb: [156, -14, 232, 252], eye: 150, hw: 168, hc: 240,
    svg: '<g transform="rotate(-6 240 150)"><path fill="#e8412f" d="M172 330V112L206 42Q212 30 224 30H256Q268 30 274 42L308 112V330Z"/><path fill="#b92a1e" d="M280 330V96L270 34L308 112V330Z"/><path fill="#ff7a62" d="M172 112L206 42L214 34V330H172Z" opacity=".75"/><path fill="#fff3d6" d="M172 206H308V330H172Z"/><path fill="#ead6a8" d="M284 206H308V330H284Z"/><path fill="none" stroke="#1d1a26" stroke-width="7" stroke-linecap="round" d="M172 206H308"/>' +
      '<g class="lids"><ellipse cx="212" cy="146" rx="20" ry="24" fill="#fffae8"/><ellipse cx="266" cy="146" rx="20" ry="24" fill="#fffae8"/><g class="look"><circle cx="216" cy="150" r="10.5" fill="#1d1a26"/><circle cx="270" cy="150" r="10.5" fill="#1d1a26"/></g></g><path fill="#1d1a26" d="M216 180Q240 214 264 180Q240 188 216 180Z"/>' +
      '<path fill="none" stroke="#1d1a26" stroke-width="7" stroke-linecap="round" d="M194 116Q206 106 220 112M258 110Q272 104 284 114"/></g>' +
      '<g class="crd" transform="rotate(9 306 196)"><rect x="262" y="146" width="92" height="98" rx="9" fill="#c9b48c"/><rect x="262" y="141" width="92" height="97" rx="9" fill="#fffaf0"/><path fill="none" stroke="#2f7fe0" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" d="M283 216V184L308 162L333 184V216Z"/><path fill="none" stroke="#ff9d2e" stroke-width="7" stroke-linecap="round" d="M302 216V198H316V216"/></g>',
    act: (e) => A(e.querySelector('.crd'), [{ translate: '0 0' }, { translate: '0 -26px', offset: 0.35 }, { translate: '0 4px', offset: 0.75 }, { translate: '0 0' }], { duration: 640, easing: 'ease-in-out' }),
  },
  world: {
    sky: ['#7fdcc6', '#d3f3d8'], fg: '#06382f', on: '#0b5d50', night: '#0f7a6c', disc: ['#ffe48a', '#ffd95c', '#ffcb2e'],
    layers: () => ['<g class="cl">' + cloud(610, 118, 0.9) + '</g>' + cloud(1120, 112, 1.05) + cloud(-460, 190, 1.4) + cloud(1700, 170, 1.4), 'disc',
      P('M-800 1600V588Q-420 500 -80 556T560 600T1130 566T1700 540T2240 590V1600Z', '#8fd694') + hatch(-760, 2200, 640, '#6fc27d'),
      '<g class="cl low">' + tree(28, 640, 1.15, '#4fb873', '#2f9458') + house(188, 640, 0.9) + '</g>' + tree(1420, 646, 1.2, '#4fb873', '#2f9458') + tree(-330, 640, 1.4, '#4fb873', '#2f9458') + house(1690, 640, 1.2),
      P('M-800 1600V664Q-300 620 200 656T900 666T1560 646T2240 668V1600Z', '#49b06a') + hatch(-760, 2200, 716, '#359a57') + [[-600, '#ff8fb8'], [-120, '#fffaf0'], [96, '#ff8fb8'], [1356, '#fffaf0'], [1500, '#ff8fb8'], [1900, '#fffaf0']].map(([x, c]) => flower(x as number, 690, c as string)).join(''),
      R(-800, 740, 3060, 900, '#1f7f4a')],
  },
};
