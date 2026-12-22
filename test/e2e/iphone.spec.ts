// Головна у WebKit з розміром iPhone. Решта e2e йде в Chromium, а він чекає стилів перед скриптом; WebKit ні, і коробка
// малювалась для сторінки без CSS: далеко під екраном, а герой залазив на назву.
import { devices, expect, test, webkit } from '@playwright/test';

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
