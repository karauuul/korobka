import { expect, test } from '@playwright/test';
import { table } from '../../scripts/bench.ts';
import { GAME_IDS } from '../../src/games/meta.ts';
import { makeRoom, person, world } from './journeys-kit.ts';
import { closeContexts } from './support.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

test('запрошення без профілю не займає місця, для української рівно два менші локальні шрифти', async ({ page }) => {
  const w = await world();
  try {
    const { link } = await table(w.base, 1);
    const sockets: string[] = [], fonts: string[] = [];
    page.on('websocket', ws => sockets.push(ws.url()));
    page.on('response', r => { if (r.url().endsWith('.woff2')) fonts.push(r.url()); });
    await page.goto(link);
    await expect(page.locator('#nick')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect(sockets).toHaveLength(0);
    expect(fonts).toHaveLength(2);
    for (const url of fonts) {
      expect(new URL(url).origin).toBe(w.base);
      expect(url).toMatch(/-uk-.*\.woff2$/);
    }
    // Поза першим набором завантажується саме локальний оригінал.
    await page.evaluate(async () => { await document.fonts.load('600 16px Onest', 'Å'); });
    expect(fonts).toContain(w.base + '/fonts/onest.v1.woff2');
    await page.locator('#nick').fill('Іван');
    await page.locator('#nick').press('Enter');
    await expect(page.locator('main.launch')).toBeVisible();
    expect(sockets).toHaveLength(1);
  } finally { await w.close(); }
});

// Стилі гри вантажаться наперед і на запрошенні: жоден її клас не сміє зачепити сторінку (у Бала масок поле ніка ховалося під плитками)
test('телефон, запрошення в кімнату кожної гри: поле ніка видно й натискається', async ({ browser }) => {
  const w = await world();
  try {
    const host = await person(browser, w, 'Іван'), left: number[] = [], looks = new Set<string>(), skies = new Set<string>();
    for (const game of GAME_IDS) {
      const id = await makeRoom(w, host, game), ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }), page = await ctx.newPage();
      await page.goto(`${w.base}/r/${id}`, { waitUntil: 'networkidle' });
      await page.locator('#nick').click({ timeout: 3000 });
      // за коробкою герой і небо саме цієї гри, а «Увійти» в кадрі без прокрутки
      await expect(page.locator('.door__hero')).toBeInViewport();
      looks.add(await page.locator('.door__hero svg').innerHTML());
      skies.add((await page.locator('meta[name=theme-color]').getAttribute('content'))!);
      await expect(page.locator('.dock__in button')).toBeInViewport({ ratio: 1 });
      left.push((await page.locator('#nick').boundingBox())!.x);
      await ctx.close();
    }
    expect([looks.size, skies.size]).toEqual([GAME_IDS.length, GAME_IDS.length]);
    expect(new Set(left).size, 'край сторінки той самий').toBe(1);
  } finally { await w.close(); }
});

test('зміна капітана під час завантаження: один сокет, перший кадр уже без ключа', async ({ browser }) => {
  const w = await world();
  let release!: () => void;
  const gate = new Promise<void>(done => { release = done; });
  try {
    const { link, players } = await table(w.base, 8);
    for (const p of players) await p.connect();
    const host = players[0];
    await host.send({ t: 'game.action', a: { type: 'start' } });
    await Promise.all(players.map(p => p.until(() => p.view.phase === 'clue')));
    const team = host.view.team, side = players.filter(p => p.view.me?.team === team);
    const cap = side.find(p => p.view.me!.role === 'captain')!, sub = side.find(p => p !== cap)!;
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await page.context().addCookies([{ name: 'sid', value: cap.cookie.slice(4), httpOnly: true, url: w.base }]);
    await page.route(/\/assets\/room-[^/]+\.js$/, async route => { await gate; await route.continue(); });
    let sockets = 0;
    const types: string[] = [];
    page.on('websocket', ws => {
      sockets++;
      ws.on('framereceived', f => types.push(JSON.parse(String(f.payload)).t));
    });
    await page.addInitScript(() => {
      new MutationObserver(() => {
        if (document.querySelector('.cn-board .tile[class*="k-"]')) document.documentElement.dataset.stale = '1';
      }).observe(document, { childList: true, subtree: true });
    });
    await page.goto(link, { waitUntil: 'commit' });
    await expect.poll(() => types).toContain('room.state');
    await expect(page.locator('.cn-board')).toHaveCount(0);
    await host.send({ t: 'game.action', a: { type: 'setRole', player: sub.me, role: 'captain', team } });
    await expect.poll(() => types).toContain('d');
    release();
    await expect(page.locator('.cn-board .tile')).toHaveCount(25);
    await expect(page.locator('html')).not.toHaveAttribute('data-stale', '1');
    expect(await page.evaluate(() => 'kbSocket' in window)).toBe(false);
    expect(sockets).toBe(1);
  } finally { release(); await w.close(); }
});

test('сторінка без модуля відпускає ранній сокет, пізній запуск отримує свіжу кімнату', async ({ page }) => {
  const w = await world();
  let release!: () => void;
  const gate = new Promise<void>(done => { release = done; });
  try {
    const { link, players } = await table(w.base, 4);
    for (const p of players) await p.connect();
    await page.context().addCookies([{ name: 'sid', value: players[0].cookie.slice(4), httpOnly: true, url: w.base }]);
    await page.clock.install();
    await page.route(/\/assets\/room-[^/]+\.js$/, async route => { await gate; await route.continue(); });
    let opens = 0, closed = 0;
    page.on('websocket', ws => { opens++; ws.on('close', () => { closed++; }); });
    await page.goto(link, { waitUntil: 'commit' });
    await expect.poll(() => opens).toBe(1);
    await page.clock.runFor(8200);
    await expect.poll(() => closed).toBe(1);
    await players[0].send({ t: 'game.action', a: { type: 'start' } });
    release();
    await expect(page.locator('.cn-board .tile')).toHaveCount(25);
    expect(opens).toBe(2);
  } finally { release(); await w.close(); }
});

test('нік і вибір фішки доступні до React, зміна ширини не губить введене, подвійний Enter зберігає один раз', async ({ page }) => {
  const w = await world();
  let release!: () => void;
  const gate = new Promise<void>(done => { release = done; });
  try {
    const { link, players } = await table(w.base, 4);
    for (const player of players) await player.connect();
    let blocked = 0, posts = 0;
    await page.route(/\/assets\/main-[^/]+\.js$/, async r => { blocked++; await gate; await r.continue(); });
    page.on('request', r => { if (r.url().endsWith('/api/profile') && r.method() === 'POST') posts++; });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(link, { waitUntil: 'commit' });
    await page.fill('#nick', 'Ярина');
    await expect.poll(() => blocked).toBeGreaterThan(0);
    await page.locator('.maker .swatch[data-c="6"]').click();
    await page.locator('.maker .opt:has([data-shape="arch"])').click();
    await page.locator('.maker .opt:has([data-pat="dots"])').click();
    await expect(page.locator('.maker [aria-pressed=true]')).toHaveCount(3);
    await expect(page.locator('.door__mine .av')).toHaveAttribute('data-c', '6');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.dock__in button')).toBeVisible();
    await expect(page.locator('#nick')).toHaveValue('Ярина');
    const saved = page.waitForResponse(r => r.url().endsWith('/api/profile') && r.status() === 200);
    await page.locator('#nick').press('Enter');
    await page.locator('#nick').press('Enter');
    expect((await (await saved).json()).me).toMatchObject({ name: 'Ярина', avatar: { c: 6, s: 'arch', p: 'dots' } });
    await expect(page.locator('main.launch')).toHaveCount(0);
    release();
    await expect(page.locator('main.launch')).toContainText('Ярина');
    expect(posts).toBe(1);
  } finally { release(); await w.close(); }
});

test('зрив завантаження столу не губить збережений профіль і не зациклює вхід', async ({ page }) => {
  const w = await world();
  try {
    const { link } = await table(w.base, 1);
    let reloads = 0, posts = 0;
    page.on('request', r => {
      if (r.url() === link && r.isNavigationRequest()) reloads++;
      if (r.url().endsWith('/api/profile') && r.method() === 'POST') posts++;
    });
    const chunk = /\/assets\/main-[^/]+\.js$/;
    await page.route(chunk, r => r.abort());
    await page.goto(link);
    await page.fill('#nick', 'Оля');
    await page.locator('#nick').press('Enter');
    const again = page.getByRole('button', { name: 'Спробувати ще раз' });
    await expect(again).toBeVisible();
    expect(reloads).toBe(2);
    await page.unroute(chunk);
    await again.click();
    await expect(page.locator('main.launch')).toContainText('Оля');
    expect(posts).toBe(1);
    expect(reloads).toBe(3);
  } finally { await w.close(); }
});

test('телефон, клавіатура і беззвучний режим, після невдалого запису нік можна виправити', async ({ browser }) => {
  const w = await world();
  try {
    const { link } = await table(w.base, 1);
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const audio: string[] = [];
    page.on('request', r => { if (r.url().endsWith('.m4a')) audio.push(r.url()); });
    await page.addInitScript(() => localStorage.setItem('kb_sound', 'off'));
    await page.route('**/api/profile', r => r.fulfill({ status: 503 }), { times: 1 });
    await page.goto(link);
    await page.locator('#nick').tap();
    await page.locator('#nick').fill('Яра');
    // CDP не викликає системної клавіатури. Моделюємо її розмір і скрол Safari.
    for (const [height, top] of [[500, 0], [460, 80], [844, 0]]) {
      await page.evaluate(([height, top]) => {
        const vv = visualViewport!;
        Object.defineProperties(vv, { height: { value: height, configurable: true }, offsetTop: { value: top, configurable: true } });
        vv.dispatchEvent(new Event('resize'));
        vv.dispatchEvent(new Event('scroll'));
      }, [height, top]);
      const bottom = await page.locator('.dock__in button').evaluate(b => b.getBoundingClientRect().bottom);
      expect(bottom).toBeLessThanOrEqual(height + top);
      expect(bottom).toBeGreaterThan(height + top - 40);
    }
    await page.locator('.dock__in button').tap();
    await expect(page.locator('.door__msg')).not.toBeEmpty();
    await expect(page.locator('#nick')).toHaveValue('Яра');
    await page.locator('#nick').fill('Ярина');
    await page.locator('.dock__in button').tap();
    await expect(page.locator('main.launch')).toContainText('Ярина');
    expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--kb'))).toBe('');
    expect(audio).toHaveLength(0);
  } finally { await w.close(); }
});
