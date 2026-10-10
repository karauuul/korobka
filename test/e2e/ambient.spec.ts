import { expect, test, type Page } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from '../../src/server/main.ts';

// Голий `node --test` за замовчуванням бере все з test/**; файл для Playwright, тож раннер Node його пропускає.
if (process.env.NODE_TEST_CONTEXT) process.exit(0);

// Тло (system.md «Рух»): світло над артом сцени, піднята плитка, басейн столу; на вході басейн кола. Лише transform/opacity
// (композитор, без layout і paint на кадр), пауза в прихованій вкладці й без зв’язку, нічого під reduced motion.
// Свій сервер на кожен прогін: --repeat-each інакше впирається в ліміт створення кімнат спільного сервера.

const ROOM = ['.hero__art .art__light', '.hero__art .up', '.gather .ring__pool'];
const ENTRY = ['.door__art .ring__pool'];
const OK = new Set(['transform', 'translate', 'scale', 'rotate', 'opacity']);
const META = new Set(['offset', 'computedOffset', 'easing', 'composite']);

/** Анімації шарів тла: селектор, стан, тривалість, ітерації й властивості з keyframes. */
const ambient = (page: Page, layers: string[]) => page.evaluate((ls) => ls.map((sel) => {
  const anims = document.querySelector(sel)?.getAnimations() ?? [];
  return {
    sel,
    anims: anims.map((a) => ({
      state: a.playState,
      duration: Number(a.effect?.getTiming().duration),
      iterations: a.effect?.getTiming().iterations,
      props: [...new Set((a.effect as KeyframeEffect).getKeyframes().flatMap((k) => Object.keys(k)))],
    })),
  };
}), layers);

const states = async (page: Page, layers: string[]) => (await ambient(page, layers)).map((l) => [l.sel, l.anims.map((a) => a.state)]);
const all = (layers: string[], s: string) => layers.map((sel) => [sel, [s]]);

const setHidden = (page: Page, hidden: boolean) => page.evaluate((h) => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
  document.dispatchEvent(new Event('visibilitychange'));
}, hidden);

/** Шари є, крутяться безкінечно, від 4 с, лише transform/opacity; прихована вкладка ставить паузу, повернення знімає. */
async function live(page: Page, layers: string[]) {
  for (const sel of layers) await expect(page.locator(sel)).toHaveClass(/\bambient\b/);
  // мініатюри стоять: тло лише на сцені й столі
  await expect(page.locator('.ambient')).toHaveCount(layers.length);
  await expect(page.locator('html')).not.toHaveClass(/is-hidden/);
  for (const l of await ambient(page, layers)) {
    expect(l.anims, l.sel).toHaveLength(1);
    const [a] = l.anims;
    expect(a.state, l.sel).toBe('running');
    expect(a.iterations, l.sel).toBe(Infinity);
    expect(a.duration, `${l.sel}: тло від 4 с`).toBeGreaterThanOrEqual(4000);
    const props = a.props.filter((p) => !META.has(p));
    expect(props.length, l.sel).toBeGreaterThan(0);
    for (const p of props) expect(OK.has(p), `${l.sel} анімує ${p}`).toBe(true);
  }
  await setHidden(page, true);
  await expect(page.locator('html')).toHaveClass(/\bis-hidden\b/);
  expect(await states(page, layers)).toEqual(all(layers, 'paused'));
  await setHidden(page, false);
  await expect(page.locator('html')).not.toHaveClass(/is-hidden/);
  expect(await states(page, layers)).toEqual(all(layers, 'running'));
}

test('тло: лише transform/opacity, пауза в прихованій вкладці й без зв’язку, стоїть під reduced motion', async ({ browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-amb-'));
  const srv = await start({ port: 0, dataDir });
  let up = true;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page = await ctx.newPage();
    await page.goto(`http://localhost:${srv.port}/`);
    await live(page, ENTRY);

    await page.fill('#nick', 'Іван');
    await page.getByRole('button', { name: 'Створити' }).click();
    await page.waitForURL(/\/r\/\d{4}$/);
    await live(page, ROOM);

    // на композиторі: за 2 с без подій тло не дає layout на кадр (анімація left давала ~30 за 2 с)
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Performance.enable');
    const metric = async () => {
      const { metrics } = await cdp.send('Performance.getMetrics');
      return Object.fromEntries(metrics.map((m) => [m.name, m.value]));
    };
    // кімната без подій: перехід між сторінками з головної (420 мс, група кола міняє розмір на головному потоці, ~6 перерахунків)
    // уже скінчився; self.kbVt пише вбудований у <head> скрипт (src/server/vt-hush.ts)
    await page.waitForFunction(() => ['done', 'none', 'aborted'].includes((self as unknown as { kbVt?: string }).kbVt ?? ''));
    const m0 = await metric();
    await page.waitForTimeout(2000);
    const m1 = await metric();
    expect(m1.LayoutCount - m0.LayoutCount, 'layout за 2 с').toBeLessThan(10);
    expect(m1.RecalcStyleCount - m0.RecalcStyleCount, 'перерахунок стилів за 2 с').toBeLessThan(10);

    // без зв’язку кімната тьмяніє, тло стоїть (close шле bye: тривога лише після 10 с тихого рестарту)
    await srv.close();
    up = false;
    await expect(page.locator('.app')).toHaveClass(/\bis-offline\b/, { timeout: 15_000 });
    expect(await states(page, ROOM)).toEqual(all(ROOM, 'paused'));

    // reduced motion: шари тла без анімацій
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const l of await ambient(page, ROOM)) expect(l.anims, l.sel).toEqual([]);
  } finally {
    await ctx.close();
    if (up) await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
