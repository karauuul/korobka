import { expect, test, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import { closeContexts, entered } from './support.ts';

// Голий `node --test` за замовчуванням бере все з test/**; файл для Playwright, тож раннер Node його пропускає.
if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

// Головна учасника теж у кімнаті (decisions-log 2026-12-06, live.ts): хто на головній, той не сірий ні на головних інших,
// ні в кімнаті; гра одна на всіх (обирає той, хто керує, хоч з головної); «Грати» з головної веде в лобі всіх, хто на головній.
const ip = () => `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.7`;
const at = (o: BrowserContextOptions = {}): BrowserContextOptions => ({ viewport: { width: 1440, height: 900 }, extraHTTPHeaders: { 'x-real-ip': ip() }, ...o });
const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

async function guest(browser: Browser, url: string, name: string, o: BrowserContextOptions = {}) {
  const p = await (await browser.newContext(at(o))).newPage();
  await p.goto(url);
  await p.fill('#nick', name);
  await p.keyboard.press('Enter');
  await expect(p.locator('.app')).toBeVisible();
  return p;
}
/** Плита людини на головній за ніком: притьмарена (is-off) чи ні. */
const plate = (p: Page, name: string) => p.locator('.ps', { has: p.locator('.ps-name', { hasText: name }) });

test('хто на головній, той у кімнаті: ніхто не сірий, гра спільна, «Грати» веде всіх у лобі', async ({ browser }) => {
  test.setTimeout(90_000);
  const host = await (await browser.newContext(at())).newPage();
  await host.goto('/');
  await entered(host);
  // поза кімнатою спершу всі ігри плитками, і ясна дія: створити кімнату
  await expect(host.locator('.gbody')).toHaveClass(/is-all/);
  await host.fill('#nick', 'Хост');
  await host.getByRole('button', { name: 'Створити кімнату' }).click();
  await host.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
  const url = host.url();

  const mate = await guest(browser, url, 'Друг');
  const phone = await guest(browser, url, 'Телефон', PHONE);

  // хост і друг ідуть на головну; телефон лишається в кімнаті
  await host.goto('/');
  await mate.goto('/');
  for (const [p, who] of [[host, ['Друг', 'Телефон']], [mate, ['Хост', 'Телефон']]] as const) {
    for (const n of who) await expect(plate(p, n), `${n} на головній ${p === host ? 'хоста' : 'друга'}`).not.toHaveClass(/is-off/);
  }
  // у кімнаті ті, хто на головній, теж не «офлайн»
  await expect(phone.getByText('офлайн')).toHaveCount(0);

  // у решти «Усі ігри» немає: гру обирає той, хто керує
  await expect(mate.locator('.gbody')).toHaveClass(/is-one/);
  await expect(mate.locator('.gs:not([hidden]) .gall')).toBeHidden();

  // хост з головної обирає «Хто я?»: у друга на головній і в кімнаті на телефоні та сама гра
  await host.getByRole('button', { name: 'Усі ігри' }).click();
  await expect(host.locator('.gbody')).toHaveClass(/is-all/);
  await host.locator('.gs[data-g="whoami"] .gs-open').click();
  await expect(mate.locator('.gs[data-g="whoami"]')).toBeVisible();
  await expect(mate.locator('.gs[data-g="codenames"]')).toBeHidden();
  await expect(phone.locator('.app')).toHaveAttribute('data-game', 'whoami');

  // «Грати» з головної: хост у кімнаті, друг з головної йде слідом сам
  await host.locator('.gs[data-g="whoami"] .go').click();
  await host.waitForURL(url);
  await mate.waitForURL(url);
  await expect(mate.locator('.app')).toHaveAttribute('data-game', 'whoami');

  // партія йде, друг виходить на головну: на плиті «Повернутися» (а не «Запускає Хост»), і вона веде назад у гру
  await host.getByRole('button', { name: 'Почати' }).click();
  await expect(mate.locator('main.wh-play')).toBeVisible();
  await mate.goto('/');
  const back = mate.locator('.gs[data-g="whoami"] .go');
  await expect(back).toHaveText('Повернутися');
  await expect(mate.locator('.gs[data-g="whoami"] .by')).toBeHidden();
  await back.click();
  await mate.waitForURL(url);
  await expect(mate.locator('main.wh-play')).toBeVisible();
});

test('корона не тікає від хоста, що сидить на головній', async ({ browser }) => {
  test.setTimeout(60_000);
  const host = await (await browser.newContext(at())).newPage();
  await host.goto('/');
  await entered(host);
  await host.fill('#nick', 'Хост');
  await host.getByRole('button', { name: 'Створити кімнату' }).click();
  await host.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
  const url = host.url();
  const mate = await guest(browser, url, 'Друг');
  await host.goto('/');
  // запас власника 30 с (HOST_GRACE): головна тримає сокет, тож корона й далі в хоста
  await mate.waitForTimeout(31_000);
  await expect(mate.locator('.has-crown')).toHaveCount(0);
  await expect(host.getByRole('button', { name: 'Усі ігри' })).toBeVisible();
});
