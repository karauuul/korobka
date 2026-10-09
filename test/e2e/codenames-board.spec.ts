// Підгонка слів на дошці Кодових імен (spec 4.6, 5.10 п. 8): стенд фікстур на Vite dev, бо в прод-збірку він не входить.
// Кожна плитка: один кегль на дошку, ≥ 13 px від 360, слово в один рядок і всередині плитки, чипи й знак ключа не лягають на слово.
import { expect, test } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';

// Голий `node --test` за замовчуванням бере все з test/**; файл для Playwright, тож раннер Node його пропускає.
if (process.env.NODE_TEST_CONTEXT) process.exit(0);

let server: ViteDevServer;
let base = '';
test.beforeAll(async () => {
  server = await createServer({ logLevel: 'error', server: { port: 5292 } });
  await server.listen();
  base = (server.resolvedUrls?.local[0] ?? '').replace(/\/$/, '');
});
test.afterAll(async () => {
  await server?.close();
});

const SIZES: [number, number][] = [[320, 640], [360, 780], [375, 553], [390, 844], [768, 1024], [1440, 900]];
for (const f of ['wide', 'guess', 'guess-captain', 'guess-tight', 'guess-all', 'clue-captain']) {
  for (const [width, height] of SIZES) {
    test(`${f} ${width}x${height}`, async ({ browser }) => {
      const phone = width < 768;
      const ctx = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone });
      const page = await ctx.newPage();
      await page.goto(`${base}/src/games/codenames/fixture.html?f=${f}`);
      await page.waitForSelector('.tile');
      await page.evaluate(() => document.fonts.ready);
      const tiles = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.tile')].map((t) => {
        const cs = getComputedStyle(t);
        const w = t.querySelector<HTMLElement>('.tile__w')!;
        const wr = w.getBoundingClientRect();
        const mr = t.querySelector('.marks')?.getBoundingClientRect();
        const gr = t.querySelector('.tile__g')?.getBoundingClientRect();
        return {
          word: w.textContent ?? '', size: parseFloat(cs.fontSize), lines: w.getClientRects().length,
          scrollW: t.scrollWidth, clientW: t.clientWidth, wordW: wr.width,
          room: t.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight),
          overlap: mr ? mr.bottom > wr.top + 0.5 && mr.right > wr.left : false,
          glyph: gr ? gr.bottom > wr.top + 0.5 && gr.left < wr.right : false,
          glyphs: !!gr,
        };
      }));
      expect(tiles).toHaveLength(25);
      expect(new Set(tiles.map((t) => t.size)).size, 'один кегль на дошку').toBe(1);
      if (width >= 360) expect(tiles[0].size).toBeGreaterThanOrEqual(13);
      for (const t of tiles) {
        expect(t.lines, t.word).toBe(1);
        expect(t.scrollW, t.word).toBeLessThanOrEqual(t.clientW);
        // Chrome під Linux (CI) округлює ширину кожного гліфа до цілого пікселя: слово може зайти у відступ плитки,
        // але не за її межу. На Windows, macOS, iOS і Android ширини дробові, там тримаємо строгий запас 0.5 px.
        expect(t.wordW, t.word).toBeLessThanOrEqual(process.platform === 'linux' ? t.clientW : t.room + 0.5);
        expect(t.overlap, `чипи на слові ${t.word}`).toBe(false);
        expect(t.glyph, `знак ключа на слові ${t.word}`).toBe(false);
      }
      // відкриті плитки (і ключ того, хто підказує) мають знак: команди не лише кольором (spec 4.10)
      expect(tiles.filter((t) => t.glyphs).length, 'знаки ключа').toBeGreaterThanOrEqual(f.includes('captain') ? 25 : 10);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'горизонтальний скрол').toBeLessThanOrEqual(0);
      // аудит F03: на телефоні нижній ряд дошки не ховається під кнопки дока, навіть з довгою підказкою і стрічкою підказок
      const under = await page.evaluate(() => {
        const btn = document.querySelector('.cn-dock .btn');
        return btn ? document.querySelector('.cn-board')!.getBoundingClientRect().bottom - btn.getBoundingClientRect().top : null;
      });
      if (under !== null) expect(under, 'дошка під доком').toBeLessThanOrEqual(0.5);
      await ctx.close();
    });
  }
}

// Клавіатура на дошці (рев’ю #10): з модифікаторами дошка не відкриває й не ходить (Alt+← це «Назад» браузера),
// E не завершує хід за модальним діалогом. Стенд застосовує mark і reveal до знімка й пише кожну дію в консоль
test('клавіатура: модифікатори й E за модальним діалогом', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const sent: string[] = [];
  page.on('console', async (m) => { if (m.text().startsWith('send')) sent.push((await m.args()[1]?.jsonValue())?.type); });
  await page.goto(`${base}/src/games/codenames/fixture.html?f=guess`);
  await page.waitForSelector('.tile');
  const mine = page.locator('.tile[data-i="12"]');
  await expect(mine).toHaveClass(/\bis-mine\b/);
  await mine.focus();
  await page.keyboard.press('Control+Enter');
  await page.keyboard.press('Alt+ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  await page.waitForTimeout(200);
  expect(sent, 'Ctrl+Enter не відкриває').toEqual([]);
  await expect(mine).toHaveClass(/\bis-mine\b/);
  await expect(mine).toBeFocused();
  await page.evaluate(() => {
    const d = document.body.appendChild(document.createElement('dialog'));
    d.innerHTML = '<button type="button">x</button>';
    d.showModal();
  });
  await page.keyboard.press('e');
  await page.waitForTimeout(200);
  expect(sent, 'E за модальним діалогом').toEqual([]);
  await page.evaluate(() => document.querySelector('dialog')!.close());
  await mine.focus();
  await page.keyboard.press('e');
  await expect.poll(() => sent).toEqual(['endTurn']);
  await ctx.close();
});

// spec v2 3.2: горизонтального скролу немає ніде, зокрема в лобі з 12 гравцями й довгими ніками і в підсумках
for (const f of ['lobby-full', 'lobby-one', 'lobby-guest', 'end']) {
  test(`${f} 320x640 без горизонтального скролу`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    await page.goto(`${base}/src/games/codenames/fixture.html?f=${f}`);
    await page.waitForSelector('.app main');
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await ctx.close();
  });
}
