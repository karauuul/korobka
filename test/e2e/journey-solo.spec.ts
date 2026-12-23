import { expect, test } from '@playwright/test';
import { closeContexts, openGame } from './support.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

// Скрін власника 06.12 (iPhone): сам натиснув «Грати» на «Хто я?», опинився в порожній кімнаті з вимкненою «Ще 2 гравці» і без
// дороги назад; свайпом назад на головну, а там «Грати +2» лише здригалась, і в кімнату вже не потрапити. Кожен крок тут:
// головна дія жива й щось робить, дорога назад підписана й видна без прокрутки.

for (const [name, viewport] of [['телефон', { width: 390, height: 664 }], ['ноут', { width: 1366, height: 625 }]] as const) {
  test(`сам на ${name}: «Грати» → кімната з «Запросити» і «‹ Головна» → назад → «Грати +2» веде в ту саму кімнату`, async ({ browser }) => {
    const phone = viewport.width < 768;
    const p = await (await browser.newContext({ viewport, ...(phone ? { isMobile: true, hasTouch: true } : {}), extraHTTPHeaders: { 'x-real-ip': `10.91.0.${viewport.width % 250}` } })).newPage();
    await p.goto('/');
    await p.fill('#nick', 'Ваня');
    await p.locator('#nick').press('Enter');
    await openGame(p, 'whoami');
    await p.locator('#slot .call').click();
    await p.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
    const room = p.url();

    // лобі: головна дія кличе друзів і жива, дорога на головну підписана й у вікні
    const more = p.getByRole('button', { name: /^Запросити, Бракує: 2 гравці$/ });
    await expect(more).toBeEnabled();
    await expect(more).toBeInViewport();
    const home = p.getByRole('link', { name: 'Головна', exact: true });
    await expect(home).toBeVisible();
    await expect(home).toBeInViewport();
    await expect(home).toHaveText('Головна');
    // шапка не налазить сама на себе
    expect(await p.evaluate(() => { const h = document.querySelector('.mbar, .bar')!; return h.scrollWidth - h.clientWidth; })).toBeLessThanOrEqual(0);

    // назад жестом чи кнопкою браузера: головна, і «Грати» на плиті гри веде в ту саму кімнату
    await p.goBack();
    await p.waitForURL((u) => u.pathname === '/');
    const go = p.locator('#slot .call');
    await expect(go.locator('.need')).toHaveText('+2');
    await go.click();
    await p.waitForURL(room);

    // підписана дорога на головну працює
    await p.getByRole('link', { name: 'Головна', exact: true }).click();
    await p.waitForURL((u) => u.pathname === '/');
    await expect(p.locator('#slot .call')).toHaveAccessibleName('Грати, Бракує: 2 гравці');
  });
}

// Прибрали з кімнати: людина на головній бачить, що сталося, а не мовчки порожній слот
test('прибраний з кімнати бачить на головній «Тебе прибрали з кімнати»', async ({ browser }) => {
  const at = (n: number) => ({ viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'x-real-ip': `10.93.0.${n}` } });
  const host = await (await browser.newContext(at(1))).newPage();
  await host.goto('/');
  await host.fill('#nick', 'Іван');
  await host.getByRole('button', { name: 'Створити кімнату' }).click();
  await host.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
  const guest = await (await browser.newContext(at(2))).newPage();
  await guest.goto(host.url());
  await guest.fill('#nick', 'Петро');
  await guest.getByRole('button', { name: 'Увійти' }).click();
  await expect(guest.locator('.play main')).toBeVisible();
  await host.locator('main.launch button.place', { hasText: 'Петро' }).click();
  await host.locator('dialog[open]').getByRole('button', { name: 'Прибрати з кімнати' }).click();
  await host.waitForTimeout(450);   // другий тап за межею подвійного
  await host.locator('dialog[open] .pm__act.is-sure').click();
  await guest.waitForURL((u) => u.pathname === '/' && !u.search);
  await expect(guest.locator('#code-l')).toHaveText('Тебе прибрали з кімнати');
  await expect(guest.locator('#slot .call')).toHaveText('Створити кімнату');

  // хто вийшов сам (з кімнати чи з головної в іншій вкладці), того ніхто не прибирав
  const room = host.url(), alone = async () => {
    await host.waitForURL((u) => u.pathname === '/' && !u.search);
    await expect(host.locator('#slot .call')).toHaveText('Створити кімнату');
    await expect(host.locator('#code-l')).not.toHaveText('Тебе прибрали з кімнати');
  };
  await host.getByRole('button', { name: 'Профіль' }).click();
  await host.locator('.pf-leave').click();
  await host.waitForTimeout(450);
  await host.locator('.pf-leave').click();
  await alone();
  await host.goto(room);
  await expect(host.locator('main.launch')).toBeVisible();
  const { origin, pathname } = new URL(room);
  expect((await host.request.post(`/api/rooms/${pathname.slice(3)}/leave`, { headers: { origin } })).status()).toBe(204);
  await alone();
});
