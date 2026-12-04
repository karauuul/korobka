// Розкладка головної (порт computeLayout з прототипу home-pitch/zrist-v2): ширини плит людей і ігор рахуються від ширини
// вікна й кількості людей, CSS бере їх змінними. Три режими: row (усе в один ряд на весь зріст), tab (люди над іграми), phone.
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export type Layout = {
  M: 'row' | 'tab' | 'phone'; W: number; Aw: number;
  pad: number; gap: number; pg: number; top: number; H: number; GH: number;
  /** Ширина плити людини й місця для друга; R: уся смуга людей (row). */
  pw: number; slot: number; R: number;
  /** Ширини плит ігор: перша (з прев’ю) і друга. */
  cn: number; det: number;
  /** Телефон: висота ряду людей і чи вони у два ряди. */
  ph?: number; two?: boolean;
};

export function layout(n: number, room: boolean): Layout {
  const W = document.documentElement.clientWidth, Hv = innerHeight, crowd = n >= 6;
  let M: Layout['M'] = W >= 1180 ? 'row' : W >= 768 ? 'tab' : 'phone';
  if (M === 'row' && crowd) {
    // натовп не влазить у ряд поруч з двома іграми: люди переходять над ігри
    const aw = W - 2 * (W >= 1360 ? 40 : 28), g = W >= 1360 ? 16 : 12;
    const r = aw - Math.round(clamp(aw * 0.31, 380, 440)) - Math.round(clamp(aw * 0.24 - (n - 1) * 22, 190, 330)) - 2 * g;
    if ((r - 92 - n * 8) / n < 68) M = 'tab';
  }
  const pad = M === 'row' ? (W >= 1360 ? 40 : 28) : M === 'tab' ? 24 : 12;
  const gap = M === 'row' ? (W >= 1360 ? 16 : 12) : M === 'tab' ? 12 : 8;
  const top = M === 'phone' ? 64 : M === 'tab' ? 76 : 84;
  const Aw = W - 2 * pad;
  const o: Layout = { M, W, Aw, pad, gap, pg: crowd && M !== 'phone' ? 8 : gap, top, H: 0, GH: M === 'phone' ? 0 : 52, pw: 0, slot: 0, R: Aw, cn: Aw, det: Aw };
  // планшет у кімнаті: місце для друга тримає ще й «Повернутися» з посиланням і «+N», тож ряд людей вищий
  o.H = M === 'row' ? clamp(Hv - top - 28, 600, 880) : M === 'tab' ? (room ? 360 : 300) : 0;
  if (M === 'phone') {
    const cells = n + 1;
    // місце для друга в кімнаті тримає ще й «Повернутися» з посиланням: вища смуга
    if (n === 1) { o.pw = Math.round((Aw - gap) * 0.42); o.slot = Aw - gap - o.pw; o.ph = room ? 236 : W < 360 ? 188 : 200; }
    else if (cells <= 5) { o.slot = W < 360 ? 64 : 74; o.pw = Math.floor((Aw - o.slot - n * gap) / n); o.ph = room ? 196 : 168; }
    else {
      // два ряди: місце для друга займає дві клітинки, щоб чотири цифри коду не злипались на 320 (council neon 15)
      const per = Math.ceil((cells + 1) / 2);
      o.pw = Math.floor((Aw - (per - 1) * gap) / per); o.slot = 2 * o.pw + gap; o.ph = 148; o.two = true;
    }
    o.pg = gap;
    return o;
  }
  let R = Aw;
  if (M === 'row') {
    o.cn = Math.round(clamp(Aw * 0.31, 380, 440));
    o.det = Math.round(clamp(Aw * 0.24 - (n - 1) * 22, 190, 330));
    R = Aw - o.cn - o.det - 2 * gap;
  }
  let slot: number, pw: number;
  if (n === 1) {
    const share = M === 'row' ? 0.56 : 0.5;
    pw = Math.round((R - gap) * share);
    slot = R - gap - pw;
  } else {
    slot = M === 'tab' ? (crowd ? 96 : 120) : (crowd ? 92 : 104);
    const capW = M === 'row' ? 300 : 230, minW = M === 'tab' ? 64 : 68;
    pw = Math.floor((R - slot - n * o.pg) / n);
    if (pw > capW) { pw = capW; slot = R - n * (pw + o.pg); }
    if (pw < minW) pw = minW;
  }
  o.pw = pw;
  o.slot = slot;
  o.R = R;
  if (M === 'tab') { o.cn = Math.round((Aw - gap) * 0.6); o.det = Aw - gap - o.cn; }
  return o;
}
