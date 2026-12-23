import { expect, test, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from '@playwright/test';
import { entered, openGame, net } from './support.ts';

// Раннер node --test пропускає e2e-файли.
if (process.env.NODE_TEST_CONTEXT) process.exit(0);

// Свій IP на кожен контекст (сервер вірить X-Real-IP з loopback), щоб не чіпати ліміт 10 кімнат/хв.
let ip = 100;
const own = (o: BrowserContextOptions = {}): BrowserContextOptions => ({
  ...o,
  extraHTTPHeaders: { ...o.extraHTTPHeaders, 'x-real-ip': `10.88.${net}.${++ip}` },
});

const opened: BrowserContext[] = [];
async function openPage(browser: Browser, o: BrowserContextOptions = {}) {
  const ctx = await browser.newContext(own(o));
  opened.push(ctx);
  return ctx.newPage();
}
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});

async function joinRoom(browser: Browser, url: string, name: string, o: BrowserContextOptions = {}) {
  const p = await openPage(browser, o);
  await p.goto(url);
  await p.fill('#nick', name);
  await p.getByRole('button', { name: 'Увійти' }).click();
  await expect(p.locator('.bar .code-inline')).toHaveText(/^\d{4}$/);
  return p;
}

async function createAndFillLobby(browser: Browser, hostOpts: BrowserContextOptions = {}) {
  const host = await openPage(browser, hostOpts);
  await host.goto('/');
  await entered(host);
  await host.fill('#nick', 'Іван');
  await host.getByRole('button', { name: 'Створити кімнату' }).click();
  await host.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
  await expect(host.locator('.launch')).toBeVisible();
  const url = host.url();
  const peers = await Promise.all([
    joinRoom(browser, url, 'Оля'),
    joinRoom(browser, url, 'Марко'),
    joinRoom(browser, url, 'Катя'),
  ]);
  await expect(host.getByRole('button', { name: 'Почати' })).toBeEnabled();
  return { host, peers };
}

test('головна (десктоп): шторка правил, фокус-пастка, Esc і тап поза межами', async ({ browser, browserName }) => {
  const p = await openPage(browser, { viewport: { width: 1440, height: 900 } });
  await p.goto('/');
  await entered(p);
  await openGame(p);

  const link = p.locator('a.hrules').first();
  await link.click();

  const sheet = p.locator('dialog.rs[open]');
  await expect(sheet).toBeVisible();
  await expect(sheet).toHaveAttribute('aria-modal', 'true');
  await expect(sheet.locator('.rs__title')).toHaveText('Кодові імена');
  await expect(sheet.locator('.rs__lead')).toContainText('чорну');
  await expect(sheet.locator('.rs__ex')).toBeVisible();
  expect(new URL(p.url()).pathname).toBe('/');
  // головна не вантажить room-kit.css: кнопка закриття й хрестик мають стилі з base.css, а не білий квадрат без рамки
  const x = sheet.locator('.rs__close');
  expect((await x.boundingBox())!.width).toBe(40);
  await expect(x).not.toHaveCSS('box-shadow', 'none');   // стилі кнопок головної на місці: друга дія лицем над гранню
  await expect(x.locator('.i-close')).not.toHaveCSS('mask-image', 'none');
  // знак очікування чанка шторки теж зі стилями головної
  expect(await p.evaluate(() => {
    const i = document.body.appendChild(Object.assign(document.createElement('i'), { className: 'spark spark--load' }));
    const c = getComputedStyle(i), r = [c.width, c.animationName];
    i.remove();
    return r;
  })).toEqual(['28px', 'spark-tick']);

  // бічна панель праворуч на десктопі
  const box = (await sheet.boundingBox())!;
  expect(box.x).toBeGreaterThan(800);
  expect(box.width).toBeGreaterThanOrEqual(420);
  expect(box.width).toBeLessThanOrEqual(520);

  // фокус-пастка: Tab не виходить за межі шторки
  // фокус на самій шторці (без кільця на хрестику), перший Tab веде на хрестик
  // Safari за замовчуванням Tab водить лише по полях, по кнопках і посиланнях Option+Tab: пастка ловить і його
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
  const closeBtn = sheet.getByRole('button', { name: 'Закрити' });
  await expect(sheet).toBeFocused();
  await p.keyboard.press(tab);
  await expect(closeBtn).toBeFocused();
  // далі вкладки й усе в тексті; Tab ніколи не виходить зі шторки і врешті повертається на хрестик
  let back = false;
  for (let i = 0; i < 80 && !back; i++) {
    await p.keyboard.press(tab);
    expect(await p.evaluate(() => !!document.querySelector('dialog.rs')?.contains(document.activeElement))).toBe(true);
    back = await closeBtn.evaluate((b) => b === document.activeElement);
  }
  expect(back, 'Tab по колу вертається на хрестик').toBe(true);
  await p.keyboard.press(`Shift+${tab}`);
  expect(await p.evaluate(() => !!document.querySelector('dialog.rs')?.contains(document.activeElement))).toBe(true);

  // Esc закриває й повертає фокус на кнопку
  await p.keyboard.press('Escape');
  await expect(p.locator('dialog.rs')).toHaveCount(0);
  await expect(link).toBeFocused();

  // відкрити знову й закрити тапом поза межами (ліворуч по фону)
  await link.click();
  await expect(sheet).toBeVisible();
  await p.mouse.click(120, 450);
  await expect(p.locator('dialog.rs')).toHaveCount(0);
});

test('телефон 390: bottom sheet зі свайпом униз і поверненням при короткому драгу', async ({ browser }) => {
  const p = await openPage(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await p.goto('/');
  await entered(p);
  await openGame(p);

  await p.locator('a.hrules').first().click();
  const sheet = p.locator('dialog.rs[open]');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('.rs__ex')).toBeVisible();
  await expect(sheet.locator('.rs__grab')).toBeVisible();
  await sheet.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));

  // bottom sheet притиснутий до низу екрана
  const box = (await sheet.boundingBox())!;
  expect(box.width).toBeCloseTo(390, 0);
  expect(box.y + box.height).toBeCloseTo(844, 0);

  // скрол усередині працює
  const scrollable = await sheet.locator('.rs__body').evaluate((el) => {
    const can = el.scrollHeight > el.clientHeight;
    el.scrollTop = 60;
    const moved = el.scrollTop;
    el.scrollTop = 0;
    return { can, moved };
  });
  expect(scrollable.can).toBe(true);
  expect(scrollable.moved).toBeGreaterThan(0);

  // короткий драг униз (25 px): шторка не закривається, повертається назад
  const head = (await sheet.locator('.rs__head').boundingBox())!;
  const cx = head.x + head.width / 2, cy = head.y + 14;
  await p.mouse.move(cx, cy);
  await p.mouse.down();
  await p.mouse.move(cx, cy + 25, { steps: 5 });
  await p.mouse.up();
  await p.waitForTimeout(260);
  await expect(sheet).toBeVisible();

  // повний свайп униз (220 px): шторка закривається
  await p.mouse.move(cx, cy);
  await p.mouse.down();
  await p.mouse.move(cx, cy + 220, { steps: 10 });
  await p.mouse.up();
  await expect(p.locator('dialog.rs')).toHaveCount(0);
});

test('прямі посилання /rules/codenames і /rules/detective відкривають головну зі шторкою', async ({ browser }) => {
  const p = await openPage(browser, { viewport: { width: 1024, height: 768 } });

  await p.goto('/rules/detective');
  const sheet = p.locator('dialog.rs[open]');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('.rs__title')).toHaveText('Змовник');
  await expect(sheet.locator('.rs__lead')).toContainText('змовника');
  await expect(sheet.locator('.rs__facts')).toContainText('+5');

  // після закриття шторки адреса стає /, головна жива
  await p.keyboard.press('Escape');
  await expect(p.locator('dialog.rs')).toHaveCount(0);
  expect(new URL(p.url()).pathname).toBe('/');
  await expect(p.locator('#stage')).toBeVisible();

  await p.goto('/rules/codenames');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('.rs__title')).toHaveText('Кодові імена');
});

// Vite файла, що впав, вдруге не просить, а WebKit пам’ятає невдалий модуль і після перезавантаження: тап по поверненні мережі міняє сторінку
for (const file of ['js', 'css']) {
  test(`чанк шторки (${file}) чи профілю загубився: тап без мережі лишає сторінку, з мережею шторка зі стилями`, async ({ browser }) => {
    // кожен екран зі своїм контекстом: WebKit бере вже завантажений модуль з кешу пам’яті
    let p!: Page, down = false;
    const home = async () => {
      p = await openPage(browser, { viewport: { width: 390, height: 844 } });
      await p.route(new RegExp(`/(rules-sheet|sheet)-[^/]+\\.${file}$`), (r) => (down ? r.abort() : r.continue()));
      await p.goto('/');
      await entered(p);
    };
    const lost = async (sel: string) => { down = true; await p.locator(sel).first().click(); await p.waitForTimeout(500); down = false; };
    const styled = async () => {
      await expect(p.locator('dialog.rs[open]')).toBeVisible();
      await expect(p.locator('.rs__top')).toHaveCSS('display', 'flex');
    };
    await home();
    await lost('a.hrules');
    if (file === 'js') expect(new URL(p.url()).pathname).toBe('/');
    await p.locator('a.hrules').click();
    await styled();

    if (file === 'js') {
      await home();
      await lost('.meb');
      await Promise.all([p.waitForEvent('load'), p.locator('.meb').click()]);
      await p.locator('.meb').click();
      await expect(p.locator('.panel.acct')).toBeVisible();
    }

    await home();
    await p.fill('#nick', 'Іван');
    await p.getByRole('button', { name: 'Створити кімнату' }).click();
    const rules = '.launch a[href="/rules/codenames"]';
    await expect(p.locator(rules)).toBeVisible();
    await lost(rules);
    await expect(p.locator('dialog.rs')).toHaveCount(0);
    await expect(async () => {
      if (!(await p.locator('dialog.rs').count())) await p.locator(rules).click({ timeout: 1000 });
      await expect(p.locator('dialog.rs')).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 15_000 });
    await styled();
  });
}

test('лобі гри й меню корони в партії: шторка відкривається без розриву сокета, кімната й гра відповідають', async ({ browser }) => {
  const { host } = await createAndFillLobby(browser, { viewport: { width: 1440, height: 900 } });

  // стежимо, щоб новий WebSocket не створювався під час відкриття/закриття правил
  await host.evaluate(() => {
    const Orig = window.WebSocket;
    (window as unknown as { wsCreated: number }).wsCreated = 0;
    window.WebSocket = new Proxy(Orig, {
      construct(target, args) {
        (window as unknown as { wsCreated: number }).wsCreated++;
        return new target(...(args as [string]));
      },
    });
  });

  // 1. З лобі гри
  const lobbyRules = host.locator('.launch a[href="/rules/codenames"]');
  await expect(lobbyRules).toBeVisible();
  await lobbyRules.click();
  const sheet = host.locator('dialog.rs[open]');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('.rs__title')).toHaveText('Кодові імена');
  await host.keyboard.press('Escape');
  await expect(host.locator('dialog.rs')).toHaveCount(0);

  // сокет живий: можемо запустити партію
  await host.getByRole('button', { name: 'Почати' }).click();
  await expect(host.locator('.cn-board .tile')).toHaveCount(25);

  // 2. З меню корони під час партії
  const crown = host.getByRole('button', { name: 'Керування' });
  await crown.click();
  const menu = host.getByRole('dialog', { name: 'Керування' });
  await expect(menu).toBeVisible();
  await menu.getByRole('link', { name: 'Правила' }).click();
  await expect(menu).toHaveCount(0);
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('.rs__title')).toHaveText('Кодові імена');

  // закрити тапом поза шторкою; повертаємось у живу партію
  await host.mouse.click(120, 450);
  await expect(host.locator('dialog.rs')).toHaveCount(0);
  await expect(host.locator('.cn-board .tile')).toHaveCount(25);

  // жодного перепідключення сокета, і кімната відповідає на дію через сокет (перевіримо меню корони -> Завершити партію)
  expect(await host.evaluate(() => (window as unknown as { wsCreated: number }).wsCreated)).toBe(0);
  await crown.click();
  const end = host.getByRole('dialog', { name: 'Керування' }).getByRole('button', { name: /завершити/i });
  await end.click();
  await host.waitForTimeout(500);
  await end.click();
  await expect(host.locator('.res')).toContainText('Без переможця');
});

test('у партії правила має кожен: «Зараз» за роллю, пошук, а інші бачать значок «Читає правила»', async ({ browser }) => {
  const { host, peers: [olia] } = await createAndFillLobby(browser, { viewport: { width: 1440, height: 900 } });
  await host.getByRole('button', { name: 'Почати' }).click();
  await expect(olia.locator('.cn-board .tile')).toHaveCount(25);

  await olia.locator('.rules-btn:visible').click();
  const sheet = olia.locator('dialog.rs[open]');
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('tab', { name: 'Знайти відповідь' })).toHaveAttribute('aria-selected', 'true');
  await expect(sheet.locator('.rs__now')).toBeVisible();
  // значок над фішкою Олі в інших, у самої Олі його немає
  await expect(host.locator('.av-st--rules')).toHaveCount(1);
  await expect(olia.locator('.av-st--rules')).toHaveCount(0);

  await sheet.locator('.rs__in').fill('скільки спроб');
  await expect(sheet.locator('.rs__q:visible summary').first()).toHaveText('Скільки спроб дає підказка?');
  await sheet.locator('.rs__in').fill('жжжж');
  await expect(sheet.locator('.rs__none')).toBeVisible();

  await sheet.getByRole('tab', { name: 'Як грати' }).click();
  await expect(sheet.locator('.rs__lead')).toBeVisible();

  await olia.keyboard.press('Escape');
  await expect(olia.locator('dialog.rs')).toHaveCount(0);
  await expect(host.locator('.av-st--rules')).toHaveCount(0);
});
