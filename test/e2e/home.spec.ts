import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { READY } from '../../src/games/meta.ts';
import { closeContexts, openGame } from './support.ts';
import { world } from './journeys-kit.ts';
import { S } from '../../src/shared/strings/index.ts';
import { table } from '../../scripts/bench.ts';

// Голий `node --test` за замовчуванням бере все з test/**; файл для Playwright, тож раннер Node його пропускає.
if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

// Головна-коробка (agent/design/v7/box): ігри з маніфесту на клапані, світ обраної гри, код кімнати, «Повернутися».
const VP = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 } } as const;
const open = async (browser: Browser, w: 1440 | 390, path = '/') => {
  const p = await (await browser.newContext({ viewport: VP[w], isMobile: w === 390, hasTouch: w === 390 })).newPage();
  await p.goto(path);
  await expect(p.locator('.tab')).toHaveCount(READY.length);
  return p;
};
const box = async (l: Locator) => (await l.boundingBox())!;
/** a цілком усередині b (з півпікселя на округлення). */
const inside = async (a: Locator, b: Locator) => {
  const [x, y] = [await box(a), await box(b)];
  return x.x >= y.x - 0.5 && x.y >= y.y - 0.5 && x.x + x.width <= y.x + y.width + 0.5 && x.y + x.height <= y.y + y.height + 0.5;
};
/** Safari за замовчуванням Tab водить лише по полях; по кнопках і посиланнях Option+Tab (як із «Tab по всіх елементах» у налаштуваннях). */
const tab = (browserName: string) => (browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
const noSideScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test('головна посеред гри: без дошки, чату й опитувань, повтор невдалого boot, за стіл лише з наступним стартом', async ({ browser }) => {
  const w = await world();
  try {
    const { link, players } = await table(w.base, 4);
    for (const p of players) await p.connect();
    const [host, guest] = players;
    await host.send({ t: 'game.action', a: { type: 'start' } });
    await host.send({ t: 'chat.say', text: 'вчора' });
    const page = await browser.newPage({ viewport: VP[390], isMobile: true, hasTouch: true });
    await page.context().addCookies([{ name: 'sid', value: guest.cookie.slice(4), url: w.base, httpOnly: true }]);
    await page.clock.install();
    let boots = 0;
    const frames: string[] = [];
    page.on('websocket', ws => {
      if (ws.url().includes('home=1')) ws.on('framereceived', f => frames.push(String(f.payload)));
    });
    await page.route('**/api/boot', route => ++boots === 2 ? route.fulfill({ status: 503 }) : route.continue());
    await page.goto(w.base);
    await expect(page.locator('#slot')).toHaveClass(/is-room/);
    await expect.poll(() => boots).toBe(1);
    await expect.poll(() => frames.length).toBeGreaterThan(0);   // сокет уже чує кімнату: інакше прокручений годинник застає його ще закритим
    for (let i = 0; i < 3; i++) await page.clock.runFor(10000);
    await host.send({ t: 'chat.say', text: 'сьогодні' });
    await host.send({ t: 'chat.react', e: 0 });
    expect(boots).toBe(1);
    expect(page.url()).toBe(w.base + '/');
    await host.send({ t: 'game.action', a: { type: 'endGame' } });
    await expect.poll(() => boots).toBe(2);
    await page.clock.runFor(11000);
    await expect.poll(() => boots).toBe(3);
    expect(frames.some(f => JSON.parse(f).t === 'home')).toBe(true);
    for (const f of frames) {
      expect(['home', 'welcome', 'hb']).toContain(JSON.parse(f).t);
      expect(f).not.toMatch(/board|targets|secret|вчора|сьогодні/);
    }
    await host.send({ t: 'game.action', a: { type: 'rematch' } });
    await expect(page).toHaveURL(link);
  } finally { await w.close(); }
});

for (const w of [1440, 390] as const) {
  test(`${w}: ігри з маніфесту на клапані, вибір міняє героя й назву, «Створити кімнату» просить нік і відкриває кімнату`, async ({ browser }) => {
    const p = await open(browser, w), vp = VP[w], tab = (g: string) => p.locator(`.tab[data-g="${g}"]`), call = p.locator('#slot .call');
    // новачок одразу бачить усі ігри, назву обраної й головну кнопку, без прокрутки
    for (const l of [...await p.locator('.tab').all(), p.locator('#game-t'), call, p.locator('#nick'), p.locator('.hkeys')]) await expect(l).toBeInViewport({ ratio: 1 });
    await expect(p.locator('#game-t')).toHaveText('Кодові імена');
    await expect(tab('codenames')).toHaveAttribute('aria-checked', 'true');
    expect(await p.evaluate(() => [document.documentElement.scrollWidth <= innerWidth, document.documentElement.scrollHeight <= innerHeight + 1])).toEqual([true, true]);
    if (w === 390) {
      // справжнє поле ніка: палець 44 px, кегль від 16, щоб iOS не наближав
      const nick = p.locator('#nick');
      expect((await nick.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await nick.evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);
      for (const t of await p.locator('.tab').all()) expect((await box(t)).height).toBeGreaterThanOrEqual(44);
    }
    for (const [g, name] of [['detective', 'Змовник'], ['masks', 'Бал масок'], ['whoami', 'Хто я?']] as const) {
      await tab(g).click();
      await expect(p.locator('.hero.is-on')).toHaveAttribute('data-g', g);
      await expect(p.locator('#game-t')).toHaveText(name);
      await expect(p.locator('.hrules')).toHaveAttribute('href', `/rules/${g}`);
      await expect(p.locator('.world')).toHaveCount(1);   // старий світ прибрано, коли новий відкрився
      // герой і назва у вікні, назва не під героєм
      const t = await box(p.locator('#game-t')), h = await box(p.locator('.hero.is-on'));
      expect(t.x >= 0 && t.x + t.width <= vp.width).toBe(true);
      expect(h.x >= -h.width * 0.12 && h.x + h.width <= vp.width + h.width * 0.12, `${g}: герой за краєм`).toBe(true);   // телефон: край плаща чи лупи може зайти за вікно
      if (w === 1440) expect(t.x + t.width <= h.x + 1 || h.x + h.width <= t.x + 1, `${g}: назва під героєм`).toBe(true);
      expect(await noSideScroll(p)).toBe(true);
    }

    // без ніка: поле ніку питає, кімнати немає
    await call.click();
    await expect(p.locator('#me')).toHaveClass(/is-ask/);
    await expect(p.locator('#nick')).toBeFocused();
    await expect(p).toHaveURL(/\/$/);
    await p.locator('#nick').fill('Іван');
    await call.click();
    await p.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
    await expect(p.locator('.app')).toHaveAttribute('data-game', 'whoami');
  });

  test(`${w}: код кімнати в один рядок, помилки «немає» і «закрита», живий код веде в кімнату`, async ({ browser }) => {
    const host = await open(browser, w);
    await host.locator('#nick').fill('Іван');
    await host.getByRole('button', { name: 'Створити кімнату' }).click();
    await host.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
    const id = host.url().split('/r/')[1];
    const code: string = (await (await host.request.get(`/api/boot?room=${id}`)).json()).code, missing = code === '1000' ? '1001' : '1000';

    const p = await open(browser, w);
    const keys = p.locator('.hkey');
    await expect(keys).toHaveCount(4);
    // усі чотири одним знімком: розкладка ще може сідати, і почергові виміри ловили б різні кадри
    const ys = await keys.evaluateAll((ks) => ks.map((k) => Math.round(k.getBoundingClientRect().y)));
    expect(new Set(ys).size).toBe(1);
    expect(await inside(p.locator('.hkeys'), p.locator('#front'))).toBe(true);

    await p.locator('#code').fill(missing);
    await expect(p.locator('#code-l')).toHaveText('Такої кімнати немає');
    await expect(p.locator('#slot')).toHaveClass(/is-err/);
    await expect(p).toHaveURL(/\/$/);
    // набраний код означає «зайти»: кнопка не створює нову кімнату замість чужої, доки цифри в полі
    const slotCall = p.locator('#slot .call');
    await expect(slotCall).toHaveText('Зайти');
    await slotCall.click();
    await expect(p.locator('#code-l')).toHaveText('Такої кімнати немає');
    await expect(p).toHaveURL(/\/$/);
    await p.locator('#code').fill('');
    await expect(slotCall).toHaveText('Створити кімнату');

    const dead = await open(browser, w, `/r/${missing}`);
    await expect(dead).toHaveURL(/\/$/);   // ?gone= прибрано з адреси, щоб оновлення не повторювало помилку
    await expect(dead.locator('#code-l')).toHaveText('Кімната закрита');
    await expect(dead.locator('.hkey b')).toHaveText(missing.split(''));
    await expect(dead.locator('#slot .call')).toHaveText('Створити кімнату');   // у закриту вже не зайти

    // посилання, вставлене в поле, дає код; без ніка спершу нік, а помаранчева кнопка заходить у набрану кімнату, не створює нову
    await p.locator('#code').fill(`http://localhost/r/${id}`);
    await expect(p.locator('#slot .hkey b')).toHaveText(code.split(''));
    await expect(p.locator('#me')).toHaveClass(/is-ask/);
    await p.locator('#nick').press('Escape');
    const call = p.locator('#slot .call');
    await expect(call).toHaveText('Зайти');
    await p.locator('#nick').fill('Оля');
    await call.click();
    await p.waitForURL(new RegExp(`/r/${id}$`));
  });

  test(`${w}: «Повернутися» в кімнату цього вечора, люди з сервера, вихід з головної`, async ({ browser }) => {
    const host = await open(browser, w);
    await host.locator('#nick').fill('Іван');
    await host.getByRole('button', { name: 'Створити кімнату' }).click();
    await host.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
    const id = host.url().split('/r/')[1];
    const code: string = (await (await host.request.get(`/api/boot?room=${id}`)).json()).code;
    const guest = await (await browser.newContext()).newPage();
    await guest.goto(`/r/${id}`);
    await guest.locator('#nick').fill('Оля');
    await guest.locator('#nick').press('Enter');
    await expect(guest.locator('main.launch')).toBeVisible();

    await host.goto('/');
    const slot = host.locator('#slot');
    await expect(slot).toHaveClass(/is-room/);
    await expect(slot.locator('.hkey b')).toHaveText(code.split(''));
    await expect(host.locator('.ps')).toHaveCount(2);
    await expect(host.locator('.ps').nth(1)).toContainText('Оля');
    expect(await noSideScroll(host)).toBe(true);
    // фішки сидять на краю коробки, ніки під ними на клапані
    for (const plate of await host.locator('.ps').all()) expect((await box(plate.locator('.ps-c'))).y).toBeLessThan((await box(plate.locator('.ps-name'))).y);
    // у кімнаті «Грати» каже, скільки людей бракує: Змовнику ще двох, Кодові імена йдуть і вдвох
    await expect(slot.locator('.call')).toHaveText('Грати');
    await openGame(host, 'detective');
    await expect(slot.locator('.call .need')).toHaveText('+2');
    await openGame(host);
    await expect(slot.locator('.call .need')).toHaveCount(0);
    // друг не керує: у нього «У кімнату», і вибору ігор немає
    await guest.goto('/');
    await expect(guest.locator('#slot .call')).toHaveText('У кімнату');
    await expect(guest.locator('.gall, .tab:visible')).toHaveCount(0);

    await slot.locator('.call').click();
    await host.waitForURL(new RegExp(`/r/${id}$`));
    await host.goto('/');
    // вихід без зв’язку: кімната лишається, вихід можна повторити (рев’ю #34)
    // «Вийти» питає вдруге: перший тап лише показує «Так, вийти»
    await host.route('**/api/rooms/*/leave', (r) => r.abort());
    await slot.locator('.leave').click();
    await expect(slot).toHaveClass(/is-leave/);
    await expect(slot.locator('.leave')).toHaveText(/Так, вийти/);
    await host.waitForTimeout(450);
    await slot.locator('.leave').click();
    await expect(slot.locator('#code-l')).toHaveText('Немає зв’язку');
    await expect(slot).toHaveClass(/is-room/);
    await host.unroute('**/api/rooms/*/leave');
    await slot.locator('.leave').dblclick();   // подвійний тап не підтверджує сам себе
    await expect(slot).toHaveClass(/is-leave/);
    await host.waitForTimeout(450);
    await slot.locator('.leave').click();
    await expect(slot).not.toHaveClass(/is-room/);
    await expect(slot.getByRole('button', { name: 'Створити кімнату' })).toBeVisible();
    await expect(host.locator('.ps')).toHaveCount(0);
    await expect(host.locator('#nick')).toHaveValue('Іван');
    expect(await (await host.request.get('/api/boot')).json().then((b) => b.room)).toBeNull();
  });

  test(`${w}: профіль гостя: знак, колір і звук одразу, Escape закриває; вібрація лише на телефоні`, async ({ browser }) => {
    const p = await open(browser, w);
    await p.locator('#nick').fill('Іван');
    const c3 = p.locator('.shuf .av[data-c="3"]');
    await p.locator('.meb').click();
    const sheet = p.getByRole('dialog');
    await expect(sheet).toBeVisible();
    await sheet.locator('[data-k="c"][data-v="3"]').click();
    await expect(c3).toHaveCount(1);
    await sheet.locator('[data-k="s"][data-v="ring"]').click();
    await expect(sheet.locator('[data-k="s"][data-v="ring"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(sheet.locator('#acNick')).toHaveValue('Іван');
    const sound = sheet.getByRole('switch', { name: 'Звук' });
    const was = await sound.getAttribute('aria-checked');
    await sound.click();
    await expect(sound).not.toHaveAttribute('aria-checked', was!);
    // перемикач лише там, де вібрація є: телефон з navigator.vibrate (на iPhone і в WebKit її немає, тож і перемикача)
    const vib = w === 390 && (await p.evaluate(() => 'vibrate' in navigator));
    await expect(sheet.getByRole('switch', { name: 'Вібрація' })).toHaveCount(vib ? 1 : 0);
    await p.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    // профіль збережено на сервері: після перезавантаження той самий
    await expect.poll(async () => (await p.request.get('/api/me')).json().then((m) => m.avatar?.c)).toBe(3);
    await p.reload();
    await expect(c3).toHaveCount(1);
    await expect(p.locator('#nick')).toHaveValue('Іван');
  });
}

// Поле коду у фокусі: натиск «Покликати друзів» знімає фокус, і смуга перемальовується. Текст кнопки той самий, тож вузол лишається,
// інакше WebKit (Safari) не дає click, і кімната не відкривається (рев’ю WebKit)
test('1440: поле коду у фокусі не глушить «Покликати друзів»', async ({ browser }) => {
  // своя адреса: кімната цього тесту не з’їдає ліміт створення (10 за хвилину) у решти паралельних тестів
  const p = await (await browser.newContext({ viewport: VP[1440], extraHTTPHeaders: { 'x-real-ip': '10.79.0.1' } })).newPage();
  await p.goto('/');
  await p.locator('#nick').fill('Іван');
  await p.locator('#code').focus();
  await p.getByRole('button', { name: 'Створити кімнату' }).click();
  await p.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
});

// Аудит фокуса (merged 10.2): Tab по головній, кільце кожної цілі контрастне до тла під ним (≥ 3:1, WCAG 1.4.11), і на світлому клапані
for (const w of [1440, 390] as const) {
  test(`${w}: кільце фокуса видно на кожній цілі головної`, async ({ browser, browserName }) => {
    const ctx = await browser.newContext({ viewport: w === 1440 ? { width: 1440, height: 900 } : { width: 390, height: 844 } });
    await ctx.addInitScript(() => sessionStorage.setItem('kb-in', '1'));
    const page = await ctx.newPage();
    await page.goto('/');
    await page.locator('#nick').waitFor();
    const seen = new Set<string>(), bad: string[] = [];
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press(tab(browserName));
      const f = await page.evaluate(() => {
        const e = document.activeElement as HTMLElement | null;
        if (!e || e === document.body) return null;
        // кільце поля носить його рамка (.fld, .hcode), а не сам input
        const cs = getComputedStyle(e.closest('.fld:has(input:focus), .hcode') ?? e), rgb = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number);
        const lum = ([r, g, b]: number[]) => [r, g, b].map((c) => (c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).reduce((a, c, k) => a + c * [0.2126, 0.7152, 0.0722][k], 0);
        // кільце зовні (offset ≥ 0) лежить на тлі предка: перший непрозорий
        let n: HTMLElement | null = parseFloat(cs.outlineOffset) >= 0 ? e.parentElement : e, bg: number[] | null = null;
        for (; n; n = n.parentElement) { const v = rgb(getComputedStyle(n).backgroundColor); if (v.length === 3 || (v.length === 4 && v[3] > 0.5)) { bg = v; break; } }
        if (e.closest('.desk')) bg = [208, 156, 90];   // коробка намальована SVG, кольору предка немає: найтемніший картон
        const oc = rgb(cs.outlineColor), [a, b] = [lum(oc), bg ? lum(bg) : 0];
        return { key: `${e.className}|${e.getAttribute('aria-label') ?? e.textContent?.trim().slice(0, 20)}`, ring: cs.outlineStyle !== 'none' || cs.boxShadow !== 'none', ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), shadow: cs.boxShadow !== 'none' };
      });
      if (!f) continue;
      if (seen.has(f.key)) break;
      seen.add(f.key);
      if (!f.ring || (!f.shadow && f.ratio < 3)) bad.push(`${f.key}: ${f.ratio.toFixed(2)}`);
    }
    expect(seen.size, `цілей фокуса: ${[...seen].join(', ')}`).toBeGreaterThan(browserName === 'webkit' ? 5 : 7);   // Safari посилань у колі Tab не має
    expect(bad, 'кільце зливається з тлом').toEqual([]);
    await ctx.close();
  });
}

// Кожен розмір вікна, сам і з друзями: усе потрібне у вікні без прокрутки, від 44 px на дотик, підписи й кнопки не лежать одне на одному
test('розміри від 320 до 2560, стоячи й боком: усе на екрані, нічого не накладається', async ({ browser }) => {
  test.setTimeout(90_000);
  const w = await world();
  try {
    const { players } = await table(w.base, 4);
    for (const p of players) await p.connect();
    for (const cookie of ['', players[0].cookie.slice(4)]) {
      const ctx = await browser.newContext({ hasTouch: true });
      if (cookie) await ctx.addCookies([{ name: 'sid', value: cookie, url: w.base, httpOnly: true }]);
      const p = await ctx.newPage();
      await p.emulateMedia({ reducedMotion: 'reduce' });
      await p.goto(w.base);
      await expect(p.locator('#slot')).toHaveClass(cookie ? /is-room/ : /^slot$/);
      for (const [width, height] of [[320, 568], [360, 640], [390, 844], [768, 1024], [667, 375], [740, 360], [844, 390], [1024, 768], [1366, 625], [1440, 900], [2560, 1440]]) {
        await p.setViewportSize({ width, height });
        const at = `${width}x${height}${cookie ? ' у кімнаті' : ''}`;
        await expect.poll(() => p.evaluate(() => {
          document.querySelectorAll('.is-room .hkey b').forEach((e) => { e.textContent = '0'; });   // найширший код: випадковий то вміщався, то ні
          const vis = (s: string) => [...document.querySelectorAll<HTMLElement>(s)].filter((e) => e.getClientRects().length);
          const box = (e: Element) => e.getBoundingClientRect(), name = (e: Element) => `${e.className}${e.id}`, bad: string[] = [];
          const all = vis('.logo, .top-r > *, #game-t, .gm > *, .tab, .ps-c, .shuf, #nick, .hkeys, .copy, .leave, .call');
          for (const e of all) { const r = box(e); if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) bad.push(`${name(e)} за краєм`); }
          for (const e of vis('.tab, .copy, .leave, .call, #nick, .meb')) if (box(e).height < 43.5) bad.push(`${name(e)} ${box(e).height.toFixed(1)}px`);
          const own = vis('.logo, .top-r > *, #game-t, .gm > *, .tab, .shuf, .hkeys, .copy, .leave, .call');
          own.forEach((a, i) => own.slice(i + 1).forEach((b) => { const x = box(a), y = box(b); if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1.5 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 1.5) bad.push(`${name(a)} × ${name(b)}`); }));
          return bad.concat(document.documentElement.scrollWidth > innerWidth ? 'бічна прокрутка' : []);
        }), at).toEqual([]);
      }
      await ctx.close();
    }
  } finally { await w.close(); }
});

for (const w of [1440, 390] as const) test(`${w}: з профілю на приватність і назад`, async ({ browser }) => {
  const p = await open(browser, w);
  await p.locator('.meb').click();
  await p.getByRole('link', { name: S.privacy }).click();
  await expect(p).toHaveURL(/\/privacy$/);
  await expect(p.getByRole('heading', { level: 1 })).toHaveText(S.privacy);
  await expect(p.locator('main')).toContainText('запис ходів');
  await expect(p.locator('main')).toContainText('Копії всієї бази за останні 7 днів');
  expect(await noSideScroll(p)).toBe(true);
  await p.getByRole('link', { name: S.homeAria }).click();
  await expect(p.locator('.tab')).toHaveCount(READY.length);
});
