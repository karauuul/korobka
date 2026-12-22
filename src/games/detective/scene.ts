// Сцена гри на головній: піраміди й око.
import type { Scene } from '../scene.ts';
import { blink, clouds, P, stars } from '../scenery.ts';

const pyr = ([x, y, w, h]: number[]) => P(`M${x} ${y - h}L${x + w} ${y}H${x - w}Z`, '#8c1d42') + P(`M${x} ${y - h}L${x + w} ${y}H${x + w * 0.18}Z`, '#6f1538');
const PYR = [[30, 660, 300, 280], [420, 660, 200, 160], [1010, 660, 190, 150], [1450, 660, 300, 290], [-480, 660, 260, 210], [1980, 660, 260, 210]];

export const scene: Scene = {
  hero: {
    vb: [112, 18, 272, 218], eye: 163, hw: 206, hc: 246,
    svg: '<path fill="#241330" d="M42 330L246 30L441 330Z"/><path fill="none" stroke="#ff9161" stroke-width="2.4" d="M54 330L246 47L432 330"/><g transform="rotate(-10 248 129)"><g class="lids"><path fill="#170e25" d="M152 131Q239 18 340 130Q256 236 152 131Z"/><path fill="#fff5cf" d="M170 128Q243 50 323 128Q249 210 170 128Z"/><g class="look"><circle cx="245" cy="128" r="37" fill="#ffad34"/><circle cx="245" cy="128" r="24" fill="#1b1030"/><circle cx="233" cy="118" r="9" fill="#fff8e3"/></g></g><path class="lash" stroke="#180f27" stroke-width="7" stroke-linecap="round" d="M200 93L187 77M220 83L215 62M245 79V54M270 83L277 61M292 93L306 76"/></g>',
    act: blink,
  },
  world: {
    sky: ['#4a0f2e', '#a3253f'], fg: '#ffeed2', on: '#b3274b', disc: ['#b93445', '#dd4f4a', '#ff8a5c'],
    layers: () => [stars('#ffc9a8') + clouds('#72183a'), 'disc', PYR.map(pyr).join(''),
      P('M-800 1600V620Q-300 590 120 604T640 622T1180 600T2240 620V1600Z', '#66122f') + P('M-800 1600V640Q-200 600 200 616Q420 624 560 660Q200 650 -100 760L-800 800Z', '#7a1838'),
      P('M-800 1600V706Q-100 650 520 706T1240 684T2240 712V1600Z', '#3d0b25') + P('M520 706Q800 760 1240 684Q960 780 640 1000H260Q420 800 520 706Z', '#4c0f2c')],
  },
};
