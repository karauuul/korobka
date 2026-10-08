import { expect, test } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { start } from '../../src/server/main.ts';

// Голий `node --test` за замовчуванням бере все з test/**; файл для Playwright, тож раннер Node його пропускає.
if (process.env.NODE_TEST_CONTEXT) process.exit(0);

// Кімната (spec v2 етап 3): створити, другий контекст за посиланням, обидва бачать одне одного,
// зміна профілю наживо, той, хто керує, обирає гру, гість не запускає, передача керування. Справжній сервер і сокети.
test('кімната на двох: посилання, живий профіль, вибір гри', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  await host.goto('/');
  await host.fill('#nick', 'Іван');
  await host.getByRole('button', { name: 'Створити' }).click();
  await host.waitForURL(/\/r\/\d{4}$/);
  const url = host.url();
  await expect(host.locator('.capsule .member.is-me')).toContainText('Іван');

  // перший візит без профілю: крок профілю показує, хто всередині, «Увійти» чекає ніка
  const guest = await (await browser.newContext()).newPage();
  await guest.goto(url);
  await expect(guest.locator('.door__party')).toContainText('Іван');
  await expect(guest.locator('.door__cta .btn--primary')).toBeDisabled();
  await guest.fill('#nick', 'Оля');
  await guest.getByRole('button', { name: 'Увійти' }).click();
  await expect(guest.locator('.capsule')).toContainText('Іван');
  await expect(host.locator('.capsule')).toContainText('Оля');

  // профіль гостя: нік і колір летять на сервер і доходять до того, хто керує, без перезавантаження
  await guest.getByRole('button', { name: 'Профіль', exact: true }).click();
  await guest.fill('#pf-nick', 'Ольга');
  await guest.getByRole('button', { name: 'М’ята' }).click();
  const olga = host.locator('.capsule .member', { hasText: 'Ольга' });
  await expect(olga).toBeVisible();
  await expect(olga.locator('.av')).toHaveAttribute('data-c', '6');
  await guest.keyboard.press('Escape');
  await expect(guest.locator('dialog.pf')).toHaveCount(0);

  // у виборі лише ігри з екраном (аудит F04); обидва бачать ту саму сцену
  await expect(host.getByRole('button', { name: /Детектив клуб/ })).toHaveCount(0);
  await expect(host.getByRole('button', { name: /Кодові імена/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(host.locator('.hero__title')).toContainText('Кодові');
  await expect(guest.locator('.hero__title')).toContainText('Кодові');

  // гість не обирає й не запускає: на місці «Грати» стан того, хто керує
  await expect(guest.locator('.hold')).toContainText('Обирає Іван');
  await expect(guest.getByRole('button', { name: 'Грати' })).toHaveCount(0);
  await expect(guest.locator('.switcher button')).toHaveCount(0);
  // а в того, хто керує, «Грати» запечатана, поки людей менше за мінімум
  await expect(host.locator('.hero__cta .btn--primary')).toBeDisabled();
  await expect(host.locator('.hero__cta .btn--primary')).toHaveText('Ще 2 гравці');

  // меню гравця: той, хто керує, передає керування; «Грати» переходить до гостя
  await host.locator('.capsule button.member', { hasText: 'Ольга' }).click();
  await host.getByRole('button', { name: 'Передати керування' }).click();
  await expect(host.locator('.hold')).toContainText('Обирає Ольга');
  await expect(guest.locator('.hero__cta .btn--primary')).toHaveText('Ще 2 гравці');

  // телефон на 320: та сама кімната без горизонтального скролу
  const narrow = await (await browser.newContext({ viewport: { width: 320, height: 640 }, storageState: await host.context().storageState() })).newPage();
  await narrow.goto(url);
  await expect(narrow.locator('.party .player')).toHaveCount(2);
  expect(await narrow.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
});

// Регресія r1: на 1280 з 10 онлайн капсула й чіп профілю не влазили (горизонтальний скрол, олівець чіпа за краєм).
// Чіп стало 232 px, тож права межа капсули та сама в кімнаті, на запуску й у грі. 9 гостей це сокети без сторінок.
test('шапка на 1280 з 10 онлайн: без горизонтального скролу, капсула не рухається', async ({ browser, baseURL }) => {
  const host = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  await host.goto('/');
  await host.fill('#nick', 'Ярослава Дорош');
  await host.getByRole('button', { name: 'Створити' }).click();
  await host.waitForURL(/\/r\/\d{4}$/);
  const code = host.url().slice(-4);
  const socks: WebSocket[] = [];
  try {
    for (const name of ['Святослав Петрук', 'Олександр-Марко', 'Оля', 'Марко', 'Денис', 'Катя', 'Ігор', 'Юля', 'Тарас']) {
      const r = await fetch(`${baseURL}/api/profile`, {
        method: 'POST', headers: { origin: baseURL!, 'content-type': 'application/json' }, body: JSON.stringify({ name, avatar: { c: 2, s: 'ring', p: 'dots' } }),
      });
      const ws = new WebSocket(`${baseURL!.replace('http', 'ws')}/ws?room=${code}`, { headers: { cookie: r.headers.get('set-cookie')!.split(';')[0] }, origin: baseURL });
      ws.on('message', (d) => { if (JSON.parse(String(d)).t === 'hb') ws.send('{"t":"hb"}'); });
      socks.push(ws);
    }
    await expect(host.locator('.capsule .member__more')).toHaveText('+5');
    const edge = () => host.evaluate(() => ({
      scroll: document.documentElement.scrollWidth - innerWidth,
      right: Math.round(document.querySelector('.capsule')!.getBoundingClientRect().right),
      chip: Math.round(document.querySelector('.me-chip')!.getBoundingClientRect().width),
    }));
    const room = await edge();
    expect(room).toMatchObject({ scroll: 0, chip: 232 });
    await host.getByRole('button', { name: 'Грати' }).click();
    await expect(host.locator('main.launch')).toBeVisible();
    expect(await edge()).toEqual(room);
    await host.getByRole('button', { name: 'Почати' }).click();
    await expect(host.locator('.cn-board .tile')).toHaveCount(25);
    expect(await edge()).toEqual(room);
  } finally {
    socks.forEach((s) => s.close());
  }
});

// Регресія r2: ліміт кодів (v2 4.7) з цієї IP вичерпав хтось інший, поки людина була на кроці профілю. Сокет закривається 4430
// до першого знімка; раніше сторінка лишалась зі знаком очікування назавжди. Власний сервер: кошик не зачіпає інші тести.
test('вхід після вичерпаного ліміту кодів: «Забагато спроб» замість нескінченного очікування', async ({ browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-limit-'));
  const srv = await start({ port: 0, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  try {
    const host = await (await browser.newContext()).newPage();
    await host.goto(base + '/');
    await host.fill('#nick', 'Іван');
    await host.getByRole('button', { name: 'Створити' }).click();
    await host.waitForURL(/\/r\/\d{4}$/);
    const code = host.url().slice(-4), missing = code === '1000' ? '1001' : '1000';
    const guest = await (await browser.newContext()).newPage();
    await guest.goto(host.url());
    await guest.fill('#nick', 'Оля');
    for (let i = 0; i < 30; i++) expect((await fetch(`${base}/api/rooms/${missing}`)).status).toBe(404);
    await guest.getByRole('button', { name: 'Увійти' }).click();
    await expect(guest.locator('.conn')).toHaveText('Забагато спроб');
    await expect(guest.locator('.wait')).toHaveCount(0);
  } finally {
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
