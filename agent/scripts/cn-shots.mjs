// Знімки стенда Кодових імен (src/games/codenames/fixture.html) для порівняння з agent/design/v2 05, 06, 08.
// Сам піднімає Vite dev і гасить його. Запуск: node agent/scripts/cn-shots.mjs [OUT] [фільтр]  (дефолт agent/previews/w2-cn)
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');
const OUT = resolve(process.argv[2] ?? join(ROOT, 'agent/previews/w2-cn'));
const ONLY = process.argv[3] ?? '';
const FIXTURES = ['lobby-host', 'lobby-guest', 'lobby-one', 'lobby-need', 'lobby-full', 'clue-captain', 'clue-wait', 'guess', 'guess-captain', 'wide', 'end', 'end-guest'];
// як agent/design/shoot.mjs: десктоп DPR 1, телефон DPR 2 з дотиком
const PHONE = { isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const SIZES = [[1440, 900, {}], [390, 844, PHONE], [360, 780, PHONE]];

mkdirSync(OUT, { recursive: true });
const server = await createServer({ root: ROOT, logLevel: 'warn', server: { port: 5291 } });
const browser = await chromium.launch();
const errors = [];
try {
  await server.listen();
  const base = server.resolvedUrls.local[0].replace(/\/$/, '');
  for (const [width, height, opts] of SIZES) {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, ...opts });
    for (const f of FIXTURES.filter((x) => x.includes(ONLY))) {
      const p = await ctx.newPage();
      p.on('console', (m) => { if (m.type() === 'error') errors.push(`${f}@${width}: ${m.text()}`); });
      p.on('pageerror', (e) => errors.push(`${f}@${width}: ${e.message}`));
      await p.goto(`${base}/src/games/codenames/fixture.html?f=${f}`);
      await p.waitForSelector('.app main');
      await p.evaluate(() => document.fonts.ready);
      await p.waitForTimeout(250);
      await p.screenshot({ path: join(OUT, `${f}-${width}x${height}.png`) });
      await p.close();
    }
    await ctx.close();
  }
} finally {
  await browser.close();
  await server.close();
}
console.log(`cn-shots: ${OUT}`);
if (errors.length) console.error(errors.join('\n'));
