// Обкладинка гри: три картки свідків, середня вночі. Джерело для scripts/covers.py (src/assets/cover-<id>.svg), на сторінки не йде.
import { PAINT, VB, night, picture } from './art.ts';
import { CARD } from './types.ts';

const card = (id: string, r: number, x: number, y: number) => {
  const c = PAINT[CARD[id].color], pic = picture(id).replace(/^<svg[^>]*>|<\/svg>$/g, ''), [vx, vy, w] = VB.split(' ').map(Number), k = 150 / w;
  return `<svg viewBox="0 0 170 232" style="transform:translate(${x}px,${y}px) rotate(${r}deg)" aria-hidden="true"><rect y="6" width="170" height="226" rx="16" fill="${c.edge}"/><rect width="170" height="226" rx="16" fill="${c.face}"/>` +
    `<rect x="10" y="10" width="150" height="158" rx="12" fill="${night(id) ? c.deep : c.face}"/><g transform="translate(${10 - vx * k} ${14 - vy * k}) scale(${k.toFixed(3)})">${pic}</g>` +
    `<text x="85" y="205" text-anchor="middle" font-size="25" fill="#1d1626">${CARD[id].name}</text></svg>`;
};
export const cover = () => card('who:3', -13, -56, 6) + card('what:4', 11, 54, 2) + card('where:5', -2, 0, -14);
