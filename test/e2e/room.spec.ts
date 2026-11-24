import { expect, test, type Browser, type BrowserContextOptions, type Locator, type Page } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { start } from '../../src/server/main.ts';
import { S } from '../../src/shared/strings/index.ts';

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

  // обрати можна лише гру з екраном (аудит F04), але рядок «Ігри» видно й з однією: решта реєстру «скоро»; обидва бачать ту саму сцену
  await expect(host.getByRole('button', { name: /Детектив клуб/ })).toBeDisabled();
  await expect(host.locator('.switcher')).toBeVisible();
  await expect(guest.locator('.switcher')).toBeVisible();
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

// UX 4б: вибір гри видно завжди, і з однією готовою грою; гра без екрана (Детектив клуб) стоїть плиткою «скоро» без дії,
// на головній так само. Власний сервер: повтори тесту не впираються в ліміт нових кімнат.
test('перемикач ігор з однією готовою грою: Детектив клуб «скоро», без дії', async ({ browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-soon-'));
  const srv = await start({ port: 0, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  try {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 375, height: 553 }]) {
      const host = await (await browser.newContext({ viewport })).newPage();
      await host.goto(base + '/');
      const door = host.locator('.door__games .switch.is-soon');
      await expect(door).toHaveCount(1);
      await expect(door).toContainText('Детектив клуб');
      await expect(door.locator('.switch__soon')).toHaveText(S.soon);
      await expect(host.locator('.door__games button')).toHaveCount(0);
      await expect(host.locator('.door__games .switch:not(.is-soon)')).toContainText('Кодові імена');

      // слухач до «Створити»: сокет кімнати не відкриється раніше, ніж його почують
      const sent: string[] = [], socks: string[] = [];
      host.on('websocket', (ws) => { socks.push(ws.url()); ws.on('framesent', (f) => { sent.push(String(f.payload)); }); });
      await host.fill('#nick', 'Іван');
      await host.getByRole('button', { name: 'Створити' }).click();
      await host.waitForURL(/\/r\/\d{4}$/);
      const guest = await (await browser.newContext({ viewport })).newPage();
      await guest.goto(host.url());
      // крок профілю: та сама вітрина (на телефоні її сховано)
      await expect(guest.locator('.door__games .switch.is-soon .switch__soon')).toHaveText(S.soon);
      await guest.fill('#nick', 'Оля');
      await guest.getByRole('button', { name: 'Увійти' }).click();
      await expect(guest.locator('main.room')).toBeVisible();

      for (const p of [host, guest]) {
        await expect(p.locator('.switcher')).toBeVisible();
        await expect(p.locator('.switch')).toHaveCount(2);
        const soon = p.locator('.switch.is-soon');
        await expect(soon).toHaveCount(1);
        await expect(soon).toContainText('Детектив клуб');
        await expect(soon.locator('.switch__soon')).toHaveText(S.soon);
        // арт приглушений однаково в того, хто керує, і в гостя
        expect(await soon.locator('.art-dc').evaluate((e) => getComputedStyle(e).opacity)).toBe('0.78');
        await expect(p.locator('.switch.is-on')).toContainText('Кодові імена');
        expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
      }
      await expect(host.getByRole('button', { name: /Кодові імена/ })).toHaveAttribute('aria-pressed', 'true');
      // у того, хто керує, «скоро» вимкнена кнопка (без фокуса), у гостя проста плитка; назва не склеюється з чипом
      await expect(host.getByRole('button', { name: /^Детектив клуб.*45 хв\s*,\s*скоро$/ })).toBeDisabled();
      await expect(guest.locator('.switcher button')).toHaveCount(0);

      // тап по «скоро» нічого не надсилає й нічого не міняє
      expect(socks.filter((u) => u.includes('/ws'))).toHaveLength(1);   // слухач справді стоїть на сокеті кімнати
      await host.locator('.switch.is-soon').click({ force: true });
      await host.waitForTimeout(300);
      expect(sent.filter((f) => f.includes('room.pick'))).toEqual([]);
      for (const p of [host, guest]) {
        await expect(p.locator('.hero__title')).toContainText('Кодові');
        await expect(p.locator('.switch.is-on')).toContainText('Кодові імена');
      }
      await host.context().close();
      await guest.context().close();
    }
  } finally {
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

// Головна: збереження профілю з debounce вже в дорозі, коли тиснуть «Створити»; перехід чекає його, а не обриває,
// тож той, хто створив кімнату, одразу за столом, без кроку профілю.
test('«Створити», поки профіль ще зберігається: одразу в кімнаті', async ({ browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-save-'));
  const srv = await start({ port: 0, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  try {
    const host = await (await browser.newContext()).newPage();
    await host.route('**/api/profile', async (r) => { await new Promise((ok) => setTimeout(ok, 1000)); await r.continue(); });
    await host.goto(base + '/');
    await host.fill('#nick', 'Іван');
    await host.waitForTimeout(500);   // debounce 400 мс минув: збереження вже в дорозі
    await host.getByRole('button', { name: 'Створити' }).click();
    await host.waitForURL(/\/r\/\d{4}$/);
    await expect(host.locator('main.room')).toBeVisible();
    await expect(host.locator('#nick')).toHaveCount(0);
  } finally {
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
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
    expect(room.scroll).toBe(0);
    await host.getByRole('button', { name: 'Грати' }).click();
    await expect(host.locator('main.launch')).toBeVisible();
    expect((await edge()).scroll).toBe(0);
    await host.getByRole('button', { name: 'Почати' }).click();
    await expect(host.locator('.cn-board .tile')).toHaveCount(25);
    expect((await edge()).scroll).toBe(0);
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
  await page.goto('/');
  await page.fill('#nick', 'Іван');
  await page.getByRole('button', { name: 'Створити' }).first().click();
  await page.waitForURL(/\/r\/\d{4}$/);
  // годинник після входу: вхід чекає профіль не довше 2 с (wait(2000)), а годинник у реальному режимі після завислого рендерера
  // перескакує весь розрив одразу, тож таймер спрацьовував миттєво, і кімната відкривалась кроком профілю.
  // Кімната перезавантажується вже з ним: performance.now після install починається з нуля, і мітки, взяті до нього
  // (поява доку, захист від подвійного тапу), інакше лишались у «майбутньому», і тап «Грати» не рахувався
  if (clock) {
    await page.clock.install();
    await page.reload();
  }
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

// Меню корони (UX PR 7): лише в того, хто керує, поки йде сесія. У лобі «Завершити партію» (game.end, усі в кімнату) і «Перемішати»,
// «Правила» завжди. Меню гравця й меню корони на десктопі поповером від джерела, на телефоні аркушем знизу; dialog лишається модальним
// Свій сервер: ліміт профілів спільного не чіпає (на повторах ботів інших тестів він вичерпувався)
test('меню корони й меню гравця: поповер від аватара, у лобі перемішати й завершити, телефон аркушем', async ({ browser }) => {
  test.setTimeout(60_000);
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-crown-'));
  const srv = await start({ port: 0, dataDir }), base = `http://127.0.0.1:${srv.port}`;
  const { page, code } = await hostRoom(browser, { viewport: { width: 1440, height: 900 }, baseURL: base });
  const socks: WebSocket[] = [];
  try {
    for (const name of ['Оля', 'Марко', 'Денис']) socks.push((await bot(base, code, name))());
    await expect(page.locator('.fit__n')).toContainText('4');
    const crown = page.getByRole('button', { name: S.hostMenu });
    await expect(crown).toHaveCount(0);   // без сесії керувати нічим

    // меню гравця росте з аватара: під учасником капсули (нік видно), по центру аватара, точка появи в центрі аватара
    const olya = page.locator('.capsule button.member', { hasText: 'Оля' });
    await expect(page.locator('.capsule .is-new')).toHaveCount(0);   // ті, хто щойно прийшов, ще сідають (масштаб), а меню міряє в мить тапу
    await olya.click();
    const pm = page.locator('dialog.pm[open]');
    await expect(pm).toHaveClass(/\bis-at\b/);
    // після появи (scale .9 → 1 чи аркуш знизу): прямокутник посеред руху ще масштабований
    const geo = () => page.evaluate(async () => {
      const el = document.querySelector('dialog.pm[open]')!;
      await Promise.all(el.getAnimations().map((a) => a.finished));
      const d = el.getBoundingClientRect(), o = getComputedStyle(el).transformOrigin.split(' ').map(parseFloat);
      return { top: d.top, bottom: d.bottom, cx: d.left + d.width / 2, ox: d.left + o[0], oy: d.top + o[1], h: innerHeight };
    });
    const av = (await olya.locator('.av').boundingBox())!, src = (await olya.boundingBox())!;
    let g = await geo();
    expect(g.top).toBeCloseTo(src.y + src.height + 8, 0);
    expect(g.cx).toBeCloseTo(av.x + av.width / 2, 0);
    expect(g.ox).toBeCloseTo(av.x + av.width / 2, 0);
    expect(g.oy).toBeCloseTo(av.y + av.height / 2, 0);
    await page.keyboard.press('Escape');
    await expect(pm).toHaveCount(0);

    // лобі: корона в капсулі, меню під нею
    await page.getByRole('button', { name: 'Грати' }).click();
    await expect(page.locator('main.launch')).toBeVisible();
    await crown.click();
    const menu = page.getByRole('dialog', { name: S.hostMenu });
    await expect(menu.locator('.pm__act')).toHaveText([S.endGame, S.cnShuffle, S.rules]);
    const cb = (await crown.boundingBox())!;
    g = await geo();
    expect(g.top).toBeCloseTo(cb.y + cb.height + 8, 0);
    // перемішування випадкове й може дати ту саму розсадку: пробуємо ще раз через те саме меню
    const before = await page.locator('.place__n').allTextContents();
    await menu.getByRole('button', { name: S.cnShuffle }).click();
    await expect(menu).toHaveCount(0);
    await expect(async () => {
      if (await menu.count() === 0 && (await page.locator('.place__n').allTextContents()).join() === before.join()) {
        await crown.click();
        await menu.getByRole('button', { name: S.cnShuffle }).click();
        await expect(menu).toHaveCount(0);
      }
      expect(await page.locator('.place__n').allTextContents()).not.toEqual(before);
    }).toPass({ intervals: [500, 1000] });

    // завершити з лобі: другий тап за 400–4000 мс закриває сесію для всіх
    await crown.click();
    await menu.getByRole('button', { name: S.endGame }).click();
    await page.waitForTimeout(600);
    await expect(page.locator('main.launch')).toBeVisible();
    await menu.getByRole('button', { name: S.endGameSure }).click();
    await expect(page.locator('main.room')).toBeVisible();
    await expect(crown).toHaveCount(0);

    // телефон: корона в шапці перед моїм аватаром, меню аркушем знизу; на 320 без горизонтального скролу
    await page.setViewportSize({ width: 390, height: 844 });
    // док щойно з’явився: перші 500 мс «Грати» тапів не бере (на завантаженій машині док малюється пізніше, тож повтор)
    await expect(async () => {
      if (await page.locator('main.room').isVisible()) await page.locator('.dock .btn--primary').click();   // у лобі там само «Почати»
      await expect(page.locator('main.launch')).toBeVisible({ timeout: 1000 });
    }).toPass();
    await expect(page.locator('.mbar .crown-btn')).toHaveCount(1);
    await crown.click();
    await expect(menu).not.toHaveClass(/\bis-at\b/);
    g = await geo();
    expect(g.bottom).toBeCloseTo(g.h, 0);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await page.setViewportSize({ width: 320, height: 640 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  } finally {
    socks.forEach((s) => s.close());
    await page.context().close();
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

// Рев’ю PR #21: поповер іде за джерелом, коли капсула зсувається (прийшов новий), і лишається у вікні, коли сторінку під ним прокрутили;
// «Перемішати» подвійним тапом з повільною мережею шле одну дію; після зміни ширини Escape вертає фокус на нову корону;
// озброєне «Так, завершити» скидається, коли партію почали з іншої вкладки того, хто керує, а фокус лишається на пункті;
// завершення, що не дійшло, каже рядок стану гри; успіх без ack хибної відмови не дає
test('меню корони: іде за джерелом, у вікні при прокрутці, одна дія на подвійний тап, підтвердження не переживає нової партії', async ({ browser }) => {
  test.setTimeout(90_000);
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-crown2-'));
  const srv = await start({ port: 0, dataDir }), base = `http://127.0.0.1:${srv.port}`;
  const { page, code } = await hostRoom(browser, { viewport: { width: 1440, height: 900 }, baseURL: base });
  const socks: WebSocket[] = [];
  const rect = () => page.evaluate(async () => {
    const el = document.querySelector('dialog.pm[open]')!;
    await Promise.all(el.getAnimations().map((a) => a.finished));
    const d = el.getBoundingClientRect();
    return { top: d.top, bottom: d.bottom, cx: d.left + d.width / 2 };
  });
  try {
    for (const name of ['Оля', 'Марко', 'Денис']) socks.push((await bot(base, code, name))());
    await expect(page.locator('.fit__n')).toContainText('4');
    await expect(page.locator('.capsule .is-new')).toHaveCount(0);

    // прийшов п’ятий: капсула росте ліворуч, Оля зсувається, меню за нею без resize і прокрутки
    const olya = page.locator('.capsule button.member', { hasText: 'Оля' });
    await olya.click();
    const x0 = (await rect()).cx;
    socks.push((await bot(base, code, 'Катя'))());
    await expect(page.locator('.fit__n')).toContainText('5');
    const avCx = async () => { const b = (await olya.locator('.av').boundingBox())!; return b.x + b.width / 2; };
    expect(Math.abs((await avCx()) - x0)).toBeGreaterThan(20);
    await expect.poll(async () => Math.abs((await rect()).cx - (await avCx())), { timeout: 10_000 }).toBeLessThan(1);
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Грати' }).click();
    await expect(page.locator('main.launch')).toBeVisible();
    const crown = page.getByRole('button', { name: S.hostMenu }), menu = page.getByRole('dialog', { name: S.hostMenu });

    // «Перемішати» двічі поспіль, поки перша дія ще в дорозі (сокет сторінки шле її із затримкою 400 мс): на сервер іде одна
    await page.evaluate(() => {
      const w = window as unknown as { mixes: number };
      w.mixes = 0;
      type Send = (this: unknown, d: unknown) => void;
      const proto = (window as unknown as { WebSocket: { prototype: { send: Send } } }).WebSocket.prototype, orig = proto.send;
      proto.send = function (d) {
        if (typeof d === 'string' && d.includes('"shuffle"')) { w.mixes++; setTimeout(() => orig.call(this, d), 400); } else orig.call(this, d);
      };
    });
    await crown.click();
    await menu.getByRole('button', { name: S.cnShuffle }).dblclick();
    await expect(menu).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { mixes: number }).mixes)).toBe(1);

    // меню корони так само за короною: прийшов шостий, капсула росте ліворуч разом з короною
    await crown.click();
    const crownCx = async () => { const b = (await crown.boundingBox())!; return b.x + b.width / 2; };
    const c0 = await crownCx();
    socks.push((await bot(base, code, 'Ігор'))());
    void c0;   // у лобі складу в шапці немає, тож корона стоїть; меню й далі тримається за нею
    await expect.poll(async () => Math.abs((await rect()).cx - (await crownCx())), { timeout: 10_000 }).toBeLessThan(1);
    await page.keyboard.press('Escape');

    // невисоке вікно: меню під короною, сторінку під ним прокрутили колесом, меню лишається цілим у вікні
    await page.setViewportSize({ width: 1440, height: 500 });
    await crown.click();
    await rect();
    await page.mouse.move(900, 450);
    await page.mouse.wheel(0, 800);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
    const r = await rect();
    expect(r.top).toBeGreaterThanOrEqual(15);
    expect(r.bottom).toBeLessThanOrEqual(500 - 15);
    await page.keyboard.press('Escape');
    await page.evaluate(() => scrollTo(0, 0));

    // відкрили на десктопі, вікно стало телефонним (корона тепер у шапці телефону), Escape: фокус на новій короні
    await page.setViewportSize({ width: 1440, height: 900 });
    await crown.click();
    await expect(menu).toBeVisible();
    await page.setViewportSize({ width: 375, height: 553 });
    await expect(page.locator('.mbar .crown-btn')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(page.locator('.mbar .crown-btn')).toBeFocused();

    // озброїли «Завершити партію» в лобі, а з другої вкладки того, хто керує, почали партію: пункт знову не озброєний
    await page.setViewportSize({ width: 1440, height: 900 });
    await crown.click();
    await menu.getByRole('button', { name: S.endGame }).click();
    await expect(menu.getByRole('button', { name: S.endGameSure })).toBeVisible();
    const tab = await page.context().newPage();
    await tab.goto(page.url());
    await tab.getByRole('button', { name: 'Почати' }).click();
    await expect(page.locator('.cn-board .tile')).toHaveCount(25);
    await expect(menu.locator('.pm__act')).toHaveText([S.endGame, S.rules]);
    // кнопка та сама: фокус лишився на ній, а не впав на body, коли пункти змінились
    await expect(menu.getByRole('button', { name: S.endGame })).toBeFocused();
    await page.waitForTimeout(600);
    await menu.getByRole('button', { name: S.endGame }).click();   // тап після скидання лише озброює
    await page.waitForTimeout(300);
    await expect(page.locator('.res')).toHaveCount(0);
    await expect(menu.getByRole('button', { name: S.endGameSure })).toBeVisible();
    await tab.close();

    // підтверджене завершення не дійшло (сокет сторінки ковтає endGame, ack немає 5 с): відмову каже рядок стану гри, як відмову
    // своєї дії; меню само не відкривається, партія йде
    await page.evaluate(() => {
      type Send = (this: unknown, d: unknown) => void;
      const w = window as unknown as { WebSocket: { prototype: { send: Send } }; cut: 'send' | 'ack' | null; endId: string | null };
      const proto = w.WebSocket.prototype, orig = proto.send;
      w.cut = 'send';
      w.endId = null;
      proto.send = function (d) {
        if (typeof d === 'string' && d.includes('"endGame"')) {
          w.endId = (JSON.parse(d) as { id: string }).id;
          if (w.cut === 'send') return;
        }
        orig.call(this, d);
      };
      // ack на endGame не доходить до сторінки: знімок з підсумками приходить, а send чекає до TIMEOUT
      const data = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'data')!;
      Object.defineProperty(MessageEvent.prototype, 'data', {
        configurable: true,
        get(this: MessageEvent) {
          const v = data.get!.call(this) as unknown;
          if (w.cut === 'ack' && typeof v === 'string' && v.includes('"ack"') && w.endId && (JSON.parse(v) as { id?: string }).id === w.endId) {
            return JSON.stringify({ t: 'hb', now: Date.now() });
          }
          return v;
        },
      });
    });
    await page.waitForTimeout(600);
    await menu.getByRole('button', { name: S.endGameSure }).click();
    await expect(menu).toHaveCount(0);
    await expect(page.locator('.log__live')).toHaveText(S.tryAgain, { timeout: 10_000 });
    await expect(menu).toHaveCount(0);
    await expect(page.locator('.cn-board .tile')).toHaveCount(25);
    await expect(page.locator('.res')).toHaveCount(0);

    // знімок з підсумками прийшов, а ack ні (send упаде TIMEOUT за 5 с): фаза вже інша, тож хибного «Не вийшло» немає
    await page.evaluate(() => { (window as unknown as { cut: string }).cut = 'ack'; });
    await crown.click();
    await menu.getByRole('button', { name: S.endGame }).click();
    await page.waitForTimeout(600);
    await menu.getByRole('button', { name: S.endGameSure }).click();
    await expect(page.locator('dialog.res[open]')).toBeVisible();
    // і «Ще раз» до таймауту: нова партія в тій самій сесії знову у фазі clue, але засувку закрила вже перша зміна (підсумки)
    await page.getByRole('button', { name: 'Ще раз' }).click();
    await expect(page.locator('.res')).toHaveCount(0);
    await page.waitForTimeout(6000);
    await expect(page.getByText(S.tryAgain)).toHaveCount(0);
    await expect(menu).toHaveCount(0);

    // завершення, що не дійшло, поки той, хто керує, дивиться на кімнату поверх партії: відмова окремим рядком, а пігулка
    // живої гри на місці головної дії лишається підписом своєї дії (повернутися в гру). На 320 обидва в межах доку й вікна
    for (const [w, h, cta] of [[1440, 900, '.hero__cta'], [320, 568, '.dock']] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.evaluate(() => { (window as unknown as { cut: string }).cut = 'send'; });
      await page.locator('.capsule__back, .mbar .back').click();
      await expect(page.locator('main.room')).toBeVisible();
      await crown.click();
      await menu.getByRole('button', { name: S.endGame }).click();
      await page.waitForTimeout(600);
      await menu.getByRole('button', { name: S.endGameSure }).click();
      await expect(page.locator(`${cta} .cta__msg`)).toHaveText(S.tryAgain, { timeout: 10_000 });
      await expect(menu).toHaveCount(0);
      const pill = page.locator(`${cta} .live--lg`);
      await expect(pill).toHaveText(/^(Підказує .+|Хід (синіх|помаранчевих)) · \d+ хв$/);
      if (w === 320) {
        const box = (sel: string) => page.locator(sel).evaluate((e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; });
        const p = await box('.dock .live--lg'), rules = await box('.dock .btn--icon'), msg = await box('.dock .cta__msg'), dock = await box('.dock__in');
        expect(p.r).toBeLessThanOrEqual(rules.l);
        expect(await pill.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
        expect(msg.l).toBeGreaterThanOrEqual(0);
        expect(msg.r).toBeLessThanOrEqual(320);
        expect(msg.b).toBeLessThanOrEqual(dock.t);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
      }
      // тап по пігулці повертає в гру, відмова з нею не їде
      await pill.click();
      await expect(page.locator('.cn-board .tile')).toHaveCount(25);
      await page.evaluate(() => { (window as unknown as { cut: string }).cut = ''; });
    }
  } finally {
    socks.forEach((s) => s.close());
    await page.context().close();
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

// UX PR 6: «← Кімната» лише підглядає в кожного, і в того, хто керує (сесію закривають меню корони й «У кімнату» його підсумків);
// поверх кімнати пігулка живої гри в шапці й на місці головної дії; «Ще раз» і нова сесія повертають у гру тих, хто підглядав
test('підгляд не липкий: «←» не закриває сесію, пігулка живої гри, «Ще раз» і нова сесія повертають у гру', async ({ browser }) => {
  test.setTimeout(90_000);
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-peek-'));
  const srv = await start({ port: 0, dataDir }), base = `http://127.0.0.1:${srv.port}`;
  const { page: host, code } = await hostRoom(browser, { viewport: { width: 1440, height: 900 }, baseURL: base });
  const gctx = await browser.newContext({ viewport: { width: 375, height: 553 }, isMobile: true, hasTouch: true, baseURL: base });
  const socks: WebSocket[] = [];
  try {
    for (const name of ['Оля', 'Марко']) socks.push((await bot(base, code, name))());
    const guest = await gctx.newPage();
    await guest.goto(`/r/${code}`);
    await guest.fill('#nick', 'Денис');
    await guest.getByRole('button', { name: 'Увійти' }).click();
    await expect(host.locator('.fit__n')).toContainText('4');
    const room = (p: Page) => p.locator('main.room'), lobby = (p: Page) => p.locator('main.launch'), board = (p: Page) => p.locator('.cn-board .tile');
    const hostPill = host.locator('.capsule .live'), hostCta = host.locator('.hero__cta .live'), guestPill = guest.locator('.mbar .live'), guestCta = guest.locator('.dock .live');
    await expect(host.locator('.live')).toHaveCount(0);   // без сесії пігулки немає
    await host.getByRole('button', { name: 'Грати' }).click();
    await expect(lobby(host)).toBeVisible();
    await expect(lobby(guest)).toBeVisible();

    // лобі: «←» того, хто керує, лише підглядає, у решти лобі лишається; пігулка «Розсадка» в шапці й на місці «Грати» з хвилинами
    await host.locator('.capsule__back').click();
    await expect(room(host)).toBeVisible();
    await expect(hostPill).toHaveText('Розсадка');
    await expect(hostPill).toHaveAttribute('aria-label', 'Повернутися: Розсадка');
    await expect(hostCta).toHaveText(/^Розсадка · \d+ хв$/);
    await expect(host.locator('.capsule .crown-btn')).toHaveCount(1);   // завершити можна звідси ж, з корони
    await expect(lobby(guest)).toBeVisible();
    await hostPill.click();
    await expect(lobby(host)).toBeVisible();

    // гість підглядає з телефона: у шапці крапка (стан чує скрінрідер), у доці стан і хвилини; «Почати» його не забирає
    await guest.locator('.mbar .back').click();
    await expect(room(guest)).toBeVisible();
    await expect(guestPill).toHaveAttribute('aria-label', 'Повернутися: Розсадка');
    await expect(guestCta).toHaveText(/^Розсадка · \d+ хв$/);
    await host.getByRole('button', { name: 'Почати' }).click();
    await expect(board(host)).toHaveCount(25);
    const turn = /^(Підказує (Іван|Оля|Марко|Денис)|Хід (синіх|помаранчевих)) · \d+ хв$/;
    await expect(guestCta).toHaveText(turn);
    await expect(guestCta).toHaveAttribute('data-tone', /^[ab]$/);
    await expect(room(guest)).toBeVisible();

    // посеред партії «←» того, хто керує, так само лише підглядає; тап по пігулці на місці головної дії повертає
    await host.locator('.capsule__back').click();
    await expect(room(host)).toBeVisible();
    await expect(hostCta).toHaveText(turn);
    await hostCta.click();
    await expect(board(host)).toHaveCount(25);

    // кінець партії (меню корони): хто підглядав, лишається в кімнаті з «Підсумки»; тап відкриває підсумки, «←» гостя знову підглядає
    await host.getByRole('button', { name: S.hostMenu }).click();
    const menu = host.getByRole('dialog', { name: S.hostMenu });
    await menu.getByRole('button', { name: S.endGame }).click();
    await host.waitForTimeout(600);
    await menu.getByRole('button', { name: S.endGameSure }).click();
    await expect(host.locator('dialog.res[open]')).toBeVisible();
    await expect(guestCta).toHaveText(/^Підсумки · \d+ хв$/);
    await expect(room(guest)).toBeVisible();
    await guestCta.click();
    await expect(guest.locator('dialog.res[open]')).toBeVisible();
    await expect(guest.getByRole('button', { name: 'Ще раз' })).toHaveCount(0);
    await guest.locator('.mbar .back').click();
    await expect(room(guest)).toBeVisible();
    await expect(host.locator('dialog.res[open]')).toBeVisible();

    // «Ще раз»: нова партія повертає в гру й того, хто підглядав
    await host.getByRole('button', { name: 'Ще раз' }).click();
    await expect(board(guest)).toHaveCount(25);
    await expect(room(guest)).toHaveCount(0);
    await expect(guest.locator('.live')).toHaveCount(0);

    // нова сесія: підгляд у лобі, той, хто керує, закриває сесію «У кімнату» підсумків і запускає знову; гість у новому лобі сам
    await guest.locator('.mbar .back').click();
    await expect(room(guest)).toBeVisible();
    await host.getByRole('button', { name: S.hostMenu }).click();
    await menu.getByRole('button', { name: S.endGame }).click();
    await host.waitForTimeout(600);
    await menu.getByRole('button', { name: S.endGameSure }).click();
    await host.getByRole('button', { name: 'У кімнату' }).click();
    await expect(room(host)).toBeVisible();
    await expect(host.locator('.live')).toHaveCount(0);
    await expect(guest.locator('.live')).toHaveCount(0);
    await host.getByRole('button', { name: 'Грати' }).click();
    await expect(lobby(guest)).toBeVisible();
    await expect(lobby(host)).toBeVisible();
  } finally {
    socks.forEach((s) => s.close());
    await host.context().close();
    await gctx.close();
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

// UX PR 10: підсумки аркушем над дошкою. Гість без кнопок, з чипом «Вирішує …», що йде за короною; ручка згортає аркуш до рядка;
// фокус на заголовку аркуша; відмова «У кімнату» того, хто керує, видна в самому аркуші
test('підсумки аркушем: «Вирішує» за короною, ручка, відмова «У кімнату» в аркуші', async ({ browser }) => {
  test.setTimeout(90_000);
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-sheet-'));
  const srv = await start({ port: 0, dataDir }), base = `http://127.0.0.1:${srv.port}`;
  const { page: host, code } = await hostRoom(browser, { viewport: { width: 1440, height: 900 }, baseURL: base });
  const gctx = await browser.newContext({ viewport: { width: 375, height: 553 }, isMobile: true, hasTouch: true, baseURL: base });
  const socks: WebSocket[] = [];
  try {
    for (const name of ['Оля', 'Марко']) socks.push((await bot(base, code, name))());
    const guest = await gctx.newPage();
    await guest.goto(`/r/${code}`);
    await guest.fill('#nick', 'Денис');
    await guest.getByRole('button', { name: 'Увійти' }).click();
    await expect(host.locator('.fit__n')).toContainText('4');
    await host.getByRole('button', { name: 'Грати' }).click();
    await host.getByRole('button', { name: S.cnStart }).click();
    await expect(guest.locator('.cn-board .tile')).toHaveCount(25);
    await host.getByRole('button', { name: S.hostMenu }).click();
    const menu = host.getByRole('dialog', { name: S.hostMenu });
    await menu.getByRole('button', { name: S.endGame }).click();
    await host.waitForTimeout(600);
    await menu.getByRole('button', { name: S.endGameSure }).click();
    const sheet = (p: Page) => p.locator('dialog.res[open]');
    for (const p of [host, guest]) {
      await expect(sheet(p)).toBeVisible();
      await expect(p.locator('#cn-res')).toBeFocused();
      await expect(p.locator('main[data-phase="over"] .cn-board')).toBeVisible();   // дошка під аркушем, не під inert
      await expect(p.locator('main[data-phase="over"]')).not.toHaveAttribute('inert');
    }
    // той, хто керує: «Ще раз» головна, «У кімнату» другорядна; гість: чип з короною замість кнопок
    await expect(host.locator('.res__cta .btn--primary')).toHaveText(S.cnAgain);
    await expect(host.locator('.res__cta .btn--secondary')).toHaveText(S.cnToRoom);
    await expect(host.locator('.res__hold')).toHaveCount(0);
    // низький ландшафт 812×375: аркуш теж не вищий за 60%, обидві кнопки в межах вікна, вміст прокручується всередині; ручка згортає
    await host.setViewportSize({ width: 812, height: 375 });
    const hostBox = () => sheet(host).evaluate((e) => { const r = e.getBoundingClientRect(); return { h: r.height, top: r.top }; });
    await expect.poll(async () => (await hostBox()).h).toBeLessThanOrEqual(375 * 0.6 + 1);
    for (const b of await host.locator('.res__cta button').all()) {
      const r = (await b.boundingBox())!;
      expect(r.y).toBeGreaterThanOrEqual(375 - 375 * 0.6 - 1);
      expect(r.y + r.height).toBeLessThanOrEqual(375);
    }
    await host.locator('.res__handle').click();
    await expect.poll(async () => Math.round((await hostBox()).top)).toBe(375 - 56);
    await host.locator('.res__handle').click();
    await expect(host.locator('.res__handle')).toHaveAttribute('aria-expanded', 'true');
    await host.setViewportSize({ width: 1440, height: 900 });
    await expect(guest.locator('.res__cta button')).toHaveCount(0);
    await expect(guest.locator('.res__hold')).toHaveText('Вирішує Іван');
    // телефон 375×553: розгорнутий аркуш не вищий за 60% екрана, згорнутий лишає над краєм лише ручку в 56 px
    const box = () => sheet(guest).evaluate((e) => { const r = e.getBoundingClientRect(); return { h: r.height, top: r.top }; });
    expect((await box()).h).toBeLessThanOrEqual(553 * 0.6 + 1);
    const handle = guest.locator('.res__handle');
    await expect(handle).toHaveAttribute('aria-expanded', 'true');
    await expect(handle).toHaveAccessibleName(/^Кінець · Помаранчеві 0 з [89] · Сині 0 з [89]$/);   // рядок згорнутого аркуша, стан в aria-expanded
    await handle.click();
    await expect(handle).toHaveAttribute('aria-expanded', 'false');
    await expect(guest.locator('.res__in')).toHaveAttribute('inert', '');
    await expect.poll(async () => Math.round((await box()).top)).toBe(553 - 56);
    await expect(guest.locator('.res__line')).toBeVisible();
    await handle.click();
    await expect(handle).toHaveAttribute('aria-expanded', 'true');
    await expect(guest.locator('.res__in')).not.toHaveAttribute('inert');

    // корону передали гостю: кнопки в нього, чип «Вирішує Денис» у колишнього
    // у грі складу в шапці немає: меню гравця відкривається з меню корони
    await host.locator('.crown-btn').click();
    await host.getByRole('dialog', { name: S.hostMenu }).locator('.pm__pl', { hasText: 'Денис' }).click();
    await host.getByRole('button', { name: S.crown }).click();
    await expect(guest.locator('.res__cta .btn--primary')).toHaveText(S.cnAgain);
    await expect(guest.locator('.res__hold')).toHaveCount(0);
    await expect(host.locator('.res__hold')).toHaveText('Вирішує Денис');
    await expect(host.locator('.res__cta button')).toHaveCount(0);

    // «У кімнату» не дійшло (сокет ковтає game.end, ack немає 5 с): відмова в аркуші, біля кнопок; підсумки лишаються
    await guest.evaluate(() => {
      type Send = (this: unknown, d: unknown) => void;
      const w = window as unknown as { WebSocket: { prototype: { send: Send } }; cut: boolean };
      const proto = w.WebSocket.prototype, orig = proto.send;
      w.cut = true;
      proto.send = function (d) {
        if (w.cut && typeof d === 'string' && d.includes('"game.end"')) return;
        orig.call(this, d);
      };
    });
    await guest.getByRole('button', { name: S.cnToRoom }).click();
    await expect(guest.locator('.res__msg')).toHaveText(S.tryAgain, { timeout: 10_000 });
    await expect(sheet(guest)).toBeVisible();
    await expect(sheet(host)).toBeVisible();
    // повтор доходить: сесію закрито для всіх
    await guest.evaluate(() => { (window as unknown as { cut: boolean }).cut = false; });
    await guest.getByRole('button', { name: S.cnToRoom }).click();
    for (const p of [host, guest]) await expect(p.locator('main.room')).toBeVisible();
  } finally {
    socks.forEach((s) => s.close());
    await host.context().close();
    await gctx.close();
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

// Рев’ю #25: пігулка живої гри ширша за «← Кімната»; той, хто керує, дивиться на кімнату поверх партії з повною кімнатою (12) і
// довгим станом («Підказує» + нік на 15 знаків): на 1280 і 1440 шапка без горизонтального скролу, чіп профілю цілий у вікні
test('шапка поверх партії з повною кімнатою й довгим станом: 1280 і 1440 без скролу', async ({ browser }) => {
  test.setTimeout(90_000);
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-wide-'));
  const srv = await start({ port: 0, dataDir }), base = `http://127.0.0.1:${srv.port}`;
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, baseURL: base })).newPage();
  const socks: WebSocket[] = [];
  try {
    await page.goto('/');
    await page.fill('#nick', 'Широкоплечий000');
    await page.getByRole('button', { name: 'Створити' }).first().click();
    await page.waitForURL(/\/r\/\d{4}$/);
    const code = page.url().slice(-4);
    for (let i = 1; i <= 11; i++) socks.push((await bot(base, code, `Широкоплечий${String(i).padStart(3, '0')}`))());
    await expect(page.locator('.fit__n')).toContainText('12');
    await page.getByRole('button', { name: 'Грати' }).click();
    await page.getByRole('button', { name: S.cnStart }).click();
    await expect(page.locator('.cn-board .tile')).toHaveCount(25);
    await page.locator('.capsule__back').click();
    await expect(page.locator('.capsule .live')).toHaveAttribute('aria-label', /^Повернутися: Підказує Широкоплечий\d{3}$/);
    for (const width of [1280, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}: скрол`).toBe(0);
      const r = await page.evaluate(() => {
        const box = (q: string) => document.querySelector(q)!.getBoundingClientRect();
        return { capsule: box('.capsule').right, chip: box('.me-chip').left, edit: box('.me-chip .btn').right, w: innerWidth };
      });
      expect(r.capsule, `${width}: капсула до чіпа`).toBeLessThanOrEqual(r.chip);
      expect(r.edit, `${width}: кнопка профілю у вікні`).toBeLessThanOrEqual(r.w);
    }
  } finally {
    socks.forEach((s) => s.close());
    await page.context().close();
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

// Регресія #21: на 320 корона того, хто керує, лягала на «Запросити» в шапці телефону. Кімната, лобі, підгляд, гра, підсумки на 320 і 375:
// кнопки, посилання, код і знак шапки не налазять одне на одне, цілі дотику 44, без горизонтального скролу
test('шапка телефону того, хто керує, на 320 і 375: корона, «Запросити» й «←» не налазять', async ({ browser }) => {
  test.setTimeout(90_000);
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-mbar-'));
  const srv = await start({ port: 0, dataDir }), base = `http://127.0.0.1:${srv.port}`;
  const { page, code } = await hostRoom(browser, { viewport: { width: 375, height: 640 }, isMobile: true, hasTouch: true, baseURL: base });
  const socks: WebSocket[] = [];
  const check = async (step: string, n: number) => {
    for (const width of [320, 375]) {
      await page.setViewportSize({ width, height: 640 });
      await expect.poll(() => page.locator('.mbar button, .mbar a').count()).toBe(n);
      const r = await page.evaluate(() => {
        const els = [...document.querySelectorAll<HTMLElement>('.mbar button, .mbar a, .mbar .code-inline, .mbar .logo')]
          .filter((e) => e.getBoundingClientRect().width > 0);
        const box = (e: HTMLElement) => e.getBoundingClientRect();
        const hit: string[] = [];
        for (const [i, a] of els.entries()) for (const b of els.slice(i + 1)) {
          const p = box(a), q = box(b);
          if (p.left < q.right - 0.5 && q.left < p.right - 0.5) hit.push(`${a.className} × ${b.className}`);
        }
        // схована кнопка (на 320 у грі фішки профілю немає) не ціль тапу
        const small = [...document.querySelectorAll<HTMLElement>('.mbar button, .mbar a')].filter((e) => box(e).width > 0 && (box(e).width < 44 || box(e).height < 44)).map((e) => e.className);
        const out = els.filter((e) => box(e).left < 0 || box(e).right > innerWidth).map((e) => e.className);
        return { hit, small, out, scroll: document.documentElement.scrollWidth - innerWidth };
      });
      expect(r, `${step}, ${width}`).toEqual({ hit: [], small: [], out: [], scroll: 0 });
    }
    await page.setViewportSize({ width: 375, height: 640 });
  };
  try {
    for (const name of ['Оля', 'Марко', 'Денис']) socks.push((await bot(base, code, name))());
    await expect(page.locator('.fit__n')).toContainText('4');
    await check('кімната', 3);   // «Запросити», звук, я
    await expect(page.locator('.dock .btn--primary')).toHaveText('Грати');   // ready, а не лише показані онлайн
    // док перші 500 мс тапів не бере (на завантаженій машині малюється пізніше), тож повтор, як у тесті меню корони
    await expect(async () => {
      if (await page.locator('main.room').isVisible()) await page.locator('.dock .btn--primary').click();
      await expect(page.locator('main.launch')).toBeVisible({ timeout: 1000 });
    }).toPass();
    await check('лобі', 5);   // «←», корона, «Запросити», звук, я
    await page.locator('.mbar .back').click();
    await expect(page.locator('main.room')).toBeVisible();
    await check('підгляд', 5);   // пігулка замість «←»
    await page.locator('.dock .live').click();
    await expect(page.locator('main.launch')).toBeVisible();
    // «Почати» на місці пігулки так само не бере тап у перші 500 мс доку
    await expect(async () => {
      if (await page.locator('main.launch').isVisible()) await page.getByRole('button', { name: S.cnStart }).click();
      await expect(page.locator('.cn-board .tile')).toHaveCount(25, { timeout: 1000 });
    }).toPass();
    await check('гра', 5);
    await page.getByRole('button', { name: S.hostMenu }).click();
    const menu = page.getByRole('dialog', { name: S.hostMenu });
    await menu.getByRole('button', { name: S.endGame }).click();
    await page.waitForTimeout(600);
    await menu.getByRole('button', { name: S.endGameSure }).click();
    await expect(page.locator('dialog.res[open]')).toBeVisible();
    await check('підсумки', 5);
  } finally {
    socks.forEach((s) => s.close());
    await page.context().close();
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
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
  // Рев’ю PR #15: «Грати» з клавіатури зникла разом з кімнатою, а гри немає: фокус не лишається на body, а йде на повтор
  test('чанк не вантажиться після запуску з клавіатури: фокус на повторі', async ({ browser }) => {
    const { page, code } = await hostRoom(browser, { viewport: { width: 1440, height: 900 }, baseURL: base });
    await page.route(/\/assets\/Game-[^/]+\.css$/, (route) => route.abort());
    await page.evaluate((b) => sessionStorage.setItem('kb_reload', b), readFileSync('dist/build.txt', 'utf8').trim());
    const socks: WebSocket[] = [];
    try {
      for (const name of ['Оля', 'Марко', 'Денис']) socks.push((await bot(base, code, name))());
      const cta = page.locator('.hero__cta .btn--primary');
      await expect(cta).toHaveText('Грати');
      await cta.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('button', { name: S.retry })).toBeFocused();
    } finally {
      socks.forEach((s) => s.close());
    }
  });
});

// Смуга зв’язку (UX PR 3): шар під шапкою, місця не займає. Свій сервер: рестарт і ліміт кімнат спільного не чіпають
test.describe('смуга зв’язку', () => {
  let srv: Awaited<ReturnType<typeof start>>, dataDir = '', base = '';
  test.beforeEach(async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-conn-'));
    srv = await start({ port: 0, dataDir });
    base = `http://127.0.0.1:${srv.port}`;
  });
  test.afterEach(async () => {
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  });

  type Box = { x: number; y: number; width: number; height: number };
  const boxes = (page: Page, qs: string[]) => Promise.all(qs.map((q) => page.locator(q).boundingBox()));
  // кінцева opacity переходу: дограємо переходи самого елемента, щоб не залежати від кадрів під стоячим годинником
  const opacity = (l: Locator) => () => l.evaluate((e) => {
    for (const a of e.getAnimations()) a.finish();
    return getComputedStyle(e).opacity;
  });
  /** Що видиме смуга накриває: кнопки, посилання, код, учасники, чіп, заголовки й уміст екрана. Сховане під нею (знак, а без
   *  зв’язку на телефоні код і посилання) не рахується; переходи дограються, тож рахуємо кінцевий стан. */
  const covered = (page: Page) => page.evaluate(() => {
    const settle = (e: Element) => { for (const a of e.getAnimations()) try { a.finish(); } catch { /* нескінченна */ } };
    const c = document.querySelector('.conn')!;
    if (!c.classList.contains('is-on')) return ['смуга схована'];
    settle(c);
    const r = c.getBoundingClientRect();
    const seen = (e: Element) => {
      settle(e);
      if (getComputedStyle(e).visibility === 'hidden') return false;
      for (let x: Element | null = e; x; x = x.parentElement) { settle(x); if (getComputedStyle(x).opacity === '0') return false; }
      return true;
    };
    return [...document.querySelectorAll('button, a, input, h1, .code-inline, .logo, .member, .me-chip, main > *, .play > * > *')]
      .filter((e) => !c.contains(e) && seen(e))
      .filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && r.left < b.right && b.left < r.right && r.top < b.bottom && b.top < r.bottom; })
      .map((e) => `${e.tagName.toLowerCase()}.${e.className}`);
  });

  // Годинник сторінки стоїть: 1.5 с до «Немає зв’язку» і 1.2 с м’ятної смуги відміряні точно; сокет повертає подія online без таймерів
  test('телефон 320, гра: без зв’язку смуга й запечатана гра, повернення м’ятне 1.2 с; розкладка й «←» не зачеплені', async ({ browser }) => {
    const { page, code } = await hostRoom(browser, { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true, baseURL: base }, true);
    const socks: WebSocket[] = [];
    try {
      for (const name of ['Оля', 'Марко', 'Денис']) socks.push((await bot(base, code, name))());
      await expect(page.locator('.dock .btn--primary')).toHaveText('Грати');
      // док щойно з’явився: перші 500 мс (за performance.now сторінки, тобто за її годинником) «Грати» тапів не бере.
      // Годинник проводимо за межу явно, і тап один: повтор міг би влучити в «Почати» лобі на тому самому місці.
      // На завантаженому CI кадри йдуть із секундними паузами, тож перехід у лобі чекаємо довше за типові 5 с
      await page.clock.runFor(600);
      await page.locator('main.room .dock').getByRole('button', { name: 'Грати', exact: true }).click();
      await expect(page.locator('main.launch')).toBeVisible({ timeout: 15_000 });
      await page.clock.runFor(600);   // «Почати» на тому самому місці не бере тап у перші 500 мс лобі
      await page.getByRole('button', { name: S.cnStart }).click();
      await expect(page.locator('.cn-board .tile')).toHaveCount(25);
      await page.evaluate(() => document.fonts.ready);

      const qs = ['.mbar', '.mbar .back', '.cn-board', '.m-clue'];
      const before = await boxes(page, qs);
      const conn = page.locator('.conn'), game = page.locator('.play > *').first();
      await expect(conn).not.toHaveClass(/\bis-on\b/);
      expect(await opacity(conn)()).toBe('0');

      await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 1000);
      await page.context().setOffline(true);
      await page.clock.runFor(1400);
      await expect(conn).not.toHaveClass(/\bis-on\b/);   // швидкий обрив не блимає
      await page.clock.runFor(200);
      await expect(conn).toHaveClass(/\bis-on\b.*\bconn--off\b/);
      await expect(conn).toHaveText(S.offline);
      await expect(conn.locator('.spark--load')).toHaveCount(1);
      await expect.poll(opacity(conn)).toBe('1');
      await expect(page.locator('.play')).toHaveAttribute('inert', '');
      await expect(page.locator('.app')).toHaveClass(/\bis-offline\b/);
      await expect.poll(opacity(game)).toBe('0.7');
      expect(await boxes(page, qs), 'розкладка не рухається').toEqual(before);
      expect(await covered(page), 'смуга на видимому').toEqual([]);
      const [strip, bar] = (await boxes(page, ['.conn', '.mbar'])) as Box[];
      expect(strip.y).toBeGreaterThanOrEqual(bar.y);
      expect(strip.y + strip.height).toBeLessThanOrEqual(bar.y + bar.height);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

      await page.context().setOffline(false);
      await expect(conn).toHaveClass(/\bis-on\b.*\bconn--back\b/);
      await expect(conn.getByRole('img', { name: S.online })).toBeVisible();
      await expect(conn).toHaveText('');
      await expect(page.locator('.play')).not.toHaveAttribute('inert', '');
      await expect.poll(opacity(game)).toBe('1');
      expect(await covered(page), 'м’ятна смуга на видимому').toEqual([]);
      expect(await boxes(page, qs), 'розкладка не рухається').toEqual(before);
      await page.clock.runFor(1100);
      await expect(conn).toHaveClass(/\bis-on\b.*\bconn--back\b/);
      await page.clock.runFor(150);
      await expect(conn).not.toHaveClass(/\bis-on\b/);
      await expect.poll(opacity(conn)).toBe('0');
      expect(await boxes(page, qs)).toEqual(before);
    } finally {
      socks.forEach((s) => s.close());
    }
  });

  // Кімната теж запечатана й приглушена; тихий рестарт сервера: та сама смуга з самим знаком, без тексту, і без м’ятної після
  test('десктоп, кімната: без зв’язку inert і приглушена; рестарт лише знаком, без м’ятної', async ({ browser }) => {
    const { page } = await hostRoom(browser, { viewport: { width: 1440, height: 900 }, baseURL: base });
    const conn = page.locator('.conn'), room = page.locator('main.room');
    const qs = ['.bar', '.capsule', '.hero'];
    const cta = page.locator('.hero__cta .btn--primary');
    await expect(cta).toHaveText('Запросити');
    await page.evaluate(() => document.fonts.ready);
    const before = await boxes(page, qs);
    await cta.focus();

    await page.context().setOffline(true);
    await expect(conn).toHaveText(S.offline);
    await expect(room).toHaveAttribute('inert', '');
    await expect.poll(opacity(room)).toBe('0.7');
    // причину каже смуга: кнопка лишається «Запросити», лише вимкнена
    await expect(cta).toHaveText('Запросити');
    await expect(cta).toBeDisabled();
    expect(await boxes(page, qs)).toEqual(before);
    expect(await covered(page), 'смуга на видимому').toEqual([]);
    const [strip, bar] = (await boxes(page, ['.conn', '.bar'])) as Box[];
    expect(strip.y + strip.height).toBeLessThanOrEqual(bar.y + bar.height);
    await page.context().setOffline(false);
    await expect(conn).toHaveClass(/\bis-on\b.*\bconn--back\b/);
    expect(await covered(page), 'м’ятна смуга на видимому').toEqual([]);
    await expect(room).not.toHaveAttribute('inert', '');
    await expect(cta).toBeFocused();   // inert скинув фокус на body; печатку знято, і він там, де був
    await expect(conn).not.toHaveClass(/\bis-on\b/);

    // рестарт: 1012 після bye, сервер повертається на тому самому порту
    const port = srv.port;
    let back = false;
    await page.exposeFunction('sawBack', () => { back = true; });
    await page.evaluate(() => new MutationObserver(() => {
      if (document.querySelector('.conn--back.is-on')) (window as unknown as { sawBack: () => void }).sawBack();
    }).observe(document.querySelector('.conn')!, { attributes: true }));
    await srv.close();
    await expect(conn).toHaveClass(/\bis-on\b.*\bconn--wait\b/);
    await expect(conn.locator('.spark--load')).toHaveCount(1);
    await expect(conn).toHaveText('');
    await expect(room).not.toHaveAttribute('inert', '');
    srv = await start({ port, dataDir });
    await expect(conn).not.toHaveClass(/\bis-on\b/);
    await expect(page.locator('.hero__cta .btn--primary')).toBeEnabled();
    expect(back, 'після рестарту м’ятної смуги немає').toBe(false);
    expect(await boxes(page, qs)).toEqual(before);
  });

  // Зв’язок рветься знову посеред м’ятної смуги: вона ховається одразу, а «Немає зв’язку» рівно через 1.5 с від нового обриву
  test('обрив посеред м’ятної смуги: м’ятна ховається, «Немає зв’язку» через 1.5 с', async ({ browser }) => {
    const { page } = await hostRoom(browser, { viewport: { width: 1440, height: 900 }, baseURL: base }, true);
    const conn = page.locator('.conn'), room = page.locator('main.room');
    await expect(page.locator('.hero__cta .btn--primary')).toHaveText('Запросити');
    await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 1000);
    await page.context().setOffline(true);
    await page.clock.runFor(1600);
    await expect(conn).toHaveClass(/\bis-on\b.*\bconn--off\b/);
    await page.context().setOffline(false);
    await expect(conn).toHaveClass(/\bis-on\b.*\bconn--back\b/);
    await expect(room).not.toHaveAttribute('inert', '');
    await page.clock.runFor(500);
    await page.context().setOffline(true);
    await expect(conn).not.toHaveClass(/\bis-on\b/);
    await page.clock.runFor(1400);
    await expect(conn).not.toHaveClass(/\bis-on\b/);
    await expect(room).not.toHaveAttribute('inert', '');
    await page.clock.runFor(100);
    await expect(conn).toHaveClass(/\bis-on\b.*\bconn--off\b/);
    await expect(conn).toHaveText(S.offline);
    await expect(room).toHaveAttribute('inert', '');
  });
});
