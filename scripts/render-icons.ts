// Один раз: PNG-іконки з favicon.svg (spec 1.4). Результат комітимо.
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const pub = new URL('../public/', import.meta.url);
const svg = readFileSync(new URL('favicon.svg', pub), 'utf8');
const browser = await chromium.launch();
const page = await browser.newPage();
// apple-touch-icon на папері без прозорих кутів: iOS сам заокруглює і зафарбував би кути чорним
for (const [size, file, bg] of [[32, 'favicon-32.png', ''], [180, 'apple-touch-icon.png', '#F2EBDD']] as const) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0;background:${bg || 'transparent'}">${svg.replace('<svg ', `<svg width="${size}" height="${size}" style="display:block" `)}</body>`);
  await page.screenshot({ path: new URL(file, pub).pathname.replace(/^\/(\w:)/, '$1'), omitBackground: !bg });
  console.log(file, size);
}
await browser.close();
