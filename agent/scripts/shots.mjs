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
    // Кільце по краю кожної наліпки: центр не бачить країв, що лежать під сусідом. in: 16 точок на 0.9 радіуса влучають у свою кнопку;
    // out: 16 точок на 8 дизайнерських px за паперовим обідком не влучають у чужу ціль
    const table = document.getElementById('table'), px = table.offsetWidth / Number(getComputedStyle(table).getPropertyValue('--dw'));
    const ring = [];
    for (const g of document.querySelectorAll('.game:has([data-new])')) {
      const own = g.querySelector('[data-new]'), st = g.querySelector('.sticker'), r = st.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2, rad = st.offsetWidth / 2;
      for (let i = 0; i < 16; i++) {
        const a = (i * Math.PI) / 8;
        for (const [k, rr] of [['in', rad * 0.9], ['out', rad + 3 + 8 * px]]) {
          const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
          if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
          const hit = document.elementFromPoint(x, y)?.closest('button, a[href], input');
          if (k === 'in' ? hit !== own : hit && hit !== own) ring.push(`${g.dataset.game} ${k} @${Math.round(x)},${Math.round(y)} → ${name(hit)}`);
        }
      }
    }
    // Найменша відстань між гранями двох коробок (повернуті прямокутники) у дизайнерських px; -1: перекриваються
    const quad = (el) => {
      const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, w = el.offsetWidth / 2, h = el.offsetHeight / 2;
      const a = (parseFloat(getComputedStyle(el).rotate) || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
      return [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]);
    };
    const inside = (p, q) => q.every((a, i) => { const b = q[(i + 1) % 4]; return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= 0; });
    const segD = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy))); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
    const gap = (A, B) => (A.some((p) => inside(p, B)) || B.some((p) => inside(p, A)) ? -1
      : Math.min(...A.flatMap((p) => B.map((b, i) => segD(p, b, B[(i + 1) % 4]))), ...B.flatMap((p) => A.map((a, i) => segD(p, a, A[(i + 1) % 4])))));
    const bodies = [...document.querySelectorAll('.game:has([data-new]) .body')];
    const boxGap = bodies.length === 2 ? Math.round(gap(quad(bodies[0]), quad(bodies[1])) / px) : null;
    // Рядок помилки з текстом: скільки px від його низу до низу сцени
    const msg = document.getElementById('msg');
    let msgBottom = null;
    if (msg && !msg.textContent && document.getElementById('code')) { msg.textContent = 'Такої кімнати немає.'; msgBottom = Math.round(table.getBoundingClientRect().bottom - msg.getBoundingClientRect().bottom); msg.textContent = ''; }
    const lid = document.querySelector('.lid .body')?.getBoundingClientRect(), snd = document.getElementById('sound')?.getBoundingClientRect();
    return {
      probes, covered, ring, boxGap, msgBottom,
      lidLeft: lid && Math.round(lid.left), soundRight: snd && Math.round(innerWidth - snd.right),
      band: Math.round((innerWidth - table.offsetWidth) / 2),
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
if (want('desktop-1440-rules')) {
  const { ctx, p } = await page('rules-hover', { width: 1440, height: 900 }, DESKTOP);
  await hover(p, '.game[data-game=detective] .rules'); await shot(p, 'desktop-1440-hover-rules');
  metrics.hoverRulesScale = await p.evaluate(() => getComputedStyle(document.querySelector('.game[data-game=detective] .body')).scale);
  await ctx.close();
}
// Помилка створення й очікування: POST /api/rooms через route (503 одразу або через 2.5 с)
for (const [name, viewport, opts, game, delay] of [['desktop-1440-create-error', { width: 1440, height: 900 }, DESKTOP, 'detective', 0], ['desktop-1366x657-create-error', { width: 1366, height: 657 }, DESKTOP, 'detective', 0],
  ['desktop-1440-busy', { width: 1440, height: 900 }, DESKTOP, 'codenames', 2500], ['mobile-375x667-busy', { width: 375, height: 667 }, PHONE, 'detective', 2500]]) {
  if (!want(name)) continue;
  const { ctx, p } = await page(name, viewport, opts, (pg) => pg.route(BASE + '/api/rooms', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    await new Promise((r) => setTimeout(r, delay));
    route.fulfill({ status: 503, body: '' });
  }));
  if (opts.hasTouch) await p.locator(`[data-new=${game}]`).tap(); else await p.locator(`[data-new=${game}]`).click();
  await p.waitForTimeout(delay ? 700 : 400);
  if (!delay) await settle(p);
  await shot(p, name);
  metrics[name] = await p.evaluate(() => ({ msg: document.getElementById('msg').textContent, busy: !!document.querySelector('[aria-busy]'), msgRect: (({ left, top, right, bottom }) => [left, top, right, bottom].map(Math.round))(document.getElementById('msg').getBoundingClientRect()) }));
  await ctx.close();
}
// 2. Інші десктопи, зокрема справжні вікна браузера з панелями
for (const [w, h] of [[1366, 768], [1920, 1080], [1280, 720], [1024, 768], [1366, 657], [1920, 969], [1440, 789], [1536, 730]]) {
  if (!want(`desktop-${w}`)) continue;
  const { ctx, p } = await page(`${w}`, { width: w, height: h }, DESKTOP);
  await shot(p, `desktop-${w}x${h}`); await measure(p, `desktop-${w}x${h}`);
  await ctx.close();
}
// 3. Телефони
for (const [w, h] of [[375, 667], [375, 553], [375, 500], [320, 568], [320, 460], [390, 844], [360, 780], [640, 360], [568, 320], [812, 375]]) {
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
for (const [name, viewport, opts] of [['desktop-1440-back', { width: 1440, height: 900 }, DESKTOP], ['mobile-375-back', { width: 375, height: 667 }, PHONE], ['mobile-320x568-back', { width: 320, height: 568 }, PHONE], ['mobile-568x320-back', { width: 568, height: 320 }, PHONE]]) {
  if (!want(name)) continue;
  const html = readFileSync(join(ROOT, 'dist/index.html'), 'utf8');
  const { ctx, p } = await page(name, viewport, opts, (pg) => pg.route(BASE + '/', (route) => route.fulfill({
    contentType: 'text/html; charset=utf-8', body: renderIndex(html, 'kb_dealt=1', { ...boot(), discord: true, lastRoom: { code: '4821', game: 'detective', count: 3 } }),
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
for (const [name, viewport, opts, game] of [['room-desktop', { width: 1440, height: 900 }, DESKTOP, 'codenames'], ['room-desktop-detective', { width: 1440, height: 900 }, DESKTOP, 'detective'], ['room-1024x768', { width: 1024, height: 768 }, DESKTOP, 'detective'], ['room-1366x657', { width: 1366, height: 657 }, DESKTOP, 'codenames'], ['room-1920x1080', { width: 1920, height: 1080 }, DESKTOP, 'detective'], ['room-phone', { width: 375, height: 667 }, PHONE, 'codenames'], ['room-320x568', { width: 320, height: 568 }, PHONE, 'detective'], ['room-812x375', { width: 812, height: 375 }, PHONE, 'detective']]) {
  if (!want(name)) continue;
  // Буфер обміну відмовляє, тож кадр <name>-copyfail показує рядок і поле з посиланням
  const { ctx, p } = await page(name, viewport, opts, (pg) => pg.addInitScript(() => { if (navigator.clipboard) navigator.clipboard.writeText = () => Promise.reject(new Error('no')); }));
  await p.locator(`[data-new=${game}]`).click();
  await p.waitForURL(/\/r\/\d{4}$/);
  await p.evaluate(() => document.fonts.ready);
  await settle(p);
  await shot(p, name); await measure(p, name);
  if (!opts.hasTouch) { await p.keyboard.press('Tab'); await settle(p); await shot(p, `${name}-tab1`); }
  await p.locator('#copy').click(); await settle(p); await shot(p, `${name}-copyfail`);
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
