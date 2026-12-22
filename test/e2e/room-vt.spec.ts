// Переходи екранів усередині кімнати (View Transitions, shared/vt.ts, system.md «Рух»): кімната → лобі → гра → підгляд → гра →
// підсумки → кімната. Кожна зміна екрана йде переходом; імена унікальні на кожному екрані (дубль обірвав би перехід), корінь
// без імені; натиск посеред переходу доходить; reduced motion і прихована вкладка без переходу. Свій сервер на кожен тест.
import { expect, test, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { start } from '../../src/server/main.ts';
import { closeContexts, entered } from './support.ts';

// Голий `node --test` за замовчуванням бере все з test/**; файл для Playwright, тож раннер Node його пропускає.
if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

type Rec = { old: Record<string, number>; new: Record<string, number> | null; ready: string; finished: string; wait: number; render: number; groups: number; wide: number };

/** Обгортка startViewTransition: імена на старому й новому кадрі (скільки елементів з кожним), чим скінчились ready й finished,
 *  скільки браузер тримав старий кадр до колбека і скільки тривав рендер у ньому; скільки груп летить і скільки з них
 *  досі міняють width/height (після ready їх лишає без розміру shared/vt.ts, тоді рух без розкладки щокадру). */
const SPY = () => {
  const w = window as unknown as { vt: Rec[] };
  w.vt = [];
  const names = () => {
    const m: Record<string, number> = {};
    for (const el of document.querySelectorAll('*')) {
      const n = getComputedStyle(el).viewTransitionName;
      if (n && n !== 'none') m[n] = (m[n] ?? 0) + 1;
    }
    return m;
  };
  const orig = Document.prototype.startViewTransition;
  Document.prototype.startViewTransition = function (this: Document, arg?: unknown) {
    const cb = (typeof arg === 'function' ? arg : (arg as { update?: () => void } | undefined)?.update) as (() => void) | undefined;
    const at = performance.now();
    const rec: Rec = { old: names(), new: null, ready: 'pending', finished: 'pending', wait: 0, render: 0, groups: 0, wide: 0 };
    w.vt.push(rec);
    const t = orig.call(this, () => {
      const s = performance.now();
      rec.wait = s - at;
      cb?.();
      rec.render = performance.now() - s;
      rec.new = names();
    });
    t.ready.then(() => {
      rec.ready = 'ok';
      // мікрозадача після реакції shared/vt.ts на той самий ready
      queueMicrotask(() => {
        const g = document.getAnimations().map((a) => a.effect as KeyframeEffect).filter((e) => e.pseudoElement?.startsWith('::view-transition-group('));
        rec.groups = g.length;
        rec.wide = g.filter((e) => e.getKeyframes().some((k) => 'width' in k || 'height' in k)).length;
      });
    }, (e: Error) => { rec.ready = e.message; });
    t.finished.then(() => { rec.finished = 'ok'; }, (e: Error) => { rec.finished = e.message; });
    return t;
  } as typeof orig;
};

/** Гість без сторінки: профіль через API, далі лише сокет кімнати (відповідає на hb). */
async function bot(base: string, room: string, name: string) {
  const r = await fetch(`${base}/api/profile`, {
    method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ name, avatar: { c: 4, s: 'ring', p: 'solid' } }),
  });
  const cookie = r.headers.get('set-cookie')!.split(';')[0];
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws?room=${room}`, { headers: { cookie }, origin: base });
  ws.on('message', (d) => { if (JSON.parse(String(d)).t === 'hb') ws.send('{"t":"hb"}'); });
  return ws;
}

const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const DESK: BrowserContextOptions = { viewport: { width: 1440, height: 900 } };

/** Кімната з тим, хто керує (сторінка), і трьома гостями-сокетами: «Грати» вже можна. */
async function table(browser: Browser, opts: BrowserContextOptions, hold?: Promise<void>) {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-vt-'));
  const srv = await start({ port: 0, dataDir });
  const base = `http://localhost:${srv.port}`;
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript(SPY);
  // чанк гри в дорозі, доки hold не скінчиться
  if (hold) await ctx.route(/\/assets\/Game-[^/]*\.js$/, async (r) => { await hold; await r.continue(); });
  const page = await ctx.newPage();
  await page.goto(base + '/');
  await entered(page);
  await page.fill('#nick', 'Іван');
  await page.getByRole('button', { name: 'Створити кімнату' }).first().click();
  await page.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
  // перехід між сторінками з головної (стіл з ім’ям під html.is-nav-vt) уже скінчився; self.kbVt пише src/server/vt-hush.ts
  await page.waitForFunction(() => ['done', 'none', 'aborted'].includes((self as unknown as { kbVt?: string }).kbVt ?? ''));
  const id = page.url().split('/r/')[1];
  const socks = [await bot(base, id, 'Оля'), await bot(base, id, 'Марко'), await bot(base, id, 'Денис')];
  // кімната це підготовка гри: четверо вже на місцях (чанк гри в дорозі: екрана ще немає)
  if (!hold) await expect(page.locator('main.launch .place:not(.place--free)')).toHaveCount(4);
  return {
    page,
    close: async () => {
      for (const s of socks) s.close();
      await ctx.close();
      await srv.close();
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

const recs = (page: Page) => page.evaluate(() => (window as unknown as { vt: Rec[] }).vt);
/** Перехід номер n почався і скінчився (ready і finished виконані, а не обірвані). */
async function hop(page: Page, n: number) {
  await expect.poll(async () => (await recs(page)).length, `перехід ${n}`).toBe(n);
  await expect.poll(async () => { const r = (await recs(page))[n - 1]; return [r.ready, r.finished]; }).toEqual(['ok', 'ok']);
  await expect(page.locator('html')).not.toHaveClass(/\bis-vt\b/);
}
/** Імена кадру: кожне один раз, корінь без імені, дошка й аватари всіх чотирьох (на телефоні в грі склад команд до трьох);
 *  ще заголовок сцени чи лобі, що стоїть над дошкою. */
function names(m: Record<string, number> | null, avs: number) {
  expect(m).not.toBeNull();
  const dup = Object.entries(m!).filter(([, k]) => k > 1);
  expect(dup, 'дубль імені переходу').toEqual([]);
  expect(Object.keys(m!)).toContain('art');
  expect(Object.keys(m!).filter((n) => n.startsWith('av-')).length).toBe(avs);
  expect(Object.keys(m!).every((n) => n === 'art' || n === 'hero-t' || n === 'band-t' || n.startsWith('av-')), JSON.stringify(m)).toBe(true);
}

for (const [label, opts] of [['1440', DESK], ['390', PHONE]] as const) {
  test(`екрани кімнати переходом, ${label}: імена унікальні, натиск посеред переходу доходить`, async ({ browser, browserName }) => {
    test.skip(browserName !== 'chromium', 'уповільнення анімацій лише через CDP (Chromium)');
    test.setTimeout(90_000);
    const phone = label === '390';
    const { page, close } = await table(browser, opts);
    try {
      // імена лише під is-vt: поза переходом жодного (дошка не сплющена, натиски не губляться)
      const idle = () => page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => getComputedStyle(e).viewTransitionName !== 'none').length);
      expect(await idle()).toBe(0);
      expect(await recs(page)).toEqual([]);   // перший знімок кімнати без переходу

      // гості щойно прийшли й ще сідають: чекаємо, доки сіли, і тоді летять усі четверо
      await page.waitForFunction(() => !document.getAnimations().some((a) => ((a.effect as KeyframeEffect).target as Element | null)?.matches?.('.is-new, .place')));
      // лобі → гра без переходу: Кодові імена починають партію самі, стіл встає й роздає (store.ts deals, codenames/deal.ts)
      await page.getByRole('button', { name: 'Почати' }).click();
      await expect(page.locator('.cn-board .tile')).toHaveCount(25);
      await expect(page.locator('.cn-board[data-deal]')).toHaveCount(0);
      expect(await recs(page)).toEqual([]);
      expect(await idle()).toBe(0);

      // гра → кімната (підгляд), повільно: пігулка живої гри на місці головної дії посеред переходу доходить і вертає в гру
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Animation.enable');
      await cdp.send('Animation.setPlaybackRate', { playbackRate: 0.05 });
      await page.locator(phone ? '.mbar .back' : '.capsule__back').click();
      await expect(page.locator('main.launch')).toBeVisible();
      const groups = () => page.evaluate(() => document.getAnimations().map((a) => (a.effect as KeyframeEffect).pseudoElement ?? '').filter((p) => p.startsWith('::view-transition-group')));
      await expect.poll(groups).toContain('::view-transition-group(art)');
      const flying = await groups();
      expect(flying.some((p) => p.startsWith('::view-transition-group(av-'))).toBe(true);
      // у точці кнопки під шаром переходу сама кнопка, натиск ловить вона, а не <html>
      const back = page.locator(phone ? '.dock .live' : '.lob-dock .live');
      const b = (await back.boundingBox())!;
      expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('button')?.matches('.live--lg'), [b.x + b.width / 2, b.y + b.height / 2])).toBe(true);
      await page.evaluate(() => addEventListener('pointerdown', () => { (window as unknown as { downVt: boolean }).downVt = document.documentElement.classList.contains('is-vt'); }, { capture: true, once: true }));
      await back.click();
      // новий екран прибирає те, що летіло, і браузер сам обриває перехід: старий шар не висить над грою
      await expect(page.locator('.cn-board .tile')).toHaveCount(25);
      expect(await page.evaluate(() => (window as unknown as { downVt: boolean }).downVt), 'натиснуто посеред переходу').toBe(true);
      expect((await recs(page)).length, 'поверх переходу, що йде, другого немає').toBe(1);
      await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 });
      await hop(page, 1);

      // гра → підсумки: «Завершити партію» в меню корони двічі (підтвердження за 400–4000 мс)
      await page.getByRole('button', { name: 'Керування' }).click();
      const end = page.getByRole('dialog', { name: 'Керування' }).getByRole('button', { name: /завершити/i });
      await end.click();
      await page.waitForTimeout(600);
      await end.click();
      await expect(page.locator('dialog.res[open]')).toBeVisible();
      await hop(page, 2);
      // підсумки → кімната
      await page.getByRole('button', { name: 'До кімнати' }).click();
      await expect(page.locator('main.launch')).toBeVisible();
      await hop(page, 3);

      const r = await recs(page);
      // кімната (місця), лобі (місця команд), гра (рейки; на телефоні склад команд по двоє), підсумки (усі), кімната
      const team = 4;
      names(r[0].old, team); names(r[0].new, 4);
      names(r[1].old, team); names(r[1].new, 4);
      names(r[2].old, 4); names(r[2].new, 4);
      // перехід додає лише паузу рендера до колбека (потік вільний, натиски йдуть); рендер нового екрана той самий, що й без переходу
      // числа в звіті й тоді, коли перевірка нижче впаде: видно, який перехід чекав
      test.info().annotations.push({ type: 'vt', description: r.map((x, i) => `r[${i}] ${x.wait.toFixed(0)}+${x.render.toFixed(0)} мс`).join(', ') });
      const hops = ['гра → кімната (підгляд)', 'гра → підсумки', 'підсумки → кімната'];
      for (const [i, x] of r.entries()) expect(x.wait, `старий кадр до колбека, r[${i}] ${hops[i]}`).toBeLessThan(500);
      // групи летять лише transform: розмір кінцевий, розкладка щокадру не рахується
      for (const x of r) expect([x.groups > 0, x.wide], 'групи без width/height').toEqual([true, 0]);
    } finally {
      await close();
    }
  });
}

test('reduced motion і прихована вкладка: екран міняється без переходу', async ({ browser }) => {
  test.setTimeout(60_000);
  const { page, close } = await table(browser, { ...DESK, reducedMotion: 'reduce' });
  try {
    await expect(page.locator('main.launch')).toBeVisible();
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.getByRole('button', { name: 'Почати' }).click();
    await expect(page.locator('.cn-board .tile')).toHaveCount(25);
    expect(await recs(page)).toEqual([]);
    await expect(page.locator('html')).not.toHaveClass(/\bis-vt\b/);
  } finally {
    await close();
  }
});

test('reduced motion посеред переходу: перехід обривається до кінцевого кадру', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'уповільнення анімацій лише через CDP (Chromium)');
  test.setTimeout(60_000);
  const { page, close } = await table(browser, DESK);
  try {
    await page.getByRole('button', { name: 'Почати' }).click();
    await expect(page.locator('.cn-board .tile')).toHaveCount(25);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Animation.enable');
    await cdp.send('Animation.setPlaybackRate', { playbackRate: 0.02 });   // 640 мс стають 32 с
    await page.locator('.capsule__back').click();
    await expect.poll(async () => (await recs(page))[0]?.ready).toBe('ok');
    await expect(page.locator('html')).toHaveClass(/\bis-vt\b/);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(page.locator('html')).not.toHaveClass(/\bis-vt\b/, { timeout: 2000 });
    expect(await page.evaluate(() => document.getAnimations().filter((a) => (a.effect as KeyframeEffect).pseudoElement?.startsWith('::view-transition')).length)).toBe(0);
    await expect(page.locator('main.launch')).toBeVisible();
    await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 });
  } finally {
    await close();
  }
});

test('чанк гри в дорозі: перехід чекає його недовго, далі екран без переходу (знак очікування, не дошка, що гасне)', async ({ browser }) => {
  test.setTimeout(60_000);
  let go = () => {};
  const { page, close } = await table(browser, DESK, new Promise<void>((r) => { go = r; }));
  try {
    await expect(page.locator('.play .wait')).toBeVisible();
    go();
    await expect(page.locator('main.launch')).toBeVisible();
    expect(await recs(page), 'без переходу').toEqual([]);
    // далі чанк уже є: гра → лобі летить, як завжди
    await page.getByRole('button', { name: 'Почати' }).click();
    await expect(page.locator('.cn-board .tile')).toHaveCount(25);
    await page.locator('.capsule__back').click();
    await hop(page, 1);
  } finally {
    await close();
  }
});
