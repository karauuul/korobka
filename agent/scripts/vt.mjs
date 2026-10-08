// Кадри переходу лендінг → кімната (cross-document view transition), годинник анімацій уповільнено в 10 разів.
// node agent/scripts/vt.mjs [PORT] [OUT]
import { chromium } from '@playwright/test';
import { mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
const PORT = process.argv[2] ?? '3303';
const OUT = resolve(process.argv[3] ?? 'agent/previews/proto/frames-vt');
rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.addCookies([{ name: 'kb_dealt', value: '1', url: `http://localhost:${PORT}` }]);
const p = await ctx.newPage();
await p.goto(`http://localhost:${PORT}/`);
await p.evaluate(() => document.fonts.ready);
await p.waitForTimeout(2200);
const cdp = await ctx.newCDPSession(p);
await cdp.send('Animation.enable');
await cdp.send('Animation.setPlaybackRate', { playbackRate: 0.1 });
await p.locator('[data-new=detective]').click({ noWaitAfter: true });
const t0 = Date.now();
for (let i = 0; i < 12; i++) {
  await p.screenshot({ path: join(OUT, `${String(i * 300).padStart(4, '0')}.png`), scale: 'css' }).catch(() => {});
  while (Date.now() < t0 + (i + 1) * 300) await p.waitForTimeout(20);
}
await browser.close();
console.log(OUT);
