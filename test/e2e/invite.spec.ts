import { expect, test } from '@playwright/test';
import { table } from '../../scripts/bench.ts';
import { world } from './journeys-kit.ts';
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
