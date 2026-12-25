// Картонна коробка (shared/carton.ts) на головній і в лобі: герой у ній, клапани в кадрі, підписи ігор не налазять, док одним рядком.
import { expect, test, type Page } from '@playwright/test';
import { GAME_IDS } from '../../src/games/meta.ts';
import { enter, makeRoom, person, world } from './journeys-kit.ts';
import { closeContexts, openGame } from './support.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

/** Найлівіша й найправіша точки малюнка, px. */
const span = (p: Page, sel: string) => p.locator(sel).evaluateAll((l) => {
  const b = l.map((e) => e.getBoundingClientRect());
  return [Math.min(...b.map((r) => r.left)), Math.max(...b.map((r) => r.right))];
});

test('високий телефон: герой кожної гри не ширший за коробку', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const [l, r] = await span(page, '#front path');
  for (const g of GAME_IDS) {
    await openGame(page, g);
    const [a, b] = await span(page, `.hero[data-g="${g}"]`);
    expect(b - a, g).toBeLessThanOrEqual(r - l);
  }
});

test('бічні клапани цілі, гравці й хвилини у своїй колонці', async ({ page }) => {
  for (const [width, height] of [[667, 375], [844, 390], [700, 760], [1024, 768], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await expect(page.locator('.hero.is-on')).toBeVisible();
    const [l, r] = await span(page, '#back path');
    expect(l, `${width}: лівий клапан`).toBeGreaterThanOrEqual(0);
    expect(r, `${width}: правий клапан`).toBeLessThanOrEqual(width);
    expect(await page.locator('.tab').evaluateAll((t) => t.filter((e) => e.lastElementChild!.getBoundingClientRect().width > e.clientWidth).length), `${width}: підписи ігор`).toBe(0);
  }
});

test('без бічних клапанів ніщо не стирчить за кути коробки', async ({ page }) => {
  for (const [width, height] of [[667, 375], [740, 360], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await expect(page.locator('.hero.is-on')).toBeVisible();
    // задні деталі не ширші за коробку, задній край не ширший за задню стінку
    const out = await page.locator('#back svg').evaluate((svg) => {
      const parts = [...svg.querySelectorAll('path')], wall = parts[1], box = wall.getBBox();
      const rim = parts[0].getBBox(), inner = parts[2].getBBox();
      const wide = parts.map((p) => p.getBBox()).filter((b) => b.x < box.x - 0.5 || b.x + b.width > box.x + box.width + 0.5).length;
      return { wide, rim: Math.max(inner.x - rim.x, rim.x + rim.width - inner.x - inner.width) };
    });
    expect(out.wide, `${width}`).toBe(0);
    expect(out.rim, `${width}: задній край`).toBeLessThan(0.5);
  }
});

test('лобі Кодових імен на стоячому планшеті: лице коробки в один рядок кнопок', async ({ browser }) => {
  const w = await world();
  try {
    const host = await person(browser, w, 'Іван'), id = await makeRoom(w, host, 'codenames');
    await enter(w, host, id);
    for (const width of [768, 834, 1000]) {
      await host.page.setViewportSize({ width, height: 1024 });
      await expect.poll(() => host.page.locator('.ldock').evaluate((e) => e.clientHeight), `${width}`).toBeLessThan(140);
      const [l, r] = await span(host.page, '.ct--back path');
      expect([l >= 0, r <= width], `${width}: клапани`).toEqual([true, true]);
    }
  } finally {
    await w.close();
  }
});
