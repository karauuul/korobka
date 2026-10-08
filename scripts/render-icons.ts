// Один раз: PNG-іконки й картинка розгортки зі знака «Іскра» (spec v2 3.1, system.md «Знак»). Результат комітимо.
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const pub = new URL('../public/', import.meta.url);
const out = (f: string) => new URL(f, pub).pathname.replace(/^\/(\w:)/, '$1');
const favicon = readFileSync(new URL('favicon.svg', pub), 'utf8');
const spark = favicon.match(/ d="([^"]+)"/)![1];
const unbounded = readFileSync(new URL('fonts/unbounded.v1.woff2', pub)).toString('base64');

// favicon-32 прозорий; apple-touch-icon це іконка застосунку: темний знак на помаранчевій плитці на весь квадрат, кути заокруглює iOS
const appIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#FF6B3D"/>` +
  `<path transform="translate(11.15 11.56) scale(.2011)" fill="#1A0A04" fill-rule="evenodd" d="${spark}"/></svg>`;
// Розгортка 1200×630: локап на тлі сторінки
const og = `<style>@font-face{font-family:U;src:url(data:font/woff2;base64,${unbounded})}
body{margin:0;width:1200px;height:630px;display:grid;place-items:center;background:
radial-gradient(900px 600px at 85% 110%,rgb(255 107 61/.14),transparent 70%),radial-gradient(800px 560px at 0% -10%,rgb(91 130 255/.1),transparent 70%),#0a0a0d}
b{display:flex;align-items:center;gap:${0.34 * 104}px;font:600 104px/1 U;letter-spacing:-.04em;color:#f3f1ec}
svg{width:${1.28 * 104}px;height:${1.28 * 104}px;margin-top:${-0.06 * 104}px}</style>
<b><svg viewBox="0 0 210 210"><path fill="#ff6b3d" fill-rule="evenodd" d="${spark}"/></svg>коробка</b>`;

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [w, h, file, body, transparent] of [
  [32, 32, 'favicon-32.png', favicon, true],
  [180, 180, 'apple-touch-icon.png', appIcon, false],
  [1200, 630, 'og.v3.jpg', og, false],
] as const) {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(body.startsWith('<svg')
    ? `<body style="margin:0;background:transparent">${body.replace('<svg ', `<svg width="${w}" height="${h}" style="display:block" `)}</body>` : body);
  await page.evaluate(() => document.fonts.ready);
  // Розгортка в JPEG: градієнт у PNG важив би понад 100 KB
  await page.screenshot({ path: out(file), omitBackground: transparent, ...(file.endsWith('.jpg') && { type: 'jpeg', quality: 85 }) });
  console.log(file, w, h);
}
await browser.close();
