// Сцена гри: морж у капітанському кашкеті з паперовим корабликом, а за ним вечірнє море, маяк і кораблі на обрії.
import { A } from '../../shared/motion.ts';
import type { Scene } from '../scene.ts';
import { clouds, P, R } from '../scenery.ts';

const at = (x: number, y: number, k: number, svg: string) => `<g transform="translate(${x} ${y}) scale(${k})">${svg}</g>`;
/** Маяк на скелі: смуги, галерея, ліхтар. */
const lighthouse = (x: number, y: number, k: number) => at(x, y, k, P('M-120 20Q-104 -34 -54 -30Q-20 -56 34 -38Q92 -36 124 20Z', '#5a3a5c') + P('M20 -42Q92 -36 124 20H52Z', '#452a49') +
  P('M-40 -34L-28 -230H28L40 -34Z', '#fff3dc') + P('M8 -230H28L40 -34H14Z', '#ecd3b0') + P('M-37 -84L-34 -132H34L37 -84ZM-31 -180L-28 -226H28L31 -180Z', '#e2493a') + R(-44, -242, 88, 14, '#3a2340') + R(-24, -284, 48, 42, '#ffe48a') + P('M-32 -282L0 -316L32 -282Z', '#e2493a') + R(-4, -284, 8, 42, '#3a2340'));
/** Корабель на обрії. */
const ship = (x: number, y: number, k: number, hull: string, flag: string) => at(x, y, k, R(-6, -112, 8, 70, '#3a2340') + P('M2 -112L52 -96L2 -80Z', flag) + R(-46, -58, 78, 34, '#fff3dc') + [-30, -8, 14].map((a) => `<circle cx="${a}" cy="-41" r="6" fill="#3a2340"/>`).join('') + P('M-104 -26H112L84 24H-82Z', hull) + P('M-93 -2H98L84 24H-82Z', '#3a2340', 'opacity=".28"'));
const gull = (x: number, y: number, k: number) => at(x, y, k, '<path d="M-34 -8Q-16 -22 0 0Q16 -22 34 -8" fill="none" stroke="#fff6e4" stroke-width="7" stroke-linecap="round"/>');
/** Гребінь хвиль від краю до краю. */
const waves = (y: number, w: number, h: number, c: string) => P(`M-800 1600V${y}` + `q${w / 2} ${-h} ${w} 0`.repeat(Math.ceil(3060 / w)) + 'V1600Z', c);

export const scene: Scene = {
  hero: {
    vb: [112, -30, 272, 276], eye: 122, hw: 214, hc: 246,
    svg: '<path fill="#7b4a3c" d="M128 340Q112 204 168 160H324Q380 204 364 340Z"/><path fill="#1f3a5f" d="M124 340Q118 236 160 214L246 256L332 214Q374 236 368 340Z"/><path fill="#ffc24a" d="M238 268H254V284H238ZM238 306H254V322H238Z"/>' +
      '<g class="hd"><path fill="#96604c" d="M150 116Q150 28 246 28T342 116Q350 212 246 216Q142 212 150 116Z"/><path fill="#7b4a3c" d="M300 44Q342 68 342 116Q348 200 268 215Q322 170 300 44Z"/>' +
      '<path fill="#fffaf0" d="M208 186H232L226 262Q220 274 214 262ZM260 186H284L278 262Q272 274 266 262Z"/><path fill="#dccbb0" d="M224 186H232L226 262Q223 268 220 268ZM276 186H284L278 262Q275 268 272 268Z"/>' +
      '<g class="lids"><circle cx="202" cy="118" r="19" fill="#fffae8"/><circle cx="290" cy="118" r="19" fill="#fffae8"/><g class="look"><circle cx="206" cy="121" r="11" fill="#1d1420"/><circle cx="286" cy="121" r="11" fill="#1d1420"/><circle cx="202" cy="117" r="4" fill="#fffaf0"/><circle cx="282" cy="117" r="4" fill="#fffaf0"/></g></g>' +
      '<path fill="#d9a285" d="M246 146Q288 134 306 166Q312 206 272 206Q252 206 246 190Q240 206 220 206Q180 206 186 166Q204 134 246 146Z"/><path fill="#1d1420" d="M224 142Q246 128 268 142Q264 160 246 162Q228 160 224 142Z"/>' +
      '<g fill="#7b4a3c"><circle cx="208" cy="174" r="4"/><circle cx="224" cy="186" r="4"/><circle cx="204" cy="190" r="4"/><circle cx="284" cy="174" r="4"/><circle cx="268" cy="186" r="4"/><circle cx="288" cy="190" r="4"/></g>' +
      '<g class="cap"><path fill="#fff6e4" d="M144 40Q136 -16 246 -20T348 40Q300 58 246 58T144 40Z"/><path fill="#e8d7b8" d="M300 -8Q346 6 348 40Q322 50 292 54Q318 22 300 -8Z"/><path fill="#1f3a5f" d="M160 40Q246 70 332 40V68Q246 96 160 68Z"/><path fill="#101c30" d="M172 70Q246 98 320 70Q312 96 246 98T172 70Z"/><path fill="#ffc24a" d="M246 20L253 35L269 37L257 48L260 64L246 56L232 64L235 48L223 37L239 35Z"/></g></g>',
    act: (e) => {
      const cap = e.querySelector<SVGElement>('.cap')!;
      cap.style.transformOrigin = '330px 60px';
      A(cap, [{ transform: 'none' }, { transform: 'translateY(-26px) rotate(14deg)', offset: 0.35 }, { transform: 'translateY(-26px) rotate(14deg)', offset: 0.55 }, { transform: 'none' }], { duration: 820, easing: 'ease-in-out' });
    },
  },
  world: {
    sky: ['#ff9f8e', '#ffe0b8'], fg: '#2b1838', sun: '#2b1838', on: '#174a6b', night: '#1b5f86', disc: ['#ffc59a', '#ffd6a0', '#fff0c4'],
    layers: () => [clouds('#ffd0b4') + gull(1010, 112, 0.9) + gull(1100, 76, 0.6) + gull(-300, 120, 1.1) + gull(1700, 130, 1), 'disc',
      P('M-800 1600V566H2260V1600Z', '#3f9db0') + ship(1420, 566, 0.62, '#ff6b3d', '#ff6b3d') + `<g class="low">${ship(-330, 566, 0.9, '#5b82ff', '#5b82ff')}</g>` + ship(1850, 566, 0.8, '#5b82ff', '#5b82ff'),
      waves(606, 170, 18, '#2c8099') + `<g class="low tall">${lighthouse(40, 634, 1.02)}</g>`,
      waves(654, 210, 24, '#1f6583'),
      waves(714, 250, 28, '#174a6b')],
  },
};
