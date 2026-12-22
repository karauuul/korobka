import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { closeContexts } from './support.ts';
import { world } from './journeys-kit.ts';
import { table } from '../../scripts/bench.ts';

// Голий `node --test` за замовчуванням бере все з test/**; файл для Playwright, тож раннер Node його пропускає.
if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

// Головна «Друзі на весь зріст» (home-final): ігри з маніфесту, хід у шматочку Кодових імен, код кімнати, «Повернутися».
const VP = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 } } as const;
const open = async (browser: Browser, w: 1440 | 390, path = '/') => {
  const p = await (await browser.newContext({ viewport: VP[w], isMobile: w === 390, hasTouch: w === 390 })).newPage();
  await p.goto(path);
  await expect(p.locator('.gs')).toHaveCount(4);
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

test('головна, сам: знак видно цілим на своїй плиті, а не чорною плямою, зрізаною краєм', async ({ browser }) => {
  const p = await open(browser, 1440);
  for (const [width, height] of [[1024, 768], [1440, 900], [2000, 990]]) {
    await p.setViewportSize({ width, height });
    await expect.poll(() => inside(p.locator('#people .ps-g svg').first(), p.locator('#people .ps').first()), `${width}`).toBe(true);
  }
});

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
  test(`${w}: ігри з маніфесту, хід у шматочку дошки, «Грати з друзями» просить нік і відкриває кімнату`, async ({ browser }) => {
    const p = await open(browser, w);
    // блок ігор поза кімнатою: спершу всі плитками (жодна не вибрана наперед); тап відкриває одну на весь блок, «Усі ігри» назад
    const vis = p.locator('.gs:visible'), det = p.locator('.gs[data-g="detective"]');
    await expect(vis).toHaveCount(4);
    await expect(p.locator('.gbody')).toHaveClass(/is-all/);
    await expect(p.locator('.gs .well:visible, .gs .go:visible')).toHaveCount(0);
    await expect(det.locator('.tag')).toHaveCount(0);
    expect(await noSideScroll(p)).toBe(true);
    if (w === 390) {
      // телефон, сам: справжнє поле ніка (палець 44 px, кегль від 16, щоб iOS не наближав), усі чотири гри цілі на екрані
      const nick = p.locator('#nick');
      expect((await nick.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await nick.evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);
      const g = (await p.locator('.gs').nth(3).boundingBox())!;
      expect(g.y + g.height).toBeLessThanOrEqual(844);
    }
    await det.locator('.gs-open').click();
    await expect(vis).toHaveCount(1);
    await expect(vis.locator('.gs-n')).toHaveText('Змовник');
    await expect(det.locator('.go')).toBeVisible();
    // телефон: розгорнута плитка докручується, «Грати» і назва в кадрі (обхід 06.12: «Грати» стояло під краєм)
    if (w === 390) {
      await expect(det.locator('.go')).toBeInViewport({ ratio: 1 });
      await expect(det.locator('.gs-n')).toBeInViewport({ ratio: 1 });
    }
    // Бал масок: три маски лягають і міняються під столом, коли віконце видно; тап відкриває всі, рівно одна шукана
    await det.locator('.gall').click();
    // плита ще складається, а тап по іншій уже відкриває її: рух нікого не тримає
    await p.locator('.gs[data-g="masks"] .gs-open').click();
    await expect(vis).toHaveCount(1);
    await expect(vis.locator('.gs-n')).toHaveText('Бал масок');
    const mk = p.locator('.gs[data-g="masks"]');
    await mk.locator('.well').scrollIntoViewIfNeeded();
    await expect(mk.locator('.mkc[aria-disabled="false"]')).toHaveCount(3, { timeout: 8000 });
    await mk.locator('.mkc').nth(1).click();
    await expect(mk.locator('.mkc.is-hit')).toHaveCount(1);
    await expect(mk.locator('.mkc.is-out')).toHaveCount(2);
    await expect(mk.locator('.mkc .is-me')).toHaveCount(1);
    await expect(mk.locator('.clue-s .is-on, .clue-s .is-bad')).toHaveCount(1);
    await expect(mk.getByRole('button', { name: 'Грати з друзями' })).toBeVisible();
    await mk.locator('.gall').click();
    await p.locator('.gs[data-g="codenames"] .gs-open').click();
    await expect(vis).toHaveCount(1);
    await expect(vis.locator('.gs-n')).toHaveText('Кодові імена');
    expect(await noSideScroll(p)).toBe(true);

    // хід: дві правильні картки під «Море», фішка на кожній і цілком у віконці; далі заклик грати з друзями
    const cn = p.locator('.gs[data-g="codenames"]'), well = cn.locator('.well');
    await expect(cn.locator('.wcta')).toBeHidden();
    // своє синє слово з іншої підказки не промах: хід триває
    await cn.locator('.w', { hasText: /Лев/i }).click();
    await expect(cn.locator('.clue-s .is-bad')).toHaveCount(0);
    await expect(cn.locator('.wcta')).toBeHidden();
    for (const word of ['Хвиля', 'Якір']) await cn.locator('.w', { hasText: new RegExp(word, 'i') }).click();
    const chips = cn.locator('.w .av');
    await expect(chips).toHaveCount(3);
    await expect(cn.locator('.clue-s .is-on')).toHaveCount(2);
    for (const c of await chips.all()) expect(await inside(c, well)).toBe(true);
    const cta = cn.getByRole('button', { name: 'Грати з друзями' });
    await expect(cta).toBeVisible();
    await expect(cn.locator('.go')).toBeHidden();

    // без ніка: поле ніку питає, кімнати немає
    await cta.click();
    await expect(p.locator('.ps.is-ask')).toHaveCount(1);
    await expect(p).toHaveURL(/\/$/);
    await p.locator('#nick').fill('Іван');
    await cta.click();
    await p.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
    await expect(p.locator('main.launch')).toBeVisible();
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
    expect(await inside(p.locator('.hkeys'), p.locator('#slot'))).toBe(true);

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
    await expect(p.locator('.ps.is-ask')).toHaveCount(1);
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
    for (const plate of await host.locator('.ps').all()) expect(await inside(plate.locator('.ps-g'), plate)).toBe(true);
    // у кімнаті «Грати» каже, скільки людей бракує: Змовнику ще двох, Кодові імена йдуть і вдвох
    await expect(host.locator('.gs[data-g="detective"] .go .need')).toHaveText('+2');
    await expect(host.locator('.gs[data-g="codenames"] .go .need')).toHaveCount(0);

    await slot.getByRole('button', { name: 'У кімнату' }).click();
    await host.waitForURL(new RegExp(`/r/${id}$`));
    await host.goto('/');
    // вихід без зв’язку: кімната лишається, вихід можна повторити (рев’ю #34)
    // «Вийти» питає вдруге: перший тап лише показує «Так, вийти»
    await host.route('**/api/rooms/*/leave', (r) => r.abort());
    await slot.locator('.leave').click();
    await expect(slot).toHaveClass(/is-leave/);
    await expect(slot.locator('.leave')).toHaveText(/Так, вийти/);
    await slot.locator('.leave').click();
    await expect(slot.locator('#code-l')).toHaveText('Немає зв’язку');
    await expect(slot).toHaveClass(/is-room/);
    await host.unroute('**/api/rooms/*/leave');
    await slot.locator('.leave').click();
    await slot.locator('.leave').click();
    await expect(slot).not.toHaveClass(/is-room/);
    await expect(slot.getByRole('button', { name: 'Створити кімнату' })).toBeVisible();
    await expect(host.locator('.ps')).toHaveCount(1);
    expect(await (await host.request.get('/api/boot')).json().then((b) => b.room)).toBeNull();
  });

  test(`${w}: профіль гостя: знак, колір і звук одразу, Escape закриває; вібрація лише на телефоні`, async ({ browser }) => {
    const p = await open(browser, w);
    await p.locator('#nick').fill('Іван');
    const me = p.locator('.ps').first();
    await p.locator('.meb').click();
    const sheet = p.getByRole('dialog');
    await expect(sheet).toBeVisible();
    await sheet.locator('[data-k="c"][data-v="3"]').click();
    await expect(me).toHaveAttribute('data-c', '3');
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
    await expect(p.locator('.ps').first()).toHaveAttribute('data-c', '3');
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

// Аудит фокуса (merged 10.2): Tab по головній, кільце кожної цілі контрастне до тла під ним (≥ 3:1, WCAG 1.4.11), і на світлих плитах людей
for (const w of [1440, 390] as const) {
  test(`${w}: кільце фокуса видно на кожній цілі головної`, async ({ browser, browserName }) => {
    const ctx = await browser.newContext({ viewport: w === 1440 ? { width: 1440, height: 900 } : { width: 390, height: 844 } });
    await ctx.addInitScript(() => sessionStorage.setItem('kb-in', '1'));
    const page = await ctx.newPage();
    await page.goto('/');
    await page.locator('.ps').first().waitFor();
    const seen = new Set<string>(), bad: string[] = [];
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press(tab(browserName));
      const f = await page.evaluate(() => {
        const e = document.activeElement as HTMLElement | null;
        if (!e || e === document.body) return null;
        const cs = getComputedStyle(e), rgb = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number);
        const lum = ([r, g, b]: number[]) => [r, g, b].map((c) => (c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).reduce((a, c, k) => a + c * [0.2126, 0.7152, 0.0722][k], 0);
        // кільце зовні (offset ≥ 0) лежить на тлі предка: перший непрозорий
        let n: HTMLElement | null = parseFloat(cs.outlineOffset) >= 0 ? e.parentElement : e, bg: number[] | null = null;
        for (; n; n = n.parentElement) { const v = rgb(getComputedStyle(n).backgroundColor); if (v.length === 3 || (v.length === 4 && v[3] > 0.5)) { bg = v; break; } }
        const oc = rgb(cs.outlineColor), [a, b] = [lum(oc), bg ? lum(bg) : 0];
        return { key: `${e.className}|${e.getAttribute('aria-label') ?? e.textContent?.trim().slice(0, 20)}`, ring: cs.outlineStyle !== 'none' || cs.boxShadow !== 'none', ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), shadow: cs.boxShadow !== 'none' };
      });
      if (!f) continue;
      if (seen.has(f.key)) break;
      seen.add(f.key);
      if (!f.ring || (!f.shadow && f.ratio < 3)) bad.push(`${f.key}: ${f.ratio.toFixed(2)}`);
    }
    expect(seen.size, 'цілей фокуса').toBeGreaterThan(8);
    expect(bad, 'кільце зливається з тлом').toEqual([]);
    await ctx.close();
  });
}
