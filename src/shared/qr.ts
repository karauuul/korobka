// QR для посилання на кімнату, без залежності: байтовий режим, рівень L, версії 1–5 (до 106 байтів; там один блок, тож без
// перемежування). ponytail: маска завжди 0, а не найкраща з восьми: код з екрана чистий, читачу вистачає й її.
const DATA = [19, 34, 55, 80, 108], EC = [7, 10, 15, 20, 26];

// поле GF(256) з многочленом 0x11d
const EXP: number[] = [], LOG: number[] = [];
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x = (x << 1) ^ (x & 128 ? 0x11d : 0); }
const mul = (a: number, b: number) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

/** Код Ріда-Соломона: остача від ділення даних на твірний многочлен степеня n. */
function check(data: number[], n: number): number[] {
  let gen = [1];
  for (let i = 0; i < n; i++) gen = [...gen, 0].map((g, k) => g ^ mul(gen[k - 1] ?? 0, EXP[i]));
  const rem = [...data, ...Array<number>(n).fill(0)];
  for (let i = 0; i < data.length; i++) { const f = rem[i]; gen.forEach((g, k) => { rem[i + k] ^= mul(g, f); }); }
  return rem.slice(data.length);
}

/** Матриця модулів (true: темний) без тихої зони; null: текст не влазить. */
export function qr(text: string): boolean[][] | null {
  const bytes = [...new TextEncoder().encode(text)], v = DATA.findIndex((d) => bytes.length + 2 <= d);
  if (v < 0) return null;
  // 0100, довжина, дані, 0000: рівно ціле число байтів, далі заповнення
  const nib = [4, bytes.length >> 4, bytes.length & 15, ...bytes.flatMap((b) => [b >> 4, b & 15]), 0];
  const data = Array.from({ length: nib.length / 2 }, (_, i) => (nib[2 * i] << 4) | nib[2 * i + 1]);
  for (let i = 0; data.length < DATA[v]; i++) data.push(i % 2 ? 0x11 : 0xec);
  const bits = [...data, ...check(data, EC[v])].flatMap((b) => Array.from({ length: 8 }, (_, i) => (b >> (7 - i)) & 1));

  const n = 21 + 4 * v, m: (boolean | undefined)[][] = Array.from({ length: n }, () => Array(n).fill(undefined));
  const ring = (cy: number, cx: number, r: number, dark: (d: number) => boolean) => {
    for (let y = Math.max(0, cy - r); y <= Math.min(n - 1, cy + r); y++) for (let x = Math.max(0, cx - r); x <= Math.min(n - 1, cx + r); x++)
      m[y][x] = dark(Math.max(Math.abs(y - cy), Math.abs(x - cx)));
  };
  for (const [y, x] of [[3, 3], [3, n - 4], [n - 4, 3]]) ring(y, x, 4, (d) => d !== 2 && d !== 4);
  if (v) ring(n - 7, n - 7, 2, (d) => d !== 1);
  for (let i = 8; i < n - 8; i++) m[6][i] = m[i][6] = i % 2 === 0;
  // формат: рівень L (01), маска 0, BCH(15,5) і XOR
  let f = 0b01000 << 10;
  for (let i = 4; i >= 0; i--) if (f & (1 << (i + 10))) f ^= 0x537 << i;
  f = ((0b01000 << 10) | f) ^ 0x5412;
  for (let i = 0; i < 15; i++) {
    const on = !!(f & (1 << i));
    m[i < 6 ? i : i < 8 ? i + 1 : n - 15 + i][8] = on;
    m[8][i < 8 ? n - 1 - i : i < 9 ? 7 : 14 - i] = on;
  }
  m[n - 8][8] = true;
  // дані змійкою парами стовпців справа наліво, стовпець 6 зайнятий
  let k = 0;
  for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right--;
    for (let i = 0; i < n; i++) for (const x of [right, right - 1]) {
      const y = up ? n - 1 - i : i;
      if (m[y][x] === undefined) m[y][x] = !!((bits[k++] ?? 0) ^ ((y + x) % 2 ? 0 : 1));
    }
  }
  return m as boolean[][];
}
