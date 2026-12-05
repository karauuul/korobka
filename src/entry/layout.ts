// Розкладка головної: три блоки (blocks.ts): «Ти» з друзями, «Компанія», «Ігри». Ширини рахуються від ширини вікна й кількості
// людей, CSS бере їх змінними. Три режими: row (три блоки одного зросту в ряд), tab (блоки стовпцем), phone.
// n рахує клітинки плит (з плитою «+N»); fit каже, чи всі вони влазять не вужчими за мінімум. Ширше 1760 сторінка стоїть по центру.
// Сам: моя плита широка, «Компанія» з великим кодом поруч. З друзями: кожен окремою плитою на весь зріст, «Компанія» вузька.
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export type Layout = {
  M: 'row' | 'tab' | 'phone'; W: number; Aw: number;
  pad: number; gap: number; pg: number; top: number; H: number;
  /** Ширина плити людини; R: ширина блоку людей; cw: ширина блоку «Компанія» (row). */
  pw: number; R: number; cw: number;
  /** tab: висота плити вибраної гри (телефон боком: на екран). */
  GB: number;
  /** Телефон боком: tab, стиснутий по висоті. */
  land?: boolean;
  /** Телефон: висота ряду людей і чи вони у два ряди. */
  ph?: number; two?: boolean;
  /** Плити не вужчі за мінімум; інакше сторінка покаже менше плит і «+N». */
  fit: boolean;
};
export const MAX_W = 1760;
/** Найширша плита друга в ряду й ширина вузької «Компанії» поруч з друзями. */
const PW_MAX = 300, CW_MINI = 132;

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

export function layout(n: number): Layout {
  const W = Math.min(MAX_W, document.documentElement.clientWidth), Hv = innerHeight, crowd = n >= 6;
  // телефон боком (низький і широкий): планшетна розкладка, ряд людей і вибрана гра кожен на екран заввишки
  const land = W < 1024 && W >= 568 && Hv <= 500 && W > Hv * 1.3;
  const M: Layout['M'] = W >= 1180 ? 'row' : W >= 768 || land ? 'tab' : 'phone';
  const pad = Math.max(land ? 16 : M === 'row' ? (W >= 1360 ? 40 : 28) : M === 'tab' ? 24 : 12, Math.ceil(safeX()));
  const gap = land ? 10 : M === 'row' ? (W >= 1360 ? 16 : 12) : M === 'tab' ? 12 : 8;
  const pg = crowd && M !== 'phone' ? 8 : gap;
  const top = land ? 60 : M === 'phone' ? 64 : M === 'tab' ? 76 : 84;
  const Aw = W - 2 * pad;
  const o: Layout = { M, W, Aw, pad, gap, pg, top, H: 0, pw: Aw, R: Aw, cw: Aw, GB: 680, fit: true };
  o.H = M === 'row' ? clamp(Hv - top - 28, 600, 1000) : land ? clamp(Hv - top - 12, 200, 260) : M === 'tab' ? 280 : 0;
  if (land) { o.land = true; o.GB = clamp(Hv - 16, 300, 600); }
  if (M === 'phone') {
    // сам: «Ти» й «Компанія» поруч
    if (n === 1) { o.pw = o.R = Math.round((Aw - gap) * 0.42); o.ph = 216; return o; }
    // з друзями: плити рядами не вужчими за 60 (не більше двох рядів)
    const per = Math.max(2, Math.floor((Aw + pg) / (60 + pg))), rows = Math.ceil(n / per);
    o.fit = rows <= 2;
    const cols = Math.ceil(n / Math.min(rows, 2));
    o.pw = Math.floor((Aw - (cols - 1) * pg) / cols);
    o.two = rows > 1; o.ph = o.two ? 148 : n <= 3 ? 188 : 168;
    return o;
  }
  if (M === 'tab') {
    if (n === 1) { o.pw = o.R = Math.round((Aw - gap) * 0.5); if (!land) o.H = 240; return o; }
    o.pw = Math.floor((Aw - (n - 1) * pg) / n);
    if (o.pw < 64) { o.pw = 64; o.fit = false; }
    return o;
  }
  if (n === 1) {
    o.pw = o.R = Math.round(clamp(Aw * 0.235, 280, 360));
    o.cw = Math.round(clamp(Aw * 0.215, 264, 320));
    return o;
  }
  // з друзями: ігри тримають свою частку, люди діляться рештою; плити не ширші за стелю, зайве повертається іграм
  o.cw = CW_MINI;
  o.R = Aw - o.cw - 2 * gap - Math.round(clamp(Aw * 0.42, 480, 640));
  o.pw = Math.floor((o.R - (n - 1) * pg) / n);
  if (o.pw > PW_MAX) { o.pw = PW_MAX; o.R = n * PW_MAX + (n - 1) * pg; }
  if (o.pw < 68) { o.pw = 68; o.fit = false; }
  return o;
}
