// Якорі людей і наліпка в того, на кого чекають (src/room/Throw.tsx, ui.tsx who), у кожній грі на 1440, 390 і 360: рівно одна видима
// фішка на людину за столом і в аркуші підсумків, реакція йде від неї, а не з кнопки чату; кидок одним тапом бачать усі, відлуння
// свого кидка не малюється вдруге, на людині не більше трьох, і ні наліпка, ні рейка не лягають на плитки дошки чи поля.
import { expect, test, type Page } from '@playwright/test';
import type { GameId } from '../../src/games/meta.ts';
import { actor as cn } from '../../src/games/codenames/signal.ts';
import { actor as dc } from '../../src/games/detective/signal.ts';
import { actor as mk } from '../../src/games/masks/signal.ts';
import { actor as dl } from '../../src/games/doodle/signal.ts';
import { actor as bs } from '../../src/games/battleship/signal.ts';
import { actor as wt } from '../../src/games/witness/signal.ts';
import { actor as wh } from '../../src/games/whoami/signal.ts';
import { bot, clean, enter, makeRoom, person, remote, synced, world } from './journeys-kit.ts';
import { closeContexts } from './support.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

const ACTOR = { codenames: cn, detective: dc, masks: mk, whoami: wh, doodle: dl, witness: wt, battleship: bs } as Record<GameId, (v: never) => string | null>;
/** Скільки видимих фішок-якорів у кожного з ids: в аркуші підсумків чи поза ним. */
const anchors = (page: Page, ids: string[], res: boolean) => page.evaluate(([ids, res]) => ids.map((id) => [...document.querySelectorAll(`[data-who~="${id}"]`)]
  .filter((e) => !!e.closest('.res') === res && e.getBoundingClientRect().width > 0).length), [ids, res] as const);
/** Імена переходу av-*, що стоять на екрані двічі: такий перехід обірвався б (room.css, лише під is-vt). */
const twins = (page: Page) => page.evaluate(() => {
  const root = document.documentElement.classList;
  root.add('is-vt');
  const all = [...document.querySelectorAll('[data-vt]')].filter((e) => e.getClientRects().length).map((e) => getComputedStyle(e).viewTransitionName);
  root.remove('is-vt');
  return { names: all.length, twins: all.filter((n, i) => n !== 'none' && all.indexOf(n) !== i) };
});
/** Чи лягло щось із sel на плитку дошки чи поле вводу. */
const covers = (page: Page, sel: string) => page.evaluate((sel) => {
  const hit = (a: DOMRect, b: DOMRect) => a.width > 0 && b.width > 0 && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  const under = [...document.querySelectorAll('.tile, .play input, .play textarea')].map((e) => e.getBoundingClientRect());
  return [...document.querySelectorAll(sel)].some((e) => under.some((u) => hit(e.getBoundingClientRect(), u)));
}, sel);

for (const game of ['codenames', 'whoami', 'masks', 'detective', 'battleship'] as const) {
  test(`${game}: один якір на людину, наліпка летить у того, на кого чекають`, async ({ browser }) => {
    test.setTimeout(90_000);
    const w = await world();
    try {
      const people = await Promise.all([person(browser, w, 'Іван'), person(browser, w, 'Оля', true), person(browser, w, 'Марко', true)]);
      await people[2].page.setViewportSize({ width: 360, height: 640 });
      const id = await makeRoom(w, people[0], game);
      for (const p of people) await enter(w, p, id);
      for (const p of people) await remote(w, p, id);
      const bots = [await bot(w, 'Денис', id), await bot(w, 'Катя', id)];
      const ids = [...people.map((p) => p.id), ...bots.map((b) => b.id)], one = ids.map(() => 1);
      const [host] = people;
      const everyone = [...people.map((p) => p.remote!), ...bots];
      for (const r of everyone) await r.until((x) => x.members.length === 5, 'усі');
      // лобі: рівно один якір на людину
      for (const p of people) await expect.poll(() => anchors(p.page, ids, false), `лобі ${p.name}`).toEqual(one);
      await host.remote!.must({ type: 'start' });
      if (game === 'masks') for (const r of everyone) await r.must({ type: 'ready' });
      if (game === 'battleship') await host.remote!.must({ type: 'ready', on: true });   // помаранчеві готові: чекають на синіх
      await synced(w, id, people);
      for (const p of people) await expect.poll(() => anchors(p.page, ids, false), `гра ${p.name}`).toEqual(one);
      for (const p of people) {
        await expect(p.page.locator('.flights > *')).toHaveCount(0);   // «Хто я?»: картка в польоті імені не має, після роздачі має кожна
        const t = await twins(p.page);
        expect([t.names > 0, t.twins], `імена переходу ${p.name}`).toEqual([true, []]);
      }

      const to = ACTOR[game](host.remote!.view() as never)!;
      expect(ids).toContain(to);
      const idle = people.filter((p) => p.id !== to);
      expect(await people.find((p) => p.id === to)?.page.locator('.rail').count() ?? 0, 'у того, чий хід, рейки немає').toBe(0);
      for (const p of idle) {
        const page = p.page, more = page.locator('.rail--c > .rail__e');
        const stuck = page.locator(`.thr[data-to="${to}"]`), sticker = page.locator('.rail:not(.rail--c) .rail__e, .rail__w .rail__e');
        await expect(page.locator('.rail').first()).toBeVisible();   // «Хто я?»: рейка з’являється, коли картку роздано
        await expect(stuck).toHaveCount(0);   // чужі попередні вже відпали
        for (let i = 0; i < 4; i++) {
          if (await more.count()) {
            await more.click();
            await expect(page.locator('.rail__w')).toBeVisible();
            await page.waitForTimeout(200);
            expect(await covers(page, '.rail__in'), 'рейка на дошці').toBe(false);
          }
          // фішка ще летить на місце (як на старті партії): наліпка цілиться туди, де та стане, а не на дошку під нею
          if (i === 0) await page.evaluate((to) => { for (const e of document.querySelectorAll(`[data-who~="${to}"]`)) e.animate([{ translate: `0 ${e.getBoundingClientRect().top > innerHeight / 2 ? -220 : 220}px` }, { translate: '0 0' }], { duration: 900, easing: 'ease-in' }); }, to);
          await sticker.nth(i).click();
          if (i === 0) {
            await expect(stuck).toHaveCount(1);
            const eye = people.find((q) => q !== p)!.page;
            await expect(eye.locator(`.thr[data-to="${to}"]`), 'бачать інші').toHaveCount(1);
            await page.waitForTimeout(450);   // відлуння вже прийшло, наліпка долетіла
            expect([await stuck.count(), await page.locator('.tfx__r').count()], 'відлуння свого кидка').toEqual([1, 0]);
            await expect.poll(() => covers(page, '.thr'), { message: `${p.name}: наліпка на дошці чи полі`, timeout: 500, intervals: [50] }).toBe(false);   // на телефоні політ через усе поле триває до 480 мс
          }
        }
        await page.waitForTimeout(500);
        await expect.poll(() => stuck.count(), { message: 'четверта збила першу', timeout: 700, intervals: [50] }).toBe(3);
        expect((await stuck.evaluateAll((l) => l.map((e) => (e as HTMLElement).dataset.spot))).sort(), 'троє кожна на своєму місці').toEqual(['0', '1', '2']);
        await expect(stuck).toHaveCount(0, { timeout: 5000 });
        await page.waitForTimeout(1500);   // ліміт 5 за 3 с на людину
      }

      // звичайна реакція злітає від фішки людини, а не з кнопки чату
      await bots[1].send({ t: 'chat.react', e: 0 });
      for (const p of people) {
        await expect(p.page.locator('.tfx__at')).toHaveCount(1);
        await expect(p.page.locator('.tfx__at--who')).toHaveCount(0);
      }

      await host.remote!.must({ type: 'endGame' });
      await synced(w, id, people);
      // підсумки: у кожного фішка в аркуші чи за столом (Кодові імена від 1024: рейки обабіч смуги), і в кожному шарі не більше однієї
      for (const p of people) {
        await expect(p.page.locator('.res')).toBeVisible();
        await expect.poll(async () => {
          const [sheet, table] = [await anchors(p.page, ids, true), await anchors(p.page, ids, false)];
          return ids.map((_, i) => sheet[i] <= 1 && table[i] <= 1 && sheet[i] + table[i] > 0);
        }, `підсумки ${p.name}`).toEqual(ids.map(() => true));
        expect((await twins(p.page)).twins, `імена в підсумках ${p.name}`).toEqual([]);
        await p.page.reload();   // перший знімок уже з підсумками: імена несе аркуш
        await expect(p.page.locator('.res')).toBeVisible();
        const t = await twins(p.page);
        expect([t.names > 0, t.twins], `імена після перезавантаження ${p.name}`).toEqual([true, []]);
      }
      await clean(people);
    } finally {
      await w.close();
    }
  });
}
