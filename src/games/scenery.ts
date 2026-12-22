// Малюнки світів: спільні дрібниці для src/games/<id>/scene.ts. Одна система координат на всі екрани: кадр 1440 завширшки, край
// коробки на y=688, запас -780..2220 і -600..1600. У смузі назви (y 150..475, x 90..1345) нічого не малюємо, крім кола за героєм.
import { A } from '../shared/motion.ts';

/** Герой моргає: рух за замовчуванням (група .lids у малюнку). */
export const blink = (el: Element) => void A(el.querySelector('.lids'), [{ scale: '1 1' }, { scale: '1 .06', offset: 0.35 }, { scale: '1 .06', offset: 0.5 }, { scale: '1 1' }], { duration: 340 });

export const P = (d: string, f: string, x = '') => `<path d="${d}" fill="${f}" ${x}/>`;
export const R = (x: number, y: number, w: number, h: number, f: string, a = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}" ${a}/>`;
/** Випадковість із зерном: малюнок той самий щоразу. */
export const rnd = (s: number) => () => (s = (s * 16807) % 2147483647) / 2147483647;

const SKY = [[300, 40, 6], [420, 118, 5], [560, 34, 7], [668, 96, 5], [790, 44, 6], [905, 122, 5], [1010, 30, 8], [1130, 92, 6], [1262, 48, 6], [1390, 110, 8], [1404, 300, 5],
  [44, 250, 6], [60, 420, 5], [-140, 90, 7], [-320, 220, 6], [-90, 360, 5], [1560, 70, 6], [1690, 240, 7], [1840, 120, 5], [500, -120, 6], [760, -200, 7], [980, -90, 5], [260, -240, 6], [1200, -260, 6]];
export const stars = (f: string) => SKY.map(([x, y, r]) =>
  `<path class="tw" style="animation-delay:${-(Math.abs(x) * 7 + y * 3) % 4000}ms" transform="translate(${x} ${y}) scale(${r / 10})" fill="${f}" d="M0 -11Q1 -1 10 0Q1 1 0 11Q-1 1 -10 0Q-1 -1 0 -11"/>`).join('');
const cloud = (x: number, y: number, s: number, f: string) =>
  `<path fill="${f}" transform="translate(${x} ${y}) scale(${s})" d="M0 0H220A20 20 0 0 0 200 -20H168A26 26 0 0 0 120 -36A34 34 0 0 0 62 -28A22 22 0 0 0 30 -14H14A14 14 0 0 0 0 0Z"/>`;
export const clouds = (f: string) => `<g class="cl">${cloud(268, 122, 1.05, f) + cloud(1064, 132, 1.3, f) + cloud(-520, 250, 1.7, f) + cloud(1570, 230, 1.8, f)}</g>`;
