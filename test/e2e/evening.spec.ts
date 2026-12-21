// Вечір картинкою (src/room/Evening.tsx): з другої партії кнопка в підсумках, комп’ютер зберігає PNG, телефон ділиться файлом.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { State } from '../../src/games/whoami/types.ts';
import { S } from '../../src/shared/strings/index.ts';
import { closeContexts } from './support.ts';
import { clean, enter, makeRoom, person, remote, truth, world } from './journeys-kit.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

test('Вечір картинкою: після другої партії, зберегти на комп’ютері й поділитися з телефона', async ({ browser }) => {
  const w = await world();
  try {
    const all = await Promise.all([['Іван', false], ['Оля', true], ['Марко', false]].map(([n, ph]) => person(browser, w, n as string, ph as boolean)));
    const [ivan, olia] = all, id = await makeRoom(w, ivan, 'whoami');
    // телефон: системне «Поділитися» підмінене, лишає ім’я й тип файлу
    await olia.page.addInitScript(() => Object.assign(navigator, { canShare: () => true, share: async (d: ShareData) => { (window as unknown as { shared: string }).shared = `${d.files![0].name} ${d.files![0].type}`; } }));
    for (const p of all) await enter(w, p, id);
    for (const p of all) await remote(w, p, id);
    const st = () => truth<State>(w, id);
    /** Той, хто питає, вгадав, далі партію завершено: один переможець. */
    const win = async () => {
      const s = st(), q = s.q, by = s.asker!;
      for (const p of all.filter((x) => x.id !== by)) if (st().q === q) await p.remote!.must({ type: 'vote', q, answer: 'got' });
      if (st().phase !== 'over') await ivan.remote!.must({ type: 'endGame' });
      return all.find((p) => p.id === by)!.name;
    };
    const eve = (p: Page) => p.locator('dialog.res').getByRole('button', { name: S.eveningCard });

    await ivan.remote!.must({ type: 'start' });
    const wins = [await win()];
    await expect(ivan.page.locator('dialog.res')).toBeVisible();
    await expect(eve(ivan.page)).toHaveCount(0);
    await ivan.remote!.must({ type: 'rematch' });
    wins.push(await win());

    await eve(ivan.page).click();
    const sheet = ivan.page.locator('dialog.evc');
    const label = (await sheet.getByRole('img').getAttribute('aria-label'))!;
    for (const p of all) expect(label).toContain(`${p.name}: ${S.winsN(wins.filter((n) => n === p.name).length)}`);
    const [file] = await Promise.all([ivan.page.waitForEvent('download'), sheet.getByRole('button', { name: S.eveningSave }).click()]);
    expect(file.suggestedFilename()).toMatch(/^korobka-\d{4}-\d\d-\d\d\.png$/);
    const png = readFileSync(await file.path());
    expect([png.toString('latin1', 1, 4), png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual(['PNG', 1080, 1350]);
    expect(png.length).toBeGreaterThan(15_000);   // не порожнє тло
    await ivan.page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);

    await eve(olia.page).click();
    await olia.page.locator('dialog.evc').getByRole('button', { name: S.eveningShare }).click();
    await expect.poll(() => olia.page.evaluate(() => (window as unknown as { shared?: string }).shared)).toMatch(/^korobka-.+\.png image\/png$/);
    await olia.page.keyboard.press('Escape');

    // у кімнаті, звідки розходяться, картинка теж є
    await ivan.page.getByRole('button', { name: S.resToRoom }).click();
    const lobby = olia.page.locator('main.wh-lobby').getByRole('button', { name: S.eveningCard });
    await lobby.click();
    await expect(olia.page.locator('dialog.evc').getByRole('button', { name: S.eveningShare })).toBeEnabled();
    await clean(all);
  } finally { await w.close(); }
});
