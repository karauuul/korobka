// Розкладка головної «Коробка» (макет agent/design/v7/box): усе рахується в одиницях u від розміру вікна, один екран без прокрутки.
// Широкий екран: кадр 1440×900, коробка 1220. Стоячий (телефон, планшет): кадр 390 завширшки, коробка на всю ширину.
// Телефон боком і низькі вікна (short): u не менша за 0.66, щоб кнопки лишались 44 px, а клапан, рядок і герой нижчі.
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export type View = {
  phone: boolean; short: boolean; W: number; H: number;
  /** Одиниця макета, px. */
  u: number;
  /** Половина ширини коробки, u. */
  half: number;
  /** Від низу екрана до краю коробки й висота її переднього клапана, u. */
  fh: number; flap: number;
  /** Сітка ігор на клапані; lite: дрібніші назви, на телефоні без хвилин. */
  cols: number; lite: boolean;
  /** Висота героя, u. */
  hs: number;
  /** Решта героїв визирає з коробки. */
  peeks: boolean;
  /** Від краю коробки до низу назви, u (на стоячому екрані назва стоїть під шапкою). */
  low: number;
};
export type Ask = { games: number; /** на клапані ігри, а не люди */ tabs: boolean; room: boolean; people: number; /** виріз телефона боком, px */ safe?: number };

export function layout(W: number, H: number, o: Ask): View {
  const phone = W <= H * 0.9 || (W < 800 && H >= 600);   // майже квадратне вузьке вікно: на широку розкладку місця немає
  const u = phone ? Math.min(W / 390, clamp(H / 700, 1, 1.5)) : Math.max(0.66, Math.min(W / 1440, H / 900));
  const short = !phone && H / u < 700, n = o.games;
  const cols = phone ? (n < 5 ? Math.min(n, 2) : 3) : n < 7 ? n : Math.ceil(n / 2), rows = Math.ceil(n / cols);
  const lite = phone ? n > 4 : n > 6;
  const flap = o.tabs ? (phone ? rows * Math.max(52, 44 / u + 6) + 20 : lite ? rows * Math.max(short ? 72 : 62, 44 / u + 6) + 18 : short ? 87 : 92) : phone ? (o.people > 6 ? 70 : 46) : short ? 50 : 66;
  const row = o.room ? (phone ? 183 : short ? 124 : 162) : phone ? 158 : short ? 124 : 148;
  const fh = flap + row, sky = H / u - fh, peeks = !phone && !short && !o.room;
  // біля країв екрана завжди лишається місце на бічні клапани: без них коробка не схожа на відкриту
  const edge = Math.max(clamp((W / u - 1120) / 2, 48, 60), (o.safe ?? 0) / u);
  return {
    phone, short, W, H, u, fh, flap, cols, lite, peeks,
    half: (phone ? W / u - 18 : Math.min(1220, W / u - 2 * edge)) / 2,
    hs: phone ? clamp(sky - Math.max(42, 44 / u) - 116, 90, 410) : clamp(sky - 40, 160, 500),
    low: short ? (o.room ? 118 : 62) : 238,
  };
}

/** Найбільше фішок на краю коробки; решта числом «+N». */
export const SEATS = 12;
export type Seat = { x: number; row: number; /** ширина місця */ w: number; /** масштаб фішки */ z: number };
/** Місця людей на краю коробки, u від середини: до п’яти ліворуч під назвою, далі на всю ширину; на телефоні від семи у два ряди. */
export function seats(n: number, v: View): Seat[] {
  if (v.phone) {
    const c = n > 6 ? Math.ceil(n / 2) : n, w = Math.min(88, (2 * v.half - 20) / c);
    return Array.from({ length: n }, (_, i) => { const row = i >= c ? 1 : 0; return { x: ((row ? i - c : i) - ((row ? n - c : c) - 1) / 2) * w, row, w, z: Math.min(1, w / 66) }; });
  }
  const k = v.short ? 0.72 : 1, w = Math.min(140 * k, (2 * v.half - 128) / n), x0 = n < 6 ? -(v.half - 128 * k) : -((n - 1) / 2) * w;
  return Array.from({ length: n }, (_, i) => ({ x: x0 + i * w, row: 0, w, z: Math.min(k, w / 132) }));
}
