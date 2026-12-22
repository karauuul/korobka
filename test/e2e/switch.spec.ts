import { expect, test, type Browser, type BrowserContextOptions, type Locator } from '@playwright/test';
import { inflateSync } from 'node:zlib';
import { S } from '../../src/shared/strings/index.ts';
import { closeContexts, entered, net } from './support.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

// Перемикачі «Звук» і «Вібрація» (base.css .tg>i, .sw): кулька стоїть точно по центру доріжки у ввімкненому й вимкненому стані,
// над доріжкою немає темної смуги (скрін власника 06.12: кулька вище центру, згори чорна грань --lo). Міряємо пікселі знімка, а не
// стилі: що видно, те й рахується. Кулька це пікселі, далекі від кольору доріжки; доріжку беремо з протилежного від кульки боку.

type Box = { top: number; bottom: number; left: number; right: number; w: number; h: number; band: number };

/** PNG знімка (8 біт, RGB чи RGBA, без черезрядковості, як дає Playwright) у пікселі: сторінка data: не завантажить через CSP. */
function decode(png: Buffer) {
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20), ch = png[25] === 6 ? 4 : 3;
  const idat: Buffer[] = [];
  for (let o = 8; o < png.length;) {
    const len = png.readUInt32BE(o), type = png.toString('ascii', o + 4, o + 8);
    if (type === 'IDAT') idat.push(png.subarray(o + 8, o + 8 + len));
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat)), row = w * ch, out = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (row + 1)];
    for (let x = 0; x < row; x++) {
      const v = raw[y * (row + 1) + 1 + x], a = x >= ch ? out[y * row + x - ch] : 0, b = y ? out[(y - 1) * row + x] : 0;
      const c = x >= ch && y ? out[(y - 1) * row + x - ch] : 0, p = a + b - c;
      const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      out[y * row + x] = (v + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f]) & 255;
    }
  }
  return { w, h, px: (x: number, y: number) => [0, 1, 2].map((i) => out[y * row + x * ch + i]) };
}

/** Межі кульки на знімку доріжки в CSS px: відступи до країв доріжки, а band: наскільки верхній ряд доріжки темніший за середину. */
async function measure(track: Locator, on: boolean): Promise<Box> {
  // меню ще в’їжджає або кулька ще їде: знімок захоплює їх на пів дорозі, тож чекаємо, поки рух самої доріжки й усього над нею скінчиться
  await expect.poll(() => track.evaluate((el) => document.getAnimations().filter((a) => {
    const t = (a.effect as KeyframeEffect | null)?.target;
    return a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity && !!t && (t.contains(el) || el.contains(t));
  }).length)).toBe(0);
  const { w, h, px } = decode(await track.screenshot({ animations: 'disabled' }));
  const k = w / (await track.boundingBox())!.width;
  const midY = Math.floor(h / 2), freeX = Math.round(on ? w * 0.2 : w * 0.8), bg = px(freeX, midY);
  // за скругленням доріжки видно тло панелі, на головній воно світле, як і кулька: дивимось лише в межах доріжки без її краю
  const dist = (p: number[], q: number[]) => Math.max(...p.map((v, i) => Math.abs(v - q[i]))), r = h / 2;
  const far = (x: number, y: number) => Math.hypot(Math.max(r - x - 0.5, x + 0.5 - (w - r), 0), y + 0.5 - r) < r - 2 * k && dist(px(x, y), bg) > 60;
  let top = h, bottom = -1, left = w, right = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!far(x, y)) continue;
    top = Math.min(top, y); bottom = Math.max(bottom, y); left = Math.min(left, x); right = Math.max(right, x);
  }
  const lum = (p: number[]) => 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2];
  const band = lum(bg) - lum(px(freeX, Math.round(2 * k)));
  return { top: top / k, bottom: (h - 1 - bottom) / k, left: left / k, right: (w - 1 - right) / k, w: (right - left + 1) / k, h: (bottom - top + 1) / k, band };
}

async function check(sw: Locator, label: string) {
  const track = sw.locator('i[aria-hidden]:not([class]), .sw');
  for (let i = 0; i < 2; i++) {
    const on = (await sw.getAttribute('aria-checked')) === 'true';
    const m = await measure(track, on);
    const name = `${label} ${on ? 'увімкнено' : 'вимкнено'}`;
    expect(Math.abs(m.top - m.bottom), `${name}: зверху ${m.top}, знизу ${m.bottom}`).toBeLessThanOrEqual(1);
    expect(m.w, `${name}: кулька кругла`).toBeCloseTo(m.h, 0);
    // з боку кульки відступ той самий, що згори й знизу
    expect(Math.abs((on ? m.right : m.left) - m.top), `${name}: збоку ${on ? m.right : m.left}, згори ${m.top}`).toBeLessThanOrEqual(1);
    expect(m.band, `${name}: темна смуга над доріжкою`).toBeLessThan(12);
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', String(!on));
  }
}

const ctxs: [string, BrowserContextOptions][] = [
  ['1440 DPR 1', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }],
  ['1440 DPR 2', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }],
  ['390 DPR 2', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }],
];

// свій IP на контекст: ліміт 10 нових кімнат з адреси інакше ловить інші спеки того ж прогону
let ip = 0;
async function page(browser: Browser, o: BrowserContextOptions) {
  const ctx = await browser.newContext({ ...o, extraHTTPHeaders: { 'x-real-ip': `10.90.${net}.${++ip}` }, isMobile: browser.browserType().name() === 'webkit' ? undefined : o.isMobile });
  return ctx.newPage();
}

for (const [label, o] of ctxs) {
  test(`перемикачі головної по центру доріжки, ${label}`, async ({ browser }) => {
    const p = await page(browser, o);
    await p.goto('/');
    await entered(p);
    await p.click('[data-act="acct"]');
    const tgs = p.locator('.tg');
    await expect(tgs.first()).toBeVisible();
    for (let i = 0; i < await tgs.count(); i++) await check(tgs.nth(i), `${label} ${await tgs.nth(i).getAttribute('data-tg')}`);
  });

  test(`перемикач звуку в профілі кімнати по центру доріжки, ${label}`, async ({ browser }) => {
    const p = await page(browser, o);
    await p.goto('/');
    await p.fill('#nick', 'Іван');
    await p.getByRole('button', { name: 'Створити кімнату' }).click();
    await p.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
    await p.getByRole('button', { name: o.isMobile ? S.profileOf('Іван') : S.profile, exact: true }).click();
    const sw = p.locator('.pf-sound');
    await expect(sw).toBeVisible();
    await check(sw, `${label} кімната`);
  });
}
