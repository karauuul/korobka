// Детектив клуб на головній: стос карток з оком (гра ще «скоро», прев’ю немає). Порт обкладинки з прототипу home-pitch/zrist-v2.
import type { HomeGame } from '../home.ts';

const CARDS: [string, string][] = [
  ['#18214a', '<circle cx="112" cy="62" r="36" fill="#ffc24a"/><circle cx="128" cy="50" r="32" fill="#18214a"/><g stroke="#ece5d6" stroke-width="5" stroke-linecap="round"><path d="M44 226 78 96M78 226l30-122M52 196h32M59 166h32M66 136h31"/></g><g fill="#ece5d6"><rect x="34" y="40" width="6" height="6" rx="1"/><rect x="58" y="74" width="5" height="5" rx="1"/><rect x="140" y="118" width="6" height="6" rx="1"/></g>'],
  ['#ffb547', '<path d="M20 113c22-34 44-50 65-50s43 16 65 50c-22 34-44 50-65 50s-43-16-65-50z" fill="#f3f1ec" stroke="#1d1005" stroke-width="7" stroke-linejoin="round"/><circle cx="85" cy="113" r="27" fill="#1d1005"/><circle cx="94" cy="104" r="8" fill="#ffb547"/><g stroke="#1d1005" stroke-width="6" stroke-linecap="round"><path d="M85 40v-16M48 52l-9-13M122 52l9-13"/></g>'],
  ['#b7a6ff', '<path d="M-10 226v-48c18-12 34-12 52 0s34 12 52 0 34-12 52 0 22 6 34 0v48z" fill="#7d6bd0"/><ellipse cx="80" cy="96" rx="46" ry="29" fill="#ff8a73"/><path d="M118 96l34-26v52z" fill="#ff8a73"/><circle cx="58" cy="88" r="6" fill="#1d1005"/><g fill="#f3f1ec"><circle cx="36" cy="44" r="7"/><circle cx="52" cy="24" r="4.5"/><circle cx="126" cy="150" r="5"/></g>'],
];
const card = (i: number, r: number, x: number, y: number) =>
  `<svg viewBox="0 0 170 226" style="transform:translate(${x}px,${y}px) rotate(${r}deg)" aria-hidden="true"><rect width="170" height="226" fill="${CARDS[i][0]}"/>${CARDS[i][1]}</svg>`;

export const home: HomeGame = {
  icon: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3" fill="currentColor"/>',
  cover: () => card(2, -13, -56, 6) + card(0, 11, 54, 2) + card(1, -2, 0, -14),
};
