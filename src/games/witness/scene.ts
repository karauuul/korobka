// Сцена гри: сова, що все бачила, а за нею село вдень: млин, хата, лан і соняшники.
import { A } from '../../shared/motion.ts';
import type { Scene } from '../scene.ts';
import { clouds, P, R } from '../scenery.ts';

const at = (x: number, y: number, k: number, svg: string) => `<g transform="translate(${x} ${y}) scale(${k})">${svg}</g>`;
/** Вітряк: зруб, дах, четверо крил. */
const mill = (x: number, y: number, k: number) => at(x, y, k, P('M-46 0L-34 -130H34L46 0Z', '#8a5530') + P('M0 -130H34L46 0H8Z', '#6f4226') + P('M-44 -126Q0 -190 44 -126Z', '#4a2a1a') + P('M-13 0V-38Q0 -54 13 -38V0Z', '#3b2010') +
  `<g transform="translate(0 -136)">${[22, 112, 202, 292].map((r) => `<g transform="rotate(${r})">${R(-3, -128, 6, 128, '#4a2a1a')}${R(3, -124, 26, 88, '#fff6df')}${[-106, -80, -54].map((h) => R(3, h, 26, 4, '#d9c49a')).join('')}</g>`).join('')}<circle r="9" fill="#3b2010"/></g>`);
/** Біла хата під стріхою. */
const hut = (x: number, y: number, k: number) => at(x, y, k, R(-78, -72, 156, 72, '#fffaf0') + R(-78, -12, 156, 12, '#3f7fd0') + P('M-104 -62L-62 -136H62L104 -62Q0 -78 -104 -62Z', '#e0a83a') + P('M10 -136H62L104 -62Q60 -70 22 -71Z', '#c98d24') + R(34, -158, 18, 34, '#fffaf0') +
  R(-14, -56, 30, 56, '#3f7fd0') + [-56, 38].map((a) => R(a, -52, 26, 24, '#3f7fd0') + R(a + 4, -48, 18, 16, '#ffe48a')).join(''));
const sunflower = (x: number, y: number, k: number) => at(x, y, k, `<path d="M0 0V-92" stroke="#2c7a3c" stroke-width="9" stroke-linecap="round"/>` + P('M0 -30Q34 -62 46 -30Q26 -14 0 -30ZM0 -46Q-34 -78 -46 -46Q-26 -30 0 -46Z', '#38944a') +
  Array.from({ length: 12 }, (_, i) => `<ellipse cy="-31" rx="9" ry="17" fill="${i % 2 ? '#ffc21f' : '#ffd84d'}" transform="translate(0 -104) rotate(${i * 30})"/>`).join('') + '<circle cy="-104" r="22" fill="#5a3216"/><circle cy="-104" r="13" fill="#7a4720"/>');
/** Борозни лану, що сходяться до обрію. */
const rows = (c: string) => Array.from({ length: 15 }, (_, i) => { const x = -900 + i * 230; return P(`M${720 + (x - 720) * 0.52} 600L${x} 1000H${x + 92}Z`, c); }).join('');

export const scene: Scene = {
  hero: {
    vb: [120, -18, 252, 262], eye: 132, hw: 210, hc: 246,
    svg: '<path fill="#5a341d" d="M138 340Q124 190 176 150H316Q368 190 354 340Z"/><path fill="#f4d9a4" d="M182 340Q172 214 246 206Q320 214 310 340Z"/><g fill="none" stroke="#b9793f" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"><path d="M212 236L224 246L236 236M256 236L268 246L280 236M234 262L246 272L258 262"/></g>' +
      '<g class="hd"><path fill="#7a4726" d="M150 8Q190 14 214 34Q246 26 278 34Q302 14 342 8Q350 46 340 78Q356 128 338 164Q306 210 246 210T154 164Q136 128 152 78Q142 46 150 8Z"/><path fill="#5a341d" d="M150 8Q190 14 214 34Q234 62 246 96Q258 62 278 34Q302 14 342 8Q338 44 304 58Q266 72 246 118Q226 72 188 58Q154 44 150 8Z"/>' +
      '<circle cx="199" cy="130" r="47" fill="#f4d9a4"/><circle cx="293" cy="130" r="47" fill="#f4d9a4"/><g class="lids"><circle cx="201" cy="131" r="35" fill="#ffb82e"/><circle cx="291" cy="131" r="35" fill="#ffb82e"/><g class="look"><circle cx="204" cy="132" r="21" fill="#1d1420"/><circle cx="288" cy="132" r="21" fill="#1d1420"/><circle cx="196" cy="123" r="7" fill="#fffaf0"/><circle cx="280" cy="123" r="7" fill="#fffaf0"/></g></g>' +
      '<path fill="#ff8a3c" d="M230 146Q246 134 262 146L246 180Z"/><path fill="#d9641c" d="M246 141Q256 141 262 146L246 180Z"/></g>',
    act: (e) => {
      const head = e.querySelector<SVGElement>('.hd')!;
      head.style.transformOrigin = '246px 150px';
      A(head, [{ rotate: '0deg' }, { rotate: '-24deg', offset: 0.35 }, { rotate: '-24deg', offset: 0.6 }, { rotate: '0deg' }], { duration: 900, easing: 'ease-in-out' });
    },
  },
  world: {
    sky: ['#4fadf5', '#c4eaff'], fg: '#0b2a49', on: '#14568f', night: '#b0740f', disc: ['#ffe9a0', '#ffdc6e', '#ffcb3a'],
    layers: () => [clouds('#eaf7ff'), 'disc',
      P('M-800 1600V600Q-460 520 -120 566T520 596T1080 566T1660 540T2240 596V1600Z', '#8ccf8e') + `<g class="low tall">${mill(26, 604, 1.15)}</g>` + mill(-420, 566, 0.8) + hut(1424, 604, 0.95) + mill(1840, 580, 0.9),
      P('M-800 1600V618Q-200 588 300 604T1000 606T1620 594T2240 616V1600Z', '#ffcf45') + `<g>${rows('#f2b526')}</g>`,
      [[-640, 1.2], [-250, 1.3], [-60, 1.05], [38, 1.3], [1402, 1.25], [1500, 1.05], [1760, 1.3], [2060, 1.1]].map(([x, k]) => sunflower(x, 730, k)).join(''),
      P('M-800 1600V706Q-200 684 420 704T1240 700T2240 708V1600Z', '#3f9a4d') + R(-800, 750, 3060, 900, '#2a7438')],
  },
};
