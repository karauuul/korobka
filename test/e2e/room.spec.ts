import { expect, test, type Browser, type BrowserContextOptions } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { start } from '../../src/server/main.ts';

// Голий `node --test` за замовчуванням бере все з test/**; файл для Playwright, тож раннер Node його пропускає.
if (process.env.NODE_TEST_CONTEXT) process.exit(0);

// Кімната (spec v2 етап 3): створити, другий контекст за посиланням, обидва бачать одне одного,
// зміна профілю наживо, той, хто керує, обирає гру, гість не запускає, передача керування. Справжній сервер і сокети.
test('кімната на двох: посилання, живий профіль, вибір гри', async ({ browser }) => {
  const host = await (await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] })).newPage();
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
  // хто прийшов, сідає на місце в того, хто вже тут (клас живе 1.5 с); у того, хто зайшов, перший знімок без руху
  await expect(host.locator('.capsule .member.is-new')).toContainText('Оля');
  await expect(guest.locator('.capsule')).toContainText('Іван');
  await expect(guest.locator('.is-new')).toHaveCount(0);

  // код кімнати на сторінці один, у капсулі шапки; перемог ще немає, тож праворуч стіл, а не нулі
  const code = url.slice(-4);
  await expect(host.locator('.code-inline')).toHaveText(code);
  await expect(host.locator('.code, .roomcode')).toHaveCount(0);
  expect(await host.evaluate((c) => document.body.innerText.split(c).length - 1, code)).toBe(1);
  await expect(host.locator('.gather')).toBeVisible();
  await expect(host.locator('.lb')).toHaveCount(0);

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
  // поки гра з екраном одна, рядка «Ігри» немає зовсім
  await expect(host.getByRole('button', { name: /Детектив клуб/ })).toHaveCount(0);
  await expect(host.locator('.switcher')).toHaveCount(0);
  await expect(host.locator('.hero__title')).toContainText('Кодові');
  await expect(guest.locator('.hero__title')).toContainText('Кодові');

  // гість не обирає й не запускає: на місці «Грати» стан того, хто керує
  await expect(guest.locator('.hold')).toContainText('Обирає Іван');
  await expect(guest.getByRole('button', { name: 'Грати' })).toHaveCount(0);
  await expect(guest.locator('.switcher button')).toHaveCount(0);
  // а в того, хто керує, поки людей менше за мінімум, головна дія «Запросити»: копіює посилання на кімнату, «ще 2» лишається біля місць
  const cta = host.locator('.hero__cta .btn--primary');
  await expect(cta).toHaveText('Запросити');
  await expect(host.locator('.fit__need')).toHaveText('ще 2');
  await host.evaluate(() => navigator.clipboard.writeText(''));
  await cta.click();
  await expect(cta.locator('.i-check')).toHaveCount(1);
  await expect(host.locator('.hero__cta [role="status"]')).toHaveText('Скопійовано');
  expect(await host.evaluate(() => navigator.clipboard.readText())).toBe(url);

  // меню гравця: той, хто керує, передає керування; «Грати» переходить до гостя
  await host.locator('.capsule button.member', { hasText: 'Ольга' }).click();
  await host.getByRole('button', { name: 'Передати керування' }).click();
  await expect(host.locator('.hold')).toContainText('Обирає Ольга');
  await expect(guest.locator('.hero__cta .btn--primary')).toHaveText('Запросити');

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

/** Гість без сторінки: профіль через API, далі лише сокет кімнати (відповідає на hb). */
async function bot(baseURL: string, code: string, name: string) {
  const r = await fetch(`${baseURL}/api/profile`, {
    method: 'POST', headers: { origin: baseURL, 'content-type': 'application/json' }, body: JSON.stringify({ name, avatar: { c: 4, s: 'ring', p: 'solid' } }),
  });
  const cookie = r.headers.get('set-cookie')!.split(';')[0];
  return () => {
    const ws = new WebSocket(`${baseURL.replace('http', 'ws')}/ws?room=${code}`, { headers: { cookie }, origin: baseURL });
    ws.on('message', (d) => { if (JSON.parse(String(d)).t === 'hb') ws.send('{"t":"hb"}'); });
    return ws;
  };
}

async function hostRoom(browser: Browser, opts: BrowserContextOptions, clock = false) {
  const page = await (await browser.newContext(opts)).newPage();
  if (clock) await page.clock.install();
  await page.goto('/');
  await page.fill('#nick', 'Іван');
  await page.getByRole('button', { name: 'Створити' }).first().click();
  await page.waitForURL(/\/r\/\d{4}$/);
  return { page, code: page.url().slice(-4) };
}

// Рев’ю PR #8: поки перемог немає, «Перемог» на сторінці немає, тож ті, хто за «+N» у капсулі, мусять мати меню звідти
test('1280, 7 онлайн, перемог немає: «+2» відкриває схованих, того, хто там, можна прибрати', async ({ browser, baseURL }) => {
  test.setTimeout(60_000);   // шість сокетів по черзі на завантаженому раннері
  const { page, code } = await hostRoom(browser, { viewport: { width: 1280, height: 800 } }, true);
  const socks: WebSocket[] = [];
  try {
    for (const name of ['Оля', 'Марко', 'Денис', 'Катя', 'Ігор', 'Юля']) {
      socks.push((await bot(baseURL!, code, name))());
      await expect(page.locator('.fit__n')).toContainText(String(socks.length + 1));   // порядок у капсулі = порядок входу
    }
    const more = page.locator('.capsule .member__more');
    await expect(more).toHaveText('+2');
    await expect(page.locator('.lb')).toHaveCount(0);
    await more.click();
    const list = page.locator('dialog.pm[open]');
    await expect(list.locator('.pm__row')).toHaveText([/Ігор/, /Юля/]);
    await list.getByRole('button', { name: /Юля/ }).click();
    // підтвердження useSure приймається лише через 400–4000 мс: годинник сторінки стоїть, між тапами рівно 500 мс
    await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 1000);
    await page.getByRole('button', { name: 'Прибрати з кімнати' }).click();
    await page.clock.runFor(500);
    await page.getByRole('button', { name: 'Так, прибрати' }).click();
    await expect(page.locator('.capsule .member__more')).toHaveCount(0);
    await expect(page.locator('.capsule .member')).toHaveCount(6);
    await expect(page.locator('.capsule')).not.toContainText('Юля');
  } finally {
    socks.forEach((s) => s.close());
  }
});

// Рев’ю PR #8: тап «Запросити», четвертий заходить, і другий тап того самого жесту лягає вже на «Грати» на тому самому місці.
// Годинник сторінки стоїть, тож між тапами 0 мс незалежно від навантаження машини
test('телефон: другий тап «Запросити», що влучив у щойно появлену «Грати», гру не запускає', async ({ browser, baseURL }) => {
  const { page, code } = await hostRoom(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, permissions: ['clipboard-read', 'clipboard-write'] }, true);
  const socks: WebSocket[] = [];
  try {
    for (const name of ['Оля', 'Марко']) socks.push((await bot(baseURL!, code, name))());
    const fourth = await bot(baseURL!, code, 'Денис');
    const cta = page.locator('.dock .btn--primary');
    await expect(cta).toHaveText('Запросити');
    await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 1000);
    const b = (await cta.boundingBox())!;
    const tap = () => page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    await tap();
    socks.push(fourth());
    await expect(cta).toHaveText('Грати');
    await tap();
    await page.waitForTimeout(500);
    await expect(page.locator('main.room')).toBeVisible();
    await expect(page.locator('.app--game')).toHaveCount(0);
    // окремий тап після паузи запускає як завжди (чанк гри під стоячим годинником не вантажимо: досить, що сесія почалась)
    await page.clock.runFor(600);
    await tap();
    await expect(page.locator('.app--game')).toBeVisible();
  } finally {
    socks.forEach((s) => s.close());
  }
});

// Рев’ю PR #8: п’ятий заходить посеред pop «Грати» (3 → 4 → 5): відблиск однаково гасне, а не лишається назавжди.
// Годинник сторінки стоїть від четвертого до п’ятого, тож п’ятий завжди «посеред анімації», хоч би як повільно йшли знімки
test('«Грати» готова: 3 → 4 → 5 посеред анімації, is-ready знімається', async ({ browser, baseURL }) => {
  const { page, code } = await hostRoom(browser, { viewport: { width: 1440, height: 900 } }, true);
  const socks: WebSocket[] = [];
  try {
    for (const name of ['Оля', 'Марко']) socks.push((await bot(baseURL!, code, name))());
    const late = [await bot(baseURL!, code, 'Денис'), await bot(baseURL!, code, 'Катя')];
    const cta = page.locator('.hero__cta .btn--primary');
    await expect(cta).toHaveText('Запросити');
    await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 1000);
    socks.push(late[0]());
    await expect(cta).toHaveClass(/is-ready/);
    socks.push(late[1]());
    await expect(page.locator('.fit__n')).toContainText('5');
    await expect(cta).toHaveClass(/is-ready/);
    await page.clock.runFor(1200);
    await expect(cta).not.toHaveClass(/is-ready/);
  } finally {
    socks.forEach((s) => s.close());
  }
});

// Рев’ю PR #8 r2: до обриву троє, перший знімок нового сокета вже з четвертим. Це не прихід на очах: «Грати» без pop і відблиску
test('перепідключення: перший знімок уже з четвертим, «Грати» без анімації готовності', async ({ browser, baseURL }) => {
  const { page, code } = await hostRoom(browser, { viewport: { width: 1440, height: 900 } }, true);
  const socks: WebSocket[] = [];
  try {
    for (const name of ['Оля', 'Марко']) socks.push((await bot(baseURL!, code, name))());
    const fourth = await bot(baseURL!, code, 'Денис');
    const cta = page.locator('.hero__cta .btn--primary');
    await expect(cta).toHaveText('Запросити');
    // годинник стоїть: ready, якби ввімкнувся, не згасне сам; повторне підключення йде з події online, без таймерів
    await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 1000);
    await page.context().setOffline(true);
    socks.push(fourth());
    await page.waitForTimeout(300);
    await page.context().setOffline(false);
    await expect(cta).toHaveText('Грати');
    await page.waitForTimeout(300);
    expect(await cta.getAttribute('class')).not.toContain('is-ready');
    await expect(page.locator('.is-new')).toHaveCount(0);
  } finally {
    socks.forEach((s) => s.close());
  }
});

// Свій сервер на тест: спільний e2e-сервер дає 10 нових кімнат за хвилину на IP, і одним воркером (CI) інші тести вичерпують кошик
test.describe('прогрів чанка гри', () => {
  let srv: Awaited<ReturnType<typeof start>>, dataDir = '', base = '';
  test.beforeEach(async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-chunk-'));
    srv = await start({ port: 0, dataDir });
    base = `http://127.0.0.1:${srv.port}`;
  });
  test.afterEach(async () => {
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  });

  // Прогрів чанка гри: «Грати» з’явилась, і Game-*.js уже вантажиться до тапу. Якщо мережа однаково не встигла,
  // знак очікування після тапу видно одразу, без затримки 300 мс першого знімка
  test('чанк гри вантажиться до «Грати», після тапу знак без затримки', async ({ browser }) => {
    const { page, code } = await hostRoom(browser, { viewport: { width: 1440, height: 900 }, baseURL: base });
    let release!: () => void, asked = false;
    const held = new Promise<void>((r) => { release = r; });
    await page.route(/\/assets\/Game-[^/]+\.js$/, async (route) => { asked = true; await held; await route.continue(); });
    const socks: WebSocket[] = [];
    try {
      for (const name of ['Оля', 'Марко', 'Денис']) socks.push((await bot(base, code, name))());
      const cta = page.locator('.hero__cta .btn--primary');
      await expect(cta).toHaveText('Грати');
      await expect.poll(() => asked).toBe(true);
      await cta.click();
      const wait = page.locator('.play .wait');
      await expect(wait).toBeVisible();
      expect(await wait.evaluate((e) => getComputedStyle(e).animationName)).toBe('none');
      release();
      await expect(page.locator('main.launch')).toBeVisible();
    } finally {
      release();
      socks.forEach((s) => s.close());
    }
  });

  // Рев’ю PR #15: невдалий прогрів (JS чи CSS чанка) не перезавантажує кімнату; «Грати» потім відкриває гру зі стилями,
  // щонайбільше після одного перезавантаження (Vite вдруге не просить CSS, що впав)
  for (const kind of ['js', 'css'] as const) {
    test(`невдалий прогрів ${kind}: без перезавантаження до «Грати», гра потім зі стилями`, async ({ browser }) => {
      const { page, code } = await hostRoom(browser, { viewport: { width: 1440, height: 900 }, baseURL: base });
      const chunk = new RegExp(`/assets/Game-[^/]+\\.${kind}$`);
      await page.route(chunk, (route) => route.abort());
      type W = { kept?: boolean; errs?: number };
      await page.evaluate(() => {
        (window as W).kept = true;
        (window as W).errs = 0;
        addEventListener('vite:preloadError', () => { (window as W).errs!++; });
      });
      const socks: WebSocket[] = [];
      try {
        for (const name of ['Оля', 'Марко', 'Денис']) socks.push((await bot(base, code, name))());
        const cta = page.locator('.hero__cta .btn--primary');
        await expect(cta).toHaveText('Грати');
        await expect.poll(() => page.evaluate(() => (window as W).errs)).toBeGreaterThan(0);
        // перезавантаження пише позначку синхронно до location.reload(), тож її немає, і сторінка та сама
        expect(await page.evaluate(() => [(window as W).kept, sessionStorage.getItem('kb_reload')])).toEqual([true, null]);
        await page.unroute(chunk);
        let loads = 0;
        page.on('load', () => loads++);
        await cta.click();
        await expect(page.locator('main.launch')).toBeVisible();
        await expect(page.locator('main.launch')).toHaveCSS('display', 'grid');
        expect(loads).toBeLessThanOrEqual(1);
      } finally {
        socks.forEach((s) => s.close());
      }
    });
  }

  // Рев’ю PR #15 r3: автоматичне перезавантаження вже було (чи його не дає сховище), а чанк однаково не вантажиться:
  // замість вічного очікування чи гри без стилів знак і повтор, що перезавантажує жестом людини
  for (const kind of ['js', 'css'] as const) {
    test(`чанк ${kind} не вантажиться й після перезавантаження: повтор, далі гра зі стилями`, async ({ browser }) => {
      const { page, code } = await hostRoom(browser, { viewport: { width: 1440, height: 900 }, baseURL: base });
      const chunk = new RegExp(`/assets/Game-[^/]+\\.${kind}$`);
      await page.route(chunk, (route) => route.abort());
      // CSS: автоматичне перезавантаження цієї збірки вже витрачене; JS: його витрачає тап «Грати», і після нього чанк знову падає
      if (kind === 'css') await page.evaluate((b) => sessionStorage.setItem('kb_reload', b), readFileSync('dist/build.txt', 'utf8').trim());
      const socks: WebSocket[] = [];
      try {
        for (const name of ['Оля', 'Марко', 'Денис']) socks.push((await bot(base, code, name))());
        const cta = page.locator('.hero__cta .btn--primary');
        await expect(cta).toHaveText('Грати');
        await cta.click();
        const retry = page.getByRole('button', { name: 'Спробувати ще раз' });
        await expect(retry).toBeVisible();
        await expect(page.locator('main.launch')).toHaveCount(0);
        await page.unroute(chunk);
        await retry.click();
        await expect(page.locator('main.launch')).toHaveCSS('display', 'grid');
      } finally {
        socks.forEach((s) => s.close());
      }
    });
  }
});
