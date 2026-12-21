// Розкладка головної «Друзі на весь зріст» (blocks.ts): люди високими картками в ряд, під ними смуга коду із запрошенням, поруч ігри.
// Розміри рахуються від вікна й кількості карток, CSS бере їх змінними. Три режими: row (ігри на весь зріст поруч з картками),
// tab і phone (блоки рядами). Сам на сам екран той самий: ширину лівої частини задає смуга коду в один ряд (STRIP), над нею одна
// широка моя картка, ігри беруть решту; з кожним другом ліва частина росте, ігри вужчають. Коли карткам вузько, вони у два ряди.
// n рахує картки разом з «+N»; fit каже, чи всі вони влазять не вужчими за мінімум. Ширше 2000 сторінка стоїть по центру.
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export type Layout = {
  M: 'row' | 'tab' | 'phone'; W: number; Aw: number;
  pad: number; gap: number; pg: number; top: number; H: number;
  /** row: ширина лівої частини (картки над смугою коду). */
  Lw: number;
  /** Висота смуги коду. */
  SH: number;
  /** Картки: рядів, ширина й висота однієї. */
  rows: number; tw: number; th: number;
  /** tab: висота плити вибраної гри (телефон боком: на екран). */
  GB: number;
  /** Телефон боком: tab, стиснутий по висоті. */
  land?: boolean;
  /** Ігри збоку від карток (row завжди, широкий tab з малою компанією); інакше блоки рядами. */
  side: boolean;
  /** Картки не вужчі за мінімум; інакше сторінка покаже менше карток і «+N». */
  fit: boolean;
};
export const MAX_W = 2000;
/** Найвужча смуга коду в один ряд: код, «Повернутися», посилання й вихід без обрізання (виміряно на найтіснішому стані). */
export const STRIP = 560;

/** Відступ під виріз телефона боком (viewport-fit=cover): env() читається лише з CSS, тож пробою.
 *  Лише в ландшафті телефона (у портреті й на десктопі горизонтальний виріз 0, інакше проба форсувала б зайвий layout на старті). */
let probe: HTMLElement | null = null;
let cachedSafe: number | null = null;
export function resetSafeX() { cachedSafe = null; }
function safeX() {
  if (cachedSafe !== null) return cachedSafe;
  if (!probe) {
    probe = Object.assign(document.createElement('div'), { ariaHidden: 'true' });
    probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding-left:env(safe-area-inset-left,0px);padding-right:env(safe-area-inset-right,0px)';
    document.body.append(probe);
  }
  const cs = getComputedStyle(probe);
  return (cachedSafe = Math.max(parseFloat(cs.paddingLeft) || 0, parseFloat(cs.paddingRight) || 0));
}

export function layout(n: number, room: boolean): Layout {
  const W = Math.min(MAX_W, document.documentElement.clientWidth), Hv = innerHeight;
  // телефон боком (низький і широкий): планшетна розкладка, вибрана гра на екран заввишки
  const land = W < 1024 && W >= 568 && Hv <= 500 && W > Hv * 1.3;
  const M: Layout['M'] = W >= 1180 ? 'row' : W >= 768 || land ? 'tab' : 'phone';
  const pad = Math.max(land ? 16 : M === 'row' ? (W >= 1360 ? 40 : 28) : M === 'tab' ? 24 : 12, land ? Math.ceil(safeX()) : 0);
  const gap = land ? 10 : M === 'row' ? (W >= 1360 ? 16 : 12) : M === 'tab' ? 12 : 8;
  const pg = M === 'phone' || n > 6 ? 8 : 10;
  const top = land ? 60 : M === 'phone' ? 64 : M === 'tab' ? 76 : 84;
  const Aw = W - 2 * pad;
  const o: Layout = { M, W, Aw, pad, gap, pg, top, H: 0, Lw: Aw, SH: M === 'phone' ? (room ? 213 : 157) : 125, rows: 1, tw: 0, th: 0, GB: 680, side: M === 'row', fit: true };
  if (land) { o.land = true; o.GB = clamp(Hv - 16, 300, 600); }
  /** Картки в ряд, доки кожна не вужча за one; далі у два ряди, доки не вужча за min. */
  const cards = (w: number, one: number, min: number) => {
    o.tw = Math.floor((w - (n - 1) * pg) / n);
    if (o.tw >= one) return;
    const c = Math.ceil(n / 2);
    o.rows = 2;
    o.tw = Math.floor((w - (c - 1) * pg) / c);
    if (o.tw < min) o.fit = false;
  };
  if (M === 'row') {
    o.H = clamp(Hv - top - 28, 600, 1120);
    // картки беруть свою звичну ширину, доки ігри не вужчі за свій мінімум, далі діляться. Ліва частина не вужча за смугу коду
    // в один ряд: сам на сам вона саме така, і моя картка на всю її ширину
    const pw = Math.round(clamp(Aw * 0.225, 280, 360));
    o.Lw = Math.round(clamp(n * pw + (n - 1) * pg, STRIP, Math.max(STRIP, Aw - gap - clamp(Aw * 0.44, 540, 760))));
    cards(o.Lw, 88, 64);
    o.th = Math.floor((o.H - o.SH - gap - (o.rows - 1) * pg) / o.rows);
    return o;
  }
  if (M === 'tab') {
    // широкий планшет, доки картки в один ряд не вужчі за 100: як у ряду, картки над смугою коду завширшки з неї, гра поруч
    // на решту ширини, усе на одному екрані. Вужче (гра стала б вужчою за 380) чи коли людей більше, блоки рядами; сам на сам
    // картка тоді нижча, щоб одна людина не займала пів екрана
    const tw = Math.floor((STRIP - (n - 1) * pg) / n);
    if (!land && Aw - STRIP - gap >= 380 && tw >= 100) {
      o.side = true;
      o.GB = clamp(Hv - top - 40, 560, 680);
      o.Lw = STRIP;
      o.tw = tw;
      o.th = o.GB - o.SH - gap;
      return o;
    }
    cards(Aw, 72, 64);
    o.th = land ? (o.rows > 1 ? 110 : 132) : o.rows > 1 ? 160 : n < 2 ? 220 : 300;
    return o;
  }
  cards(Aw, 64, 60);
  o.th = n < 2 ? 92 : o.rows > 1 ? 132 : 200;   // сам: знак і поле ніка в один рядок, ігри вище
  return o;
}
