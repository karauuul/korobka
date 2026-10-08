// Скриншоти «Стола» для рев’ю. Сервер піднімаєш сам: npm run build && PORT=3303 node src/server/main.ts
// Запуск: node agent/scripts/shots.mjs [PORT] [OUT] [фільтр]   (дефолт 3303 і agent/previews/redesign-final; фільтр: підрядок назви кадру)
// Пише PNG, кадри інтро (frames-intro/), metrics.json (скрол, найменша ціль тапу, чи центр кожної цілі влучає в неї саму, зсув лампи) і console.log.
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { boot, renderIndex } from '../../src/server/boot.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const PORT = process.argv[2] ?? process.env.PORT ?? '3303';
const OUT = resolve(process.argv[3] ?? process.env.OUT ?? join(ROOT, 'agent/previews/redesign-final'));
const ONLY = process.argv[4] ?? '';
const BASE = `http://localhost:${PORT}`;
const DESKTOP = { deviceScaleFactor: 1 };
const PHONE = { isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

mkdirSync(OUT, { recursive: true });
const log = [];
const metrics = {};
const browser = await chromium.launch();
const want = (name) => !ONLY || name.includes(ONLY);

async function page(name, viewport, opts = {}, setup) {
  const ctx = await browser.newContext({ viewport, ...opts, reducedMotion: opts.reducedMotion ?? 'no-preference' });
  if (!opts.intro) await ctx.addCookies([{ name: 'kb_dealt', value: '1', url: BASE }]);
  const p = await ctx.newPage();
  p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') log.push(`[${name}] ${m.type()}: ${m.text()}`); });
  p.on('pageerror', (e) => log.push(`[${name}] pageerror: ${e.message}`));
  if (setup) await setup(p);
  await p.goto(BASE + (opts.path ?? '/'));
  await p.evaluate(() => document.fonts.ready);
  await settle(p);
  return { ctx, p };
}
const settle = async (p) => {
  await p.waitForFunction(() => document.getAnimations().length === 0, null, { timeout: 5000 }).catch(() => log.push('settle timeout'));
  await p.waitForTimeout(2100); // маятник лампи і пружина
};
const shot = (p, name) => p.screenshot({ path: join(OUT, `${name}.png`) });

/** Горизонтальний скрол, найменша ціль тапу, чи цілі тапу не перекриваються, і які шрифти малюють текст. */
async function measure(p, name) {
  metrics[name] = await p.evaluate(() => {
    const targets = [...document.querySelectorAll('button:not([hidden]), a[href]:not([hidden]), input')].filter((el) => el.getClientRects().length && !el.closest('[hidden]'));
    const sizes = targets.map((el) => { const r = el.getBoundingClientRect(); return { id: el.id || el.className || el.tagName, w: Math.round(r.width), h: Math.round(r.height) }; });
    const small = sizes.filter((s) => s.w < 44 || s.h < 44);
    // Сітка 8 px: кожна точка влучає не більше ніж в одну ціль (найвищу), рахуємо, скільки точок кожна ціль перехоплює
    const hits = {};
    for (let y = 4; y < innerHeight; y += 8) for (let x = 4; x < innerWidth; x += 8) {
      const el = document.elementFromPoint(x, y)?.closest('button, a[href], input');
      if (el) { const k = el.getAttribute('aria-label') ?? el.id; hits[k] = (hits[k] ?? 0) + 1; }
    }
    const texts = [...document.querySelectorAll('body *')].filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
    // Точкові перевірки: центр наліпки й край предмета влучають у свою кнопку гри, центр фішки правил у себе
    const at = (x, y) => document.elementFromPoint(x, y)?.closest('[data-new], .rules, a[href], button, input');
    const name = (el) => el?.getAttribute('aria-label')?.split(',')[0] ?? el?.id ?? 'стіл';
    const probes = [];
    for (const g of document.querySelectorAll('.game:has([data-new])')) {
      const own = g.querySelector('[data-new]');
      const pts = { sticker: g.querySelector('.sticker'), rules: g.querySelector('.rules'), object: g.querySelector('.stack, .fan') };
      for (const [k, el] of Object.entries(pts)) {
        const r = el.getBoundingClientRect();
        const spots = k === 'object' ? [[r.left + 4, r.top + r.height / 2], [r.right - 4, r.top + r.height / 2], [r.left + r.width / 2, r.top + 4]] : [[r.left + r.width / 2, r.top + r.height / 2]];
        for (const [x, y] of spots) {
          const hit = at(x, y), want = k === 'rules' ? el : own;
          if (hit !== want) probes.push(`${g.dataset.game} ${k} @${Math.round(x)},${Math.round(y)} → ${name(hit)}`);
        }
      }
    }
    // Центр кожної цілі влучає в неї саму: жоден інтерактивний предмет не лежить на чужій цілі
    const covered = targets.filter((el) => {
      // центр видимої частини: кришка-посилання в кімнаті на телефоні обрізана верхнім краєм екрана
      const r = el.getBoundingClientRect(), top = Math.max(0, r.top), bottom = Math.min(innerHeight, r.bottom), left = Math.max(0, r.left), right = Math.min(innerWidth, r.right);
      const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2)?.closest('button, a[href], input');
      return hit !== el;
    }).map((el) => el.getAttribute('aria-label') ?? el.id);
    return {
      probes, covered,
      hScroll: document.documentElement.scrollWidth > innerWidth, vScroll: document.documentElement.scrollHeight > innerHeight,
      small, hits,
      visibleText: [...new Set(texts.filter((el) => !el.closest('.sr-only, [aria-hidden=true] text, clipPath')).map((el) => el.textContent.trim()))],
      fonts: [...new Set(texts.map((el) => getComputedStyle(el).fontFamily.split(',')[0]))],
    };
  });
}

const hover = async (p, sel) => { const b = await p.locator(sel).boundingBox(); await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 }); await settle(p); };

// 1. Десктоп 1440×900: спокій, hover обох ігор, квиток у фокусі, 404, фокус з клавіатури
if (want('desktop-1440')) {
  const { ctx, p } = await page('1440', { width: 1440, height: 900 }, DESKTOP);
  await shot(p, 'desktop-1440-rest'); await measure(p, 'desktop-1440-rest');
  await hover(p, '.game[data-game=codenames] .box__name'); await shot(p, 'desktop-1440-hover-codenames');
  await hover(p, '.game[data-game=detective] .box__name'); await shot(p, 'desktop-1440-hover-detective');
  const lampAt = () => p.evaluate(() => document.querySelector('.lamp').style.translate.split(' ').map(parseFloat));
  const before = await lampAt();
  await p.mouse.move(80, 860, { steps: 8 }); await settle(p); await shot(p, 'desktop-1440-lamp-corner');
  const after = await lampAt();
  metrics.lampShift = Math.round(Math.hypot(after[0] - before[0], after[1] - before[1])); // px, на скільки пляма поїхала за мишею в кут
  await p.keyboard.press('4'); await p.keyboard.press('8'); await settle(p); await shot(p, 'desktop-1440-ticket');
  await p.keyboard.press('0'); await p.keyboard.press('0'); await p.waitForTimeout(700); await settle(p); await shot(p, 'desktop-1440-404');
  await ctx.close();
}
if (want('desktop-1440-tab')) {
  const { ctx, p } = await page('tab', { width: 1440, height: 900 }, DESKTOP);
  await p.keyboard.press('Tab'); await settle(p); await shot(p, 'desktop-1440-tab1');
  await p.keyboard.press('Tab'); await p.keyboard.press('Tab'); await settle(p); await shot(p, 'desktop-1440-tab3');
  await ctx.close();
}
// 2. Інші десктопи
for (const [w, h] of [[1366, 768], [1920, 1080], [1280, 720], [1024, 768]]) {
  if (!want(`desktop-${w}`)) continue;
  const { ctx, p } = await page(`${w}`, { width: w, height: h }, DESKTOP);
  await shot(p, `desktop-${w}x${h}`); await measure(p, `desktop-${w}x${h}`);
  await ctx.close();
}
// 3. Телефони
for (const [w, h] of [[375, 667], [375, 553], [375, 500], [320, 568], [320, 460], [390, 844], [360, 780], [640, 360], [812, 375]]) {
  const name = `mobile-${w}x${h}`;
  if (!want(name)) continue;
  const { ctx, p } = await page(name, { width: w, height: h }, PHONE);
  await shot(p, name); await measure(p, name);
  if (w === 375 && h === 667) {
    await p.locator('#code').tap(); await p.keyboard.type('48'); await settle(p); await shot(p, `${name}-ticket`);
    await p.keyboard.type('00'); await p.waitForTimeout(700); await settle(p); await shot(p, `${name}-404`);
  }
  if (w === 375 && h === 667) {
    // Клавіатура телефона: Playwright її не відкриває, тож visualViewport підмінено на 300 px заввишки
    await ctx.addInitScript(() => {
      const vv = Object.assign(new EventTarget(), { offsetTop: 0, height: 300, width: innerWidth });
      Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
    });
    await p.reload(); await p.evaluate(() => document.fonts.ready); await settle(p);
    await p.locator('#code').tap();
    await p.evaluate(() => visualViewport.dispatchEvent(new Event('resize')));
    await settle(p);
    metrics.keyboard = await p.evaluate(() => Math.round(document.getElementById('code-form').getBoundingClientRect().bottom));
    await shot(p, `${name}-keyboard`);
  }
  await ctx.close();
}
// 4. Квиток повернення: та сама renderIndex сервера з вигаданим lastRoom
for (const [name, viewport, opts] of [['desktop-1440-back', { width: 1440, height: 900 }, DESKTOP], ['mobile-375-back', { width: 375, height: 667 }, PHONE]]) {
  if (!want(name)) continue;
  const html = readFileSync(join(ROOT, 'dist/index.html'), 'utf8');
  const { ctx, p } = await page(name, viewport, opts, (pg) => pg.route(BASE + '/', (route) => route.fulfill({
    contentType: 'text/html; charset=utf-8', body: renderIndex(html, 'kb_dealt=1', { ...boot(), lastRoom: { code: '4821', game: 'detective', count: 3 } }),
  })));
  await shot(p, name); await measure(p, name);
  await ctx.close();
}
// 5. Мертве посилання
if (want('mobile-375-gone')) {
  const { ctx, p } = await page('gone', { width: 375, height: 667 }, { ...PHONE, path: '/?gone=9999' });
  await shot(p, 'mobile-375-gone');
  await ctx.close();
}
// 6. Кадри інтро: анімації на паузі, currentTime крокує по 100 мс (таймер пропуску інтро на 1400 мс тут вимкнено)
for (const [name, viewport, opts] of [['frames-intro', { width: 1440, height: 900 }, DESKTOP], ['frames-intro-phone', { width: 375, height: 667 }, PHONE]]) {
  if (!want(name)) continue;
  const ctx = await browser.newContext({ viewport, ...opts, reducedMotion: 'no-preference' });
  await ctx.addInitScript(() => { const st = window.setTimeout; window.setTimeout = (f, ms, ...a) => (ms === 1400 ? 0 : st(f, ms, ...a)); });
  const p = await ctx.newPage();
  const dir = join(OUT, name);
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir);
  await p.goto(BASE + '/');
  await p.evaluate(() => document.fonts.ready);
  for (let t = 0; t <= 1400; t += 100) {
    await p.evaluate((t) => { for (const a of document.getAnimations()) { a.pause(); a.currentTime = t; } }, t);
    await p.screenshot({ path: join(dir, `${String(t).padStart(4, '0')}ms.png`), scale: 'css' });
  }
  await ctx.close();
}
// 7. Reduced motion: інтро немає, лампа стоїть
if (want('reduced')) {
  const { ctx, p } = await page('reduced', { width: 1440, height: 900 }, { ...DESKTOP, reducedMotion: 'reduce', intro: true });
  metrics.reducedAnimations = await p.evaluate(() => document.getAnimations().length);
  await p.mouse.move(100, 100, { steps: 5 }); await p.waitForTimeout(300);
  metrics.reducedLamp = await p.evaluate(() => document.querySelector('.lamp').style.translate);
  await shot(p, 'desktop-1440-reduced');
  await ctx.close();
}
// 8. Кімната: створюємо через лендінг (перехід сторінок) і знімаємо стіл
for (const [name, viewport, opts, game] of [['room-desktop', { width: 1440, height: 900 }, DESKTOP, 'codenames'], ['room-desktop-detective', { width: 1440, height: 900 }, DESKTOP, 'detective'], ['room-1024x768', { width: 1024, height: 768 }, DESKTOP, 'detective'], ['room-phone', { width: 375, height: 667 }, PHONE, 'codenames'], ['room-812x375', { width: 812, height: 375 }, PHONE, 'detective']]) {
  if (!want(name)) continue;
  const { ctx, p } = await page(name, viewport, opts);
  await p.locator(`[data-new=${game}]`).click();
  await p.waitForURL(/\/r\/\d{4}$/);
  await p.evaluate(() => document.fonts.ready);
  await settle(p);
  await shot(p, name); await measure(p, name);
  await ctx.close();
}
// 9. Картинка розгортки в Discord: спокій столу 1200×630 прямо в public/og.v2.jpg (JPEG: градієнт лампи в PNG важить 600 KB)
if (ONLY === 'og') {
  const { ctx, p } = await page('og', { width: 1200, height: 630 }, DESKTOP);
  await p.addStyleTag({ content: '.grain{display:none}' }); // на прев’ю в Discord зерна не видно, а файл від нього росте
  await p.screenshot({ path: join(ROOT, 'public/og.v2.jpg'), type: 'jpeg', quality: 88 });
  await ctx.close();
}
// 10. 404
if (want('notfound')) {
  const { ctx, p } = await page('404', { width: 375, height: 667 }, { ...PHONE, path: '/nope' });
  await shot(p, 'mobile-375-notfound');
  await ctx.close();
}

await browser.close();
writeFileSync(join(OUT, ONLY ? `metrics-${ONLY}.json` : 'metrics.json'), JSON.stringify(metrics, null, 2));
writeFileSync(join(OUT, 'console.log'), log.join('\n') + '\n');
console.log(`shots: ${OUT}\nconsole: ${log.length ? log.join('\n') : 'чисто'}`);
