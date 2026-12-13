// Профіль docs/perf.md зі зниженою швидкістю мережі. Вимірюємо перший кадр з потрібним DOM, не load.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Page } from '@playwright/test';
import { launch, pct, table, type Player } from './bench.ts';

const out = process.env.PERF_SHOTS;
const browser = await chromium.launch();
type Bench = { cls: number; frames: number[]; hits: Record<string, number>; start: number; long: number[]; presses: number[] };
declare global { interface Window { bench: Bench } }
const network = { latency: 150, downloadThroughput: 200000, uploadThroughput: 93750 };
const toggle = new Map<Page, (offline: boolean) => Promise<unknown>>();
const dir = mkdtempSync(join(tmpdir(), 'kb-phone-'));
let srv = await launch(dir);

async function phone(user?: Player, trace = false) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  if (user) await ctx.addCookies([{ name: 'sid', value: user.cookie.slice(4), url: srv.url, httpOnly: true }]);
  if (trace && out) await ctx.tracing.start({ screenshots: true, snapshots: true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', err => { throw err; });
  page.on('request', req => assert.equal(new URL(req.url()).origin, srv.url));
  const c = await ctx.newCDPSession(page);
  await c.send('Network.enable');
  toggle.set(page, offline => c.send('Network.emulateNetworkConditions', { ...network, offline }));
  await toggle.get(page)!(false);
  page.once('close', () => toggle.delete(page));
  await c.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.addInitScript(() => {
    const s = window.bench = { cls: 0, frames: [], hits: {}, long: [], start: 0, presses: [] } as Bench;
    new PerformanceObserver(x => {
      for (const e of x.getEntries() as (PerformanceEntry & { hadRecentInput: boolean; value: number })[])
        if (!e.hadRecentInput) s.cls += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
    new PerformanceObserver(x => s.long.push(...x.getEntries().map(e => e.duration))).observe({ type: 'longtask', buffered: true });
    let last = 0;
    const f = (t: number) => {
      if (last && last >= s.start) s.frames.push(t - last);
      last = t;
      for (const q of ['#nick', 'main.launch', '.cn-board .tile', '.spark--load']) {
        if (q in s.hits) continue;
        const el = document.querySelector(q);
        if (el && (q !== '.spark--load' || el.checkVisibility({ opacityProperty: true, visibilityProperty: true }))) s.hits[q] = performance.now();
      }
      requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
    addEventListener('pointerdown', e => {
      const at = performance.now();
      s.hits.tap = performance.timeOrigin + at;
      requestAnimationFrame(() => s.presses.push(performance.now() - at));
    }, true);
  });
  return page;
}
async function measure(page: Page, q: string) {
  await page.waitForFunction(k => k in window.bench.hits, q);
  return page.evaluate(k => {
    const { hits, cls, long } = window.bench;
    const ready = hits[k];
    const responses = [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')] as PerformanceResourceTiming[];
    const n = (rs: PerformanceResourceTiming[]) => rs.reduce((a, x) => a + x.transferSize, 0);
    return { readyMs: Math.round(ready), httpBytes: n(responses.filter(r => r.responseEnd <= ready)), cls, longMs: Math.max(0, ...long), spinner: !!hits['.spark--load'] };
  }, q);
}
async function shot(p: Page, id: string) {
  if (out) await p.screenshot({ path: join(out, id + '.png'), animations: 'disabled' });
}
const totals = (p: Page) => p.evaluate(() => {
  const entries = [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')] as PerformanceResourceTiming[];
  return { cls: window.bench.cls, httpBytes: entries.reduce((n, r) => n + r.transferSize, 0) };
});
async function joins() {
  const { players, link } = await table(srv.url, 4);
  for (const p of players) await p.connect();
  const page = await phone(undefined, true);
  await page.goto(link, { waitUntil: 'commit' });
  const guest = await measure(page, '#nick');
  await shot(page, 'door');
  await page.fill('#nick', 'Оля');
  await page.keyboard.press('Enter');
  const entered = await measure(page, 'main.launch');
  await page.waitForTimeout(1000);
  const guestSettled = await totals(page);
  await shot(page, 'lobby');
  if (out) await page.context().tracing.stop({ path: join(out, 'invite.zip') });
  await page.context().close();
  const returning = await phone(players[0]);
  await returning.goto(link, { waitUntil: 'commit' });
  const cold = await measure(returning, 'main.launch');
  await returning.waitForTimeout(750);
  const settled = await totals(returning);
  if (process.env.WATERFALL) console.error(await returning.evaluate(() => performance.getEntriesByType('resource').map(e => [e.name.split('/').pop(), Math.round(e.startTime), Math.round((e as PerformanceResourceTiming).responseEnd), (e as PerformanceResourceTiming).transferSize])));
  await returning.reload({ waitUntil: 'commit' });
  const warm = await measure(returning, 'main.launch');
  await returning.context().close();
  for (const p of players) p.ws.close();
  return { guest, entered, guestSettled, cold, settled, warm };
}
const reset = (page: Page) => page.evaluate(() => { window.bench.frames = []; window.bench.start = performance.now(); });
async function frames(page: Page) {
  const a = await page.evaluate(() => window.bench.frames);
  return { p95: pct(a), worst: pct(a, 1), slow: a.filter(n => n > 20).length, total: a.length };
}
async function game() {
  const { players, link } = await table(srv.url, 8);
  for (const p of players) await p.connect();
  const host = players[0];
  const a = await phone(host, true);
  await a.goto(link);
  await measure(a, 'main.launch');
  await a.waitForTimeout(600);
  await reset(a);
  await a.getByRole('button', { name: 'Почати', exact: true }).tap();
  const board = await measure(a, '.cn-board .tile');
  const startMs = await a.evaluate(() => Math.round(performance.timeOrigin + window.bench.hits['.cn-board .tile'] - window.bench.hits.tap));
  await a.waitForTimeout(600);
  const transition = await frames(a);
  const side = players.filter(p => p.view.me?.team === host.view.team);
  const cap = side.find(p => p.view.me?.role === 'captain')!, g = side.find(p => p !== cap)!;
  const local = await phone(g), remote = await phone(cap);
  await Promise.all([local.goto(link), remote.goto(link)]);
  await Promise.all([local, remote].map(p => measure(p, '.cn-board .tile')));
  await cap.send({ t: 'game.action', a: { type: 'clue', word: 'тирлимбом', targets: [0], number: 2 } });
  await local.waitForSelector('.clue__word');
  await local.waitForTimeout(750);
  await shot(local, 'guesser');
  await reset(local);
  const lag: number[] = [], mine: number[] = [];
  for (let i = 0; i < 10; i++) {
    const seen = [local, remote].map((p, j) => p.evaluate(([i, j]) => new Promise<number>(resolve => {
      const tile = document.querySelectorAll('.cn-board .tile')[i];
      const obs = new MutationObserver(() => {
        if (j ? tile.querySelector('.marks .av') : tile.matches('.is-mine')) {
          obs.disconnect();
          requestAnimationFrame(() => resolve(performance.timeOrigin + performance.now()));
        }
      });
      obs.observe(tile, { attributes: true, childList: true, subtree: true });
      setTimeout(() => { obs.disconnect(); resolve(0); }, 4000);
    }), [i, j]));
    await local.locator('.cn-board .tile').nth(i).tap();
    const at = await local.evaluate(() => window.bench.hits.tap);
    const [l, r] = await Promise.all(seen);
    assert(l > at && r > at);
    lag.push(r - at); mine.push(l - at);
    await local.waitForTimeout(220);
  }
  const taps = await frames(local);
  const pressed = await local.evaluate(() => window.bench.presses);
  const ws = (p: Page) => new Promise<number>((done, fail) => {
    const timeout = setTimeout(() => fail(new Error('no new snapshot')), 12000);
    p.on('websocket', s => s.on('framereceived', e => {
      if (String(e.payload).includes('"room.state"')) { clearTimeout(timeout); done(performance.now()); }
    }));
  });
  await toggle.get(local)!(true);
  await local.waitForTimeout(1800);
  const resumed = ws(local), online = performance.now();
  await toggle.get(local)!(false);
  const networkMs = Math.round((await resumed) - online);
  assert(networkMs > 0);
  const back = ws(remote);
  const stop = performance.now();
  await srv.stop();
  srv = await launch(dir, srv.port);
  const restartMs = Math.round((await back) - stop);
  await remote.waitForSelector('.cn-board .marks .av');
  await local.waitForSelector('.cn-board .tile.is-mine');
  await local.waitForTimeout(500);
  await shot(local, 'resumed');
  if (out) await a.context().tracing.stop({ path: join(out, 'board.zip') });
  for (const p of [local, remote, a]) await p.context().close();
  return { startMs, board, transition, taps, pressP95: pct(pressed), mineP95: pct(mine), remoteP95: pct(lag), remoteP50: pct(lag, .5), networkMs, restartMs };
}

try {
  for (let i = 0; i < Number(process.env.RUNS ?? 3); i++) {
    const load = process.argv[2] === 'game' ? {} : await joins();
    const play = process.argv[2] === 'join' ? {} : await game();
    console.log(JSON.stringify({ ...load, ...play }));
  }
} finally {
  await browser.close();
  await srv.stop();
  rmSync(dir, { recursive: true, force: true });
}
