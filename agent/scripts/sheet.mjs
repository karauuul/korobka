// Контактний аркуш кадрів: node agent/scripts/sheet.mjs <тека з PNG> <out.png> [колонок]
import { chromium } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, out, cols = '4'] = process.argv.slice(2);
const files = readdirSync(dir).filter((f) => f.endsWith('.png')).sort();
const cells = files.map((f) => `<figure><img src="data:image/png;base64,${readFileSync(join(dir, f)).toString('base64')}"><figcaption>${f.replace('.png', '')}</figcaption></figure>`).join('');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
await page.setContent(`<style>body{margin:0;background:#222;display:grid;grid-template-columns:repeat(${cols},1fr);gap:6px;padding:6px;font:14px sans-serif;color:#ddd}
figure{margin:0}img{display:block;width:100%}figcaption{padding:2px 0}</style>${cells}`);
await page.screenshot({ path: out, fullPage: true });
await browser.close();
console.log(out, files.length, 'кадрів');
