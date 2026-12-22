import { expect, test, type Page } from '@playwright/test';
import { S } from '../../src/shared/strings/index.ts';
import { closeContexts, net } from './support.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

// Меню корони Змовника: «Пропустити хід», «Анулювати раунд» і «Завершити партію» з повторним тапом. Озброєння було одне на меню:
// тап «Завершити» перемикав усі три в «Точно …?», і наступний тап по «Точно пропустити?» пропускав хід без свого підтвердження.
test('меню корони: тап озброює лише свій пункт, інший пункт не підтверджується чужим озброєнням', async ({ browser }) => {
  test.setTimeout(90_000);
  let ip = 0;
  const open = async () => (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'x-real-ip': `10.92.${net}.${++ip}` } })).newPage();
  const host = await open();
  await host.goto('/');
  await host.fill('#nick', 'Іван');
  await host.getByRole('button', { name: 'Створити кімнату' }).click();
  await host.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
  const guests: Page[] = [];
  for (const n of ['Оля', 'Марко', 'Денис']) {
    const g = await open();
    await g.goto(host.url());
    await g.fill('#nick', n);
    await g.getByRole('button', { name: 'Увійти' }).click();
    await expect(g.locator('.play main')).toBeVisible();
    guests.push(g);
  }
  await host.locator('.gpick').first().click();
  await host.getByRole('dialog').getByRole('button', { name: /Змовник/ }).click();
  await host.getByRole('button', { name: 'Почати' }).click();
  await expect(host.locator('main.dc-play')).toBeVisible();

  await host.locator('.crown-btn').first().click();
  const acts = host.locator('dialog[open] .pm__act');
  await acts.filter({ hasText: S.endGame }).click();
  await expect(acts).toHaveText([S.dcSkip, S.dcVoid, S.endGameSure, S.rules]);
  await host.waitForTimeout(500);   // за межею подвійного тапу: інакше другий тап не рахується взагалі
  await acts.filter({ hasText: S.dcSkip }).click();
  // інший пункт озброївся сам, а не підтвердився; «Завершити» повернувся до назви
  await expect(acts).toHaveText([S.dcSkipSure, S.dcVoid, S.endGame, S.rules]);
  await expect(host.locator('main.dc-play')).not.toHaveAttribute('data-phase', 'over');
});
