// Свідки на головній: обкладинка (стійка з трьома картками: дві чужі з назвами й кольором, третя сорочкою, бо своїх не бачиш), значок.
import type { HomeGame } from '../home.ts';

/** Картка стійки: лице кольору з назвою і групою або сорочка зі знаком питання. */
function card(face: string | null, word: string, group: string, x: number, r: number) {
  const body = face
    ? `<rect width="96" height="132" rx="12" fill="${face}"/><rect x="8" y="8" width="80" height="116" rx="8" fill="none" stroke="rgb(16 17 20/.16)" stroke-width="2.5"/>` +
      `<text x="48" y="34" text-anchor="middle" font-family="Onest,sans-serif" font-weight="600" font-size="11" fill="rgb(16 17 20/.6)">${group}</text>` +
      `<text x="48" y="78" text-anchor="middle" font-family="Unbounded,sans-serif" font-weight="700" font-size="${word.length > 5 ? 12 : 15}" fill="#101114">${word}</text>`
    : `<rect width="96" height="132" rx="12" fill="#24242e"/><rect x="8" y="8" width="80" height="116" rx="8" fill="none" stroke="rgb(255 255 255/.1)" stroke-width="2.5"/>` +
      `<text x="48" y="90" text-anchor="middle" font-family="Unbounded,sans-serif" font-weight="700" font-size="52" fill="#ffc24a">?</text>`;
  return `<g transform="translate(${x} 34) rotate(${r} 48 132)"><rect y="4" width="96" height="132" rx="12" fill="rgb(0 0 0/.45)"/>${body}</g>`;
}

export const home: HomeGame = {
  icon: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5.5 5.5"/><path d="M8.5 10.5h4"/>',
  cover: () => `<svg viewBox="0 0 170 232" aria-hidden="true"><rect y="6" width="170" height="226" rx="16" fill="#0d2420"/><rect width="170" height="226" rx="16" fill="#1d4b43"/>` +
    card('#f06558', 'МАЯК', 'Де', 6, -9) + card(null, '', '', 37, 0) + card('#ffc24a', 'КЛЮЧ', 'Чим', 68, 9) +
    `<rect x="10" y="160" width="150" height="26" rx="8" fill="#0d2420"/><rect x="10" y="156" width="150" height="24" rx="8" fill="#2c6b5f"/></svg>`,
};
