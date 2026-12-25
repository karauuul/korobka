// Сцена гри на головній: захід у горах і хтось із карткою на лобі.
import { A } from '../../shared/motion.ts';
import type { Scene } from '../scene.ts';
import { clouds, P, R } from '../scenery.ts';

/** Гора: вершина, схили ліворуч і праворуч, підніжжя, світла й темна грань. */
const peak = (x: number, y: number, l: number, r: number, b: number, a: string, c: string) =>
  P(`M${x - l} ${b}L${x - l * 0.55} ${y + (b - y) * 0.52}L${x - l * 0.3} ${y + (b - y) * 0.4}L${x} ${y}L${x + r * 0.42} ${y + (b - y) * 0.46}L${x + r} ${b}Z`, a) +
  P(`M${x} ${y}L${x + r * 0.42} ${y + (b - y) * 0.46}L${x + r} ${b}H${x + r * 0.12}L${x + r * 0.2} ${y + (b - y) * 0.5}Z`, c);
const FAR = [[20, 372, 330, 330], [470, 500, 220, 230], [960, 494, 230, 220], [1440, 356, 330, 330], [-420, 440, 300, 280], [1920, 440, 300, 280]];
const NEAR = [[-40, 524, 300, 330], [1480, 508, 340, 300], [-560, 560, 260, 260], [2020, 560, 260, 260]];
const SHORE = [[100, 634, 260], [560, 640, 150], [900, 630, 240], [1240, 642, 160], [-400, 636, 240], [1700, 636, 240]];

export const scene: Scene = {
  hero: {
    vb: [126, -14, 232, 252], eye: 166, hw: 152, hc: 244, base: [159, 374],
    svg: '<g transform="rotate(-10 249 151)"><path fill="#1c1833" d="M155 236Q165 187 184 178L190 120Q190 58 251 62Q323 62 320 140L340 212L372 330H130Z"/><path fill="#fffae2" d="M194 226Q161 176 207 142Q190 81 236 101L248 113Q265 83 292 106Q315 126 288 154Q323 190 300 240L306 330H190Z"/><path fill="#ff7840" d="M221 147L245 131L268 148L244 165Z"/><path fill="#b62c33" d="M224 148H265L244 158Z"/><g stroke="#18152c" stroke-width="7" fill="#5938bc"><circle cx="214" cy="124" r="23"/><circle cx="277" cy="124" r="23"/><path d="M235 122Q245 117 255 122M185 117L195 118M297 119L316 112"/></g><g class="look"><path stroke="#f3deb9" stroke-width="6" stroke-linecap="round" d="M202 130L218 113M270 127L283 113"/></g><path fill="#ff5937" d="M247 184L219 171L215 202L247 189L276 203L275 169Z"/><circle cx="246" cy="186" r="8" fill="#e33728"/><g transform="rotate(18 249 53)"><g class="crd"><rect x="204.5" y="15" width="88" height="66" rx="9" fill="#221836"/><rect x="203" y="10" width="91" height="66" rx="9" fill="#fff8d8"/><path stroke-width="9" stroke="#211938" fill="none" d="M236 35C236 19 266 21 261 36C259 44 248 41 248 50"/><circle cx="248" cy="61" r="5" fill="#211938"/></g></g></g>',
    act: (e) => A(e.querySelector('.crd'), [{ scale: '1 1', translate: '0 0' }, { scale: '0 1', translate: '0 -14px', offset: 0.3 }, { scale: '-1 1', translate: '0 -14px', offset: 0.5 }, { scale: '0 1', translate: '0 -8px', offset: 0.72 }, { scale: '1 1', translate: '0 0' }], { duration: 760, easing: 'ease-in-out' }),
  },
  world: {
    sky: ['#ff8a4c', '#ffc765'], fg: '#3a1426', sun: '#3a1426', on: '#5b1f3c', night: '#9a2f6b', disc: ['#ffb458', '#ffcb6e', '#ffe19a'],
    layers: () => [clouds('#ffa464'), 'disc', FAR.map(([x, y, l, r]) => peak(x, y, l, r, 640, '#ffa680', '#f0846a')).join(''),
      R(-800, 612, 3060, 400, '#d95a4e') + SHORE.map(([x, y, w]) => R(x, y, w, 5, '#f08a62', 'rx="2.5"')).join(''),
      NEAR.map(([x, y, l, r]) => peak(x, y, l, r, 760, '#fff1dc', '#f2bfb0')).join(''),
      P('M-800 1600V716Q-200 672 160 704T700 700T1240 702T2240 712V1600Z', '#8f2f4b') + P('M-800 1600V752Q-100 716 420 744T1240 742T2240 752V1600Z', '#6b2040')],
  },
};
