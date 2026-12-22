// Обкладинка гри: три аркуші з каракулями. Джерело для scripts/covers.py (src/assets/cover-<id>.svg), на сторінки не йде.
const sheet = (body: string, r: number, x: number, y: number) =>
  `<svg viewBox="0 0 170 232" style="transform:translate(${x}px,${y}px) rotate(${r}deg)" aria-hidden="true"><rect y="6" width="170" height="226" rx="16" fill="#c9b48c"/><rect width="170" height="226" rx="16" fill="#fffaf0"/><g fill="none" stroke-width="11" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`;
const sun = '<circle cx="62" cy="70" r="30" stroke="#ff9d2e"/><path stroke="#ff9d2e" d="M62 18V26M62 114V122M10 70H18M106 70H114M26 34L32 40M98 34L92 40M26 106L32 100M98 106L92 100"/>';
const house = '<path stroke="#2f7fe0" d="M58 120V72L102 34L146 72V120Z"/><path stroke="#e8412f" d="M92 120V92H112V120"/>';
const cat = '<path stroke="#1d1a26" d="M40 116V50L68 74H102L130 50V116Q130 162 85 162T40 116Z"/><path stroke="#1d1a26" d="M66 102V110M104 102V110M74 130Q85 140 96 130"/><path stroke="#e8412f" d="M30 188Q60 172 85 188T140 186"/>';
export const cover = () => sheet(sun, -13, -56, 6) + sheet(house, 11, 54, 2) + sheet(cat, -2, 0, -14);
