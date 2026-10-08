import { test, expect } from '@playwright/test';
import WebSocket from 'ws';

// Лендінг «Стіл» (spec 3.12): інтро раз за сесію, коробки ігор, квиток коду, мертве посилання, reduced motion.

for (const [width, height] of [[320, 568], [375, 667], [1440, 900], [640, 360]]) {
  test(`немає скролу і всі цілі тапу від 44 px на ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => {
      const html = document.documentElement;
      const small = [...document.querySelectorAll('button:not([hidden]), a[href]:not([hidden]), input')]
        .filter((el) => el.getClientRects().length).map((el) => el.getBoundingClientRect()).filter((r) => r.width < 44 || r.height < 44);
      return html.scrollWidth <= innerWidth && html.scrollHeight <= innerHeight && small.length === 0;
    })).toBe(true);
  });
}

test('інтро лише на першому завантаженні сесії', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-intro', '');
  await page.reload();
  await expect(page.locator('html')).not.toHaveAttribute('data-intro', '');
});

test('видимий текст: лише вордмарк, назви, «Грати», № і слово стосу', async ({ page }) => {
  await page.goto('/');
  const text = await page.evaluate(() => [...new Set([...document.querySelectorAll('body *')]
    .filter((el) => el.getClientRects().length && !el.closest('.sr-only, svg') && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()))
    .map((el) => el.textContent!.trim()))]);
  const word = await page.locator('.stack__top .tile__word').textContent();
  expect(text.sort()).toEqual(['Грати', 'Детектив клуб', 'Кодові імена', word, '№'].sort());
});

test('«Грати» створює кімнату за 1 клік; мертвий код повертає на головну', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Грати: Кодові імена/ }).click();
  await page.waitForURL(/\/r\/\d{4}$/);
  const code = page.url().slice(-4);
  await expect(page.locator('#code')).toHaveText(code);
  await expect(page.locator('#game-name')).toHaveText('Кодові імена');

  await page.goto('/r/0000');
  await expect(page).toHaveURL('/');
  await expect(page.locator('#msg')).toHaveText('Цієї кімнати вже немає.');
  await expect(page.locator('#code')).toHaveValue('0000');
});

test('вставлене посилання веде в кімнату, невірний код дає рядок під квитком', async ({ page, request, baseURL }) => {
  const r = await request.post('/api/rooms', { data: { game: 'detective' }, headers: { Origin: baseURL! } });
  const { code } = await r.json();
  await page.goto('/');
  const field = page.getByRole('textbox', { name: 'Код кімнати з 4 цифр' });
  expect(parseFloat(await field.evaluate((el) => getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);

  await field.fill(code === '0000' ? '0001' : '0000');
  await expect(page.locator('#msg')).toHaveText('Такої кімнати немає.');
  await expect(page.locator('#code-form')).toHaveAttribute('data-state', 'bad');

  await field.fill(`https://korobka.katr.net/r/${code}`);
  await page.waitForURL(`/r/${code}`);
});

test('швидкий ввід цифр поза полем; Enter з неповним кодом без тексту', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Digit4');
  await page.keyboard.press('Digit2');
  await page.locator('#code').blur();
  await page.keyboard.press('Numpad7'); // Playwright шле цифровий блок без NumLock (key «Home»): цифри немає
  await page.evaluate(() => dispatchEvent(new KeyboardEvent('keydown', { key: '7', code: 'Numpad7' })));
  await expect(page.locator('#code')).toHaveValue('427');
  await expect(page.locator('#code')).toBeFocused();
  await expect(page.locator('.cells > span').nth(2)).toHaveText('7');
  await page.keyboard.press('Enter');
  await expect(page.locator('#msg')).toHaveText('');
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('інтро без руху, лампа стоїть', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    const before = await page.locator('.lamp').evaluate((el) => el.style.translate);
    await page.mouse.move(40, 40, { steps: 4 });
    expect(await page.locator('.lamp').evaluate((el) => el.style.translate)).toBe(before);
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
