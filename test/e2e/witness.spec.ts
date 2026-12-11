// Партія Свідків (docs/spec-witness.md): 3 контексти через UI, справжній сервер і сокети.
// Лобі, режим питань, старт, свої картки сорочкою (назв немає в DOM), питання з висновком «у тебе N», нотатки,
// хибне звинувачення виводить з гри, правильне виграє, підсумки, «Ще раз».
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from '../../src/server/main.ts';
import { CARD, CATS, DECK } from '../../src/games/witness/types.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);

type P = { name: string; ctx: BrowserContext; page: Page; id: string };
async function player(browser: Browser, name: string, phone: boolean): Promise<P> {
  const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } });
  return { name, ctx, page: await ctx.newPage(), id: '' };
}
const shots = process.env.WT_SHOTS;
/** Картки за столом цієї сторінки: id гравця → назви (сорочка «?»). */
const table = (p: P) => p.page.$$eval('.wt-table .wt-seat', (ls) => Object.fromEntries(ls.map((l) => [(l as HTMLElement).dataset.id!, [...l.querySelectorAll('.wt-card__n')].map((n) => n.textContent)])));

test('Свідки: свої картки сховані, питання з висновком, нотатки, звинувачення, підсумки', async ({ browser }) => {
  test.setTimeout(120_000);
  const srv = await start({ port: 0, dataDir: mkdtempSync(join(tmpdir(), 'korobka-e2e-wt-')) });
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
    expect(await host.page.evaluate(async (id) => (await fetch(`/api/rooms/${id}/pick`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ game: 'witness' }) })).status, room)).toBe(204);
    await host.page.reload();
    await expect(host.page.locator('main.wt-lobby')).toBeVisible();
    for (const [name, phone] of [['Оля', true], ['Марко', false]] as const) {
      const g = await player(browser, name, phone);
      all.push(g);
      await g.page.goto(url);
      await g.page.fill('#nick', name);
      await g.page.getByRole('button', { name: 'Увійти' }).click();
      await expect(g.page.locator('main.wt-lobby')).toBeVisible();
    }
    for (const p of all) await expect(p.page.locator('.wt-lobby .wt-pl')).toHaveCount(3);
    await host.page.getByRole('radio', { name: 'Лише колір' }).click();
    await expect(all[1].page.locator('.wt-band .meta')).toContainText('Лише колір');
    await host.page.getByRole('radio', { name: 'Колір і група' }).click();
    if (shots) for (const p of all) await p.page.screenshot({ path: `${shots}/wt-lobby-${p.name}.png`, fullPage: true });
    await host.page.getByRole('button', { name: 'Почати' }).click();
    for (const p of all) await expect(p.page.locator('main.wt-play[data-phase="play"]')).toBeVisible();
    for (const p of all) p.id = (await p.page.locator('.wt-seat.is-me').getAttribute('data-id'))!;
    // свої сорочкою, чужі з назвами; своїх назв (зі сторінок інших) немає ніде в DOM моєї сторінки, крім нотаток
    const seen = await Promise.all(all.map(table));
    for (const [i, p] of all.entries()) {
      expect(seen[i][p.id]).toEqual(['?', '?', '?']);
      const other = seen[(i + 1) % 3][p.id];
      expect(other.every((n) => n !== '?')).toBe(true);
      const text = await p.page.locator('main').evaluate((m) => { const c = m.cloneNode(true) as HTMLElement; c.querySelector('.wt-notes')?.remove(); return c.textContent ?? ''; });
      for (const n of other) {
        const elsewhere = seen[i][all[(i + 1) % 3].id].concat(seen[i][all[(i + 2) % 3].id]);
        if (!elsewhere.includes(n)) expect(text.includes(n!), `${p.name} бачить свою ${n}`).toBe(false);
      }
    }
    // хід першого: питання
    const turnId = await host.page.locator('.wt-seat.is-turn').getAttribute('data-id');
    const asker = all.find((p) => p.id === turnId)!;
    const target = all.find((p) => p.id !== turnId)!;
    const third = all.find((p) => p !== asker && p !== target)!;
    await asker.page.locator('.wt-to', { hasText: target.name }).click();
    await asker.page.getByRole('radio', { name: 'червоні' }).click();
    if (shots) await asker.page.screenshot({ path: `${shots}/wt-ask-${asker.name}.png`, fullPage: true });
    await asker.page.getByRole('button', { name: 'Спитати' }).click();
    for (const p of all) await expect(p.page.locator('.wt-log .wt-l')).toHaveCount(1);
    // «у тебе N» у тих, кого не питали, і правдиве; у того, кого питали, нічого
    const reds = (p: P) => seen[all.indexOf(p) === 0 ? 1 : 0][p.id].filter((n) => DECK.find((d) => d.name === n)?.color === 'red').length;
    await expect(asker.page.locator('.wt-self')).toHaveText(`у тебе ${reds(asker)}`);
    await expect(third.page.locator('.wt-self')).toHaveText(`у тебе ${reds(third)}`);
    await expect(target.page.locator('.wt-self')).toHaveCount(0);
    // нотатки: чужі картки закреслено самі, тап позначає
    const notes = third.page.locator('.wt-notes .wt-n.is-x');
    expect(await notes.count()).toBeGreaterThanOrEqual(6);
    const label = await third.page.locator('.wt-notes .wt-n:not(.is-x)').first().getAttribute('aria-label');
    const free = third.page.locator(`.wt-notes .wt-n[aria-label="${label}"]`);
    await free.click();
    await expect(free).toHaveClass(/is-x/);
    if (shots) for (const p of all) await p.page.screenshot({ path: `${shots}/wt-play-${p.name}.png`, fullPage: true });
    // наступний хід: хибне звинувачення двома тапами
    const nextId = await host.page.locator('.wt-seat.is-turn').getAttribute('data-id');
    const next = all.find((p) => p.id === nextId)!;
    const truth = seen[all.indexOf(next) === 0 ? 1 : 0][next.id];
    await next.page.getByRole('button', { name: 'Звинуватити' }).click();
    for (const [k, cat] of CATS.entries()) {
      const wrong = DECK.find((d) => d.cat === cat && (k > 0 ? d.name === truth[k] : d.name !== truth[k]))!;
      await next.page.locator('.wt-notes .wt-col').nth(k).getByRole('button', { name: new RegExp(`^${wrong.name},`) }).click();
    }
    if (shots) await next.page.screenshot({ path: `${shots}/wt-accuse-${next.name}.png`, fullPage: true });
    const sure = next.page.locator('.wt-dock .btn--primary');
    await sure.click();
    await expect(sure).toHaveText('Так, це мої');
    await next.page.waitForTimeout(500);   // за межею подвійного тапу (shared/sure.ts)
    await sure.click();
    for (const p of all) await expect(p.page.locator(`.wt-seat[data-id="${next.id}"]`)).toHaveClass(/is-out/);
    // третій звинувачує правильно: перемога
    const lastId = await host.page.locator('.wt-seat.is-turn').getAttribute('data-id');
    const last = all.find((p) => p.id === lastId)!;
    const mine = seen[all.indexOf(last) === 0 ? 1 : 0][last.id];
    await last.page.getByRole('button', { name: 'Звинуватити' }).click();
    for (const [k] of CATS.entries()) await last.page.locator('.wt-notes .wt-col').nth(k).getByRole('button', { name: new RegExp(`^${mine[k]},`) }).click();
    await last.page.locator('.wt-dock .btn--primary').click();
    await last.page.waitForTimeout(500);
    await last.page.locator('.wt-dock .btn--primary').click();
    for (const p of all) await expect(p.page.locator('main.wt-play[data-phase="over"]')).toBeVisible();
    await expect(host.page.locator('.res__t')).toHaveText(last.name);
    // після кінця свої картки видно кожному
    await expect(last.page.locator(`.wt-seat[data-id="${last.id}"] .wt-card__n`)).toHaveText(mine.map((n) => n!));
    if (shots) await host.page.waitForTimeout(2500);
    if (shots) for (const p of all) await p.page.screenshot({ path: `${shots}/wt-over-${p.name}.png`, fullPage: true });
    await host.page.getByRole('button', { name: 'Ще раз' }).click();
    for (const p of all) await expect(p.page.locator('main.wt-play[data-phase="play"] .wt-log')).toHaveCount(0);
    expect(CARD['who:0'].cat).toBe('who');
  } finally {
    for (const p of all) await p.ctx.close();
    await srv.close();
  }
});
