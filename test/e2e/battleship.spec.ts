// Партія Морського бою (docs/spec-battleship.md): 3 контексти через UI, справжній сервер і сокети.
// Лобі з двома командами, перехід між командами, старт, розстановка («Перемішати», «Готово»), чужого флоту в DOM немає,
// постріл з прицілом, мимо передає хід, завершення з меню корони, підсумки, «Ще раз».
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from '../../src/server/main.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);

type P = { name: string; ctx: BrowserContext; page: Page };
async function player(browser: Browser, name: string, phone: boolean): Promise<P> {
  const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } });
  return { name, ctx, page: await ctx.newPage() };
}
const shots = process.env.BS_SHOTS;

test('Морський бій: команди, розстановка, чужий флот схований, постріли, завершення, «Ще раз»', async ({ browser }) => {
  test.setTimeout(120_000);
  const srv = await start({ port: 0, dataDir: mkdtempSync(join(tmpdir(), 'korobka-e2e-bs-')) });
  const base = `http://localhost:${srv.port}`;
  const all: P[] = [];
  try {
    const host = await player(browser, 'Іван', false);
    all.push(host);
    await host.page.goto(base + '/');
    await host.page.fill('#nick', 'Іван');
    await host.page.getByRole('button', { name: 'Створити кімнату' }).click();
    await host.page.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
    const url = host.page.url(), room = url.split('/').at(-1)!;
    expect(await host.page.evaluate(async (id) => (await fetch(`/api/rooms/${id}/pick`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ game: 'battleship' }) })).status, room)).toBe(204);
    await host.page.reload();
    await expect(host.page.locator('main.bs-lobby')).toBeVisible();
    for (const [name, phone] of [['Оля', true], ['Марко', false]] as const) {
      const g = await player(browser, name, phone);
      all.push(g);
      await g.page.goto(url);
      await g.page.fill('#nick', name);
      await g.page.getByRole('button', { name: 'Увійти' }).click();
      await expect(g.page.locator('main.bs-lobby')).toBeVisible();
    }
    for (const p of all) await expect(p.page.locator('.bs-lobby .bs-pl')).toHaveCount(3);
    // Марко переходить до синіх: 1 проти 2
    const [, olya, marko] = all;
    await marko.page.getByRole('button', { name: 'Змінити команду' }).click();
    for (const p of all) await expect(p.page.locator('.bs-team.is-b .bs-pl')).toHaveCount(2);
    // хто стріляє першим обирає той, хто керує; решта бачить серед фактів
    await host.page.getByRole('radio', { name: 'Сині' }).click();
    await expect(olya.page.locator('.bs-band .meta')).toContainText('Сині');
    if (shots) for (const p of all) await p.page.screenshot({ path: `${shots}/bs-lobby-${p.name}.png`, fullPage: true });
    await host.page.getByRole('button', { name: 'Почати' }).click();
    for (const p of all) await expect(p.page.locator('main.bs-play[data-phase="place"]')).toBeVisible();
    // своє поле з кораблями: 20 палуб
    for (const p of all) await expect(p.page.locator('.bs-c.is-ship')).toHaveCount(20);
    const before = await host.page.locator('.bs-c.is-ship').evaluateAll((cs) => cs.map((c) => (c as HTMLElement).dataset.i).join());
    await host.page.getByRole('button', { name: 'Перемішати' }).click();
    await expect.poll(() => host.page.locator('.bs-c.is-ship').evaluateAll((cs) => cs.map((c) => (c as HTMLElement).dataset.i).join())).not.toBe(before);
    await host.page.getByRole('button', { name: 'Готово' }).click();
    await expect(olya.page.locator('.bs-head')).toContainText('Суперники готові');
    if (shots) for (const p of all) await p.page.screenshot({ path: `${shots}/bs-place-${p.name}.png`, fullPage: true });
    await marko.page.getByRole('button', { name: 'Готово' }).click();
    for (const p of all) await expect(p.page.locator('main.bs-play[data-phase="fire"]')).toBeVisible();
    // десктоп: два поля, палуби лише свої; телефон: одне поле
    await expect(host.page.locator('.bs-sea')).toHaveCount(2);
    await expect(host.page.locator('.bs-sea[data-team="b"] .bs-c.is-ship')).toHaveCount(0);
    await expect(host.page.locator('.bs-sea[data-team="a"] .bs-c.is-ship')).toHaveCount(20);
    await expect(olya.page.locator('.bs-sea')).toHaveCount(1);
    // сині стріляють першими: Оля на телефоні бачить поле суперників і цілиться
    await expect(olya.page.locator('.bs-sea.is-target')).toBeVisible();
    await expect(host.page.getByRole('button', { name: 'Вогонь' })).toHaveCount(0);
    let fired = 0;
    for (let k = 0; k < 40 && fired < 6; k++) {
      const shooter = (await olya.page.locator('.bs-sea.is-target').count()) ? olya : host;
      const cell = shooter.page.locator('.bs-sea.is-target button.bs-c').first();
      await cell.click();
      await expect(shooter.page.getByRole('button', { name: 'Вогонь' })).toBeEnabled();
      if (shots && fired === 2) await shooter.page.screenshot({ path: `${shots}/bs-aim-${shooter.name}.png`, fullPage: true });
      const n = await host.page.locator('.bs-c.is-miss, .bs-c.is-hit, .bs-c.is-sunk').count();
      await shooter.page.getByRole('button', { name: 'Вогонь' }).click();
      await expect.poll(() => host.page.locator('.bs-c.is-miss, .bs-c.is-hit, .bs-c.is-sunk').count()).toBeGreaterThan(n);
      fired++;
      if (shooter === host) await expect.poll(async () => (await host.page.locator('.bs-sea.is-target').count()) + (await olya.page.locator('.bs-sea.is-target').count())).toBe(1);
    }
    if (shots) for (const p of all) await p.page.screenshot({ path: `${shots}/bs-fire-${p.name}.png`, fullPage: true });
    // завершення з меню корони: підсумки без переможця, обидва флоти відкриті
    await host.page.locator('.crown-btn').first().click();
    const acts = host.page.locator('dialog[open] .pm__act');
    await acts.filter({ hasText: 'Завершити партію' }).click();
    await host.page.waitForTimeout(500);
    await acts.filter({ hasText: 'Так, завершити' }).click();
    for (const p of all) await expect(p.page.locator('main.bs-play[data-phase="over"]')).toBeVisible();
    await expect(host.page.locator('.bs-sea[data-team="b"] .bs-c.is-ship, .bs-sea[data-team="b"] .bs-c.is-hit, .bs-sea[data-team="b"] .bs-c.is-sunk')).toHaveCount(20);
    await expect(host.page.locator('.res__t')).toHaveText('Без переможця');
    if (shots) await host.page.waitForTimeout(2500);
    if (shots) for (const p of all) await p.page.screenshot({ path: `${shots}/bs-over-${p.name}.png`, fullPage: true });
    await host.page.getByRole('button', { name: 'Ще раз' }).click();
    for (const p of all) await expect(p.page.locator('main.bs-play[data-phase="place"]')).toBeVisible();
  } finally {
    for (const p of all) await p.ctx.close();
    await srv.close();
  }
});
