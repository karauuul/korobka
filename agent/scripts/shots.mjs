// Скриншоти лендінгу для рев’ю. Сервер піднімаєш сам: npm run build && PORT=3102 node src/server/main.ts
// Запуск: node agent/scripts/shots.mjs [PORT] [OUT]   (або env PORT, OUT; дефолт 3102 і agent/previews/build)
// Пише PNG, кадри відкриття й закриття (frames-open/, frames-close/), metrics.json і console.log з помилками сторінки.
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { boot, renderIndex } from '../../src/server/boot.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const PORT = process.argv[2] ?? process.env.PORT ?? '3102';
const OUT = resolve(process.argv[3] ?? process.env.OUT ?? join(ROOT, 'agent/previews/build'));
const BASE = `http://localhost:${PORT}`;
const DESKTOP = { deviceScaleFactor: 1 };
const PHONE = { isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

mkdirSync(OUT, { recursive: true });
const log = [];
const metrics = {};
const browser = await chromium.launch();

async function page(name, viewport, opts = {}, setup) {
  const ctx = await browser.newContext({ viewport, ...opts, reducedMotion: opts.reducedMotion ?? 'no-preference' });
  if (opts.seen) await ctx.addCookies([{ name: 'kb_seen', value: '1', url: BASE }]);
  const p = await ctx.newPage();
  p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') log.push(`[${name}] ${m.type()}: ${m.text()}`); });
  p.on('pageerror', (e) => log.push(`[${name}] pageerror: ${e.message}`));
  if (setup) await setup(p);
  await p.goto(BASE + (opts.path ?? '/'));
  await p.evaluate(() => document.fonts.ready);
  await settle(p);
  return { ctx, p };
}
const settle = (p) => p.waitForFunction(() => document.getAnimations().length === 0, null, { timeout: 5000 }).catch(() => log.push('settle timeout'));
const shot = (p, name, full = false) => p.screenshot({ path: join(OUT, `${name}.png`), fullPage: full });

/** Геометрія для звірки з spec 2.2 і 2.8, плюс горизонтальний скрол і переповнення вордмарка. */
async function measure(p, name) {
  metrics[name] = await p.evaluate(() => {
    const r = (sel) => { const el = document.querySelector(sel); if (!el) return null; const b = el.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; };
    const word = document.querySelector('.lid__word');
    const hidden = [...document.querySelectorAll('.tile__word, .chit__face, .strip, h1, h2')].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent);
    return {
      lid: r('.lid'), insert: r('.insert'), codeTicket: r('.ticket--code'), backTicket: r('.ticket--back'), msg: r('#msg'),
      word: r('.lid__word'), wordFont: getComputedStyle(word).fontSize, wordFits: word.scrollWidth <= word.clientWidth,
      tag: getComputedStyle(document.querySelector('.lid__tag')).fontSize, art: r('.lid__art'), mark: r('.lid__mark'),
      open: r('#open'), stackWord: getComputedStyle(document.querySelector('.tile__word')).fontSize,
      wellTitle: getComputedStyle(document.querySelector('.well__title')).fontSize, well: r('.well'), newRoom: r('[data-new]'),
      hScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth, overflowing: hidden,
      fonts: [...new Set([...document.querySelectorAll('body *')].filter((el) => el.childNodes.length && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())).map((el) => getComputedStyle(el).fontFamily.split(',')[0]))],
    };
  });
}

async function openLid(p) {
  await p.getByRole('button', { name: 'Відкрити коробку' }).click();
  await p.waitForFunction(() => document.documentElement.dataset.lid === 'open' && document.documentElement.dataset.opening === undefined);
  await settle(p);
}

// 1. Десктоп 1440×900: закрито (свіжий візит, після інтро), відкрито
{
  const { ctx, p } = await page('1440-closed', { width: 1440, height: 900 }, DESKTOP);
  await shot(p, 'desktop-1440-closed'); await measure(p, 'desktop-1440-closed');
  await openLid(p);
  await shot(p, 'desktop-1440-open'); await measure(p, 'desktop-1440-open');
  await shot(p, 'desktop-1440-open-full', true);
  await ctx.close();
}
// 2. Десктоп 1366×768 закрито
{
  const { ctx, p } = await page('1366-closed', { width: 1366, height: 768 }, DESKTOP);
  await shot(p, 'desktop-1366-closed'); await measure(p, 'desktop-1366-closed');
  await ctx.close();
}
// 3. Телефони: 375×667 закрито й відкрито, 375×553 (svh Safari), 320×568 відкрито, 360 і 390 відкрито
for (const [w, h, states] of [[375, 667, ['closed', 'open']], [375, 553, ['closed']], [320, 568, ['closed', 'open']], [360, 780, ['open']], [390, 844, ['open']]]) {
  const { ctx, p } = await page(`${w}x${h}`, { width: w, height: h }, PHONE);
  if (states.includes('closed')) { await shot(p, `mobile-${w}x${h}-closed`); await measure(p, `mobile-${w}x${h}-closed`); }
  if (states.includes('open')) {
    await openLid(p);
    await shot(p, `mobile-${w}x${h}-open`); await measure(p, `mobile-${w}x${h}-open`);
    await shot(p, `mobile-${w}x${h}-open-full`, true);
  }
  await ctx.close();
}
// 3б. Телефон у ландшафті 812×375 і фокус з клавіатури на «Відкрити»
{
  const { ctx, p } = await page('landscape', { width: 812, height: 375 }, PHONE);
  await shot(p, 'mobile-812x375-closed'); await measure(p, 'mobile-812x375-closed');
  await openLid(p);
  await shot(p, 'mobile-812x375-open');
  await ctx.close();
}
{
  const { ctx, p } = await page('focus', { width: 1440, height: 900 }, DESKTOP);
  await p.keyboard.press('Tab');
  await shot(p, 'desktop-1440-focus-open');
  await ctx.close();
}
// 4. Кадри відкриття й закриття: годинник анімацій уповільнено в 10 разів, кадр кожні ~100 мс часу анімації
{
  const { ctx, p } = await page('frames', { width: 1440, height: 900 }, DESKTOP);
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Animation.enable');
  for (const kind of ['open', 'close']) {
    const dir = join(OUT, `frames-${kind}`);
    rmSync(dir, { recursive: true, force: true }); mkdirSync(dir);
    await cdp.send('Animation.setPlaybackRate', { playbackRate: 0.1 });
    const t0 = Date.now();
    await (kind === 'open' ? p.locator('#open') : p.locator('#close')).click({ noWaitAfter: true });
    for (let i = 0; i <= 10; i++) {
      await p.screenshot({ path: join(dir, `${String(i * 100).padStart(4, '0')}ms.png`), scale: 'css' });
      const next = t0 + (i + 1) * 1000;
      while (Date.now() < next) await p.waitForTimeout(20);
    }
    await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 });
    await settle(p); await p.waitForTimeout(400);
  }
  await ctx.close();
}
// 5. Повторний візит (kb_seen): одразу відкрита коробка; і стани квитка
{
  const { ctx, p } = await page('seen', { width: 1440, height: 900 }, { ...DESKTOP, seen: true });
  await shot(p, 'desktop-1440-repeat'); await measure(p, 'desktop-1440-repeat');
  await p.locator('#code').fill('0000'); await p.waitForTimeout(600);
  await shot(p, 'desktop-1440-code-404');
  await ctx.close();
}
{
  const { ctx, p } = await page('gone', { width: 375, height: 667 }, { ...PHONE, path: '/?gone=9999' });
  await shot(p, 'mobile-375-gone');
  await ctx.close();
}
// 6. Квиток повернення: та сама renderIndex сервера з вигаданим lastRoom
for (const [name, viewport, opts] of [['desktop-1440-back', { width: 1440, height: 900 }, DESKTOP], ['mobile-375-back', { width: 375, height: 667 }, PHONE]]) {
  const html = readFileSync(join(ROOT, 'dist/index.html'), 'utf8');
  const { ctx, p } = await page(name, viewport, opts, (pg) => pg.route(BASE + '/', (route) => route.fulfill({
    contentType: 'text/html; charset=utf-8', body: renderIndex(html, '', { ...boot(), lastRoom: { code: '4821', game: 'codenames', count: 3 } }),
  })));
  await shot(p, name); await measure(p, name);
  await ctx.close();
}
// 7. Reduced motion: відкриття має закінчитися за ≤ 150 мс
{
  const { ctx, p } = await page('reduced', { width: 1440, height: 900 }, { ...DESKTOP, reducedMotion: 'reduce' });
  const ms = await p.evaluate(async () => {
    const t = performance.now(); document.getElementById('open').click();
    await Promise.all(document.getAnimations().map((a) => a.finished));
    return Math.round(performance.now() - t);
  });
  metrics.reducedOpenMs = ms;
  await ctx.close();
}

await browser.close();
writeFileSync(join(OUT, 'metrics.json'), JSON.stringify(metrics, null, 2));
writeFileSync(join(OUT, 'console.log'), log.join('\n') + '\n');
console.log(`shots: ${OUT}\nconsole: ${log.length ? log.join('\n') : 'чисто'}`);
