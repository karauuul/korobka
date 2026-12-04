// Розкладка головної (порт computeLayout з прототипу home-pitch/zrist-v2): ширини плит людей і ігор рахуються від ширини
// вікна й кількості людей, CSS бере їх змінними. Три режими: row (усе в один ряд на весь зріст), tab (люди над іграми), phone.
// n рахує клітинки плит (з плитою «+N»); fit каже, чи всі вони влазять не вужчими за мінімум. Ширше 1920 сторінка стоїть по центру.
// row: усі колонки (люди, місце для друга, ігри) починаються й закінчуються на одній лінії, заголовок ігор стоїть у смузі шапки (GH = 0).
// Коли місця більше, ніж людей і ігор, решту бере вдавлений слот під майбутню гру (hole).
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export type Layout = {
  M: 'row' | 'tab' | 'phone'; W: number; Aw: number;
  pad: number; gap: number; pg: number; top: number; H: number; GH: number;
  /** Ширина плити людини й місця для друга; R: уся смуга людей (row). */
  pw: number; slot: number; R: number;
  /** Ширини плит ігор: перша (з прев’ю) і друга; hole: вдавлений слот під майбутню гру (0: місця немає). */
  cn: number; det: number; hole: number;
  /** tab: висота ряду плит ігор (телефон боком: на екран). */
  GB: number;
  /** Телефон боком: tab, стиснутий по висоті. */
  land?: boolean;
  /** Телефон: висота ряду людей і чи вони у два ряди. */
  ph?: number; two?: boolean;
  /** Плити не вужчі за мінімум; інакше сторінка покаже менше плит і «+N». */
  fit: boolean;
  /** Телефон: місце для друга окремим рядком на всю ширину під плитами. */
  row?: boolean;
};
export const MAX_W = 1920;
/** Найширші плита людини й місце для друга в ряду; найвужчий слот під майбутню гру. */
const PW_MAX = 300, ME_MAX = 360, SLOT_MAX = 300, HOLE_MIN = 140;

/** Відступ під виріз телефона боком (viewport-fit=cover): env() читається лише з CSS, тож пробою. */
let probe: HTMLElement | null = null;
function safeX() {
  if (!probe) {
    probe = Object.assign(document.createElement('div'), { ariaHidden: 'true' });
    probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding-left:env(safe-area-inset-left,0px);padding-right:env(safe-area-inset-right,0px)';
    document.body.append(probe);
  }
  const cs = getComputedStyle(probe);
  return Math.max(parseFloat(cs.paddingLeft) || 0, parseFloat(cs.paddingRight) || 0);
}

export function layout(n: number, room: boolean, games = 2): Layout {
  const W = Math.min(MAX_W, document.documentElement.clientWidth), Hv = innerHeight, crowd = n >= 6;
  // телефон боком (низький і широкий): планшетна розкладка, ряд людей і ряд ігор кожен на екран заввишки
  const land = W < 1024 && W >= 568 && Hv <= 500 && W > Hv * 1.3;
  let M: Layout['M'] = W >= 1180 ? 'row' : W >= 768 || land ? 'tab' : 'phone';
  if (M === 'row' && games > 2) M = 'tab';   // три й більше ігор: люди над іграми, ігри сіткою на всю ширину
  if (M === 'row' && crowd) {
    // натовп не влазить у ряд поруч з двома іграми: люди переходять над ігри
    const aw = W - 2 * (W >= 1360 ? 40 : 28), g = W >= 1360 ? 16 : 12;
    const r = aw - Math.round(clamp(aw * 0.31, 380, 440)) - Math.round(clamp(aw * 0.24 - (n - 1) * 22, 190, 330)) - 2 * g;
    if ((r - 108 - n * 8) / n < 68) M = 'tab';
  }
  const pad = Math.max(land ? 16 : M === 'row' ? (W >= 1360 ? 40 : 28) : M === 'tab' ? 24 : 12, Math.ceil(safeX()));
  const gap = land ? 10 : M === 'row' ? (W >= 1360 ? 16 : 12) : M === 'tab' ? 12 : 8;
  const top = land ? 60 : M === 'phone' ? 64 : M === 'tab' ? 76 : 84;
  const Aw = W - 2 * pad;
  const o: Layout = { M, W, Aw, pad, gap, pg: crowd && M !== 'phone' ? 8 : gap, top, H: 0, GH: M === 'tab' ? 52 : 0, pw: 0, slot: 0, R: Aw, cn: Aw, det: Aw, hole: 0, GB: 680, fit: true };
  // планшет у кімнаті: місце для друга тримає ще й «Повернутися» з посиланням і «+N», тож ряд людей вищий
  o.H = M === 'row' ? clamp(Hv - top - 28, 600, 960) : land ? clamp(Hv - top - 12, 260, room ? 360 : 300) : M === 'tab' ? (room ? 360 : 300) : 0;
  if (land) { o.land = true; o.GH = 44; o.GB = clamp(Hv - o.GH - 16, 300, 600); }
  if (M === 'phone') {
    o.pg = gap;
    // сам: місце для друга поруч зі мною; у кімнаті тримає ще й «Повернутися» з посиланням, тож смуга вища
    if (n === 1) { o.pw = Math.round((Aw - gap) * 0.42); o.slot = Aw - gap - o.pw; o.ph = room ? 236 : W < 360 ? 188 : 200; return o; }
    // з друзями: плити рядами не вужчими за 60 (не більше двох рядів), код, «Повернутися», посилання й «Вийти» рядком під ними
    // на всю ширину: цифри від 20 px і кнопки від 44 px на будь-якому телефоні (council neon 15, рев’ю home-final)
    const per = Math.max(2, Math.floor((Aw + gap) / (60 + gap))), rows = Math.ceil(n / per);
    o.fit = rows <= 2;
    const cols = Math.ceil(n / Math.min(rows, 2));
    o.pw = Math.floor((Aw - (cols - 1) * gap) / cols); o.slot = Aw; o.row = true;
    o.two = rows > 1; o.ph = o.two ? 148 : n <= 3 ? 188 : 168;
    return o;
  }
  let R = Aw;
  if (M === 'row') {
    o.cn = Math.round(clamp(Aw * 0.31, 380, 440));
    o.det = Math.round(clamp(Aw * 0.24 - (n - 1) * 22, 190, 330));
    R = Aw - o.cn - o.det - 2 * gap;
    // люди не ширші за стелю: що лишилось, стає слотом під майбутню гру, а коли його вистачає, ділить ширину з другою грою порівну
    const cap = n === 1 ? ME_MAX + gap + SLOT_MAX : n * (PW_MAX + o.pg) + SLOT_MAX, spare = R - cap - gap;
    if (spare >= HOLE_MIN) {
      R = cap;
      o.hole = spare;
      const both = o.det + spare, half = Math.floor(both / 2);
      if (half >= 280) { o.det = half; o.hole = both - half; }
    }
  }
  let slot: number, pw: number;
  if (n === 1) {
    const share = M === 'row' ? 0.56 : 0.5;
    pw = Math.round((R - gap) * share);
    slot = R - gap - pw;
  } else {
    // вузьке місце тримає 4 цифри від 20 px і «Вийти» текстом
    slot = M === 'tab' ? (crowd ? 112 : 120) : (crowd ? 108 : 112);
    const capW = M === 'row' ? PW_MAX : 230, minW = M === 'tab' ? 64 : 68;
    pw = Math.floor((R - slot - n * o.pg) / n);
    if (pw > capW) { pw = capW; slot = R - n * (pw + o.pg); }
    if (pw < minW) { pw = minW; o.fit = false; }
  }
  o.pw = pw;
  o.slot = slot;
  o.R = R;
  if (M === 'tab') { o.cn = Math.round((Aw - gap) * 0.6); o.det = Aw - gap - o.cn; }
  return o;
}
