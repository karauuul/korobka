import { expect, test, type Page } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from '../../src/server/main.ts';

// Голий `node --test` за замовчуванням бере все з test/**; файл для Playwright, тож раннер Node його пропускає.
if (process.env.NODE_TEST_CONTEXT) process.exit(0);

// Тло кімнати (system.md «Рух»): світло над артом сцени, піднята плитка, басейн столу. Лише transform/opacity
// (композитор, без layout і paint на кадр), пауза в прихованій вкладці, нічого під reduced motion.
// Свій сервер на кожен прогін: --repeat-each інакше впирається в ліміт створення кімнат спільного сервера.

const LAYERS = ['.hero__art .art__light', '.hero__art .up', '.gather .ring__pool'];
const OK = new Set(['transform', 'translate', 'scale', 'rotate', 'opacity']);
const META = new Set(['offset', 'computedOffset', 'easing', 'composite']);

/** Анімації шарів тла: селектор, стан, тривалість, ітерації й властивості з keyframes. */
const ambient = (page: Page) => page.evaluate((layers) => layers.map((sel) => {
  const el = document.querySelector(sel);
  const anims = el?.getAnimations() ?? [];
  return {
    sel,
    ambient: !!el?.classList.contains('ambient'),
    anims: anims.map((a) => ({
      state: a.playState,
      duration: Number(a.effect?.getTiming().duration),
      iterations: a.effect?.getTiming().iterations,
      props: [...new Set((a.effect as KeyframeEffect).getKeyframes().flatMap((k) => Object.keys(k)))],
    })),
  };
}), LAYERS);

const setHidden = (page: Page, hidden: boolean) => page.evaluate((h) => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
  document.dispatchEvent(new Event('visibilitychange'));
}, hidden);

test('тло: лише transform/opacity, пауза в прихованій вкладці, стоїть під reduced motion', async ({ browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-amb-'));
  const srv = await start({ port: 0, dataDir });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page = await ctx.newPage();
    await page.goto(`http://localhost:${srv.port}/`);
    await page.fill('#nick', 'Іван');
    await page.getByRole('button', { name: 'Створити' }).click();
    await page.waitForURL(/\/r\/\d{4}$/);
    for (const sel of LAYERS) await expect(page.locator(sel)).toHaveClass(/\bambient\b/);
    await expect(page.locator('html')).not.toHaveClass(/is-hidden/);
    // мініатюри стоять: тло лише на сцені
    await expect(page.locator('.ambient')).toHaveCount(LAYERS.length);

    const on = await ambient(page);
    for (const l of on) {
      expect(l.anims, l.sel).toHaveLength(1);
      const [a] = l.anims;
      expect(a.state, l.sel).toBe('running');
      expect(a.iterations, l.sel).toBe(Infinity);
      expect(a.duration, `${l.sel}: тло від 4 с`).toBeGreaterThanOrEqual(4000);
      const props = a.props.filter((p) => !META.has(p));
      expect(props.length, l.sel).toBeGreaterThan(0);
      for (const p of props) expect(OK.has(p), `${l.sel} анімує ${p}`).toBe(true);
    }

    // на композиторі: за 2 с без подій тло не дає layout на кадр (анімація left давала ~30 за 2 с)
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Performance.enable');
    const metric = async () => {
      const { metrics } = await cdp.send('Performance.getMetrics');
      return Object.fromEntries(metrics.map((m) => [m.name, m.value]));
    };
    const m0 = await metric();
    await page.waitForTimeout(2000);
    const m1 = await metric();
    expect(m1.LayoutCount - m0.LayoutCount, 'layout за 2 с').toBeLessThan(10);
    expect(m1.RecalcStyleCount - m0.RecalcStyleCount, 'перерахунок стилів за 2 с').toBeLessThan(10);

    // прихована вкладка: html.is-hidden і пауза; повернення знімає паузу
    await setHidden(page, true);
    await expect(page.locator('html')).toHaveClass(/\bis-hidden\b/);
    for (const l of await ambient(page)) expect(l.anims.map((a) => a.state), l.sel).toEqual(['paused']);
    expect(await page.locator('.ambient').evaluateAll((els) => els.map((e) => getComputedStyle(e).animationPlayState))).toEqual(LAYERS.map(() => 'paused'));
    await setHidden(page, false);
    await expect(page.locator('html')).not.toHaveClass(/is-hidden/);
    for (const l of await ambient(page)) expect(l.anims.map((a) => a.state), l.sel).toEqual(['running']);

    // reduced motion: шари тла без анімацій
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const l of await ambient(page)) expect(l.anims, l.sel).toEqual([]);
    expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && (a.effect as KeyframeEffect).target?.closest?.('.ambient')).length)).toBe(0);
  } finally {
    await ctx.close();
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
