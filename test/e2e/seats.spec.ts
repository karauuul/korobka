// Лобі (src/room/lobby.tsx): новачок падає на своє місце рівно раз у кожній грі (useArrivals), а в іграх з Seats ще й місця до
// мінімуму, порядок, корона, «Дивитися» і «Сісти», і повний стіл на 360×640 без прокрутки.
import { expect, test, type Locator } from '@playwright/test';
import { GAMES } from '../../src/games/meta.ts';
import { bot, enter, makeRoom, person, world } from './journeys-kit.ts';
import { closeContexts } from './support.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

for (const game of ['codenames', 'whoami', 'masks', 'detective', 'doodle', 'witness', 'battleship'] as const) {
  test(`${game}: новачок падає на місце раз, місця лобі`, async ({ browser }) => {
    test.setTimeout(60_000);
    const w = await world();
    try {
      const host = await person(browser, w, 'Іван'), page = host.page, seats = page.locator('.seats__l > li'), free = page.locator('.seat--free');
      await page.addInitScript(() => {
        const fell: Record<string, number> = {}, lead: (string | undefined)[] = [], was = Element.prototype.animate;
        Object.assign(window, { fell, lead });
        Element.prototype.animate = function (k, o) {
          const id = this.closest('li')?.querySelector<HTMLElement>('[data-who]')?.dataset.who;
          if (id && typeof o === 'object' && o.id === 'fall') {
            fell[id] = (fell[id] ?? 0) + 1;
            requestAnimationFrame(() => lead.push(document.querySelector('.btn--primary')?.textContent ?? ''));   // головна дія, поки фішка летить
          }
          return was.call(this, k, o);
        };
      });
      const id = await makeRoom(w, host, game);
      await enter(w, host, id);
      const { min, max } = GAMES[game], own = game !== 'codenames', pick = game === 'masks' || game === 'detective';   // pick: місце беруть і лишають самі
      if (own) await expect(seats).toHaveCount(min);
      if (own) await expect(free).toHaveCount(min - 1);
      const olia = await bot(w, 'Оля', id), marko = await bot(w, 'Марко', id);
      const fell = () => page.evaluate(() => (window as unknown as { fell: Record<string, number> }).fell);
      await expect.poll(fell).toEqual({ [olia.id]: 1, [marko.id]: 1 });
      if (!own) return;

      await expect(seats.first().locator('.host')).toHaveCount(1);
      await expect(page.locator('.seats .host')).toHaveCount(1);
      await expect(page.locator('.seat__i')).toHaveText(game === 'detective' ? ['1', '2', '3'] : []);
      // меню гравця з плити: у вікні, Escape повертає фокус на плиту
      const menu = async (from: Locator) => {
        await from.click();
        const pm = page.locator('dialog.pm[open]');
        await expect(pm).toBeVisible();
        await page.waitForTimeout(300);
        const r = (await pm.boundingBox())!;
        expect([r.x >= 0, r.y >= 0, r.x + r.width <= 1440, r.y + r.height <= 900], 'меню у вікні').toEqual([true, true, true, true]);
        await page.keyboard.press('Escape');
        await expect(pm).toHaveCount(0);
        await expect(from).toBeFocused();
      };
      await menu(page.locator('button.seat.pp', { hasText: 'Марко' }));
      if (pick) {
        await marko.must(game === 'masks' ? { type: 'seat', sit: false } : { type: 'seat', on: false });
        await menu(page.locator('.seats__w button.who', { hasText: 'Марко' }));
        await marko.must(game === 'masks' ? { type: 'seat', sit: true } : { type: 'seat', on: true });
        await expect(page.locator('.seats__w')).toHaveCount(0);
        await page.getByRole('button', { name: 'Дивитися' }).click();
        await expect(page.locator('.seats__w .who')).toHaveText(['Іван']);
        await page.locator('button.seat--free').click();
        await expect(page.locator('.seats__w')).toHaveCount(0);
        await expect(page.locator('.seats__l > [data-me]')).toHaveCount(1);
      }
      for (let i = 3; i < max; i++) await bot(w, i === 3 ? 'Всеволодович' : `Гравець ${i}`, id);
      await expect(page.locator('.seat.pp')).toHaveCount(max);
      await expect(free).toHaveCount(0);
      expect(Object.values(await fell()).every((n) => n === 1), 'кожен падає раз').toBe(true);
      // «Почати» стає можливим, коли фішка вдарилась об стіл, а не раніше: доти кнопка стоїть, як була
      const lead = await page.evaluate(() => (window as unknown as { lead: string[] }).lead), start = page.getByRole('button', { name: 'Почати' });
      if (min > 2) expect(lead[min - 2], 'поки летить той, хто наповнив стіл').toContain('Запросити');
      await expect(start).toBeEnabled();
      const guest = await person(browser, w, 'Катя', true);
      await guest.page.setViewportSize({ width: 360, height: 640 });
      await enter(w, guest, id);
      await expect(guest.page.locator('.seat.pp')).toHaveCount(max);
      for (const p of [page, guest.page]) expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'ширше за вікно').toBeLessThanOrEqual(0);
      for (const p of [page, guest.page]) expect(await p.locator('.seat__t').evaluateAll((all) => all.filter((n) => n.scrollWidth > n.clientWidth + 1).map((n) => n.textContent)), 'обрізані ніки').toEqual([]);
      expect(await page.locator('.seat__n').evaluateAll((all) => new Set(all.map((n) => getComputedStyle(n).fontSize)).size), 'один кегль на стіл').toBe(1);
      expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight), 'повний стіл у вікні').toBeLessThanOrEqual(0);
      // «Запускає …» на картоні читається (5.4:1), а знаки не зникають, коли висоту плиті дає лише min-height (Chrome рахує тоді cqh нулем)
      await expect(guest.page.locator('.hold__t').first()).toHaveCSS('color', 'rgb(74, 52, 36)');
      for (const [p, width, height] of [[guest.page, 360, 560], [page, 844, 390]] as const) {
        const was = p.viewportSize()!;
        await p.setViewportSize({ width, height });
        await expect.poll(() => p.locator('.seat.pp .sign').evaluateAll((all) => Math.min(...all.map((e) => e.getBoundingClientRect().width))), `знаки на ${width}x${height}`).toBeGreaterThanOrEqual(28);
        await p.setViewportSize(was);
      }
      // старт: плити падають завісою, після неї в шарі польотів нічого
      await start.click();
      await expect(page.locator('.flights .seat')).toHaveCount(max);
      if (pick) await expect(page.locator('.flights > .av').first(), 'фішка зривається з плити й летить на своє місце').toBeAttached();
      await expect(page.locator('.flights > *')).toHaveCount(0);
      await expect(page.locator('.lob')).toHaveCount(0);
    } finally {
      await w.close();
    }
  });
}
