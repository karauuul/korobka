// Обкладинка гри: віяло карток, моя сорочкою. Джерело для scripts/covers.py (src/assets/cover-<id>.svg), на сторінки не йде.
/** Картка обкладинки: лице кольору фішки зі словом або сорочка зі знаком питання (моя). */
function card(face: string, edge: string, word: string | null, r: number, x: number, y: number, tx = 85) {
  const inner = word
    ? `<rect width="170" height="226" rx="16" fill="${face}"/><rect x="12" y="12" width="146" height="202" rx="10" fill="none" stroke="rgb(16 17 20/.14)" stroke-width="3"/>` +
      `<text x="${tx}" y="62" text-anchor="middle" font-family="Unbounded,sans-serif" font-weight="700" font-size="${word.length > 3 ? 18 : 26}" fill="#101114">${word}</text>`
    : `<rect width="170" height="226" rx="16" fill="#24242e"/><rect x="12" y="12" width="146" height="202" rx="10" fill="none" stroke="rgb(255 255 255/.1)" stroke-width="3"/>` +
      `<text x="85" y="150" text-anchor="middle" font-family="Unbounded,sans-serif" font-weight="700" font-size="96" fill="#ffc24a">?</text>`;
  return `<svg viewBox="0 0 170 232" style="transform:translate(${x}px,${y}px) rotate(${r}deg)" aria-hidden="true"><rect y="6" width="170" height="226" rx="16" fill="${edge}"/>${inner}</svg>`;
}

export const cover = () => card('#6fd8ae', '#2f7a5c', 'КІТ', -13, -56, 6, 48) + card('#ff8a73', '#a24a37', 'ШРЕК', 11, 54, 2, 132) + card('', '#14141a', null, -2, 0, -14);
