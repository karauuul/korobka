import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import WebSocket from 'ws';
import { boot, renderIndex } from '../../src/server/boot.ts';

// Лендінг «Стіл» (spec 3.12): інтро раз за сесію, коробки ігор, квиток коду, мертве посилання, reduced motion.

// Квиток повернення рендерить сервер, коли знає останню кімнату; тут та сама renderIndex з вигаданою кімнатою,
// тож перевірка бачить усі предмети столу одразу
const withBack = (page: Page) => page.route('/', (route) => route.fulfill({
  contentType: 'text/html; charset=utf-8',
  body: renderIndex(readFileSync('dist/index.html', 'utf8'), 'kb_dealt=1', { ...boot(), lastRoom: { code: '4821', game: 'detective', count: 3 } }),
}));

for (const [width, height] of [[320, 460], [320, 568], [375, 500], [375, 667], [640, 360], [812, 375], [1024, 768], [1440, 900], [1920, 1080]]) {
  test(`немає скролу, цілі тапу від 44 px і не лежать одна на одній на ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await withBack(page);
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => {
      const html = document.documentElement;
      const targets = [...document.querySelectorAll<HTMLElement>('button:not([hidden]), a[href]:not([hidden]), input')].filter((el) => el.getClientRects().length);
      const small = targets.filter((el) => { const r = el.getBoundingClientRect(); return r.width < 44 || r.height < 44; });
      // Центр видимої частини кожної цілі влучає в неї саму
      const covered = targets.filter((el) => {
        const r = el.getBoundingClientRect();
        const x = (Math.max(0, r.left) + Math.min(innerWidth, r.right)) / 2, y = (Math.max(0, r.top) + Math.min(innerHeight, r.bottom)) / 2;
        return document.elementFromPoint(x, y)?.closest('button, a[href], input') !== el;
      });
      return { scroll: html.scrollWidth > innerWidth || html.scrollHeight > innerHeight, small: small.map((el) => el.id || el.className), covered: covered.map((el) => el.getAttribute('aria-label') ?? el.id) };
    })).toEqual({ scroll: false, small: [], covered: [] });
  });
}

test('інтро лише на першому завантаженні сесії', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-intro', '');
  await page.reload();
  await expect(page.locator('html')).not.toHaveAttribute('data-intro', '');
});

test('тап по коробці під час інтро створює кімнату', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-intro', '');
  await page.waitForTimeout(250); // предмети ще їдуть з-під кришки
  const r = (await page.locator('[data-new=codenames]').boundingBox())!;
  await page.mouse.click(r.x + r.width * 0.8, r.y + r.height * 0.8);
  await page.waitForURL(/\/r\/\d{4}$/);
});

test('клавіатура телефона: квиток з’їжджає над нею', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  // Playwright не відкриває екранну клавіатуру, тож visualViewport підмінено на 300 px заввишки
  await page.addInitScript(() => {
    const vv = Object.assign(new EventTarget(), { offsetTop: 0, height: 300, width: innerWidth });
    Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
  });
  await page.goto('/');
  await page.locator('#code').focus();
  await page.evaluate(() => visualViewport!.dispatchEvent(new Event('resize')));
  await expect.poll(() => page.locator('#code-form').evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(300 - 40);
  await page.locator('#code').blur();
  await expect.poll(() => page.locator('#table').evaluate((el) => el.style.translate)).toBe('');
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
