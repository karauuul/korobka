import { expect, test, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from '@playwright/test';
import { entered } from './support.ts';

// Голий `node --test` за замовчуванням бере все з test/**; файл для Playwright, тож раннер Node його пропускає.
if (process.env.NODE_TEST_CONTEXT) process.exit(0);

// Перехід між сторінками вхід → кімната (@view-transition): прогресивний, перелітає лише стіл, сторінка під ним жива,
// з reduced-motion переходу немає, а вхід працює однаково.
/** Чи браузер повів перехід: стара сторінка бачить його в pageswap (на новій init-скрипт Playwright може не встигнути до pagereveal). */
const SWAP = () => addEventListener('pageswap', (e) => {
  sessionStorage.setItem('swap', String(!!(e as Event & { viewTransition?: unknown }).viewTransition));
});
const swapped = (p: Page) => p.evaluate(() => sessionStorage.getItem('swap'));
/** Що сталося з переходом на новій сторінці: пише вбудований у <head> скрипт (self.kbVt), він завжди раніший за pagereveal. */
const revealed = (p: Page) => p.evaluate(() => (self as unknown as { kbVt?: string }).kbVt ?? 'none').catch(() => undefined);
/** Перехід скінчився: вбудований скрипт зняв html.is-nav-vt, імен на сторінці знову немає. */
const settled = (p: Page) => expect.poll(() => revealed(p), { intervals: [100], timeout: 30_000 }).toBe('done');
/** Перехід на новій сторінці дійшов до анімації і не обірвався. */
async function happened(p: Page) {
  await expect.poll(() => revealed(p), { intervals: [50], timeout: 30_000 }).toMatch(/^(ready|done)$/);
  await p.waitForTimeout(300);
  expect(await revealed(p)).toMatch(/^(ready|done)$/);
}
/** Анімації переходу, що йдуть зараз: група є, лише коли стіл був і на старій сторінці, і на першому кадрі нової. */
const flying = (p: Page) => p.evaluate(() => document.documentElement.getAnimations({ subtree: true })
  .map((a) => (a.effect as KeyframeEffect | null)?.pseudoElement ?? '').filter((n) => n.startsWith('::view-transition')))
  .catch(() => [] as string[]);   // посеред навігації контексту сторінки ще немає
/** Видимі імена переходу, крім кореня (у нас none): повтор на сторінці зриває весь перехід. */
const names = (p: Page) => p.evaluate(() => [...document.querySelectorAll('*')]
  .filter((e) => e.getClientRects().length > 0).map((e) => getComputedStyle(e).viewTransitionName).filter((n) => n !== 'none'));

// Свій IP на кожен вхід (сервер вірить X-Real-IP з loopback): ліміт 10 кімнат на хвилину лишається іншим спекам.
// Третій байт від номера воркера: воркер, що замінив упалий, починає лічбу знову і без нього повторював би ті самі IP
let ip = 0;
const net = Number(process.env.TEST_WORKER_INDEX ?? 0) % 256;
const own = (o: BrowserContextOptions = {}): BrowserContextOptions => ({ ...o, extraHTTPHeaders: { 'x-real-ip': `10.77.${net}.${++ip}` } });
// Контексти закриваємо після кожного тесту: сторінки з уповільненими анімаціями, тротлінгом CPU й мережі, що лишались
// відкритими, сповільнювали в 3–5 разів усі наступні спеки (room.spec після цієї впирався в 30 с)
const opened: BrowserContext[] = [];
const page = async (browser: Browser, o: BrowserContextOptions) => {
  const ctx = await browser.newContext(own(o));
  opened.push(ctx);
  return ctx.newPage();
};
test.afterEach(async () => { await Promise.all(opened.splice(0).map((c) => c.close())); });
/** Два кадри: перехід браузер дає лише зі сторінки, яку вже намалював. */
const painted = (p: Page) => p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

async function enter(browser: Browser, o: BrowserContextOptions = {}) {
  const host = await page(browser, o);
  await host.addInitScript(SWAP);
  await host.goto('/');
  await entered(host);
  await host.fill('#nick', 'Іван');
  expect(await names(host)).toEqual([]);
  await painted(host);
  await host.getByRole('button', { name: 'Створити кімнату' }).click();
  await host.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
  if (!o.reducedMotion) await happened(host);
  await expect(host.locator('.bar .code-inline')).toHaveText(/^\d{4}$/);
  return host;
}

/** Перехід уповільнено в 20 разів (8 с): є час побачити його й натиснути посеред нього. */
async function slow(p: Page) {
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Animation.enable');
  await cdp.send('Animation.setPlaybackRate', { playbackRate: 0.05 });
  return cdp;
}
/** Ширина групи столу на початку й у кінці: різна, коли стіл є на обох знімках і перелітає. */
const groupWidths = (p: Page) => p.evaluate(() => document.documentElement.getAnimations({ subtree: true })
  .filter((a) => (a.effect as KeyframeEffect | null)?.pseudoElement === '::view-transition-group(table)')
  .flatMap((a) => (a.effect as KeyframeEffect).getKeyframes().map((k) => [String(k.width), String(k.height)])));
/** Натиск у поле коду за координатами (locator.click чекав би кінця переходу) і ввід: чи дійшли посеред переходу.
 *  Нік того, хто вже має профіль, тепер у панелі профілю, тож на сторінці тиснемо поле коду. */
async function tapNick(p: Page, mid = true) {
  const own = await p.locator('#nick').isVisible(), ch = own ? 'о' : '7';
  const nick = p.locator(own ? '#nick' : '#code'), before = await nick.inputValue();
  const b = (await nick.boundingBox())!;
  await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  if (mid) expect((await flying(p)).length).toBeGreaterThan(0);   // натиск таки посеред переходу
  await expect(nick).toBeFocused();
  // каретка в кінець без клавіші End: Playwright на macOS дає їй scrollToEndOfDocument (каретка стоїть), а на 390 нік
  // по центру, тож натиск ставить її посеред слова
  await nick.evaluate((e: HTMLInputElement) => e.setSelectionRange(e.value.length, e.value.length));
  await p.keyboard.type(ch);
  await expect(nick).toHaveValue(`${before}${ch}`);
}
const VP = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 } } as const;

for (const w of [1440, 390] as const) {
  test(`${w}: кімната → головна, перехід не обривається, натиск посеред нього доходить`, async ({ browser, browserName }) => {
    test.skip(browserName !== 'chromium', 'уповільнення анімацій і мережі лише через CDP (Chromium)');
    const host = await enter(browser, { viewport: VP[w] });
    expect(await swapped(host)).toBe('true');
    await painted(host);
    await slow(host);
    await host.evaluate(() => location.assign('/'));
    await host.waitForURL(/\/$/);
    // стіл головної (плита гри) будує її модуль, у HTML його немає, а перехід знімає новий стан з першого кадру. Під навантаженням
    // перший кадр бував раніше за модуль (6 з 12 на VPS): тоді на знімку лише старе коло без пари, воно зникає одразу (0 с, base.css),
    // а перехід однаково доходить до кінця, як і в гостя нижче. Тож чекаємо або стола, що летить, або кінця переходу; натиск посеред
    // перельоту, коли він є
    await expect.poll(async () => (await flying(host)).includes('::view-transition-new(table)') || await revealed(host) === 'done',
      { intervals: [20], timeout: 15_000 }).toBe(true);
    const flew = (await flying(host)).includes('::view-transition-new(table)');
    await tapNick(host, flew);
    await happened(host);
    await settled(host);
    expect(await names(host)).toEqual([]);
    // без перельоту стіл однаково на місці: під html.is-nav-vt ім’я table несе саме плита гри
    if (!flew) {
      const named = await host.evaluate(() => {
        document.documentElement.classList.add('is-nav-vt');
        const n = [...document.querySelectorAll('*')].filter((e) => e.getClientRects().length > 0 && getComputedStyle(e).viewTransitionName === 'table');
        document.documentElement.classList.remove('is-nav-vt');
        return n.map((e) => e.className);
      });
      expect(named).toEqual([expect.stringMatching(/\bgs\b/)]);
    }
  });

  // Рев’ю PR #16: з профілем кімната до першого room.state без стола, тож на знімку лише старе коло; воно мало б 420 мс
  // гаснути привидом над кімнатою, поруч зі справжнім столом. Тепер зникає одразу
  test(`${w}: з профілем у кімнату: старе коло без пари не гасне привидом`, async ({ browser, browserName }) => {
    test.skip(browserName !== 'chromium', 'уповільнення анімацій і мережі лише через CDP (Chromium)');
    const host = await enter(browser, { viewport: VP[w] });
    const url = host.url();
    await host.goto('/');
    await painted(host);
    await slow(host);
    await host.evaluate((u) => location.assign(u), url);
    await host.waitForURL(/\/r\/[A-Za-z0-9]{10}$/, { waitUntil: 'commit' });
    // привид при 20× сповільненні жив би 8 с: протягом 2 с стежимо, щоб старе коло без нового не гасло з ненульовою тривалістю
    const ghosts: number[] = [];
    for (const until = Date.now() + 2000; Date.now() < until;) {
      const anims = await host.evaluate(() => document.documentElement.getAnimations({ subtree: true }).map((a) =>
        [(a.effect as KeyframeEffect).pseudoElement ?? '', Number(a.effect?.getTiming().duration)] as const)).catch(() => []);
      if (!anims.some(([n]) => n === '::view-transition-new(table)')) ghosts.push(...anims.filter(([n, d]) => n === '::view-transition-old(table)' && d > 0).map(([, d]) => d));
      await host.waitForTimeout(50);
    }
    expect(ghosts, 'старе коло гасне над кімнатою').toEqual([]);
    await happened(host);
  });

  test(`${w}: гість за посиланням, коло перелітає в крок профілю, натиск посеред переходу доходить`, async ({ browser, browserName }) => {
    test.skip(browserName !== 'chromium', 'уповільнення анімацій і мережі лише через CDP (Chromium)');
    const host = await enter(browser, { viewport: VP[w] });
    const guest = await page(browser, { viewport: VP[w] });
    await guest.addInitScript(SWAP);
    // теплий вхід: JS кімнати вже в кеші (холодний окремо нижче), тож крок профілю є на першому кадрі
    await guest.goto(host.url());
    await guest.goto('/');
    await painted(guest);
    await slow(guest);
    await guest.evaluate((u) => location.assign(u), host.url());
    await guest.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
    // крок профілю зазвичай уже на першому кадрі (flushSync), тож стіл є на обох знімках і група летить. Перший кадр без
    // блоку рендеру може випередити модуль: тоді старе коло без пари зникає одразу (0 с), перехід усе одно доходить до кінця
    await expect.poll(async () => (await flying(guest)).includes('::view-transition-group(table)') || await revealed(guest) === 'done',
      { intervals: [20], timeout: 15_000 }).toBe(true);
    const mid = (await flying(guest)).includes('::view-transition-group(table)');
    await happened(guest);
    expect(await swapped(guest)).toBe('true');
    await tapNick(guest, mid);
    await settled(guest);
    expect(await names(guest)).toEqual([]);
  });

  // Рев’ю PR #16: на холодному вході Chromium оновлював стиль ще до зовнішнього CSS, бачив згоду none й обривав перехід;
  // згода тепер вбудована в <head>. Обрив перевіряємо самим переходом, бо його помилку вбудований скрипт глушить
  test(`${w}: холодний вхід за посиланням (400 кб/с, RTT 400 мс, CPU ×6), перехід є, помилок немає`, async ({ browser, browserName }) => {
    test.skip(browserName !== 'chromium', 'уповільнення анімацій і мережі лише через CDP (Chromium)');
    test.setTimeout(90_000);
    const host = await enter(browser, { viewport: VP[w] });
    const guest = await page(browser, { viewport: VP[w] });
    const errors: string[] = [];
    guest.on('pageerror', (e) => errors.push(e.message));
    guest.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await guest.goto('/');
    await painted(guest);
    const cdp = await guest.context().newCDPSession(guest);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 400, downloadThroughput: 400 * 1024 / 8, uploadThroughput: 400 * 1024 / 8 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    await guest.evaluate((u) => location.assign(u), host.url());
    await expect(guest.locator('.door__party')).toContainText('Іван', { timeout: 60_000 });
    await guest.waitForTimeout(1000);
    // без вбудованої згоди тут щоразу «aborted»; «none» буває, коли повільна навігація перевищила ліміт браузера на перехід
    expect(['ready', 'done', 'none']).toContain(await revealed(guest));
    expect(errors).toEqual([]);
  });
}

test('reduced-motion: переходу немає, вхід у кімнату той самий', async ({ browser }) => {
  const host = await enter(browser, { reducedMotion: 'reduce', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  expect(await swapped(host)).toBe('false');
  await expect(host.locator('.mbar .me-btn')).toBeVisible();
});

test('правила з головної відкриваються шторкою поверх сторінки без переходу, обкладинка не накриває «Правила»', async ({ browser }) => {
  const p = await page(browser, { viewport: { width: 1440, height: 900 } });
  await p.goto('/');
  await entered(p);
  await p.fill('#nick', 'Іван');
  await painted(p);
  await p.locator('.gs[data-g="codenames"] .gs-open').click();
  await expect(p.locator('.gbody')).toHaveClass(/is-one/);
  // обкладинка гри (збільшена scale) не накриває «Правила»
  await p.locator('a.hrules').first().click({ trial: true, timeout: 2000 });
  await p.locator('a.hrules').first().click();
  await expect(p.locator('dialog.rs[open]')).toBeVisible();
  expect(new URL(p.url()).pathname).toBe('/');
  await p.keyboard.press('Escape');
  await expect(p.locator('dialog.rs')).toHaveCount(0);
  // поза переходом імен немає: наступний перехід (у кімнату) летить столом, як завжди
  expect(await names(p)).toEqual([]);
});

test('з профілем з головної в кімнату: плита стоїть на місці, поки кімната вантажиться, дошка вилітає з неї; назад дошка летить у плиту', async ({ browser }) => {
  const host = await enter(browser, { viewport: VP[1440] });
  const url = host.url();
  await host.goto('/');
  await expect(host.getByRole('button', { name: 'У кімнату' })).toBeVisible();
  await painted(host);
  // плиту-заступника ставить вбудований скрипт ще до першого кадру кімнати: стежимо від самого початку документа
  await host.addInitScript(() => {
    new MutationObserver(() => {
      const g = document.querySelector<HTMLElement>('.fly-ghost');
      if (g) (self as unknown as { kbGhost?: string }).kbGhost ??= g.style.background;
    }).observe(document, { childList: true, subtree: true });
    // поле лобі: рух, яким воно лягає з плити, записуємо в мить запуску (потім від нього нічого не лишається)
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (kf, o) {
      if (this.classList.contains('board')) (self as unknown as { kbTip?: string }).kbTip ??= JSON.stringify(kf);
      return animate.call(this, kf, o);
    };
  });
  await host.getByRole('button', { name: 'У кімнату' }).click();
  await host.waitForURL(url);
  await expect(host.locator('.launch .band__art .art__vt')).toBeVisible();
  // плита була, кольору плити гри; дошка вилітає з неї (рух translate/scale), запис польоту прибрано
  expect(await host.evaluate(() => (self as unknown as { kbGhost?: string }).kbGhost)).toMatch(/^rgb/);
  expect(await host.evaluate(() => sessionStorage.getItem('kb-fly'))).toBeNull();
  await expect(host.locator('.fly-ghost')).toHaveCount(0, { timeout: 5000 });
  // Кодові імена: плита перекидається в стіл лобі. Поле стартує сторч (0°) непрозорим і лягає; після руху нічого не лишилось
  const tip = await host.evaluate(() => (self as unknown as { kbTip?: string }).kbTip) ?? '';
  expect(tip).toContain('rotateX(0deg)');
  expect(tip).not.toContain('opacity');
  await expect.poll(() => host.locator('.launch .board').evaluate((e) => e.getAnimations({ subtree: true }).length)).toBe(0);
  await expect.poll(() => flying(host), 'на <html> не лишилось руху знімка старої плити').toEqual([]);
  await settled(host);
  expect(await names(host)).toEqual([]);
  // назад: дошка лобі й плита головної під одним ім’ям, перехід парний
  await painted(host);
  await host.evaluate(() => location.assign('/'));
  await host.waitForURL(/\/$/);
  await settled(host);
  expect(await names(host)).toEqual([]);
});
