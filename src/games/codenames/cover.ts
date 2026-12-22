// Обкладинка гри: ключ капітана між двома картками слів. Джерело для scripts/covers.py (src/assets/cover-<id>.svg), на сторінки не йде.
const CN_KEY = 'bobsbosbkbsbobsobsobbosbo';
function card(kind: 'key' | 'b' | 'o', r: number, x: number, y: number) {
  let inner: string;
  if (kind === 'key') {
    let g = '';
    for (let i = 0; i < 25; i++) {
      const t = CN_KEY[i], cx = 17 + (i % 5) * 28, cy = 62 + Math.floor(i / 5) * 28;
      const f = ({ b: '#5b82ff', o: '#ff6b3d', s: '#e8e1d0', k: '#f3f1ec' } as Record<string, string>)[t];
      g += `<rect x="${cx}" y="${cy}" width="24" height="24" rx="6" fill="${f}"${t === 'k' ? ' stroke="#101114" stroke-width="5"' : ''}/>`;
    }
    inner = `<rect width="170" height="226" fill="#16182a"/><rect x="17" y="22" width="56" height="16" rx="8" fill="#ff6b3d"/><rect x="97" y="22" width="56" height="16" rx="8" fill="#5b82ff"/>${g}`;
  } else {
    const c = kind === 'b' ? '#5b82ff' : '#ff6b3d', w = kind === 'b' ? 'ХВИЛЯ' : 'ЗІРКА';
    inner = `<rect width="170" height="226" fill="#ece5d6"/><rect x="14" y="14" width="142" height="198" rx="10" fill="none" stroke="#c9c0ab" stroke-width="3"/>` +
      `<rect x="30" y="134" width="110" height="52" rx="10" fill="${c}"/><text x="85" y="168" text-anchor="middle" font-family="Unbounded,sans-serif" font-weight="700" font-size="19" fill="#101114">${w}</text>` +
      `<text x="85" y="62" text-anchor="middle" font-family="Unbounded,sans-serif" font-weight="700" font-size="15" fill="#9d968a" transform="rotate(180 85 56)">${w}</text>`;
  }
  return `<svg viewBox="0 0 170 226" style="transform:translate(${x}px,${y}px) rotate(${r}deg)" aria-hidden="true">${inner}</svg>`;
}

export const cover = () => card('o', -12, -58, 8) + card('b', 11, 56, 4) + card('key', -2, 0, -10);
