// Картонна коробка (макет agent/design/v7/box): зовні крафт, зсередини світлий папір, на кожному зрізі видно гофру. Два шари SVG:
// back за героями (бічні клапани, зріз стінок і нутро), front перед ними (тінь, лице, передній клапан, відгорнутий наперед).
// Заднього клапана не видно: він відгорнутий за коробку, лишається тільки зріз стінки.
const C = { face: '#dca765', lit: '#ecc48b', low: '#c18a49', dark: '#a26e35', liner: '#fbecce', liner2: '#efd6a6', cut: '#e2c28b', wallB: '#bf9a68', wallS: '#9c7a50', left: '#edd6a6', right: '#e6cb98', core: '#a9743a', shade: '#0b0718' };
type Pt = [number, number];

/** w, h: полотно; bw: ширина коробки; fh: від низу полотна до краю; flap: висота переднього клапана (усе px); u: одиниця макета;
 *  side: скільки px вільно збоку від коробки, бічні клапани коротшають під це місце; phone: коробка на всю ширину, без бічних клапанів. */
export function carton(o: { w: number; h: number; bw: number; fh: number; flap: number; u: number; phone: boolean; side?: number }) {
  const { w, h, bw, u, phone: ph } = o, y = h - o.fh, x = (w - bw) / 2, r = x + bw;
  const d = (ph ? 18 : 50) * u, k = (ph ? 16 : 64) * u, th = (ph ? 8 : 13) * u, bot = h - (ph ? 11 : 26) * u, n = (v: number) => v.toFixed(1);
  /** Багатокутник зі скругленими кутами: rad один на всі чи свій на кожен кут, u. */
  const poly = (a: Pt[], f: string, rad: number | number[] = 0) => {
    const m = a.length;
    let s = '';
    a.forEach((c, i) => {
      const t = (Array.isArray(rad) ? rad[i] : rad) * u;
      const go = (q: Pt) => { const l = Math.hypot(q[0] - c[0], q[1] - c[1]) || 1, e = Math.min(t, l / 2) / l; return `${n(c[0] + (q[0] - c[0]) * e)} ${n(c[1] + (q[1] - c[1]) * e)}`; };
      s += `${i ? 'L' : 'M'}${go(a[(i + m - 1) % m])}Q${n(c[0])} ${n(c[1])} ${go(a[(i + 1) % m])}`;
    });
    return `<path d="${s}Z" fill="${f}"/>`;
  };
  /** Хвиля гофри вздовж краю a→b завтовшки t, відступ i з обох боків. */
  const wave = (a: Pt, b: Pt, t: number, i: number) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) - 2 * i, m = Math.max(1, Math.round(L / (t * 2.5))), st = L / m, g = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
    return `<path transform="translate(${n(a[0])} ${n(a[1])}) rotate(${g.toFixed(2)})" d="M${n(i)} ${n(t * 0.4)}${`q${(st / 4).toFixed(2)} ${n(-t * 0.72)} ${(st / 2).toFixed(2)} 0t${(st / 2).toFixed(2)} 0`.repeat(m)}" fill="none" stroke="${C.cut}" stroke-width="${n(t * 0.2)}" stroke-linecap="round"/>`;
  };
  /** Клапан з товщиною: нижній аркуш, осердя з хвилею, зверху лице. hinge: згин q0–q1 лишається на місці. */
  const slab = (q: Pt[], f: string, rad: number[], a: Pt, b: Pt, hinge = false) => {
    const mv = (p: Pt, v: number): Pt => [p[0], p[1] + v], dn = (v: number) => (hinge ? [mv(q[0], v), q[0], q[1], mv(q[2], v), mv(q[3], v)] : q.map((p) => mv(p, v))), rd = hinge ? [0, ...rad] : rad;
    return poly(dn(th), C.liner2, rd) + poly(dn(th * 0.8), C.core, rd) + wave(a, b, th, Math.max(...rad) * u * 0.8) + poly(q, f, rad);
  };

  // бічні клапани: k2 частка повної довжини; зовсім короткий обрубок не малюємо (bare), тоді зрізи стінок не виходять за кути коробки
  const k2 = Math.min(1, ((o.side ?? x) / u - 6) / 100), bare = ph || k2 < 0.3;
  const e = (ph ? 3 : 5) * u, ov = bare ? 0 : 9 * u, tip = bare ? e : -e;
  let back = poly([[x + k - ov, y - d + 1.5 * u], [x + k + tip, y - d - e], [r - k - tip, y - d - e], [r - k + ov, y - d + 1.5 * u], [r - k, y - d + e], [x + k, y - d + e]], C.cut) +
    poly([[x, y], [x + k, y - d], [r - k, y - d], [r, y], [r, y + 20 * u], [x, y + 20 * u]], C.wallS) +
    poly([[x + k, y - d], [r - k, y - d], [r - k - 8 * u, y + 20 * u], [x + k + 8 * u, y + 20 * u]], C.wallB);

  if (!ph) for (const m of [1, -1]) {
    const q = ([[x, y + (bare ? 0 : 2) * u], [x + k, y - d], [x + k - 122 * k2 * u, y - d + 15 * k2 * u], [x - 100 * k2 * u, y + (2 + 29 * k2) * u]] as Pt[]).map((p): Pt => [m > 0 ? p[0] : w - p[0], p[1]]);
    const [a, b] = m > 0 ? [q[3], q[0]] : [q[0], q[3]];
    const out = bare ? -m : m;   // без клапана зріз лежить усередину
    back += (bare ? '' : slab(q, m > 0 ? C.left : C.right, [0, 0, 12, 10], a, b, true)) + poly([q[0], q[1], [q[1][0] - out * 9 * u, q[1][1] + 1.5 * u], [q[0][0] - out * 9 * u, q[0][1] + 2.5 * u]], C.cut);
  }
  const g = bot - 6 * u;
  let s = `<path d="M${n(x + 4 * u)} ${n(g)}H${n(r - 4 * u)}L${n(r + (ph ? 9 : 88) * u)} ${n(bot + (ph ? 7 : 17) * u)}H${n(x - (ph ? 4 : 8) * u)}Z" fill="${C.shade}" fill-opacity=".62"/>`;
  // тулуб трохи звужений донизу, зі світлим і темним краєм
  const t = (ph ? 4 : 10) * u, c = (ph ? 0.55 : 1) * u, rb = ph ? 6 : 9;
  s += poly([[x, y], [r, y], [r - t, bot], [x + t, bot]], C.face, ph ? [0, 0, 8, 8] : [0, 0, 12, 12]) +
    poly([[x, y], [x + 7 * c, y], [x + t + 7 * c, bot - 9 * c], [x + t, bot - 9 * c]], C.lit) + poly([[r - 9 * c, y], [r, y], [r - t, bot - 9 * c], [r - t - 9 * c, bot - 9 * c]], C.low) +
    poly([[x + t - 0.6 * c, bot - 9 * c], [r - t + 0.6 * c, bot - 9 * c], [r - t, bot], [x + t, bot]], C.dark, [0, 0, rb, rb]);
  // передній клапан: тінь під ним, лице, згин, зріз
  const f = (ph ? 5 : 12) * u, yb = y + o.flap, sh = th + (ph ? 6 : 11) * u;
  s += poly([[x + t * 0.3, yb - 6 * u], [r - t * 0.3, yb - 6 * u], [r - t * 0.6, yb + sh], [x + t * 0.6, yb + sh]], C.low) +
    slab([[x, y], [r, y], [r + f, yb], [x - f, yb]], C.liner, ph ? [2, 2, 9, 9] : [3, 3, 13, 13], [x - f, yb], [r + f, yb]) +
    poly([[x, y], [r, y], [r + 0.4 * u, y + 4 * u], [x - 0.4 * u, y + 4 * u]], C.cut);
  return { back: `<svg>${back}</svg>`, front: `<svg>${s}</svg>` };
}
