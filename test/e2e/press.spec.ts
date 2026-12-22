import { expect, test } from '@playwright/test';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);

test('втиск: лице тоне в кадрі дотику, стоїть щонайменше 90 мс і вертається; прокрутка скасовує одразу', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#slot .call')).toBeVisible();
  const r = await page.evaluate(async () => {
    const b = document.querySelector<HTMLElement>('#slot .call')!, face = b.querySelector('span')!, y = () => face.getBoundingClientRect().top - b.getBoundingClientRect().top;   // вхід головної ще рухає весь блок
    const fire = (t: string) => b.dispatchEvent(new PointerEvent(t, { bubbles: true, isPrimary: true, button: 0 }));
    const rest = y(), t0 = performance.now();
    fire('pointerdown');
    const sank = y() - rest;
    fire('pointerup');
    while (b.hasAttribute('data-down')) await new Promise(requestAnimationFrame);
    const held = performance.now() - t0;
    await new Promise((ok) => setTimeout(ok, 300));
    const back = y() - rest;
    fire('pointerdown');
    fire('pointercancel');
    return { sank, held, back, cancelled: !b.hasAttribute('data-down') };
  });
  expect(r.sank).toBeCloseTo(2, 1);
  expect(r.held).toBeGreaterThanOrEqual(89);
  expect(r.back).toBeCloseTo(0, 1);
  expect(r.cancelled).toBe(true);
});
