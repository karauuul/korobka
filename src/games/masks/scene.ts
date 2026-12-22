// Сцена гри на головній: бальна зала й маска.
import { A } from '../../shared/motion.ts';
import type { Scene } from '../scene.ts';
import { P, R } from '../scenery.ts';

const arch = (x: number, w: number, y: number, h: number) => `M${x} ${y + h}V${y + w / 2}A${w / 2} ${w / 2} 0 0 1 ${x + w} ${y + w / 2}V${y + h}Z`;
const ARCH = Array.from({ length: 13 }, (_, i) => -1054 + i * 256);
/** Завіса біля краю екрана: тканина, складки, перев’язь. */
const drape = (a: string, b: string, g: string) => '<g transform="scale(.62 1)">' + P('M-60 -640H172V60C168 130 138 270 68 372C50 520 54 700 62 1000H-60Z', a) +
  [[24, 8], [72, 30], [118, 50]].map(([x, k]) => P(`M${x} -640V60C${x} 150 ${x - 14} 260 ${k} 352C${k + 4} 300 ${x + 20} 200 ${x + 26} 60V-640Z`, b)).join('') + P('M10 384C12 560 8 720 12 1000H28C24 720 32 540 30 384Z', b) +
  P('M-60 352C10 392 44 392 76 362L80 386C46 420 8 416 -60 380Z', g) + P('M172 -640V60C168 130 138 270 68 372L78 380C152 280 184 150 188 60V-640Z', g) + '</g>';
/** Люстра зі свічками. */
const lamp = (x: number, y: number, f: string, l: string) => `<g><path stroke="${f}" stroke-width="3" d="M${x} -40V${y}"/><g transform="translate(${x} ${y}) scale(.8)"><path fill="none" stroke="${f}" stroke-width="7" stroke-linecap="round" d="M-92 8Q-88 52 0 54Q88 52 92 8M-50 8Q-46 34 0 36Q46 34 50 8M0 -20V70"/>` +
  [-92, -50, 0, 50, 92].map((a) => `<rect x="${a - 6}" y="-14" width="12" height="24" rx="2" fill="#fff6e0"/><path fill="${l}" d="M${a} -18Q${a - 12} -26 ${a} -48Q${a + 12} -26 ${a} -18Z"/>`).join('') + `<circle cy="76" r="9" fill="${f}"/></g></g>`;

export const scene: Scene = {
  hero: {
    vb: [126, -26, 242, 252], eye: 152, hw: 224, hc: 248,
    svg: '<path fill="#1f163f" d="M163 222Q189 129 248 115Q310 124 336 222L352 330H148Z"/><g transform="rotate(10 249 126)"><g class="fe"><path fill="#62d7b3" d="M242 94Q173 92 155 13Q223 23 242 94"/><path stroke="#352167" stroke-width="3" d="M247 104L180 41"/></g><g class="fe"><path fill="#fb82b8" d="M254 96Q274 18 333 10Q327 75 254 96"/><path stroke="#352167" stroke-width="3" d="M247 108L310 42"/></g><g class="fe"><path fill="#ffc455" d="M250 93Q207 57 245 -15Q282 52 250 93"/><path stroke="#352167" stroke-width="3" d="M248 102L246 16"/></g><path fill="#ffbf4d" d="M142 73Q203 65 247 94Q299 63 354 69C324 106 347 162 286 173Q264 174 247 145Q233 175 206 173C158 167 175 111 142 73Z"/><path fill="#261343" d="M152 79Q208 76 247 103Q288 76 341 76C312 121 329 151 286 162Q267 162 247 134Q227 165 203 161C172 154 180 110 152 79Z"/><path fill="#ff905b" d="M174 102Q206 98 232 134Q190 151 174 102M320 102Q288 98 262 134Q304 151 320 102Z"/><path fill="#fff5cd" d="M180 107Q208 105 229 134Q196 141 180 107M314 107Q286 105 265 134Q298 141 314 107Z"/><g class="look"><circle cx="205" cy="120" r="7.5" fill="#261343"/><circle cx="290" cy="120" r="7.5" fill="#261343"/></g><path fill="#73e5be" d="M247 82L261 110L247 142L233 110Z"/><path fill="#38a78f" d="M247 82V142L233 110Z"/><path fill="#ffbb58" d="M184 165L181 187L173 177ZM312 162L313 184L321 173Z"/></g>',
    act: (e) => e.querySelectorAll<SVGElement>('.fe').forEach((x, i) => {
      x.style.transformOrigin = ['100% 100%', '0% 100%', '50% 100%'][i];
      A(x, [{ rotate: '0deg' }, { rotate: ['-14deg', '14deg', '7deg'][i], offset: 0.3 }, { rotate: ['6deg', '-6deg', '-5deg'][i], offset: 0.65 }, { rotate: '0deg' }], { duration: 760, delay: i * 50, easing: 'ease-in-out' });
    }),
  },
  world: {
    sky: ['#24114f', '#5a2f9e'], fg: '#fff0d6', on: '#6a3cc0', disc: ['#6338ad', '#8557cd', '#ffdf9f'],
    layers: () => [R(-800, -620, 3060, 1640, '#371a6d') + ARCH.map((x) => P(arch(x, 214, 170, 900), '#3e1f7a') + P(arch(x + 14, 186, 186, 900), '#371a6d')).join('') + R(-800, 86, 3060, 8, '#44237f', 'class="cl"'),
      'disc', R(-800, 640, 3060, 12, '#4a2788') + Array.from({ length: 96 }, (_, i) => R(-790 + i * 32, 652, 10, 90, '#4a2788')).join(''), R(-800, 716, 3060, 900, '#1b0c3d'),
      { top: lamp(690, 62, '#e2a03f', '#ffcf6b') }, { left: drape('#a02a63', '#7f1d52', '#ffb84d') }, { right: drape('#a02a63', '#7f1d52', '#ffb84d') }],
  },
};
