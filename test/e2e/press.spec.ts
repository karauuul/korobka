import { expect, test, type Locator } from '@playwright/test';
import { S } from '../../src/shared/strings/index.ts';
import { bot, clean, enter, makeRoom, person, remote, truth, world } from './journeys-kit.ts';
import { closeContexts, entered } from './support.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

test('втиск: кнопка тоне в кадрі дотику, стоїть щонайменше 90 мс і вертається; прокрутка скасовує одразу', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#slot .call')).toBeVisible();
  await entered(page);
  const r = await page.evaluate(async () => {
    const b = document.querySelector<HTMLElement>('#slot .call')!, y = () => b.getBoundingClientRect().top;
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
    return { edge: parseFloat(getComputedStyle(b).getPropertyValue('--edge')), sank, held, back, cancelled: !b.hasAttribute('data-down') };
  });
  expect(r.edge).toBeGreaterThan(1);
  expect(r.sank).toBeCloseTo(r.edge, 1);
  expect(r.held).toBeGreaterThanOrEqual(89);
  expect(r.back).toBeCloseTo(0, 1);
  expect(r.cancelled).toBe(true);
});

test('подвійний тап по «До кімнати» не починає нову партію; швидкі тапи по сусідніх кнопках проходять обидва', async ({ browser }) => {
  const w = await world();
  try {
    const host = await person(browser, w, 'Іван', true), p = host.page, id = await makeRoom(w, host, 'whoami');
    await enter(w, host, id); const r = await remote(w, host, id);
    for (const n of ['Марко', 'Катя', 'Ліля']) await bot(w, n, id);
    await r.until((x) => x.members.length === 4, 'четверо');
    await r.must({ type: 'start' });
    const s = truth<{ asker: string; seats: string[] }>(w, id), phase = () => truth<{ phase: string }>(w, id).phase;
    s.asker = s.seats.find((x) => x !== host.id)!;
    await p.reload();
    const at = async (l: Locator, dx = 0.5) => { const b = (await l.boundingBox())!; return [b.x + b.width * dx, b.y + b.height / 2] as const; };
    // «Так» біля правого краю й одразу «Ні» біля лівого: між тапами кілька px, але це дві кнопки
    const no = p.locator('.wh-a.is-no');
    await expect(no).toBeVisible();
    const [a, b] = [await at(p.locator('.wh-a.is-yes'), 0.98), await at(no, 0.02)];
    expect(b[0] - a[0], 'менше за межу одного місця').toBeLessThan(24);
    await p.touchscreen.tap(...a);
    await p.touchscreen.tap(...b);
    await expect(no).toHaveAttribute('aria-pressed', 'true');

    await r.must({ type: 'endGame' });
    const room = p.locator('.res__cta .btn', { hasText: S.resToRoom });
    await expect(p.locator('.res[data-wait]')).toHaveCount(0);
    await room.click({ trial: true });   // аркуш стоїть
    const spot = await at(room);
    await p.touchscreen.tap(...spot);
    await expect.poll(() => p.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('button')?.textContent, spot), { intervals: [20] }).toContain(S.whStart);
    await p.touchscreen.tap(...spot);
    await p.waitForTimeout(600);
    expect(phase()).toBe('setup');
    await p.touchscreen.tap(...spot);   // після паузи це вже свідомий тап
    await expect.poll(phase).not.toBe('setup');
    await clean([host]);
  } finally { await w.close(); }
});

test('подвійний тап по «Грати» на головній не роздає партію в лобі, що відкрилось', async ({ browser }) => {
  const w = await world();
  try {
    const host = await person(browser, w, 'Іван', true), p = host.page, id = await makeRoom(w, host, 'whoami');
    await enter(w, host, id); const r = await remote(w, host, id);
    for (const n of ['Марко', 'Катя', 'Ліля']) await bot(w, n, id);
    await r.until((x) => x.members.length === 4, 'четверо');
    await p.goto(`${w.base}/`);
    const go = p.locator('#slot .call');
    await expect(go).toBeVisible();
    await entered(p);
    const b = (await go.boundingBox())!, spot = [b.x + b.width / 2, b.y + b.height / 2] as const;
    await p.touchscreen.tap(...spot);
    await p.waitForURL(/\/r\//, { waitUntil: 'commit' });
    // другий тап щойно «Почати» стала під пальцем; час у сторінці, бо машина тесту може бути повільною
    await p.waitForFunction(([x, y, t]) => document.elementFromPoint(x as number, y as number)?.closest('button')?.textContent?.includes(t as string), [...spot, S.whStart]);
    await p.touchscreen.tap(...spot);
    await p.waitForTimeout(900);
    expect(truth<{ phase: string }>(w, id).phase).toBe('setup');
    await p.touchscreen.tap(...spot);
    await expect.poll(() => truth<{ phase: string }>(w, id).phase).not.toBe('setup');
    await clean([host]);
  } finally { await w.close(); }
});
