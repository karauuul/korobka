// node shoot.mjs <dir> <name[@WxH],...>  -> <dir>/<name>.png (default 1440x900; mobile sizes get DPR 2)
import { chromium } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const dir = process.argv[2];
const b = await chromium.launch();
for (const spec of (process.argv[3] || '').split(',').filter(Boolean)) {
  const [name, size = '1440x900'] = spec.split('@');
  const [width, height] = size.split('x').map(Number);
  const mobile = width < 768;
  const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
  await p.goto(pathToFileURL(path.join(dir, name + '.html')).href, { waitUntil: 'networkidle' });
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: path.join(dir, name + '.png') });
  await p.close();
}
await b.close();
