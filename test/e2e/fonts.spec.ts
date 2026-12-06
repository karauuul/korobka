// Шрифти з font-display: swap (tokens.css): поки woff2 вантажиться, текст видно підігнаним системним шрифтом (без FOIT),
// а коли шрифт приходить, нічого не стрибає: кегль плиток з таблиць метрик той самий, дошка й плити на місці, слова в плитках.
import { expect, test, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import { closeContexts, openGame } from './support.ts';

// Голий `node --test` за замовчуванням бере все з test/**; файл для Playwright, тож раннер Node його пропускає.
if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

let server: ViteDevServer;
let fx = '';
test.beforeAll(async () => {
  server = await createServer({ logLevel: 'error', server: { port: 5293 } });
  await server.listen();
  fx = (server.resolvedUrls?.local[0] ?? '').replace(/\/$/, '');
});
test.afterAll(async () => {
  await server?.close();
});

/** Шрифти приходять, лише коли тест відпустить: до того сторінка живе системним запасним. */
async function holdFonts(page: Page) {
  let release = () => {};
  const gate = new Promise<void>((ok) => { release = ok; });
  await page.route('**/fonts/*.woff2', async (route) => { await gate; await route.continue(); });
  return release;
}
const loaded = (page: Page) => page.evaluate(() => document.fonts.check('600 16px Onest') && document.fonts.check('600 16px Unbounded'));
/** Чи є на елементі світлі пікселі тексту (FOIT малює текст прозорим): знімок області через CDP (знімок Playwright чекав би
 *  шрифтів, яких тест навмисно не дає), підрахунок у canvas. */
async function inked(page: Page, sel: string) {
  const r = (await page.locator(sel).first().boundingBox())!;
  // clip у CDP рахується від початку документа, а boundingBox від вікна: на телефоні головна вже прокручена до «Грати»
  const [sx, sy] = await page.evaluate(() => [scrollX, scrollY]);
  const cdp = await page.context().newCDPSession(page);
  const { data: png } = await cdp.send('Page.captureScreenshot', { format: 'png', clip: { x: r.x + sx, y: r.y + sy, width: r.width, height: r.height, scale: 1 } });
  await cdp.detach();
  return page.evaluate(async (src) => {
    const img = new Image();
    img.src = `data:image/png;base64,${src}`;
    await img.decode();
    const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }), g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 600) n++;
    return n;
  }, png);
}
const tiles = (page: Page) => page.evaluate(() => {
  const b = document.querySelector('.cn-board')!.getBoundingClientRect();
  return {
    board: [b.x, b.y, b.width, b.height].map(Math.round),
    t: [...document.querySelectorAll<HTMLElement>('.tile')].map((t) => {
      const w = t.querySelector<HTMLElement>('.tile__w')!;
      return { word: w.textContent, size: getComputedStyle(t).fontSize, inside: w.getBoundingClientRect().width <= t.clientWidth + 0.5, over: t.scrollWidth > t.clientWidth };
    }),
  };
});

for (const [width, height] of [[1440, 900], [390, 844]] as const) {
  test(`дошка ${width}: текст видно до шрифту, кегль і дошка ті самі після`, async ({ browser, browserName }) => {
    test.skip(browserName !== 'chromium', 'знімок області до шрифтів лише через CDP (Chromium)');
    const phone = width < 768;
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone });
    const page = await ctx.newPage();
    const release = await holdFonts(page);
    await page.goto(`${fx}/src/games/codenames/fixture.html?f=wide`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.tile');
    expect(await loaded(page), 'шрифти ще не прийшли').toBe(false);
    expect(await inked(page, '.tile'), 'слово видно запасним шрифтом').toBeGreaterThan(20);
    const before = await tiles(page);
    for (const t of before.t) expect(t.inside, `запасним: ${t.word} у плитці`).toBe(true);
    release();
    await page.evaluate(() => document.fonts.ready);
    await expect.poll(() => loaded(page)).toBe(true);
    const after = await tiles(page);
    expect(after.board, 'дошка не зсунулась').toEqual(before.board);
    expect(after.t.map((t) => t.size), 'кегль плиток той самий').toEqual(before.t.map((t) => t.size));
    for (const t of after.t) expect(t.over, t.word ?? '').toBe(false);
    await ctx.close();
  });
}

for (const [width, height] of [[1440, 900], [390, 844]] as const) {
  test(`головна ${width}: текст видно до шрифту, плити й рядки не стрибають`, async ({ browser, browserName }) => {
    test.skip(browserName !== 'chromium', 'знімок області до шрифтів лише через CDP (Chromium)');
    const phone = width < 768;
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone });
    await ctx.addInitScript(() => sessionStorage.setItem('kb-in', '1'));
    const page = await ctx.newPage();
    const release = await holdFonts(page);
    await page.goto('/', { waitUntil: 'domcontentloaded' });   // preload шрифтів тримає load, поки тест їх не відпустить
    await page.locator('.gs[data-g="codenames"] .gs-open').click();   // поза кімнатою спершу всі ігри плитками
    await page.waitForSelector('.gs[data-g="codenames"] .go');
    await page.evaluate(() => Promise.all(document.querySelector('.gbody')!.getAnimations({ subtree: true }).map((x) => x.finished)));
    // на телефоні сторінка плавно докручує плитку, щоб «Грати» стало в кадр: знімок області лише після того, як прокрутка стала
    await page.evaluate(() => new Promise<void>((done) => { let y = -1, n = 0; const f = () => { n = scrollY === y ? n + 1 : 0; y = scrollY; if (n > 8) done(); else requestAnimationFrame(f); }; f(); }));
    expect(await loaded(page)).toBe(false);
    expect(await inked(page, '.gs[data-g="codenames"] .gs-n'), 'назву гри видно запасним шрифтом').toBeGreaterThan(20);
    const boxes = () => page.evaluate(() => ['.top', '.people', '.gs[data-g="codenames"]', '.gs[data-g="codenames"] .gs-n', '.gs[data-g="codenames"] .hmeta', '.gs[data-g="codenames"] .go']
      .map((s) => { const r = document.querySelector(s)!.getBoundingClientRect(); return [s, Math.round(r.y), Math.round(r.height)]; }));
    // ширина самого тексту: запасний з size-adjust тримає її в межах кількох відсотків (голий системний шрифт відхилявся до 12 %)
    const texts = () => page.evaluate(() => ['.code-l', '.gs[data-g="codenames"] .gs-n', '.gs[data-g="codenames"] .hmeta', '.gs[data-g="codenames"] .go span', '.gs[data-g="codenames"] .w-f']
      .map((s) => { const r = document.createRange(); r.selectNodeContents(document.querySelector(s)!); return [s, r.getBoundingClientRect().width] as const; }));
    const w0 = await texts();
    const before = await boxes();
    release();
    await page.evaluate(() => document.fonts.ready);
    await expect.poll(() => loaded(page)).toBe(true);
    const after = await boxes(), w1 = await texts();
    for (const [i, [s, w]] of w1.entries()) expect(Math.abs(w / w0[i][1] - 1), `${s}: ширина тексту ${Math.round(w0[i][1])} → ${Math.round(w)}`).toBeLessThanOrEqual(0.08);
    // висоти й верх рядків ті самі (±1 px округлення): шрифт приходить без стрибка
    for (const [i, [s, y, h]] of after.entries()) {
      expect(Math.abs((y as number) - (before[i][1] as number)), `${s}: верх`).toBeLessThanOrEqual(1);
      expect(Math.abs((h as number) - (before[i][2] as number)), `${s}: висота`).toBeLessThanOrEqual(1);
    }
    await ctx.close();
  });
}
