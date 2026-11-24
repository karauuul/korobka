// Знімки стенда Кодових імен для звірки з agent/design/v6 (room, captain, guesser, room-m, guesser-m).
// Сам піднімає Vite dev на вільному порту й гасить його. Запуск: node agent/scripts/v6-shots.mjs [OUT] [фільтр]
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');
const OUT = resolve(process.argv[2] ?? join(ROOT, 'agent/previews/v6'));
const ONLY = process.argv[3] ?? '';
// [назва файла, фікстура, ширина, висота]
const SHOTS = [
  ['room', 'v6-room', 1440, 900], ['captain', 'v6-captain', 1440, 900], ['guesser', 'v6-guesser', 1440, 900],
  ['room-m', 'v6-room', 390, 844], ['guesser-m', 'v6-guesser', 390, 844],
  ['x-captain-m', 'v6-captain', 390, 844], ['x-room-guest', 'lobby-guest', 1440, 900], ['x-end', 'end', 1440, 900], ['x-end-m', 'end', 390, 844],
  ['x-guesser-1280', 'v6-guesser', 1280, 800], ['x-guesser-1024', 'v6-guesser', 1024, 768], ['x-guesser-320', 'v6-guesser', 320, 640], ['x-room-320', 'v6-room', 320, 700],
  ['x-wide', 'wide', 1440, 900], ['x-wide-m', 'wide', 360, 780], ['x-lobby-full', 'lobby-full', 1440, 900], ['x-lobby-full-m', 'lobby-full', 390, 844],
];

mkdirSync(OUT, { recursive: true });
const server = await createServer({ root: ROOT, logLevel: 'warn', server: { port: 5297, strictPort: false } });
const browser = await chromium.launch();
const errors = [];
try {
  await server.listen();
  const base = server.resolvedUrls.local[0].replace(/\/$/, '');
  for (const [name, f, width, height] of SHOTS.filter((x) => x[0].includes(ONLY))) {
    const phone = width < 768;
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone, reducedMotion: 'reduce' });
    const p = await ctx.newPage();
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    await p.goto(`${base}/src/games/codenames/fixture.html?f=${f}`);
    await p.waitForSelector('.app main');
    await p.evaluate(() => document.fonts.ready);
    if (f === 'v6-captain') {   // композер макета: слово «політ», задумані «небо» і «парашут»
      await p.fill('.cmp__word', 'політ');
      for (const w of ['Небо', 'Парашут']) await p.locator('.tile', { hasText: new RegExp(`^${w}$`, 'i') }).click();
      await p.locator('.cmp__word').focus();
    }
    await p.waitForTimeout(300);
    await p.screenshot({ path: join(OUT, `${name}.png`) });
    await ctx.close();
  }
} finally {
  await browser.close();
  await server.close();
}
console.log(`v6-shots: ${OUT}`);
if (errors.length) console.error(errors.join('\n'));
