// Малюнок рядком: штрихи через крапку, у штриху колір, товщина і точки по чотири знаки base64url (по 12 біт на x та y).
// Аркуш 1000 на 1000, навколо нього поля по 140: штрих, що вийшов за край, іде рівно за край, а не вздовж нього.
// Без DOM: формат перевіряє сервер, пише й читає клієнт.
export const FIELD = 1000;
const EDGE = 140, STEP = 3.2;
/** Довжина рядка: кадр сокета 16 КБ, а стан гри копіюється на кожну дію. Це 2500 точок. */
export const INK_MAX = 10_000;
/** Папір і фарби; останній «колір» це гумка (папір). */
export const PAPER = '#fffaf0';
export const COLORS = ['#1d1a26', '#e8412f', '#ff9d2e', '#ffd43a', '#3fae5a', '#2f7fe0', '#ff8fb8', '#8a5a36', PAPER] as const;
export const ERASER = COLORS.length - 1;
export const SIZES = [10, 28, 72] as const;

export type Stroke = { c: number; s: number; p: number[] };   // p: x, y, x, y…
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const INK_RE = /^[0-8][0-2](?:[\w-]{4})+(?:\.[0-8][0-2](?:[\w-]{4})+)*$/;
export const isInk = (v: string) => v.length <= INK_MAX && INK_RE.test(v);

const put = (n: number) => { const k = Math.max(0, Math.min(4095, Math.round((n + EDGE) * STEP))); return ABC[k >> 6] + ABC[k & 63]; };
const take = (t: string, i: number) => ((ABC.indexOf(t[i]) << 6) | ABC.indexOf(t[i + 1])) / STEP - EDGE;
export const packStroke = ({ c, s, p }: Stroke) => {
  let out = `${c}${s}`;
  for (const n of p) out += put(n);
  return out;
};
export const pack = (strokes: readonly Stroke[]) => strokes.map(packStroke).join('.');
export const unpack = (v: string): Stroke[] => (v ? v.split('.') : []).map((t) => {
  const p: number[] = [];
  for (let i = 2; i + 1 < t.length; i += 2) p.push(take(t, i));
  return { c: +t[0], s: +t[1], p };
});

/** Штрих без зайвих точок (Рамер, Дуглас, Пекер): крива лишається тією самою на око, а рядок коротший у кілька разів. */
export function thin(p: readonly number[], tol = 1.4): number[] {
  const n = p.length / 2;
  if (n < 3) return [...p];
  const keep = new Uint8Array(n), todo: [number, number][] = [[0, n - 1]];
  keep[0] = keep[n - 1] = 1;
  while (todo.length) {
    const [a, b] = todo.pop()!, ax = p[a * 2], ay = p[a * 2 + 1], dx = p[b * 2] - ax, dy = p[b * 2 + 1] - ay, sq = dx * dx + dy * dy;
    let far = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      // до відрізка, а не до прямої: інакше рух туди й назад по одній лінії (штриховка) зникав би
      const x = p[i * 2] - ax, y = p[i * 2 + 1] - ay, t = sq ? Math.max(0, Math.min(1, (x * dx + y * dy) / sq)) : 0, d = Math.hypot(x - t * dx, y - t * dy);
      if (d > far) { far = d; at = i; }
    }
    if (far > tol) { keep[at] = 1; todo.push([a, at], [at, b]); }
  }
  return p.filter((_, i) => keep[i >> 1]);
}
