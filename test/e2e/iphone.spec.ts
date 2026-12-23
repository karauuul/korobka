// Головна у WebKit з розміром iPhone. Решта e2e йде в Chromium, а він чекає стилів перед скриптом; WebKit ні, і коробка
// малювалась для сторінки без CSS: далеко під екраном, а герой залазив на назву.
import { devices, expect, test, webkit, type Page } from '@playwright/test';
import { table } from '../../scripts/bench.ts';
import { S } from '../../src/shared/strings/index.ts';
import { bot, clean, enter, makeRoom, person, remote, truth, world } from './journeys-kit.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);

test('iPhone: коробка й герой стоять на місці, хоч би коли прийшли стилі', async ({ baseURL }) => {
  const b = await webkit.launch();
  try {
    for (const wait of [0, 500]) {
      const ctx = await b.newContext({ ...devices['iPhone 15'], viewport: { width: 402, height: 652 }, baseURL });
      const p = await ctx.newPage();
      await p.route('**/assets/*.css', async (r) => { await new Promise((ok) => setTimeout(ok, wait)); await r.continue(); });
      await p.goto('/');
      await expect(p.locator('#front svg path').first()).toBeAttached();
      const m = await p.evaluate(() => {
        const f = document.querySelector<SVGSVGElement>('#front svg')!.getBBox(), y = (s: string) => document.querySelector(s)!.getBoundingClientRect();
        return { low: f.y + f.height, H: document.querySelector('#stage')!.clientHeight, title: y('#game-t').bottom, hero: document.querySelector<SVGSVGElement>('.hero.is-on svg')!.clientHeight, edge: y('#desk').top };
      });
      expect(m.H, 'сцена на один екран').toBeLessThanOrEqual(652);
      expect(m.low, `стилі +${wait} мс: коробка в межах екрана`).toBeLessThanOrEqual(m.H + 1);
      expect(m.edge - m.hero, `стилі +${wait} мс: герой нижче за назву`).toBeGreaterThanOrEqual(m.title - 2);
      await ctx.close();
    }
  } finally { await b.close(); }
});

test('iPhone: запрошення і лобі стоять у коробці, головна дія в кадрі, хоч би коли прийшли стилі', async () => {
  const b = await webkit.launch(), w = await world();
  try {
    const { link, players } = await table(w.base, 4);
    for (const x of players) await x.connect();
    for (const wait of [0, 500]) {
      const ctx = await b.newContext({ ...devices['iPhone 15'], viewport: { width: 402, height: 652 } }), p = await ctx.newPage(), errors: string[] = [];
      p.on('pageerror', (e) => errors.push(e.message));
      await p.route('**/assets/*.css', async (r) => { await new Promise((ok) => setTimeout(ok, wait)); await r.continue(); });
      await p.goto(link);
      /** Лице коробки в межах екрана завширшки і починається там, де її елемент. */
      const box = (sel: string) => p.evaluate((sel) => {
        const el = document.querySelector(sel)!.getBoundingClientRect(), face = document.querySelector(sel + '>.ct svg')!.getBoundingClientRect();
        const g = document.querySelector<SVGSVGElement>(sel + '>.ct svg')!.getBBox();
        return { off: Math.abs(face.top + g.y - el.top), left: face.left + g.x, right: face.left + g.x + g.width, top: el.top };
      }, sel);
      const inBox = async (sel: string) => {
        await expect.poll(async () => (await box(sel)).off, { message: `${sel}, стилі +${wait} мс` }).toBeLessThanOrEqual(3);
        const m = await box(sel);
        expect(m.left).toBeGreaterThanOrEqual(-4);
        expect(m.right).toBeLessThanOrEqual(406);
        return m.top;
      };
      await expect(p.locator('.door__party .player').first()).toBeVisible();
      const edge = await inBox('.door__box');
      expect(edge, 'над коробкою є місце назві й людям').toBeGreaterThan(200);
      expect(edge, 'нік у кадрі').toBeLessThan(420);
      await expect(p.locator('.dock__in button')).toBeInViewport({ ratio: 1 });
      await p.fill('#nick', 'Яра');
      await p.locator('.dock__in button').tap();
      await expect(p.locator('main.launch')).toContainText('Яра');
      await inBox('.dock');
      expect(errors).toEqual([]);
      await ctx.close();
    }
  } finally { await w.close(); await b.close(); }
});

/** Що з кнопок і полів не ціле у вікні. */
const cut = (p: Page, sel: string) => p.locator(sel).evaluateAll((l) => l.filter((e) => e.getClientRects().length).flatMap((e) => {
  const r = e.getBoundingClientRect();
  return r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 ? [`${e.className} ${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)}`] : [];
}));

test('WebKit: вхід у Кодові імена й «← Кімната» посеред партії не валять вкладку; підказку на телефоні боком видно цілою', async () => {
  const b = await webkit.launch(), w = await world();
  try {
    const host = await person(b, w, 'Іван'), empty = await makeRoom(w, host, 'codenames'), id = await makeRoom(w, host, 'codenames');
    let dead = 0;
    host.page.on('crash', () => dead++);
    // сторінка без прокрутки переходить у лобі з прокруткою
    for (const [width, height] of [[1180, 746], [1280, 720]]) {
      const ctx = await b.newContext({ viewport: { width, height } }), p = await ctx.newPage();
      p.on('crash', () => dead++);
      await p.goto(`${w.base}/r/${empty}`);
      await p.fill('#nick', 'Яра');
      await p.keyboard.press('Enter');
      await expect(p.locator('main.launch'), `вхід ${width}x${height}`).toBeVisible();
      await expect(p.locator('html')).not.toHaveClass(/is-vt/);
      await ctx.close();
    }
    await enter(w, host, id); const r = await remote(w, host, id);
    for (const n of ['Оля', 'Марко', 'Катя']) await bot(w, n, id);
    await r.until((x) => x.members.filter((m) => m.online).length === 4, 'четверо');
    await r.must({ type: 'start' });
    /** Стіл гри, перехід закінчився: зміна розміру посеред нього валить WebKit і без нас. */
    const atTable = async () => {
      await expect(host.page.locator('main.launch')).toHaveCount(0);
      await expect(host.page.locator('html')).not.toHaveClass(/is-vt/);
    };
    for (const [width, height] of [[1180, 746], [814, 380]]) {
      await atTable();
      await host.page.setViewportSize({ width, height });
      await host.page.getByRole('button', { name: S.room, exact: true }).filter({ visible: true }).click();
      await expect(host.page.locator('main.launch'), `«← Кімната» ${width}x${height}`).toBeVisible();
      await expect(host.page.locator('html')).not.toHaveClass(/is-vt/);
      await host.page.locator('.btn.live').filter({ visible: true }).first().click();
    }
    await atTable();
    expect(dead).toBe(0);
    // той, хто підказує, на телефоні боком
    const s = truth<{ team: string; seats: Record<string, { team: string; role: string }>; board: { key: string }[] }>(w, id);
    const cap = Object.keys(s.seats).find((x) => s.seats[x].team === s.team && s.seats[x].role === 'captain')!;
    [s.seats[host.id], s.seats[cap]] = [s.seats[cap], s.seats[host.id]];
    await host.page.setViewportSize({ width: 734, height: 343 });
    await host.page.reload();
    await host.page.locator('.cn-board .tile').nth(s.board.findIndex((x) => x.key === s.team)).click();
    await host.page.locator('.cmp__word').fill('електростанція');
    expect(await host.page.locator('.cmp__word').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
    await clean([host]);
  } finally { await w.close(); await b.close(); }
});

test('iPhone боком: на запрошенні поле ніка в кадрі, стінка коробки за лицем, вхід працює; у підсумках усі ігри й «Ще раз» на екрані', async () => {
  const b = await webkit.launch(), w = await world();
  try {
    const host = await person(b, w, 'Іван', true), guest = await person(b, w, 'Марко', true), id = await makeRoom(w, host, 'whoami');
    for (const p of [host, guest]) { await enter(w, p, id); await remote(w, p, id); }
    await bot(w, 'Оля', id);
    const ctx = await b.newContext({ ...devices['iPhone 15 landscape'], viewport: { width: 734, height: 343 } }), p = await ctx.newPage();
    await p.goto(`${w.base}/r/${id}`);
    for (const [width, height] of [[734, 343], [667, 331], [667, 375]]) {
      await p.setViewportSize({ width, height });
      await expect.poll(() => cut(p, '#nick'), `${width}x${height}`).toEqual([]);
      expect(await p.locator('#nick').evaluate((e) => { const r = e.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === e; }), 'поле не під кнопкою').toBe(true);
      const [box, back] = [await p.locator('.door__box').boundingBox(), await p.locator('.ct--back').boundingBox()];
      expect(Math.abs(box!.y - back!.y), 'стінка за лицем').toBeLessThanOrEqual(1);
    }
    await p.fill('#nick', 'Яра');
    await p.locator('.door__cta button').tap();
    await expect(p.locator('.app[data-game] main')).toContainText('Яра');
    await ctx.close();
    await host.remote!.must({ type: 'start' });
    await host.remote!.must({ type: 'endGame' });
    for (const x of [host, guest]) {
      await expect(x.page.locator('.res')).toBeVisible();
      for (const [width, height] of [[734, 343], [667, 331]]) {
        await x.page.setViewportSize({ width, height });
        await expect.poll(() => cut(x.page, '.res__game, .res__cta .btn'), `${x.name} ${width}x${height}`).toEqual([]);
      }
    }
    await clean([host, guest]);
  } finally { await w.close(); await b.close(); }
});
