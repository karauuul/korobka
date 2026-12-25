// Сцена гри на головній: місто вночі й шпигун у капелюсі.
import { A } from '../../shared/motion.ts';
import type { Scene } from '../scene.ts';
import { clouds, P, rnd, stars } from '../scenery.ts';

/** Ряд будинків: дахи, вежі й вікна (win: колір і частка засвічених). Нижче коробки вікон немає. */
function city(seed: number, base: number, lo: number, hi: number, wl: number, wh: number, f: string, win?: [string, number]) {
  const r = rnd(seed);
  let d = '', w = '';
  for (let x = -800; x < 2240;) {
    const W = wl + r() * (wh - wl), H = lo + (hi - lo) * r(), y = base - H, k = r();
    d += `M${x.toFixed(1)} 1600V${y.toFixed(1)}` + (k < 0.2 ? `l${W / 2} ${-Math.min(W * 0.3, 26)}l${W / 2} ${Math.min(W * 0.3, 26)}` : k < 0.38 ? `h${W * 0.22}v-14h${W * 0.56}v14h${W * 0.22}`
      : k < 0.55 ? `l${W} ${-Math.min(W * 0.24, 24)}` : `h${W}`) + 'V1600Z';
    if (win) {
      const c = Math.max(2, Math.floor(W / 26)), g = W / c;
      for (let i = 0; i < c; i++) for (let j = 0; j < Math.floor(H / 32); j++) {
        if (r() < win[1] && y + 22 + j * 32 < 570) w += `<rect ${r() < 0.12 ? `class="wk" style="animation-delay:${-(r() * 9000 | 0)}ms"` : ''} x="${(x + g * i + g / 2 - 4.5).toFixed(1)}" y="${(y + 22 + j * 32).toFixed(1)}" width="9" height="13" rx="1.5" fill="${win[0]}"/>`;
      }
    }
    x += W - 1;
  }
  return P(d, f) + w;
}
const dome = (x: number, y: number, s: number, f: string) => `<g transform="translate(${x} ${y}) scale(${s})" fill="${f}"><path d="M-26 500V0C-44 -26 -26 -52 0 -78C26 -52 44 -26 26 0V500ZM-2 -78V-112H2V-78ZM-9 -102H9V-98H-9Z"/></g>`;
const tower = (x: number, y: number, f: string) => `<path fill="none" stroke="${f}" stroke-width="5" d="M${x - 44} 700L${x - 9} ${y + 90}V${y + 50}H${x + 9}V${y + 90}L${x + 44} 700M${x - 36} 640L${x + 30} 580M${x + 36} 640L${x - 30} 580M${x - 24} 540L${x + 19} 480M${x + 24} 540L${x - 19} 480M${x} ${y + 50}V${y - 40}M${x - 18} ${y + 92}H${x + 18}"/>`;

export const scene: Scene = {
  hero: {
    vb: [112, 4, 268, 246], eye: 154, hw: 196, hc: 263, base: [90, 368],
    svg: '<g transform="rotate(9 252 124)"><path fill="#0e1538" d="M224 83L314 65V155L365 198V250H132L216 156L203 140Z"/><path fill="#ff8358" d="M224 79L294 84L266 151L246 170L221 158L218 139L199 136L222 112Z"/><path fill="#b53532" d="M275 102L244 102L241 140L258 132L257 163L303 120V85Z"/><path fill="#0b1028" d="M219 110L281 102L272 120Q244 137 233 110L230 110L222 125L213 123Z"/><path class="glint" fill="#fff" d="M247 111L262 109L249 118Z"/><g class="hat"><path fill="#101737" d="M179 96L213 76L224 25L277 36L299 27L318 76L352 94Z"/><path fill="#ff7944" d="M214 73L316 65L320 78H212Z"/><path stroke="#151433" stroke-width="8" stroke-linecap="round" d="M171 96L354 93"/></g><path fill="#141a38" d="M127 250L236 174L278 241L312 145L369 172L414 400H50Z"/><path fill="#547bff" d="M230 225L260 164L333 122L310 183L368 223L372 330H262Z"/><path fill="#1d2b81" d="M218 223L195 155L257 181L249 229L252 330H200Z"/></g>',
    act: (e) => A(e.querySelector('.hat'), [{ translate: '0 0', rotate: '0deg' }, { translate: '6px -26px', rotate: '9deg', offset: 0.4 }, { translate: '0 0', rotate: '0deg' }], { duration: 620 }),
  },
  world: {
    sky: ['#141a55', '#2f45ba'], fg: '#fff6e0', on: '#3450dd', disc: ['#3b54c9', '#5f7be8', '#f3ecd2'],
    layers: () => [stars('#dfe6ff') + clouds('#2c3f9f'), 'disc', city(77, 700, 95, 205, 58, 124, '#2a3fae') + tower(1398, 300, '#2a3fae') + tower(-420, 300, '#2a3fae'),
      city(1234, 730, 70, 175, 64, 132, '#1e2f8c', ['#ffd27a', 0.34]) + dome(330, 606, 1, '#1e2f8c') + dome(272, 640, 0.7, '#1e2f8c') + dome(390, 642, 0.7, '#1e2f8c'),
      city(909, 770, 60, 165, 96, 190, '#1a2670')],
  },
};
