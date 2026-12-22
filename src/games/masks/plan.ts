// Розкладка столу Балу масок: чиста геометрія з розміру плити (числа в px від її лівого верхнього кута). Посеред столу годинник; місця
// двома прямими рядами: на широкому столі обабіч годинника, на вузькому (телефон, планшет стоячи) над і під ним. Я завжди внизу.
export type Box = { x: number; y: number; w: number; h: number };
export type Seat = { x: number; y: number };
export type Plan = {
  rows: boolean;                 // місця над і під годинником (вузький стіл)
  tight: boolean;                // нік власним рядком над фішкою: четверо в ряду телефону чи нік, що не влазить поруч із нею
  rail: number;                  // борт плити
  cw: number; sw: number; sh: number; lh: number; g: number;   // картка, місце, його підпис і проміжок до нього
  k: number;                     // підпис і стос монет ростуть разом зі столом
  seats: Seat[];                 // лівий верхній кут місця, за порядком spots (0 це я)
  mid: Box;                      // вільна середина столу
  dial: { x: number; y: number; d: number };                   // центр і діаметр циферблата
  big: number;                   // ширина оголошеної маски
  pot: { x: number; y: number };                               // середина стосу монет
};

const clamp = (a: number, x: number, b: number) => Math.max(a, Math.min(x, b));
/** Висота картки 3:4 разом з гранню під нею. */
export const cardH = (w: number) => w * 4 / 3 * 1.04;

/** em: ширина найдовшого ніка в em (wordEm). */
export function plan(n: number, W: number, H: number, em = 0): Plan {
  const rows = W / H < 1.2, wide = W >= 640, rail = wide ? 12 : 8, pad = rail + (wide ? (rows ? 12 : 18) : 6);
  const low = rows ? Math.ceil(n / 2) : n > 6 ? n - 4 : 2, cols = rows ? low : 4;
  let sw = (W - 2 * (rail + 2)) / cols, tight = rows && (!wide && cols > 3 || sw - (wide ? 48 : 40) < em * 11);
  const g = wide ? 12 : 8;
  let cw: number, k = 1;
  // підсумки: смуга взяла пів екрана і два ряди вже не стають, тож усі одним рядом обабіч годинника
  const line = !rows && (H - 2 * pad - 24) / 2 - g - 42 < cardH(56), half = Math.ceil(n / 2);
  if (!rows && !line) k = clamp(1, Math.min(W / 1100, H / 600), 1.4);
  const lh = wide ? Math.round(42 * k) : tight ? 40 : 34;
  if (line) {
    sw = (W / 2 - pad - Math.min(H, W * 0.16) / 2) / half;
    cw = clamp(32, Math.min(sw * 0.82, (H - 2 * pad - g - lh) / 1.04 * 0.75), 130);
    sw = Math.min(sw, cw * 1.5);
    tight = (sw + cw) / 2 - 48 < em * 11;
  } else if (rows) {
    cw = clamp(44, Math.min(sw * 0.78, ((H - 2 * pad - Math.max(wide ? 240 : 188, H * 0.38)) / 2 - g - lh) / 1.04 * 0.75), 150);
  } else {
    cw = clamp(56, Math.min((W - 2 * pad) / 9.3, ((H - 2 * pad - 24) / 2 - g - lh) / 1.04 * 0.75), 240);
    sw = cw * 1.36;
    tight = (sw + cw) / 2 - 48 * k < em * 11 * k;
  }
  const sh = cardH(cw) + g + lh, top = pad, bottom = H - pad - sh;
  // коло за годинниковою стрілкою: низ справа наліво, верх зліва направо
  const xs = (k: number, up: boolean): number[] => {
    if (rows) return Array.from({ length: k }, (_, i) => rail + 2 + (W - 2 * (rail + 2)) * (i + 0.5) / k - sw / 2);
    const L = [pad, pad + sw], R = [W - pad - 2 * sw, W - pad - sw];
    if (up || k === 4) return [...L, ...R];
    return k === 3 ? [...L, R[0] + sw / 2] : [L[0] + sw / 2, R[0] + sw / 2];
  };
  const one = Array.from({ length: n }, (_, i) => ({ x: i < half ? pad + sw * i : W - pad - sw * (n - i), y: top }));
  const ring = line ? one : [...xs(low, false).reverse().map((x) => ({ x, y: bottom })), ...xs(n - low, true).map((x) => ({ x, y: top }))];
  const me = Math.floor(low / 2), seats = Array.from({ length: n }, (_, i) => ring[(me + i) % n]);
  const mid: Box = rows ? { x: rail, y: top + sh, w: W - 2 * rail, h: bottom - top - sh } : { x: pad + (line ? half : 2) * sw, y: rail, w: W - 2 * (pad + (line ? half : 2) * sw), h: H - 2 * rail };
  const d = rows ? Math.min(mid.h * 0.84, W * 0.68) : Math.min(mid.w * 0.7, mid.h - (line ? 60 : 150));
  const dial = { x: W / 2, y: rows ? mid.y + mid.h / 2 : H / 2 - (H > 480 ? 18 : 24), d };
  const big = Math.min(rows ? Math.max(d * 0.56, 104) : d * 0.56, (mid.h - 34) / 1.04 * 0.75);
  const pot = rows ? { x: (W / 2 + d / 2 + W - rail) / 2, y: dial.y + d * 0.3 } : { x: W / 2, y: (dial.y + d / 2 + H - rail) / 2 };
  return { rows, tight, rail, cw, sw, sh, lh, g, k, seats, mid, dial, big, pot };
}

export type Slot = { x: number; y: number; w: number };
const tagW = (p: Plan, k: number) => (k > 4 ? Math.min(56, p.mid.h * 0.1) : Math.min(56, p.big * 0.36));
/** Ярлик оголошеної маски над дуеллю: центр і ширина. Над рядом карток, не на них. */
export function duelTag(p: Plan, k: number): Slot {
  const [s] = duelSlots(p, Math.max(1, k)), w = tagW(p, k);
  return { x: p.dial.x, y: s.y - cardH(s.w) / 2 - 2 - (k > 4 ? cardH(w) / 2 : 0), w };
}
/** Дуель посеред столу: k карток у ряд (понад чотири у два), центр кожної й спільна ширина. */
export function duelSlots(p: Plan, k: number): Slot[] {
  const area = p.rows ? { x: p.mid.x + 4, w: p.mid.w - 8, y: p.mid.y, h: p.mid.h } : { x: p.mid.x, w: p.mid.w, y: p.mid.y + 16, h: p.mid.h - 32 };
  const lines = k > 4 ? 2 : 1, per = Math.ceil(k / lines), gap = p.cw * 0.12, TOP = lines > 1 ? cardH(tagW(p, k)) + 4 : 26, FOOT = 16;   // згори ярлик оголошеної маски, знизу фішка
  const w = Math.min(p.cw * (k < 3 ? 1.65 : 1.3), (area.w - gap * (per - 1)) / per, ((area.h - TOP) / lines - FOOT - 6) / 1.04 * 0.75);
  const pitch = Math.min(area.w / per, w * 1.3), line = Math.min((area.h - TOP) / lines, cardH(w) + FOOT + 26);
  const y0 = area.y + TOP + (area.h - TOP - line * lines) / 2;
  return Array.from({ length: k }, (_, i) => {
    const r = Math.floor(i / per), inRow = r === lines - 1 ? k - per * r : per;
    return { x: area.x + area.w / 2 + (i - per * r - (inRow - 1) / 2) * pitch, y: y0 + line * r + (line - FOOT) / 2, w };
  });
}

/** Віяло вибору маски посеред столу двома рядами: центри карток і ширина. */
export function fanSlots(p: Plan, k: number): Slot[] {
  const cols = Math.ceil(k / 2), h = p.mid.h - 8, w = Math.min((p.mid.w - 12) / cols - 10, (h / 2 - 28) / 1.04 * 0.75, 150);
  const pitch = Math.min((p.mid.w - 12) / cols, w * 1.22), line = Math.min(h / 2, cardH(w) + 40);
  return Array.from({ length: k }, (_, i) => {
    const r = Math.floor(i / cols), inRow = r ? k - cols : cols;
    return { x: p.mid.x + p.mid.w / 2 + (i - cols * r - (inRow - 1) / 2) * pitch, y: p.mid.y + p.mid.h / 2 + (r - 0.5) * line - 10, w };
  });
}
