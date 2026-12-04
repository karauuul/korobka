// Знімки головної й кімнати для брифу home-tactile (до й після). Свій сервер на вільному порту з тимчасовою БД; dist має бути
// зібраний (npm run build). Запуск: node agent/scripts/tactile-shots.mjs <OUT> <префікс> [фільтр]
import { chromium } from '@playwright/test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { start } from '../../src/server/main.ts';

const OUT = resolve(process.argv[2] ?? join(import.meta.dirname, '../previews/tactile'));
const PRE = process.argv[3] ?? 'after';
const ONLY = process.argv[4] ?? '';
mkdirSync(OUT, { recursive: true });
const dataDir = mkdtempSync(join(tmpdir(), 'korobka-tactile-'));
const srv = await start({ port: 0, dataDir });
const base = `http://127.0.0.1:${srv.port}`;
const browser = await chromium.launch();
const A = (c, s, p = 'solid') => ({ c, s, p });
const P = { ivan: ['Ivan', A(3, 'rhomb', 'stripes')], olya: ['Оля', A(2, 'ring', 'dots')], marko: ['Марко', A(1, 'tri')], denys: ['Денис', A(6, 'plus', 'split')] };
const SIZES = { 1440: [1440, 900], 1280: [1280, 800], 1024: [1024, 768], 390: [390, 844], 2000: [2000, 989], 2560: [2560, 1262] };
const log = [];

async function person(id, w = 1440) {
  const [width, height] = SIZES[w];
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: w === 390 ? 2 : 1, isMobile: w === 390, hasTouch: w === 390, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => log.push(`[${id}] ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') log.push(`[${id}] ${m.text()}`); });
  await page.goto(base + '/');
  const [name, avatar] = P[id];
  await page.evaluate(async (b) => {
    localStorage.setItem('kb_profile', JSON.stringify(b));
    await fetch('/api/profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  }, { name, avatar });
  return { ctx, page };
}
const shot = async (page, name, full = false) => {
  if (ONLY && !name.includes(ONLY)) return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, `${PRE}-${name}.png`), fullPage: full });
};
const at = async (page, w) => { const [width, height] = SIZES[w]; await page.setViewportSize({ width, height }); await page.waitForTimeout(250); };

try {
  // 1. головна, сам (стан зі знімка власника)
  const ivan = await person('ivan');
  for (const w of [2560, 2000, 1440, 1280, 1024]) { await at(ivan.page, w); await ivan.page.goto(base + '/'); await shot(ivan.page, `home-${w}`, w === 1024); }
  await at(ivan.page, 1440);
  await ivan.page.goto(base + '/');
  await ivan.page.locator('[data-act="acct"]').click();
  await shot(ivan.page, 'profile-1440');
  await ivan.page.keyboard.press('Escape');
  const ph = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion: 'reduce', storageState: await ivan.ctx.storageState() });
  const pp = await ph.newPage();
  await pp.goto(base + '/');
  await shot(pp, 'home-390', true);
  // новачок без ніка
  const fresh = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const fp = await fresh.newPage();
  await fp.goto(base + '/');
  await fp.evaluate(() => localStorage.setItem('kb_profile', JSON.stringify({ name: '', avatar: { c: 5, s: 'leaf', p: 'solid' } })));
  await fp.goto(base + '/');
  await shot(fp, 'home-new-1440');

  // 2. кімната: лобі
  const id = await ivan.page.evaluate(async () => (await (await fetch('/api/rooms', { method: 'POST' })).json()).id);
  await ivan.page.goto(`${base}/r/${id}`);
  await ivan.page.waitForSelector('main');
  await shot(ivan.page, 'room-1-1440');
  const others = [];
  for (const k of ['olya', 'marko', 'denys']) { const o = await person(k); await o.page.goto(`${base}/r/${id}`); await o.page.waitForSelector('main'); others.push(o); }
  await ivan.page.waitForTimeout(800);
  await shot(ivan.page, 'room-4-1440');
  await pp.goto(`${base}/r/${id}`);
  await pp.waitForSelector('main');
  await shot(pp, 'room-4-390', true);

  // 3. головна з друзями в кімнаті
  const home = await ivan.ctx.newPage();
  for (const w of [1440, 1280, 1024]) { await at(home, w); await home.goto(base + '/'); await shot(home, `home-room-${w}`, w === 1024); }
  await pp.goto(base + '/');
  await shot(pp, 'home-room-390', true);
} finally {
  await browser.close();
  await srv.close?.();
  rmSync(dataDir, { recursive: true, force: true });
  if (log.length) console.log(log.join('\n'));
  process.exit(0);
}
