import { expect, test, type Browser, type BrowserContextOptions, type Locator, type Page } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { start } from '../../src/server/main.ts';
import { qr } from '../../src/shared/qr.ts';
import { S } from '../../src/shared/strings/index.ts';
import { clipboard, closeContexts, copied, offlineable, setOffline } from './support.ts';

// Голий `node --test` за замовчуванням бере все з test/**; файл для Playwright, тож раннер Node його пропускає.
if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

// Кімната (spec v2 етап 3): створити, другий контекст за посиланням, обидва бачать одне одного,
// зміна профілю наживо, той, хто керує, обирає гру, гість не запускає, передача керування. Справжній сервер і сокети.
test('кімната на двох: посилання, живий профіль, вибір гри', async ({ browser }) => {
  const hctx = await browser.newContext();
  await clipboard(hctx);
  const host = await hctx.newPage();
  await host.goto('/');
  await host.fill('#nick', 'Іван');
  await host.getByRole('button', { name: 'Створити кімнату' }).click();
  await host.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
  const url = host.url();
  await expect(host.locator('main.launch li[data-me]')).toContainText('Іван');

  // перший візит без профілю: крок профілю показує, хто всередині, «Увійти» чекає ніка
  const guest = await (await browser.newContext()).newPage();
  await guest.goto(url);
  await expect(guest.locator('.door__party')).toContainText('Іван');
  await expect(guest.locator('.door__cta .btn--primary')).toBeDisabled();
  await guest.fill('#nick', 'Оля');
  await guest.getByRole('button', { name: 'Увійти' }).click();
  // хто прийшов, сідає на місце в того, хто вже тут (клас живе 1.5 с); у того, хто зайшов, перший знімок без руху
  await expect(host.locator('main.launch .place', { hasText: 'Оля' })).toBeVisible();   // гість одразу на місці в команді
  await expect(guest.locator('main.launch')).toContainText('Іван');
  await expect(guest.locator('.is-new')).toHaveCount(0);

  // код кімнати на сторінці один, у капсулі шапки; перемог ще немає, тож праворуч стіл, а не нулі
  const code: string = (await (await host.request.get(`/api/boot?room=${url.split('/r/')[1]}`)).json()).code;
  await expect(host.locator('.code-inline')).toHaveText(code);
  await expect(host.locator('.code, .roomcode')).toHaveCount(0);
  expect(await host.evaluate((c) => document.body.innerText.split(c).length - 1, code)).toBe(1);

  // профіль гостя: нік і колір летять на сервер і доходять до того, хто керує, без перезавантаження
  await guest.getByRole('button', { name: 'Профіль', exact: true }).click();
  await guest.fill('#pf-nick', 'Ольга');
  await guest.getByRole('button', { name: 'М’ята' }).click();
  const olga = host.locator('main.launch .place:not(.place--free)', { hasText: 'Ольга' });
  await expect(olga).toBeVisible();
  await expect(olga.locator('.av')).toHaveAttribute('data-c', '6');
  await guest.keyboard.press('Escape');
  await expect(guest.locator('dialog.pf')).toHaveCount(0);

  // кімната це підготовка обраної гри; гра обирається з головної, у кімнаті перемикача немає (усі ігри готові, «скоро» теж немає)
  await expect(host.locator('.switch.is-soon')).toHaveCount(0);
  await expect(host.locator('.band__games button')).toHaveCount(0);
  await expect(host.locator('.band__title')).toContainText('Кодові');
  await expect(guest.locator('.band__title')).toContainText('Кодові');

  // двоє вже можуть грати вдвох; третій за столом знову кличе друзів, на значку скільки бракує (не вимкнена «Ще 1 гравець»)
  await expect(guest.getByRole('button', { name: 'Почати' })).toHaveCount(0);
  await expect(host.getByRole('button', { name: 'Почати' })).toBeEnabled();
  const third = await (await browser.newContext()).newPage();
  await third.goto(url);
  await third.fill('#nick', 'Марко');
  await third.getByRole('button', { name: 'Увійти' }).click();
  for (const p of [host, guest]) {
    await expect(p.locator('.lob-dock .btn--more')).toBeEnabled();
    await expect(p.locator('.lob-dock .btn--more')).toHaveText('Запросити+1');
  }
  // «Запросити +1» у доці копіює посилання на кімнату; у шапці поки лише код, без другої такої самої кнопки (скрін власника 06.12)
  await expect(host.locator('.bar .invite .btn')).toBeHidden();
  await expect(host.locator('.bar .code-inline')).toBeVisible();
  const invite = host.locator('.lob-dock .btn--more');
  await copied(host, true);
  await invite.click();
  await expect(invite.locator('.i-check')).toHaveCount(1);
  await expect(host.locator('.lob-dock [role="status"]')).toHaveText('Скопійовано');
  expect(await copied(host)).toBe(url);

  // меню гравця з його місця: той, хто керує, передає керування; запуск переходить до гостя
  await host.locator('button.place', { hasText: 'Ольга' }).click();
  await host.getByRole('button', { name: 'Передати керування' }).click();
  await expect(host.locator('main.launch .place', { hasText: 'Ольга' }).locator('.host')).toHaveCount(1);
  await expect(host.locator('main.launch .place', { hasText: 'Іван' }).locator('.host')).toHaveCount(0);

  // телефон на 320: та сама кімната без горизонтального скролу
  const narrow = await (await browser.newContext({ viewport: { width: 320, height: 640 }, storageState: await host.context().storageState() })).newPage();
  await narrow.goto(url);
  await expect(narrow.locator('main.launch .place:not(.place--free)')).toHaveCount(3);
  expect(await narrow.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
});


// Головна: збереження профілю з debounce вже в дорозі, коли тиснуть «Покликати друзів»; перехід чекає його, а не обриває,
// тож той, хто створив кімнату, одразу за столом, без кроку профілю.
test('«Покликати друзів», поки профіль ще зберігається: одразу в кімнаті', async ({ browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-save-'));
  const srv = await start({ port: 0, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  try {
    const host = await (await browser.newContext()).newPage();
    await host.route('**/api/profile', async (r) => { await new Promise((ok) => setTimeout(ok, 1000)); await r.continue(); });
    await host.goto(base + '/');
    await host.fill('#nick', 'Іван');
    await host.waitForTimeout(500);   // debounce 400 мс минув: збереження вже в дорозі
    await host.getByRole('button', { name: 'Створити кімнату' }).click();
    await host.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
    await expect(host.locator('main.launch')).toBeVisible();
    await expect(host.locator('#nick')).toHaveCount(0);
  } finally {
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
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
    await host.getByRole('button', { name: 'Створити кімнату' }).click();
    await host.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
    const code: string = (await (await host.request.get(`${base}/api/boot?room=${host.url().split('/r/')[1]}`)).json()).code, missing = code === '1000' ? '1001' : '1000';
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
async function bot(baseURL: string, room: string, name: string) {
  const r = await fetch(`${baseURL}/api/profile`, {
    method: 'POST', headers: { origin: baseURL, 'content-type': 'application/json' }, body: JSON.stringify({ name, avatar: { c: 4, s: 'ring', p: 'solid' } }),
  });
  const cookie = r.headers.get('set-cookie')!.split(';')[0];
  return () => {
    const ws = new WebSocket(`${baseURL.replace('http', 'ws')}/ws?room=${room}`, { headers: { cookie }, origin: baseURL });
    ws.on('message', (d) => { if (JSON.parse(String(d)).t === 'hb') ws.send('{"t":"hb"}'); });
    return ws;
  };
}

async function hostRoom(browser: Browser, opts: BrowserContextOptions, clock = false) {
  const ctx = await browser.newContext(opts);
  await offlineable(ctx);
  const page = await ctx.newPage();
  await page.goto('/');
  await page.fill('#nick', 'Іван');
  await page.getByRole('button', { name: 'Створити кімнату' }).first().click();
  await page.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
  // годинник після входу: вхід чекає профіль не довше 2 с (wait(2000)), а годинник у реальному режимі після завислого рендерера
  // перескакує весь розрив одразу, тож таймер спрацьовував миттєво, і кімната відкривалась кроком профілю.
  // Кімната перезавантажується вже з ним: performance.now після install починається з нуля, і мітки, взяті до нього
  // (поява доку, захист від подвійного тапу), інакше лишались у «майбутньому», і тап «Грати» не рахувався
  if (clock) {
    await page.clock.install();
    await page.reload();
  }
  return { page, id: page.url().split('/r/')[1] };
}


// Меню корони (UX PR 7): лише в того, хто керує, поки йде сесія. У лобі «Завершити партію» (game.end, усі в кімнату) і «Перемішати»,
// «Правила» завжди. Меню гравця й меню корони на десктопі поповером від джерела, на телефоні аркушем знизу; dialog лишається модальним
// Свій сервер: ліміт профілів спільного не чіпає (на повторах ботів інших тестів він вичерпувався)
test('меню гравця й меню корони: поповер від місця й від корони, у партії завершити, телефон аркушем', async ({ browser }) => {
  test.setTimeout(60_000);
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-crown-'));
  const srv = await start({ port: 0, dataDir }), base = `http://127.0.0.1:${srv.port}`;
  const { page, id } = await hostRoom(browser, { viewport: { width: 1440, height: 900 }, baseURL: base });
  const socks: WebSocket[] = [];
  try {
    for (const name of ['Оля', 'Марко', 'Денис']) socks.push((await bot(base, id, name))());
    await expect(page.locator('main.launch .place:not(.place--free)')).toHaveCount(4);
    const crown = page.getByRole('button', { name: S.hostMenu });
    await expect(crown).toHaveCount(0);   // у підготовці керувати нічим: запуск і «Перемішати» стоять у доці

    // меню гравця росте з його місця: під місцем, по центру фішки, точка появи в центрі фішки
    const olya = page.locator('button.place', { hasText: 'Оля' });
    await expect(page.locator('main.launch .is-new')).toHaveCount(0);   // ті, хто щойно прийшов, ще сідають (масштаб), а меню міряє в мить тапу
    await page.waitForFunction(() => !document.querySelector('.launch.is-flying') && !document.querySelector('main.launch')!.getAnimations({ subtree: true }).some((x) => x.playState === 'running' && x.effect?.getComputedTiming().iterations !== Infinity));   // сусіди ще підскакують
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
    let g = await geo();
    await expect.poll(async () => { const src = (await olya.boundingBox())!; return Math.abs(g.top - src.y - src.height - 8); }, 'меню під місцем').toBeLessThanOrEqual(1);   // меню стає на цілий піксель (ui.tsx), а місце буває між ними й ще відпружинює
    const av = (await olya.locator('.av').boundingBox())!;
    expect(Math.abs(g.ox - av.x - av.width / 2)).toBeLessThanOrEqual(1);
    expect(Math.abs(g.oy - av.y - av.height / 2)).toBeLessThanOrEqual(1);
    // дії гри щодо гравця й дії кімнати в одному меню
    await expect(pm.locator('.pm__act')).toContainText([S.crown, S.kick]);
    await expect(pm.getByRole('button', { name: /^До (синіх|помаранчевих)$/ })).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(pm).toHaveCount(0);

    // «Перемішати» в доці: випадкове й може дати ту саму розсадку, тож пробуємо ще
    const before = await page.locator('.place__n').allTextContents();
    await expect(async () => {
      await page.getByRole('button', { name: S.cnShuffle }).click();
      expect(await page.locator('.place__n').allTextContents()).not.toEqual(before);
    }).toPass({ intervals: [500, 1000] });

    // партія: корона в шапці, меню під нею; завершити другим тапом за 400–4000 мс
    await page.getByRole('button', { name: 'Почати' }).click();
    await expect(page.locator('.cn-board .tile')).toHaveCount(25);
    await crown.click();
    const menu = page.getByRole('dialog', { name: S.hostMenu });
    await expect(menu.locator('.pm__act')).toHaveText([S.endGame, S.rules]);
    const cb = (await crown.boundingBox())!;
    g = await geo();
    expect(Math.abs(g.top - cb.y - cb.height - 8)).toBeLessThanOrEqual(1);   // цілий піксель, а кнопка в мить тапу ще відпружинює, як і місце вище
    await page.keyboard.press('Escape');

    // телефон: меню корони аркушем знизу; на 320 без горизонтального скролу
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.mbar .crown-btn')).toHaveCount(1);
    await crown.click();
    await expect(menu).not.toHaveClass(/\bis-at\b/);
    g = await geo();
    expect(g.bottom).toBeCloseTo(g.h, 0);
    await menu.getByRole('button', { name: S.endGame }).click();
    await page.waitForTimeout(600);
    await expect(page.locator('dialog.res')).toHaveCount(0);
    await menu.getByRole('button', { name: S.endGameSure }).click();
    await expect(page.locator('dialog.res[open]')).toBeVisible();
    await expect(crown).toHaveCount(0);   // у підсумках дії вже на них
    await page.setViewportSize({ width: 320, height: 640 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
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
  const { page: host, id } = await hostRoom(browser, { viewport: { width: 1440, height: 900 }, baseURL: base });
  const gctx = await browser.newContext({ viewport: { width: 375, height: 553 }, isMobile: true, hasTouch: true, baseURL: base });
  const socks: WebSocket[] = [];
  try {
    for (const name of ['Оля', 'Марко']) socks.push((await bot(base, id, name))());
    const guest = await gctx.newPage();
    await guest.goto(`/r/${id}`);
    await guest.fill('#nick', 'Денис');
    await guest.getByRole('button', { name: 'Увійти' }).click();
    await expect(host.locator('main.launch .place:not(.place--free)')).toHaveCount(4);
    const room = (p: Page) => p.locator('main.launch'), lobby = (p: Page) => p.locator('main.launch'), board = (p: Page) => p.locator('.cn-board .tile');
    const hostPill = host.locator('.capsule .live'), hostCta = host.locator('.lob-dock .live'), guestCta = guest.locator('.dock .live');
    await expect(host.locator('.live')).toHaveCount(0);   // у підготовці пігулки немає: вона й є кімната
    await expect(lobby(host)).toBeVisible();
    await expect(lobby(guest)).toBeVisible();
    await expect(host.locator('.capsule__back')).toHaveCount(0);   // і «←» немає: підглядати нічого
    await host.getByRole('button', { name: 'Почати' }).click();
    await expect(board(host)).toHaveCount(25);
    await expect(board(guest)).toHaveCount(25);
    const turn = /^(Підказує (Іван|Оля|Марко|Денис)|Хід (синіх|помаранчевих)) · \d+ хв$/;

    // гість підглядає з телефона: у шапці пігулки немає, лише «← Головна» з підписом; у доці стан і хвилини; місця лише для читання
    await guest.locator('.mbar .back').click();
    await expect(room(guest)).toBeVisible();
    await expect(guest.locator('.mbar .live')).toHaveCount(0);
    await expect(guest.locator('.mbar .back--home')).toHaveText('Головна');
    await expect(guestCta).toHaveAttribute('aria-label', /^Повернутися: /);
    await expect(guestCta).toHaveText(turn);
    await expect(guestCta).toHaveAttribute('data-tone', /^[ab]$/);
    await expect(guest.locator('.lob-dock .btn')).toHaveCount(0);
    await expect(board(host)).toHaveCount(25);   // решта лишається в грі

    // посеред партії «←» того, хто керує, так само лише підглядає; тап по пігулці на місці головної дії повертає
    await host.locator('.capsule__back').click();
    await expect(room(host)).toBeVisible();
    await expect(hostPill).toBeVisible();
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

    // «До кімнати» з підсумків: усі в кімнаті, і той, хто підглядав; пігулок немає
    await guest.locator('.mbar .back').click();
    await expect(room(guest)).toBeVisible();
    await host.getByRole('button', { name: S.hostMenu }).click();
    await menu.getByRole('button', { name: S.endGame }).click();
    await host.waitForTimeout(600);
    await menu.getByRole('button', { name: S.endGameSure }).click();
    await host.getByRole('button', { name: S.cnChange }).click();
    await expect(room(host)).toBeVisible();
    await expect(host.locator('.live')).toHaveCount(0);
    await expect(guest.locator('.live')).toHaveCount(0);
    await expect(lobby(guest)).toBeVisible();
    await expect(host.getByRole('button', { name: 'Почати' })).toBeVisible();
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
  const { page: host, id } = await hostRoom(browser, { viewport: { width: 1440, height: 900 }, baseURL: base });
  const gctx = await browser.newContext({ viewport: { width: 375, height: 553 }, isMobile: true, hasTouch: true, baseURL: base });
  const socks: WebSocket[] = [];
  try {
    for (const name of ['Оля', 'Марко']) socks.push((await bot(base, id, name))());
    const guest = await gctx.newPage();
    await guest.goto(`/r/${id}`);
    await guest.fill('#nick', 'Денис');
    await guest.getByRole('button', { name: 'Увійти' }).click();
    await expect(host.locator('main.launch .place:not(.place--free)')).toHaveCount(4);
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
    await expect(host.locator('.res__cta .btn--secondary')).toHaveText(S.cnChange);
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
    // гість не керує партією: лише «Хочу ще» поруч з «Вирішує»
    await expect(guest.locator('.res__cta button')).toHaveCount(1);
    await expect(guest.locator('.res__cta button')).toHaveText(S.resWant);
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
    // WebKit ставить згорнутий аркуш на цілий піксель (497.5 замість 497): ручка 55.5 px, щілини під ним немає
    await expect.poll(async () => Math.abs((await box()).top - (553 - 56))).toBeLessThanOrEqual(0.5);
    await expect(guest.locator('.res__line')).toBeVisible();
    await handle.click();
    await expect(handle).toHaveAttribute('aria-expanded', 'true');
    await expect(guest.locator('.res__in')).not.toHaveAttribute('inert');

    // корону передали гостю: кнопки в нього, чип «Вирішує Денис» у колишнього
    // у грі складу в шапці немає: меню гравця відкривається з меню корони
    // у підсумках меню гравця відкривається з його місця в рейці команди
    await host.locator('.roster__b', { hasText: 'Денис' }).click();
    await host.getByRole('button', { name: S.crown }).click();
    await expect(guest.locator('.res__cta .btn--primary')).toHaveText(S.cnAgain);
    await expect(guest.locator('.res__hold')).toHaveCount(0);
    await expect(host.locator('.res__hold')).toHaveText('Вирішує Денис');
    await expect(host.locator('.res__cta button')).toHaveText([S.resWant]);

    // «У кімнату» не дійшло (сокет ковтає game.end, ack немає 5 с): відмова в аркуші, біля кнопок; підсумки лишаються
    await guest.evaluate(() => {
      type Send = (this: unknown, d: unknown) => void;
      const w = window as unknown as { WebSocket: { prototype: { send: Send } }; cut: boolean };
      const proto = w.WebSocket.prototype, orig = proto.send;
      w.cut = true;
      proto.send = function (d) {
        if (w.cut && typeof d === 'string' && d.includes('"toSetup"')) return;
        orig.call(this, d);
      };
    });
    await guest.getByRole('button', { name: S.cnChange }).click();
    await expect(guest.locator('.res__msg')).toHaveText(S.cnFail, { timeout: 10_000 });
    await expect(sheet(guest)).toBeVisible();
    await expect(sheet(host)).toBeVisible();
    // повтор доходить: сесію закрито для всіх
    await guest.evaluate(() => { (window as unknown as { cut: boolean }).cut = false; });
    await guest.getByRole('button', { name: S.cnChange }).click();
    for (const p of [host, guest]) await expect(p.locator('main.launch')).toBeVisible();
  } finally {
    socks.forEach((s) => s.close());
    await host.context().close();
    await gctx.close();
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
  const { page, id } = await hostRoom(browser, { viewport: { width: 375, height: 640 }, isMobile: true, hasTouch: true, baseURL: base });
  const socks: WebSocket[] = [];
  const check = async (step: string, n: number) => {
    for (const width of [320, 375]) {
      await page.setViewportSize({ width, height: 640 });
      await expect.poll(() => page.locator('.mbar button, .mbar a').count()).toBe(n);
      // poll: місця тих, хто щойно сів, ще летять у свої команди (translate), і на мить виходять за край
      await expect.poll(() => page.evaluate(() => {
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
      }), { message: `${step}, ${width}` }).toEqual({ hit: [], small: [], out: [], scroll: 0 });
    }
    await page.setViewportSize({ width: 375, height: 640 });
  };
  try {
    for (const name of ['Оля', 'Марко', 'Денис']) socks.push((await bot(base, id, name))());
    await expect(page.locator('main.launch .place:not(.place--free)')).toHaveCount(4);
    await check('кімната', 6);   // знак (на головну), «Запросити», код, чат, звук, я
    await expect(page.locator('.mbar .invite .btn')).toBeVisible();   // людей досить: док «Почати», посилання повернулось у шапку
    await expect(page.locator('.dock .btn--primary')).toHaveText('Почати');   // ready, а не лише показані онлайн
    // док перші 500 мс тапів не бере (на завантаженій машині малюється пізніше), тож повтор, як у тесті меню корони
    await page.getByRole('button', { name: S.cnStart }).click();
    await expect(page.locator('.cn-board .tile')).toHaveCount(25);
    await check('гра', 9);   // «← Кімната», корона, правила, чат, звук; знак, «Запросити», код і фішка профілю в партії сховані, але в розмітці
    await page.locator('.mbar .back').click();
    await expect(page.locator('main.launch')).toBeVisible();
    await check('підгляд', 6);   // «← Головна», «Запросити», код, чат, звук, я; пігулка лише великою в доці (у шапці була дублем без підпису)
    await page.locator('.dock .live').click();
    await expect(page.locator('.cn-board .tile')).toHaveCount(25);
    await page.getByRole('button', { name: S.hostMenu }).click();
    const menu = page.getByRole('dialog', { name: S.hostMenu });
    await menu.getByRole('button', { name: S.endGame }).click();
    await page.waitForTimeout(600);
    await menu.getByRole('button', { name: S.endGameSure }).click();
    await expect(page.locator('dialog.res[open]')).toBeVisible();
    await check('підсумки', 8);   // «←», правила, чат, звук, я (і сховані знак, «Запросити» й код): корони в підсумках немає
  } finally {
    socks.forEach((s) => s.close());
    await page.context().close();
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});





// Смуга зв’язку (UX PR 3): шар під шапкою, місця не займає. Свій сервер: рестарт і ліміт кімнат спільного не чіпають
// Рев’ю PR #21 і #32 під нову розмітку (меню корони лише в партії, меню гравця з місця): меню лишається у вікні, коли сторінку
// під ним прокрутили; після зміни ширини Escape вертає фокус на нову корону; подвійний тап «Завершити партію» лише озброює;
// озброєне «Так, завершити» не переживає нової партії з іншої вкладки; завершення, що не дійшло, каже рядок стану гри.
// Меню гравця (передати керування, прибрати) доступне й посеред партії: з рейки, з фішок команд на телефоні, з кімнати за «←»
test('меню корони й меню гравця в партії: вікно при прокрутці, фокус, подвійний тап, нова партія, відмова', async ({ browser }) => {
  test.setTimeout(120_000);
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-crown2-'));
  const srv = await start({ port: 0, dataDir }), base = `http://127.0.0.1:${srv.port}`;
  const { page, id } = await hostRoom(browser, { viewport: { width: 1440, height: 900 }, baseURL: base });
  const socks: WebSocket[] = [];
  const rect = () => page.evaluate(async () => {
    const el = document.querySelector('dialog.pm[open]')!;
    await Promise.all(el.getAnimations().map((a) => a.finished));
    const d = el.getBoundingClientRect();
    return { top: d.top, bottom: d.bottom, cx: d.left + d.width / 2 };
  });
  try {
    // Катя заходить першою й одразу йде в глядачі; решта сідає по одному в меншу команду (розсадку вже чіпали)
    const places = page.locator('main.launch .place:not(.place--free)');
    socks.push((await bot(base, id, 'Катя'))());
    await expect(places).toHaveCount(2);
    socks[0].send(JSON.stringify({ t: 'game.action', id: 'codenames', a: { type: 'seat', team: null } }));
    await expect(places).toHaveCount(1);
    for (const [i, name] of ['Оля', 'Марко', 'Денис'].entries()) {
      socks.push((await bot(base, id, name))());
      await expect(places).toHaveCount(i + 2);
    }
    await page.getByRole('button', { name: S.cnStart }).click();
    await expect(page.locator('.cn-board .tile')).toHaveCount(25);
    const crown = page.getByRole('button', { name: S.hostMenu }), menu = page.getByRole('dialog', { name: S.hostMenu });
    const pm = page.locator('dialog.pm[open]');

    // меню гравця посеред партії: з місця в рейці (десктоп)
    await page.locator('.roster__b', { hasText: 'Оля' }).click();
    await expect(pm.locator('.pm__act')).toHaveText([S.crown, S.kick]);
    await page.keyboard.press('Escape');
    // з кімнати за «←»: місця лише для читання, але меню гравця відкривається; свого місця в ньому немає
    await page.locator('.capsule__back').click();
    await expect(page.locator('main.launch')).toBeVisible();
    await expect(page.locator('main.launch li[data-me] button.place')).toHaveCount(0);
    await page.locator('button.place', { hasText: 'Марко' }).click();
    await expect(pm.locator('.pm__act')).toHaveText([S.crown, S.kick]);
    await page.keyboard.press('Escape');
    // те саме на телефоні, і глядачка теж: її прибирають з кімнати посеред партії, партія йде далі
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('button.place', { hasText: 'Оля' }).click();
    await expect(pm.locator('.pm__act')).toHaveText([S.crown, S.kick]);
    await page.keyboard.press('Escape');
    await page.locator('button.who', { hasText: 'Катя' }).click();
    await expect(pm.locator('.pm__act')).toHaveText([S.crown, S.kick]);
    await pm.getByRole('button', { name: S.kick }).click();
    await page.waitForTimeout(600);
    await pm.getByRole('button', { name: S.kickSure }).click();
    await expect(page.locator('main.launch', { hasText: 'Катя' })).toHaveCount(0);
    await page.locator('.live:visible').first().click();
    await expect(page.locator('.cn-board .tile')).toHaveCount(25);
    await expect(page.locator('.res')).toHaveCount(0);
    // на телефоні з фішок команд над полем
    // кнопка довкола фішки вигляду не міняє: без тла й рамки, ряд фішок тієї самої висоти, що сама фішка
    expect(await page.locator('.ppl__b').first().evaluate((el) => {
      const c = getComputedStyle(el), av = el.querySelector('.av')!.getBoundingClientRect(), row = el.parentElement!.getBoundingClientRect();
      return [c.backgroundColor, c.borderTopWidth, Math.round(row.height - av.height)];
    })).toEqual(['rgba(0, 0, 0, 0)', '0px', 0]);
    await page.locator('.ppl__b').first().click();
    await expect(pm.locator('.pm__act')).toHaveText([S.crown, S.kick]);
    await page.keyboard.press('Escape');
    await expect(pm).toHaveCount(0);

    // невисоке вікно: меню під короною, сторінку під ним прокрутили колесом, меню лишається цілим у вікні
    await page.setViewportSize({ width: 1440, height: 400 });   // партія стоїть від 540 px висоти: нижче сторінка гортається
    await crown.click();
    const crownCx = async () => { const b = (await crown.boundingBox())!; return b.x + b.width / 2; };
    expect(Math.abs((await rect()).cx - (await crownCx()))).toBeLessThan(40);
    await page.mouse.move(700, 450);
    await page.mouse.wheel(0, 800);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
    const r = await rect();
    expect(r.top).toBeGreaterThanOrEqual(15);
    expect(r.bottom).toBeLessThanOrEqual(400 - 15);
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

    // подвійний тап «Завершити партію»: другий тап раніше за 400 мс не підтверджує, партія йде
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => {
      const w = window as unknown as { ends: number };
      w.ends = 0;
      type Send = (this: unknown, d: unknown) => void;
      const proto = (window as unknown as { WebSocket: { prototype: { send: Send } } }).WebSocket.prototype, orig = proto.send;
      proto.send = function (d) {
        if (typeof d === 'string' && d.includes('"endGame"')) w.ends++;
        orig.call(this, d);
      };
    });
    await crown.click();
    await menu.getByRole('button', { name: S.endGame }).dblclick();
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as unknown as { ends: number }).ends)).toBe(0);
    await expect(page.locator('.res')).toHaveCount(0);
    await expect(menu.getByRole('button', { name: S.endGameSure })).toBeVisible();

    // озброїли, а з другої вкладки того, хто керує, партію завершили й почали нову: пункт знову не озброєний
    const tab = await page.context().newPage();
    await tab.goto(page.url());
    await tab.getByRole('button', { name: S.hostMenu }).click();
    const tmenu = tab.getByRole('dialog', { name: S.hostMenu });
    await tmenu.getByRole('button', { name: S.endGame }).click();
    await tab.waitForTimeout(600);
    await tmenu.getByRole('button', { name: S.endGameSure }).click();
    await tab.getByRole('button', { name: S.cnAgain }).click();
    await expect(tab.locator('.res')).toHaveCount(0);
    await expect(page.locator('.res')).toHaveCount(0);
    await expect(menu.locator('.pm__act')).toHaveText([S.endGame, S.rules]);
    await page.waitForTimeout(600);
    await menu.getByRole('button', { name: S.endGame }).click();   // тап після скидання лише озброює
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as unknown as { ends: number }).ends)).toBe(0);
    await expect(page.locator('.res')).toHaveCount(0);
    await expect(menu.getByRole('button', { name: S.endGameSure })).toBeVisible();
    await tab.close();

    // підтверджене завершення не дійшло (сокет сторінки ковтає endGame, ack немає 5 с): відмову каже рядок стану гри; партія йде
    await page.evaluate(() => {
      type Send = (this: unknown, d: unknown) => void;
      const proto = (window as unknown as { WebSocket: { prototype: { send: Send } } }).WebSocket.prototype, orig = proto.send;
      proto.send = function (d) {
        if (typeof d === 'string' && d.includes('"endGame"')) return;
        orig.call(this, d);
      };
    });
    await page.waitForTimeout(500);
    await menu.getByRole('button', { name: S.endGameSure }).click();
    await expect(menu).toHaveCount(0);
    await expect(page.locator('.log__live')).toHaveText(S.tryAgain, { timeout: 10_000 });
    await expect(page.locator('.res')).toHaveCount(0);
  } finally {
    socks.forEach((s) => s.close());
    await page.context().close();
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

// Вийшли з кімнати, поки чанк гри ще в дорозі: WebKit на початку навігації скасовує завантаження старої сторінки, і скасований чанк
// приходить як vite:preloadError. Автоматичне перезавантаження тоді перебивало вихід, і кімната відкривалась знову
test('вихід з кімнати, поки чанк гри в дорозі, не повертає в кімнату', async ({ browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-leave-'));
  const srv = await start({ port: 0, dataDir }), base = `http://127.0.0.1:${srv.port}`;
  const ctx = await browser.newContext({ baseURL: base });
  try {
    await ctx.route(/\/assets\/Game-[^/]*\.js$/, async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.continue().catch(() => {}); });
    const page = await ctx.newPage();
    await page.goto('/');
    await page.fill('#nick', 'Іван');
    const asked = page.waitForRequest(/\/assets\/Game-[^/]*\.js$/);
    await page.getByRole('button', { name: 'Створити кімнату' }).click();
    await page.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
    await asked;
    await page.goto('/');
    await page.waitForTimeout(2500);   // чанк, що мав прийти, уже пройшов би
    expect(new URL(page.url()).pathname).toBe('/');
  } finally {
    await ctx.close();
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

// Чанк гри тепер двері кімнати (кімната це підготовка гри): не завантажився й після автоматичного перезавантаження, тож знак
// з повтором під шапкою; повтор жестом людини відкриває кімнату
// і сам чанк гри, і його залежність, якої кімната без гри не вантажить (pick, разом з аркушем підсумків Results): WebKit тримає обидва невдалими в кеші пам’яті
for (const [what, re] of [['чанк гри', /\/assets\/Game-[^/]*\.js$/], ['залежність чанка гри', /\/assets\/(?:pick|Results)-[^/]*\.js$/]] as const)
test(`${what} не вантажиться: знак з повтором, повтор відкриває кімнату`, async ({ browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-chunk-'));
  const srv = await start({ port: 0, dataDir }), base = `http://127.0.0.1:${srv.port}`;
  const ctx = await browser.newContext({ baseURL: base });
  try {
    let block = true;
    await ctx.route(re, (r) => (block ? r.abort() : r.continue()));
    const page = await ctx.newPage();
    await page.goto('/');
    await page.fill('#nick', 'Іван');
    await page.getByRole('button', { name: 'Створити кімнату' }).click();
    await page.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
    const retry = page.getByRole('button', { name: S.retry });
    await expect(retry).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.bar .logo')).toBeVisible();   // шапка жива, валиться лише екран гри
    await expect(page.locator('main.launch')).toHaveCount(0);
    block = false;
    await retry.click();
    await expect(page.locator('main.launch')).toBeVisible();
  } finally {
    await ctx.close();
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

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
    const { page, id } = await hostRoom(browser, { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true, baseURL: base }, true);
    const socks: WebSocket[] = [];
    try {
      for (const name of ['Оля', 'Марко', 'Денис']) socks.push((await bot(base, id, name))());
      await expect(page.locator('.dock .btn--primary')).toHaveText('Почати');
      // док щойно з’явився: перші 500 мс (за performance.now сторінки, тобто за її годинником) «Грати» тапів не бере.
      // Годинник проводимо за межу явно, і тап один: повтор міг би влучити в «Почати» лобі на тому самому місці.
      // На завантаженому CI кадри йдуть із секундними паузами, тож перехід у лобі чекаємо довше за типові 5 с
      await page.getByRole('button', { name: S.cnStart }).click();
      await expect(page.locator('.cn-board .tile')).toHaveCount(25);
      await page.evaluate(() => document.fonts.ready);

      const qs = ['.mbar', '.mbar .back', '.cn-board', '.m-clue'];
      // роздача (v7): стіл ще встає, коли плитки вже є; міряємо поле, що стоїть
      await expect.poll(() => page.locator('.cn-board').evaluate((e) => e.getAnimations({ subtree: true }).length)).toBe(0);
      const before = await boxes(page, qs);
      const conn = page.locator('.conn'), game = page.locator('.play > *').first();
      await expect(conn).not.toHaveClass(/\bis-on\b/);
      expect(await opacity(conn)()).toBe('0');

      await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 1000);
      await setOffline(page, true);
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

      await setOffline(page, false);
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
    const conn = page.locator('.conn'), room = page.locator('.play');   // кімната це підготовка гри: запечатана вся оболонка гри
    const qs = ['.bar', '.capsule', '.band'];
    const cta = page.locator('.cn-own');
    await expect(cta).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const before = await boxes(page, qs);
    await cta.focus();

    await setOffline(page, true);
    await expect(conn).toHaveText(S.offline);
    await expect(room).toHaveAttribute('inert', '');
    await expect.poll(opacity(page.locator('main.launch'))).toBe('0.7');
    expect(await boxes(page, qs)).toEqual(before);
    expect(await covered(page), 'смуга на видимому').toEqual([]);
    const [strip, bar] = (await boxes(page, ['.conn', '.bar'])) as Box[];
    expect(strip.y + strip.height).toBeLessThanOrEqual(bar.y + bar.height);
    await setOffline(page, false);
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
    await expect(room).toHaveAttribute('inert', '');   // кімната це підготовка гри: на час рестарту дії запечатані, як у грі
    srv = await start({ port, dataDir });
    await expect(conn).not.toHaveClass(/\bis-on\b/);
    expect(back, 'після рестарту м’ятної смуги немає').toBe(false);
    expect(await boxes(page, qs)).toEqual(before);
  });

  // Зв’язок рветься знову посеред м’ятної смуги: вона ховається одразу, а «Немає зв’язку» рівно через 1.5 с від нового обриву
  test('обрив посеред м’ятної смуги: м’ятна ховається, «Немає зв’язку» через 1.5 с', async ({ browser }) => {
    const { page } = await hostRoom(browser, { viewport: { width: 1440, height: 900 }, baseURL: base }, true);
    const conn = page.locator('.conn'), room = page.locator('.play');
    await expect(page.locator('main.launch')).toBeVisible();
    await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 1000);
    await setOffline(page, true);
    await page.clock.runFor(1600);
    await expect(conn).toHaveClass(/\bis-on\b.*\bconn--off\b/);
    await setOffline(page, false);
    await expect(conn).toHaveClass(/\bis-on\b.*\bconn--back\b/);
    await expect(room).not.toHaveAttribute('inert', '');
    await page.clock.runFor(500);
    await setOffline(page, true);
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

// Код у шапці відкриває аркуш: великі цифри, QR посилання кімнати (матриця перевірена в src/shared/qr.test.ts) і «Запросити»
test('код кімнати: аркуш з QR на телефоні, десктопі й у ландшафті влазить у вікно, Escape повертає фокус на код', async ({ browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-qr-'));
  const srv = await start({ port: 0, dataDir }), base = `http://127.0.0.1:${srv.port}`;
  const { page, id } = await hostRoom(browser, { viewport: { width: 390, height: 844 }, baseURL: base });
  try {
    const code = page.locator('.bar .code-inline'), digits = (await code.textContent())!;
    const matrix = qr(`${base}/r/${id}`)!, n = matrix.length + 8;
    for (const [width, height] of [[390, 844], [320, 568], [812, 375], [640, 480], [568, 500], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      await code.click();
      const sheet = page.getByRole('dialog', { name: S.roomCodeAria(digits) });
      await expect(sheet.locator('.rcode__d span')).toHaveText([...digits]);
      await expect(sheet.getByRole('button', { name: S.invite })).toBeVisible();
      // намальоване збігається з матрицею посилання модуль у модуль, разом з тихою зоною
      expect(await sheet.locator('svg').evaluate((svg: SVGSVGElement, n) => {
        const p = svg.querySelector('path')!, at = (x: number, y: number) => p.isPointInFill(new DOMPoint(x + 0.5, y + 0.5));
        return { box: svg.getAttribute('viewBox'), rows: Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => Number(at(x, y))).join('')) };
      }, n)).toEqual({ box: `0 0 ${n} ${n}`, rows: Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => Number(matrix[y - 4]?.[x - 4] ?? false)).join('')) });
      await expect.poll(() => sheet.evaluate((d) => {
        const r = d.getBoundingClientRect(), q = d.querySelector('svg')!.getBoundingClientRect();
        return r.top >= 0 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight + 0.5 && d.scrollHeight <= d.clientHeight && q.width >= 240;
      }), { message: `${width}×${height}` }).toBe(true);
      await page.keyboard.press('Escape');
      await expect(sheet).toHaveCount(0);
      await expect(code).toBeFocused();
    }
  } finally {
    await page.context().close();
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
