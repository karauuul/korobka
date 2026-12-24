// Обкладинка гри: два поля в клітинку, а між ними корабель. Джерело для scripts/covers.py (src/assets/cover-<id>.svg), на сторінки не йде.
const card = (r: number, x: number, y: number, face: string, edge: string, body: string) =>
  `<svg viewBox="0 0 170 232" style="transform:translate(${x}px,${y}px) rotate(${r}deg)" aria-hidden="true"><rect y="6" width="170" height="226" rx="16" fill="${edge}"/><rect width="170" height="226" rx="16" fill="${face}"/>${body}</svg>`;

/** Поле 4 × 5: корпуси [клітинка, довжина, сторч], влучання й промахи. */
function sea(line: string, hull: string, ships: [number, number, boolean][], hits: number[], miss: number[]) {
  const c = 34, x0 = 17, y0 = 28, at = (i: number) => [x0 + (i % 4) * c, y0 + Math.floor(i / 4) * c];
  let s = '';
  for (let k = 0; k <= 5; k++) s += `<path d="M${x0} ${y0 + k * c}h${4 * c}" stroke="${line}" stroke-width="2.5"/>`;
  for (let k = 0; k <= 4; k++) s += `<path d="M${x0 + k * c} ${y0}v${5 * c}" stroke="${line}" stroke-width="2.5"/>`;
  for (const [i, len, tall] of ships) { const [x, y] = at(i); s += `<rect x="${x + 4}" y="${y + 4}" width="${tall ? c - 8 : len * c - 8}" height="${tall ? len * c - 8 : c - 8}" rx="13" fill="${hull}"/>`; }
  for (const i of hits) { const [x, y] = at(i); s += `<rect x="${x + 3}" y="${y + 3}" width="28" height="28" rx="9" fill="#ff6b3d"/><path d="M${x + 11} ${y + 11}l12 12M${x + 23} ${y + 11}l-12 12" stroke="#1c0b04" stroke-width="4.5" stroke-linecap="round"/>`; }
  for (const i of miss) { const [x, y] = at(i); s += `<circle cx="${x + 17}" cy="${y + 17}" r="5.5" fill="${hull}"/>`; }
  return s;
}
const ship = '<circle cx="124" cy="56" r="24" fill="#ffe19a"/><path fill="#0d3a57" d="M80 54h10v44H80Z"/><path fill="#ff6b3d" d="M90 54l44 15-44 15Z"/><rect x="52" y="96" width="66" height="32" rx="6" fill="#ece5d6"/><g fill="#0d3a57"><circle cx="68" cy="112" r="6"/><circle cx="86" cy="112" r="6"/><circle cx="104" cy="112" r="6"/></g><path fill="#ff6b3d" d="M16 126H154L134 176H36Z"/><path fill="#a83c17" d="M27 154H143L134 176H36Z"/>' +
  '<path fill="#0d3a57" d="M0 166Q14 152 28 166T57 166T85 166T113 166T142 166T170 166V210Q170 226 154 226H16Q0 226 0 210Z"/><path fill="none" stroke="#5fb6c9" stroke-width="5" stroke-linecap="round" d="M24 192Q34 184 44 192T64 192M96 202Q106 194 116 202T136 202"/>';

export const cover = () => card(-13, -56, 6, '#ece5d6', '#a79f8d', sea('#b9cbe0', '#3553d4', [[0, 3, false], [7, 3, true], [12, 2, false]], [1], [9]))
  + card(11, 54, 2, '#174a6b', '#0a2436', sea('#3f7597', '#dbe5f2', [], [5, 6], [2, 12, 19]))
  + card(-2, 0, -14, '#86d3d8', '#3a7f8c', ship);
