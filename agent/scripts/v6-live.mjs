// Знімки справжнього застосунку для звірки з agent/design/v6: вхід того, хто повертається (стан макета entry), і кімната до запуску.
// Свій сервер на вільному порту з тимчасовою БД (dist має бути зібраний: npm run build). Запуск: node agent/scripts/v6-live.mjs [OUT]
import { chromium } from '@playwright/test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { start } from '../../src/server/main.ts';

const OUT = resolve(process.argv[2] ?? join(import.meta.dirname, '../previews/v6'));
mkdirSync(OUT, { recursive: true });
const dataDir = mkdtempSync(join(tmpdir(), 'korobka-v6-'));
const srv = await start({ port: 0, dataDir });
const base = `http://127.0.0.1:${srv.port}`;
const browser = await chromium.launch();
const A = (c, s, p = 'solid') => ({ c, s, p });
// люди макета (kit.mjs P)
const P = {
  ivan: ['Іван', A(5, 'leaf')], olya: ['Оля', A(2, 'ring', 'dots')], marko: ['Марко', A(1, 'tri')], denys: ['Денис', A(6, 'plus', 'split')], katia: ['Катя', A(4, 'rhomb', 'stripes')],
  taras: ['Тарас', A(7, 'arch')], lesia: ['Леся', A(3, 'drop')], solia: ['Соля', A(8, 'clover', 'stripes')], yulia: ['Юля', A(1, 'ring', 'split')], ostap: ['Остап', A(6, 'rhomb')],
};
const who = {};
async function person(id, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto(base + '/');
  const [name, avatar] = P[id];
  await page.evaluate(async (b) => { await fetch('/api/profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); }, { name, avatar });
  return (who[id] = { ctx, page });
}
const room = async (id) => (await who[id].page.evaluate(async () => (await (await fetch('/api/rooms', { method: 'POST' })).json()).code));
const enter = async (id, code) => { await who[id].page.goto(`${base}/r/${code}`); await who[id].page.waitForSelector('main.launch, .play main'); };
const shot = async (page, name) => { await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(400); await page.screenshot({ path: join(OUT, `${name}.png`) }); };
try {
  for (const id of Object.keys(P)) await person(id);
  // дві інші кімнати: у першій двоє онлайн, друга порожня
  const c = await room('yulia');
  for (const id of ['yulia', 'ostap', 'ivan']) await enter(id, c);
  await who.ivan.page.waitForTimeout(1200);   // порядок кімнат на вході: за часом останньої зміни
  const b = await room('taras');
  for (const id of ['taras', 'lesia', 'solia', 'ivan']) await enter(id, b);
  // головна кімната: четверо онлайн разом зі мною, Катя відійшла
  for (const id of ['solia', 'yulia', 'ostap']) await who[id].ctx.close();
  await who.ivan.page.waitForTimeout(7000);   // запас присутності минув: ці кімнати більше не змінюються
  const a = await room('ivan');
  for (const id of ['ivan', 'olya', 'marko', 'denys', 'katia']) await enter(id, a);
  await who.ivan.page.waitForFunction(() => document.querySelectorAll('main.launch .place:not(.place--free)').length === 5);
  await who.katia.ctx.close();
  await who.ivan.page.waitForTimeout(6500);   // запас присутності: ті, хто закрив вкладку, стають офлайн
  // кімната до запуску (екрана немає в макетах, для самоперевірки)
  await shot(who.ivan.page, 'x-stage');
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, reducedMotion: 'reduce', storageState: await who.ivan.ctx.storageState() });
  // вхід: Іван повертається
  const entry = await who.ivan.ctx.newPage();
  await entry.goto(base + '/');
  await entry.waitForSelector('#door-back:not([hidden])');
  await shot(entry, 'entry');
  await entry.locator('#me-stage').click();
  await shot(entry, 'x-entry-profile');
  const pe = await phone.newPage();
  await pe.goto(base + '/');
  await shot(pe, 'x-entry-m');
  await pe.screenshot({ path: join(OUT, 'x-entry-m-full.png'), fullPage: true });
  // новачок: перший візит і крок профілю за посиланням
  const fresh = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  const fp = await fresh.newPage();
  await fp.goto(base + '/');
  await shot(fp, 'x-entry-new');
  await fp.goto(`${base}/r/${a}`);
  await fp.waitForSelector('.door');
  await shot(fp, 'x-invite');
  await fp.setViewportSize({ width: 390, height: 844 });
  await shot(fp, 'x-invite-m');
  // кімната на телефоні й панель профілю
  const pr = await phone.newPage();
  await pr.goto(`${base}/r/${a}`);
  await pr.waitForSelector('main.launch');
  await shot(pr, 'x-stage-m');
  await pr.screenshot({ path: join(OUT, 'x-stage-m-full.png'), fullPage: true });
  await who.ivan.page.locator('.me-chip .btn').click();
  await shot(who.ivan.page, 'x-profile');
} finally {
  await browser.close();
  await srv.close?.();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`v6-live: ${OUT}`);
process.exit(0);
