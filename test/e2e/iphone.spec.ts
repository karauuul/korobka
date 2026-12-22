// Головна у WebKit з розміром iPhone. Решта e2e йде в Chromium, а він чекає стилів перед скриптом; WebKit ні, і коробка
// малювалась для сторінки без CSS: далеко під екраном, а герой залазив на назву.
import { devices, expect, test, webkit } from '@playwright/test';
import { table } from '../../scripts/bench.ts';
import { world } from './journeys-kit.ts';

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
