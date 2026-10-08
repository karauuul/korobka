import { test, expect } from '@playwright/test';
import WebSocket from 'ws';

// Лендінг (spec 3.12): перший візит, повторний, квиток коду, мертве посилання, reduced motion.

for (const width of [320, 375, 1440]) {
  test(`вордмарк вміщається і немає горизонтального скролу на ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    for (const lid of ['closed', 'open']) {
      if (lid === 'open') await page.getByRole('button', { name: 'Відкрити коробку' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-lid', lid);
      expect(await page.evaluate(() => {
        const w = document.querySelector('.lid__word')!, html = document.documentElement;
        return w.scrollWidth <= w.clientWidth && html.scrollWidth <= html.clientWidth;
      })).toBe(true);
    }
  });
}

test('перший візит: кришка, потім нова кімната; мертвий код повертає на головну', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-lid', 'closed');
  await page.getByRole('button', { name: 'Відкрити коробку' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-lid', 'open');
  await page.getByRole('button', { name: 'Нова кімната: Кодові імена' }).click();
  await page.waitForURL(/\/r\/\d{4}$/);
  const code = page.url().slice(-4);
  await expect(page.locator('#code')).toHaveText(code);

  await page.goto('/r/0000');
  await expect(page).toHaveURL('/');
  await expect(page.locator('#msg')).toHaveText('Цієї кімнати вже немає. Відкрий нову коробку.');
  await expect(page.locator('#code')).toHaveValue('0000');
});

test('повторний візит: відкрита коробка веде в кімнату за 1 клік', async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: 'kb_seen', value: '1', url: baseURL! }]);
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-lid', 'open');
  await page.getByRole('button', { name: 'Нова кімната: Детектив клуб' }).click();
  await page.waitForURL(/\/r\/\d{4}$/);
});

test('вставлене посилання веде в кімнату, невірний код дає рядок без зсуву', async ({ page, request, baseURL }) => {
  const r = await request.post('/api/rooms', { data: { game: 'codenames' }, headers: { Origin: baseURL! } });
  const { code } = await r.json();
  await page.goto('/');
  const field = page.getByRole('textbox', { name: 'Код кімнати з 4 цифр' });
  expect(parseFloat(await field.evaluate((el) => getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);

  const before = await page.locator('.foot').boundingBox();
  await field.fill(code === '0000' ? '0001' : '0000');
  await expect(page.locator('#msg')).toHaveText('Такої кімнати немає. Перевір цифри.');
  expect(await page.locator('.foot').boundingBox()).toEqual(before);

  await field.fill(`https://korobka.katr.net/r/${code}`);
  await page.waitForURL(`/r/${code}`);
});

test('швидкий ввід цифр поза полем', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Digit4');
  await page.keyboard.press('Digit2');
  await page.locator('#code').blur();
  await page.keyboard.press('Numpad7'); // Playwright шле цифровий блок без NumLock (key «Home»): цифри немає
  await page.evaluate(() => dispatchEvent(new KeyboardEvent('keydown', { key: '7', code: 'Numpad7' })));
  await expect(page.locator('#code')).toHaveValue('427');
  await expect(page.locator('#code')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#msg')).toHaveText('Тут 4 цифри. Глянь у Discord.');
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('відкриття закінчується за 150 мс', async ({ page }) => {
    await page.goto('/');
    const ms = await page.evaluate(async () => {
      const t = performance.now();
      document.getElementById('open')!.click();
      // кросфейд двофазний: чекаємо і перемикання стану, і кінця обох анімацій
      while (document.documentElement.dataset.lid !== 'open' || document.getAnimations().length) await new Promise((r) => requestAnimationFrame(r));
      return performance.now() - t;
    });
    expect(ms).toBeLessThanOrEqual(150);
  });
});

test('кадр WS понад 16 KB закриває сокет, а сервер живе', async ({ request, baseURL }) => {
  const ws = new WebSocket(baseURL!.replace('http', 'ws') + '/ws', { origin: baseURL });
  ws.on('error', () => {});
  await new Promise((r) => ws.once('open', r));
  const closed = new Promise((r) => ws.once('close', r));
  ws.send('x'.repeat(17 * 1024));
  expect(await closed).toBe(1009);
  expect((await request.get('/healthz')).status()).toBe(200);
});
