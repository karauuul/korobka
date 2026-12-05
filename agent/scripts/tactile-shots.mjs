// Знімки головної, кімнати й гри для брифу home-tactile. Свій сервер на вільному порту з тимчасовою БД; dist має бути
// зібраний (npm run build). Запуск: node agent/scripts/tactile-shots.mjs <OUT> [фільтр]
// Головна: 6 розмірів × (без кімнати, 0, 1, 2, 3, 5, 8, 12 друзів), довгі ніки, гість (вхід Google увімкнено), «Усі ігри», кожна розкладка блоків з localStorage (kb-lay),
// зіпсований запис, профіль, новачок. Далі кімната (1 і 4 людини), склад команд і дошка Кодових імен.
import { chromium } from '@playwright/test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { start } from '../../src/server/main.ts';

const OUT = resolve(process.argv[2] ?? join(import.meta.dirname, '../previews/tactile'));
const ONLY = process.argv[3] ?? '';
mkdirSync(OUT, { recursive: true });
const dataDir = mkdtempSync(join(tmpdir(), 'korobka-tactile-'));
const srv = await start({ port: 0, dataDir });
const base = `http://127.0.0.1:${srv.port}`;
const browser = await chromium.launch();
const SIZES = { 2000: [2000, 990], 2560: [2560, 1262], 1440: [1440, 900], 1280: [1280, 800], 1024: [1024, 768], 390: [390, 844] };
const NAMES = ['Оля', 'Марко', 'Денис', 'Соломія', 'Тарас', 'Ярина', 'Богдан', 'Леся', 'Назар', 'Христина', 'Остап', 'Мирослава'];
const SH = ['ring', 'tri', 'plus', 'leaf', 'arch', 'drop', 'clover', 'rhomb'], PT = ['dots', 'solid', 'split', 'stripes'], CL = [2, 1, 6, 4, 5, 7, 8, 3];
const IVAN = { name: 'Ivan', avatar: { c: 3, s: 'rhomb', p: 'stripes' } };
const log = [];

const ctxOf = (w, extra = {}) => {
  const [width, height] = SIZES[w];
  return browser.newContext({ viewport: { width, height }, deviceScaleFactor: w === 390 ? 2 : 1, isMobile: w === 390, hasTouch: w === 390, reducedMotion: 'reduce', ...extra });
};
async function person(profile, w = 1440, at = base) {
  const ctx = await ctxOf(w);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => log.push(`[${profile.name}] ${e.message}`));
  await page.goto(at + '/');
  await page.evaluate(async (b) => {
    localStorage.setItem('kb_profile', JSON.stringify(b));
    await fetch('/api/profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  }, profile);
  return { ctx, page };
}
const shot = async (page, name, full = false) => {
  if (ONLY && !name.includes(ONLY)) return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(450);
  await page.screenshot({ path: join(OUT, `${name}.png`), fullPage: full });
};
/** Сторінка Івана потрібного розміру з його сесією (і розкладкою блоків, якщо задана). */
async function view(ivan, w, lay, at = base) {
  const ctx = await ctxOf(w, { storageState: await ivan.ctx.storageState() });
  if (lay !== undefined) await ctx.addInitScript((s) => localStorage.setItem('kb-lay', s), lay);
  const page = await ctx.newPage();
  await page.goto(at + '/');
  await page.waitForSelector('.gs');
  return page;
}
const full = (w) => w === 390 || w === 1024;

try {
  const ivan = await person(IVAN);
  // 1. головна без кімнати на всіх розмірах, профіль, новачок, усі ігри
  for (const w of Object.keys(SIZES).map(Number)) { const p = await view(ivan, w); await shot(p, `home-${w}-solo`, full(w)); await p.context().close(); }
  await ivan.page.goto(base + '/');
  await ivan.page.locator('[data-act="acct"]').click();
  await shot(ivan.page, 'profile-1440');
  await ivan.page.keyboard.press('Escape');
  const fresh = await (await ctxOf(1440)).newPage();
  await fresh.goto(base + '/');
  await shot(fresh, 'home-1440-new');
  await fresh.context().close();
  for (const lay of ['{"side":"l","top":false}', '{"side":"r","top":true}', '{"side":"l","top":true}', 'сміття{']) {
    for (const w of [1440, 390]) { const p = await view(ivan, w, lay); await shot(p, `drag-${w}-solo-${lay.startsWith('{') ? (lay.includes('"l"') ? 'l' : 'r') + (lay.includes('true') ? 't' : 'f') : 'broken'}`, full(w)); await p.context().close(); }
  }

  // 2. кімната: сам, далі друзі заходять по одному; головна знімається на 0, 1, 3, 5, 8 і 12 друзях
  const id = await ivan.page.evaluate(async () => (await (await fetch('/api/rooms', { method: 'POST' })).json()).id);
  await ivan.page.goto(`${base}/r/${id}`);
  await ivan.page.waitForSelector('main');
  await shot(ivan.page, 'room-1440-1');
  const friends = [];
  const homes = async (n) => {
    for (const w of Object.keys(SIZES).map(Number)) { const p = await view(ivan, w); await shot(p, `home-${w}-f${n}`, full(w)); await p.context().close(); }
  };
  await homes(0);
  for (let i = 0; i < 12; i++) {
    const f = await person({ name: NAMES[i], avatar: { c: CL[i % 8], s: SH[i % 8], p: PT[i % 4] } });
    await f.page.goto(`${base}/r/${id}`);
    await f.page.waitForSelector('main');
    friends.push(f);
    if ([1, 2, 3, 5, 8, 12].includes(i + 1)) await homes(i + 1);
    if (i + 1 === 3) {
      // три друзі: усі ігри плитками, кожна розкладка блоків, кімната й гра
      for (const w of [1440, 390]) {
        const p = await view(ivan, w);
        await p.locator('.gs:visible .gall').click();
        await shot(p, `home-${w}-f3-all`, full(w));
        await p.context().close();
        for (const lay of ['{"side":"l","top":false}', '{"side":"r","top":true}', '{"side":"l","top":true}']) {
          const q = await view(ivan, w, lay);
          await shot(q, `drag-${w}-f3-${lay.includes('"l"') ? 'l' : 'r'}${lay.includes('true') ? 't' : 'f'}`, full(w));
          await q.context().close();
        }
      }
      await ivan.page.waitForTimeout(600);
      await shot(ivan.page, 'room-1440-4');
      const ph = await view(ivan, 390);
      await ph.goto(`${base}/r/${id}`);
      await ph.waitForSelector('main');
      await shot(ph, 'room-390-4', true);
      await ph.context().close();
    }
  }
  // 3. гра: нова кімната на чотирьох, хост запускає Кодові імена; дошка на 1440 і 390
  try {
    for (const f of friends) await f.ctx.close();
    const id2 = await ivan.page.evaluate(async () => (await (await fetch('/api/rooms', { method: 'POST' })).json()).id);
    await ivan.page.goto(`${base}/r/${id2}`);
    await ivan.page.waitForSelector('main');
    for (let i = 0; i < 3; i++) {
      const f = await person({ name: NAMES[i], avatar: { c: CL[i], s: SH[i], p: PT[i] } });
      await f.page.goto(`${base}/r/${id2}`);
      await f.page.waitForSelector('main');
    }
    await ivan.page.getByRole('button', { name: 'Почати' }).click({ timeout: 8000 });
    await ivan.page.waitForSelector('.cn-board .tile', { timeout: 8000 });
    await ivan.page.waitForTimeout(1500);
    await shot(ivan.page, 'game-1440-board');
    const ph = await view(ivan, 390);
    await ph.goto(`${base}/r/${id2}`);
    await ph.waitForSelector('.cn-board .tile', { timeout: 8000 });
    await ph.waitForTimeout(1500);
    await shot(ph, 'game-390-board', true);
    await ph.context().close();
  } catch (e) { log.push(`гра: ${e.message.split('\n')[0]}`); }
  // 4. довгі ніки: мій і чотирьох друзів, на 1440, 1024 і 390
  try {
    const LONG = ['Олександра-Марія', 'Нікбезпробілів16', 'Maximilian_Great', 'Ян'];   // межа ніка 16 знаків
    // свій сервер: ліміт нових кімнат з однієї адреси на першому вже вибрано
    const dir3 = mkdtempSync(join(tmpdir(), 'korobka-tactile-l-'));
    const srv3 = await start({ port: 0, dataDir: dir3 });
    const b3 = `http://127.0.0.1:${srv3.port}`;
    const boss = await person({ name: 'Максим Найдовший', avatar: { c: 5, s: 'arch', p: 'dots' } }, 1440, b3);
    const id3 = await boss.page.evaluate(async () => (await (await fetch('/api/rooms', { method: 'POST' })).json()).id);
    await boss.page.goto(`${b3}/r/${id3}`);
    await boss.page.waitForSelector('main');
    let pal = null;
    for (let i = 0; i < LONG.length; i++) {
      const f = await person({ name: LONG[i], avatar: { c: CL[i], s: SH[i], p: PT[i] } }, 1440, b3);
      await f.page.goto(`${b3}/r/${id3}`);
      await f.page.waitForSelector('main');
      pal ??= f;
    }
    for (const w of [1440, 1024, 390]) { const p = await view(boss, w, undefined, b3); await shot(p, `home-${w}-long`, full(w)); await p.context().close(); }
    // очима гостя: «Запускає <довгий нік>» у плиті гри
    for (const w of [1024, 390]) { const p = await view(pal, w, undefined, b3); await shot(p, `home-${w}-long-guest`, full(w)); await p.context().close(); }
    await srv3.close?.();
    rmSync(dir3, { recursive: true, force: true });
  } catch (e) { log.push(`довгі ніки: ${e.message.split('\n')[0]}`); }
  // 5. гість: окремий сервер з увімкненим входом Google (кнопка в шапці й у профілі)
  try {
    const dir2 = mkdtempSync(join(tmpdir(), 'korobka-tactile-g-'));
    const srv2 = await start({ port: 0, dataDir: dir2, google: { clientId: 'x', clientSecret: 'y', authUrl: 'http://127.0.0.1:9/a', tokenUrl: 'http://127.0.0.1:9/t', issuers: ['x'] } });
    const b2 = `http://127.0.0.1:${srv2.port}`;
    for (const w of [1440, 390]) {
      const ctx = await ctxOf(w);
      const page = await ctx.newPage();
      await page.goto(b2 + '/');
      await page.evaluate(async (b) => { localStorage.setItem('kb_profile', JSON.stringify(b)); await fetch('/api/profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); }, IVAN);
      await page.goto(b2 + '/');
      await page.waitForSelector('.gs');
      await shot(page, `home-${w}-guest`, full(w));
      await page.locator('[data-act="acct"]').click();
      await shot(page, `profile-${w}-guest`);
      await ctx.close();
    }
    await srv2.close?.();
    rmSync(dir2, { recursive: true, force: true });
  } catch (e) { log.push(`гість: ${e.message.split('\n')[0]}`); }
} finally {
  await browser.close();
  await srv.close?.();
  rmSync(dataDir, { recursive: true, force: true });
  if (log.length) console.log(log.join('\n'));
  process.exit(0);
}
