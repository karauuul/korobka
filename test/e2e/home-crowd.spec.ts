import { expect, test, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import WebSocket from 'ws';
import { clipboard, closeContexts, copied } from './support.ts';

// Голий `node --test` за замовчуванням бере все з test/**; файл для Playwright, тож раннер Node його пропускає.
if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

// Повна кімната на головній (home-final polish): 24 людини, довгі й однакові ніки, корона, «+N», копіювання, 3+ ігор.
const WIDTHS = { 1440: { width: 1440, height: 900 }, 768: { width: 768, height: 1024 }, 390: { width: 390, height: 844 }, 320: { width: 320, height: 640 } } as const;
const NAMES = ['Олександра', 'Максиміліан-Ґудз', 'Максиміліан-Ґудз', '"><b>x', 'Оля', 'Марко', 'Іван', 'Іван', 'Святослава-Іва', 'Катя', 'Богдан', 'Ярина',
  'Тарас', 'Соломія', 'Андрій', 'Остап', 'Леся', 'Назар', 'Дарина', 'Роман', 'Віра', 'Петро', 'Галя'];

/** Гравець без браузера: профіль через POST, сокет з його cookie, відповідає на hb. */
async function bot(base: string, room: string, name: string, i: number) {
  const r = await fetch(`${base}/api/profile`, {
    // кожен бот зі своєї адреси (X-Real-IP від loopback сервер приймає як від проксі): 23 профілі не з’їдають ліміт інших тестів
    method: 'POST', headers: { origin: base, 'content-type': 'application/json', 'x-real-ip': `10.${Math.floor(Math.random() * 250)}.${i}.1` },
    body: JSON.stringify({ name, avatar: { c: 1 + (i % 8), s: ['leaf', 'ring', 'tri', 'plus', 'rhomb', 'arch', 'drop', 'clover'][i % 8], p: 'solid' } }),
  });
  expect(r.status).toBe(200);
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws?room=${room}`, { headers: { cookie: r.headers.get('set-cookie')!.split(';')[0] }, origin: base });
  ws.on('message', (d) => { if (JSON.parse(String(d)).t === 'hb') ws.send('{"t":"hb"}'); });
  await new Promise((ok, no) => { ws.once('open', ok); ws.once('error', no); });
  return ws;
}
const noSideScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const ctxAt = (w: keyof typeof WIDTHS, state: BrowserContextOptions['storageState'], extra: BrowserContextOptions = {}): BrowserContextOptions =>
  ({ viewport: WIDTHS[w], isMobile: w < 500, hasTouch: w < 500, storageState: state, ...extra });

async function crowd(browser: Browser, baseURL: string) {
  // своя адреса й для хоста: кімнати цих тестів не з’їдають ліміт створення (10 за хвилину) у решти паралельних тестів
  const ip = `10.${Math.floor(Math.random() * 250)}.250.1`;
  const ctx = await browser.newContext({ viewport: WIDTHS[1440], extraHTTPHeaders: { 'x-real-ip': ip } });
  await clipboard(ctx);
  const host = await ctx.newPage();
  await host.goto('/');
  await host.fill('#nick', 'Я-керую-тут-усім');
  await host.getByRole('button', { name: 'Покликати друзів' }).click();
  await host.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
  const id = host.url().split('/r/')[1];
  const socks: WebSocket[] = [];
  for (const [i, name] of NAMES.entries()) socks.push(await bot(baseURL, id, name, i));
  await host.goto('/');
  await expect(host.locator('.pm b')).toHaveText(/^\+\d+$/);
  return { ctx, host, id, socks, close: async () => { for (const s of socks) s.close(); await ctx.close(); } };
}

test('24 людини на 1440/768/390/320: без бічної прокрутки, «+N» і список, код від 20 px, кнопки від 44 px, корона, ніки', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const c = await crowd(browser, baseURL!);
  try {
    const state = await c.ctx.storageState();
    for (const w of [1440, 768, 390, 320] as const) {
      const p = await (await browser.newContext(ctxAt(w, state))).newPage();
      await p.goto('/');
      await expect(p.locator('#slot')).toHaveClass(/is-room/);
      expect(await noSideScroll(p), `${w}: бічна прокрутка`).toBe(true);
      // стеля плит: видимі плюс «+N» дають усіх 24
      const plates = await p.locator('.ps').count(), more = Number((await p.locator('.pm b').textContent())!.slice(1));
      expect(plates + more, `${w}: ${plates} плит і +${more}`).toBe(24);
      for (const el of await p.locator('.ps, .pm, #slot').all()) {
        const b = (await el.boundingBox())!;
        expect(b.x >= 0 && b.x + b.width <= WIDTHS[w].width + 0.5, `${w}: плита за краєм`).toBe(true);
      }
      // код: чотири цифри від 20 px; «Повернутися», посилання й «Вийти» від 44 px, «Вийти» текстом
      const digits = await p.locator('#slot .hkey b').evaluateAll((bs) => bs.map((b) => [b.textContent, parseFloat(getComputedStyle(b).fontSize)] as const));
      expect(digits.map((d) => d[0]).join('')).toMatch(/^\d{4}$/);
      for (const [, size] of digits) expect(size, `${w}: цифри коду`).toBeGreaterThanOrEqual(20);
      for (const sel of ['.call', '.copy', '.leave']) {
        const b = (await p.locator(`#slot ${sel}`).boundingBox())!;
        expect(b.height, `${w}: ${sel}`).toBeGreaterThanOrEqual(44);
        expect(b.width, `${w}: ${sel}`).toBeGreaterThanOrEqual(44);
      }
      await expect(p.locator('#slot .leave')).toHaveText(/Вийти/);
      // корона на моїй плиті: я створив кімнату й керую
      await expect(p.locator('.ps[data-k="me"] .ps-k')).toBeVisible();
      // «Грати» в того, хто керує; пігулки «Запускає» немає
      await expect(p.locator('.gs[data-g="codenames"] .go')).toBeVisible();
      await expect(p.locator('.gs[data-g="codenames"] .by')).toBeHidden();
      // за столом Кодових імен 12 місць: решта дивиться
      await expect(p.locator('.gs[data-g="codenames"] .seats .watch')).toHaveText('12');
      await expect(p.locator('.gs[data-g="codenames"] .seats .watch')).toHaveAttribute('aria-label', '12 дивляться');

      // список усіх з «+N»: 24 рядки, однакові ніки з видимим « 2», нік з розміткою лишається текстом
      await p.locator('.pm').click();
      const list = p.locator('dialog.plist');
      await expect(list).toBeVisible();
      await expect(list.locator('.pl-r')).toHaveCount(24);
      await expect(list.locator('h3')).toHaveText('У кімнаті 24 гравці');
      const twin = list.locator('.pl-r', { hasText: 'Максиміліан-Ґудз 2' });
      await expect(twin).toHaveCount(1);
      const tail = twin.locator('.nm > span').nth(1);
      await expect(tail).toHaveText(' 2');
      const [tb, lb] = [(await tail.boundingBox())!, (await list.boundingBox())!];
      expect(tb.x + tb.width <= lb.x + lb.width).toBe(true);
      await expect(list.getByText('"><b>x', { exact: true })).toHaveCount(1);
      expect(await p.evaluate(() => document.querySelectorAll('.nm b, .ps-name b').length)).toBe(0);
      expect(await noSideScroll(p)).toBe(true);
      await p.keyboard.press('Escape');
      await expect(list).toHaveCount(0);

      // на плитах однакові ніки: хвіст « 2» видно цілком у плиті
      const tw = p.locator('.ps', { has: p.locator('.ps-name', { hasText: /Максиміліан-Ґудз.*2$/ }) });
      if (await tw.count()) {
        const t = tw.locator('.ps-name > span').nth(1);
        await expect(t).toHaveText(' 2');
        const [a, b] = [(await t.boundingBox())!, (await tw.boundingBox())!];
        expect(a.x >= b.x && a.x + a.width <= b.x + b.width + 0.5, `${w}: « 2» за краєм плити`).toBe(true);
      }

      // кімната на тій самій ширині: теж без бічної прокрутки
      await p.goto(`/r/${c.id}`);
      await expect(p.locator('main.launch')).toBeVisible();
      expect(await noSideScroll(p), `${w}: бічна прокрутка в кімнаті`).toBe(true);
      await p.context().close();
    }
  } finally {
    await c.close();
  }
});

test('копіювання: «Скопійовано» лише після успіху, інакше виділене посилання; меню того, хто керує: прибрати й передати корону', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const c = await crowd(browser, baseURL!);
  try {
    const url = `${baseURL}/r/${c.id}`;
    const copy = c.host.locator('#slot .copy');
    await copy.click();
    await expect(copy).toHaveClass(/is-done/);
    expect(await copied(c.host)).toBe(url);

    // буфер недоступний: «Скопійовано» не з’являється, посилання стоїть виділеним полем, код поруч
    const bad = await (await browser.newContext(ctxAt(1440, await c.ctx.storageState()))).newPage();
    await bad.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('denied')) } }); });
    await bad.goto('/');
    await bad.locator('#slot .copy').click();
    const field = bad.locator('#slot .slot-url');
    await expect(field).toBeVisible();
    await expect(field).toHaveValue(url);
    await expect(field).toBeFocused();
    expect(await field.evaluate((i: HTMLInputElement) => [i.selectionStart, i.selectionEnd])).toEqual([0, url.length]);
    await expect(bad.locator('#slot .copy')).not.toHaveClass(/is-done/);
    await expect(bad.locator('#slot .hkey b').first()).toHaveText(/\d/);
    await bad.keyboard.press('Escape');
    await expect(field).toBeHidden();
    await bad.context().close();

    // прибрати: перший тап питає «Так, прибрати», другий прибирає
    const p = c.host;
    await p.locator('.pm').click();
    const list = p.locator('dialog.plist');
    const row = list.locator('.pl-r', { hasText: 'Петро' });
    await row.getByRole('button', { name: 'Прибрати з кімнати: Петро' }).click();
    await row.getByRole('button', { name: 'Так, прибрати' }).click();
    await expect(list.locator('.pl-r', { hasText: 'Петро' })).toHaveCount(0);
    await expect(list.locator('.pl-r')).toHaveCount(23);

    // передати корону: моя корона зникає, «Грати» стає «Запускає Оля»
    await list.locator('.pl-r', { hasText: 'Оля' }).getByRole('button', { name: 'Передати керування: Оля' }).click();
    await expect(list.locator('.pl-r.is-me .pl-k')).toHaveCount(0);
    await expect(list.locator('.pl-r', { hasText: 'Оля' }).locator('.pl-k')).toHaveCount(1);
    await expect(list.locator('[data-pm]')).toHaveCount(0);   // меню лише в того, хто керує
    await p.keyboard.press('Escape');
    const by = p.locator('.gs[data-g="codenames"] .by');
    await expect(by).toBeVisible();
    await expect(by).toHaveText(/Запускає\s*Оля/);
    await expect(p.locator('.gs[data-g="codenames"] .go')).toBeHidden();
    await expect(p.locator('.ps[data-k="me"] .ps-k')).toBeHidden();
  } finally {
    await c.close();
  }
});

test('3–20 ігор: «Усі ігри» показує сітку рівних плиток без бічної прокрутки на 1440, 768 і 390, у ряду сцена на екран заввишки', async ({ browser }) => {
  for (const w of [1440, 768, 390] as const) {
    const p = await (await browser.newContext({ viewport: WIDTHS[w], isMobile: w < 500 })).newPage();
    await p.goto('/');
    await expect(p.locator('.gs')).toHaveCount(4);
    // маніфест поки має чотири гри: копії плит перевіряють розкладку на 20
    await p.evaluate(() => {
      const body = document.querySelector('.gbody')!, src = [...body.children];
      for (let i = 0; i < 16; i++) body.append(src[i % src.length].cloneNode(true));
    });
    await p.setViewportSize({ width: WIDTHS[w].width + 1, height: WIDTHS[w].height });   // resize перераховує розкладку з копіями
    await expect(p.locator('.gs')).toHaveCount(20);
    // одна вибрана гра; кнопка «Усі ігри» розкладає всі плитками в тому самому блоці
    await expect(p.locator('.gs[data-g="detective"]:visible')).toHaveCount(0);
    await p.locator('.gs:visible .gall').first().click();
    await expect(p.locator('.gbody')).toHaveClass(/is-all/);
    await expect(p.locator('.gs:visible')).toHaveCount(20);
    await expect.poll(() => noSideScroll(p)).toBe(true);
    // ряд: картки й смуга коду не тягнуться на висоту списку, плитки гортаються в блоці ігор
    if (w === 1440) {
      await expect.poll(() => p.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1)).toBe(true);
      expect(await p.evaluate(() => { const g = document.querySelector('.gbody')!; return g.scrollHeight > g.clientHeight; }), '1440: плитки гортаються в блоці').toBe(true);
    }
    for (const el of await p.locator('.gs').all()) {
      const b = (await el.boundingBox())!;
      expect(b.x >= 0 && b.x + b.width <= WIDTHS[w].width + 1, `${w}: плита гри за краєм`).toBe(true);
      expect(b.width).toBeGreaterThanOrEqual(w === 390 ? 300 : 280);
      expect(b.height, `${w}: плитка не сплюснута`).toBeGreaterThanOrEqual(120);
    }
    await p.context().close();
  }
});
