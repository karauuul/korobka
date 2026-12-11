// Морський бій на головній: обкладинка (два поля в клітинку: наш флот і поле суперників з пострілами), значок. Без прев’ю.
import type { HomeGame } from '../home.ts';

/** Поле обкладинки 4 × 4: s палуба, h влучання, m мимо. */
function board(rows: string[], face: string, edge: string, r: number, x: number, y: number) {
  const cell = 32, pad = 21, n = rows.length;
  let marks = '';
  rows.forEach((row, ry) => [...row].forEach((ch, cx) => {
    const px = pad + cx * cell, py = pad + 30 + ry * cell;
    if (ch === 's' || ch === 'h') marks += `<rect x="${px + 2}" y="${py + 2}" width="${cell - 4}" height="${cell - 4}" rx="4" fill="${ch === 'h' ? '#ff6b3d' : '#d9e4f2'}"/>`;
    if (ch === 'h') marks += `<path d="M${px + 9} ${py + 9}l${cell - 18} ${cell - 18}M${px + cell - 9} ${py + 9}l${18 - cell} ${cell - 18}" stroke="#1c0b04" stroke-width="4" stroke-linecap="round"/>`;
    if (ch === 'm') marks += `<circle cx="${px + cell / 2}" cy="${py + cell / 2}" r="4.5" fill="#8db2ff"/>`;
  }));
  let grid = '';
  for (let k = 0; k <= n; k++) {
    grid += `<path d="M${pad + k * cell} ${pad + 30}v${n * cell}M${pad} ${pad + 30 + k * cell}h${n * cell}" stroke="rgb(255 255 255/.16)" stroke-width="2"/>`;
  }
  return `<svg viewBox="0 0 170 232" style="transform:translate(${x}px,${y}px) rotate(${r}deg)" aria-hidden="true"><rect y="6" width="170" height="226" rx="16" fill="${edge}"/>` +
    `<rect width="170" height="226" rx="16" fill="${face}"/><rect x="${pad}" y="${pad}" width="44" height="8" rx="4" fill="rgb(255 255 255/.22)"/>${grid}${marks}</svg>`;
}

export const home: HomeGame = {
  icon: '<path d="M3 15h18l-2.5 4.5h-13z"/><path d="M7 15v-4h7v4M10 11V5l5 3-5 2"/>',
  cover: () => board(['sss.', '....', 's..s', 's...'], '#1d5a8a', '#0b2338', -12, -54, 8)
    + board(['.m..', 'hh.m', '....', 'm.h.'], '#24242e', '#14141a', 8, 46, -4),
};
