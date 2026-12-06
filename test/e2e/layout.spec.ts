import { expect, test, type Browser, type Page } from '@playwright/test';
import { S } from '../../src/shared/strings/index.ts';
import { closeContexts } from './support.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

// Розкладка, яку знайшов аудит 06.12 (docs/decisions-log.md): на 1024×768 дія не йде під край, лобі не лягає на док,
// на планшеті стоячи картки не дрібні, на телефоні «← Кімната» з підписом. Справжній сервер, гравці через UI.

const NAMES = ['Іван', 'Оля', 'Марко', 'Наталія-Вікторія', 'Денис', 'Катя', 'Христофор', 'Святослав'];
const TITLE = { codenames: /Кодові імена/, whoami: /Хто я\?/, masks: /Бал масок/ } as const;
// свій IP на кожну кімнату: ліміт 10 нових кімнат з адреси інакше ловить інші спеки того ж прогону
let ip = 0;

/** Кімната на n гравців: той, хто керує, на viewport, решта на 390; обрана гра. */
async function table(browser: Browser, n: number, game: keyof typeof TITLE, viewport: { width: number; height: number }) {
  const host = await (await browser.newContext({ viewport, extraHTTPHeaders: { 'x-real-ip': `10.89.0.${++ip}` } })).newPage();
  await host.goto('/');
  await host.fill('#nick', NAMES[0]);
  await host.getByRole('button', { name: 'Створити кімнату' }).click();
  await host.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
  const guests: Page[] = [];
  for (let i = 1; i < n; i++) {
    const g = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await g.goto(host.url());
    await g.fill('#nick', NAMES[i]);
    await g.getByRole('button', { name: 'Увійти' }).click();
    await expect(g.locator('.play main')).toBeVisible();
    guests.push(g);
  }
  await host.locator('.gpick').first().click();
  await host.getByRole('dialog').getByRole('button', { name: TITLE[game] }).click();
  return { host, guests };
}
const scroll = (p: Page) => p.evaluate(() => document.documentElement.scrollHeight - innerHeight);

test('«Хто я?» на 6: на 1024×768 голоси у вікні; на телефоні «← Кімната» з підписом', async ({ browser }) => {
  test.setTimeout(90_000);
  const { host, guests } = await table(browser, 6, 'whoami', { width: 1024, height: 768 });
  await host.getByRole('button', { name: 'Почати' }).click();
  await expect(host.locator('main.wh-play[data-phase="play"]')).toBeVisible();
  await expect.poll(() => scroll(host)).toBeLessThanOrEqual(0);
  const back = guests[0].locator('.mbar .back');
  await expect(back.locator('.back__t')).toBeVisible();
  await expect(back).toHaveAccessibleName(S.room);
});

test('Кодові імена на 8: лобі 1024×768 не лягає на док, поле партії з діями у вікні', async ({ browser }) => {
  test.setTimeout(90_000);
  const { host } = await table(browser, 8, 'codenames', { width: 1024, height: 768 });
  await expect(host.locator('.places .place').first()).toBeVisible();
  const dock = (await host.locator('.lob-dock').boundingBox())!;
  for (const r of await host.locator('.places .place').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().bottom))) expect(r).toBeLessThanOrEqual(dock.y);
  // довгий нік правої команди скорочується в межах картки
  for (const [nick, card] of await host.locator('.team--b .place').evaluateAll((els) => els.map((e) => [e.querySelector('.place__n')!.getBoundingClientRect().left, e.getBoundingClientRect().left])))
    expect(nick).toBeGreaterThanOrEqual(card);
  await host.getByRole('button', { name: 'Почати' }).click();
  await expect(host.locator('.cn-board .tile')).toHaveCount(25);
  await expect.poll(() => scroll(host)).toBeLessThanOrEqual(0);
});

test('Бал масок на 8: на планшеті стоячи картки не дрібні, сторінка без прокрутки', async ({ browser }) => {
  test.setTimeout(90_000);
  const { host } = await table(browser, 8, 'masks', { width: 820, height: 1180 });
  await host.getByRole('button', { name: 'Почати' }).click();
  await expect(host.locator('.mk-spot')).toHaveCount(8);
  await expect.poll(async () => (await host.locator('.mk-spot__card').first().boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(100);
  expect(await host.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

// Низьке вікно ноута (1366×768 і 1280×720 мінус панелі браузера): «Почати» лишається в кадрі, сторінка гортається під доком;
// поле Кодових імен з підказкою стоїть у вікні без прокрутки
const inView = async (p: Page, name: string) => {
  const b = (await p.getByRole('button', { name }).boundingBox())!;
  expect(b.y + b.height).toBeLessThanOrEqual(await p.evaluate(() => innerHeight));
};
test('низький ноут: «Почати» в кадрі в лобі кожної гри, поле Кодових імен на 8 без прокрутки', async ({ browser }) => {
  test.setTimeout(150_000);
  const { host } = await table(browser, 8, 'codenames', { width: 1366, height: 625 });
  await expect(host.locator('.places .place').first()).toBeVisible();
  await inView(host, 'Почати');
  for (const g of ['whoami', 'masks'] as const) {
    await host.locator('.gpick').first().click();
    await host.getByRole('dialog').getByRole('button', { name: TITLE[g] }).click();
    await expect(host.getByRole('button', { name: 'Почати' })).toBeVisible();
    await host.setViewportSize({ width: 1280, height: 600 });
    await inView(host, 'Почати');
    await host.setViewportSize({ width: 1366, height: 625 });
  }
  await host.locator('.gpick').first().click();
  await host.getByRole('dialog').getByRole('button', { name: TITLE.codenames }).click();
  await host.getByRole('button', { name: 'Почати' }).click();
  await expect(host.locator('.cn-board .tile')).toHaveCount(25);
  for (const [width, height] of [[1366, 625], [1280, 600], [1024, 640]]) {
    await host.setViewportSize({ width, height });
    await expect.poll(() => scroll(host)).toBeLessThanOrEqual(0);
  }
});
