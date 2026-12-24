// Партія Морського бою (docs/spec-battleship.md): комп’ютер, телефон і глядач через UI, справжній сервер і сокети. Команди в лобі,
// розстановка, приціл і постріл, перехід ходу, меню корони, чужого флоту немає ні в DOM, ні в кадрах, потоплений флот, «Ще раз».
import { expect, test } from '@playwright/test';
import type { State, Team } from '../../src/games/battleship/types.ts';
import { clean, enter, makeRoom, noLeaks, person, remote, synced, truth, world, type Person } from './journeys-kit.ts';
import { closeContexts } from './support.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

const sea = (p: Person, t: Team) => p.page.locator(`.bs-sea[data-team="${t}"]`);
const ships = (p: Person, t: Team) => sea(p, t).locator('.bs-fleet > .bs-ship');
const btn = (p: Person, name: string | RegExp) => p.page.getByRole('button', { name });

test('Морський бій: команди, розстановка, постріли з комп’ютера й телефона, глядач, перемога, «Ще раз»', async ({ browser }) => {
  test.setTimeout(120_000);
  const w = await world();
  try {
    const [host, olya, marko] = await Promise.all([person(browser, w, 'Іван'), person(browser, w, 'Оля', true), person(browser, w, 'Марко')]);
    const id = await makeRoom(w, host, 'battleship'), all = [host, olya, marko], s = () => truth<State>(w, id);
    for (const p of all) await enter(w, p, id);
    for (const p of all) await expect(p.page.locator('.bs-side .seat.pp')).toHaveCount(3);
    // Марко переходить до синіх: 1 проти 2
    await btn(marko, 'Змінити команду').click();
    for (const p of all) await expect(p.page.locator('.bs-side.is-b .seat.pp')).toHaveCount(2);
    // хто стріляє першим обирає лише той, хто керує
    await expect(olya.page.getByRole('radio')).toHaveCount(0);
    await host.page.getByRole('radio', { name: 'Сині' }).click();
    await expect.poll(() => s().first).toBe('b');
    await btn(host, 'Почати').click();
    await synced(w, id, all);

    // розстановка: лише свій флот
    const mine = { [host.id]: 'a', [olya.id]: 'b', [marko.id]: 'b' } as Record<string, Team>;
    for (const p of all) {
      await expect(p.page.locator('.bs-sea')).toHaveCount(1);
      await expect(ships(p, mine[p.id])).toHaveCount(10);
    }
    const before = JSON.stringify(s().fleets.a);
    await btn(host, 'Перемішати').click();
    await expect.poll(() => JSON.stringify(s().fleets.a)).not.toBe(before);
    await btn(host, 'Готово').click();
    await expect(olya.page.locator('.bs-head')).toContainText('Суперники готові');
    await btn(marko, 'Готово').click();
    await synced(w, id, all);

    // глядач посеред партії: обидва поля без жодного корабля
    const late = await person(browser, w, 'Катя');
    await enter(w, late, id);
    all.push(late);
    await expect(late.page.locator('.bs-sea')).toHaveCount(2);
    await expect(late.page.locator('.bs-fleet > .bs-ship')).toHaveCount(0);

    // бій: на комп’ютері два поля, на телефоні одне, у свій хід поле суперників
    await expect(ships(host, 'a')).toHaveCount(10);
    await expect(ships(host, 'b')).toHaveCount(0);
    await expect(olya.page.locator('.bs-sea')).toHaveCount(1);
    await expect(sea(olya, 'a')).toHaveClass(/is-target/);
    await expect(btn(host, /Вогонь|Обери ціль/)).toHaveCount(0);
    await expect(btn(olya, 'Обери ціль')).toBeDisabled();

    /** Постріл через UI: у корабель чи повз. */
    const shoot = async (p: Person, hit: boolean) => {
      const foe: Team = mine[p.id] === 'a' ? 'b' : 'a', decks = new Set(s().fleets[foe].flat()), used = new Set([...s().shots[foe], ...s().auto[foe]]);
      const cell = Array.from({ length: 100 }, (_, i) => i).find((i) => decks.has(i) === hit && !used.has(i))!;
      await sea(p, foe).locator(`button.bs-c[data-i="${cell}"]`).click();
      await btn(p, /Вогонь/).click();
      await expect.poll(() => s().shots[foe].includes(cell)).toBe(true);
      return cell;
    };
    const hit = await shoot(olya, true);
    for (const p of all) await expect(p.page.locator(`.bs-sea[data-team="a"] [data-hit="${hit}"]`)).toHaveCount(1);
    expect(s().turn, 'влучання лишає хід').toBe('b');
    await shoot(olya, false);
    await expect(btn(host, 'Обери ціль')).toBeVisible();
    // після промаху телефон повертається на своє поле; вкладка відкриває чуже
    await expect(sea(olya, 'b')).toBeVisible();
    await olya.page.getByRole('tab', { name: 'Їхній флот' }).click();
    await expect(sea(olya, 'a')).toBeVisible();
    await expect(ships(olya, 'a')).toHaveCount(s().last ? s().fleets.a.filter((x) => x.every((c) => s().shots.a.includes(c))).length : 0);

    // меню корони: пропустити хід
    const acts = host.page.locator('dialog[open] .pm__act');
    await host.page.locator('.crown-btn').first().click();
    await acts.filter({ hasText: 'Пропустити хід' }).click();
    await expect.poll(() => s().turn).toBe('b');
    await shoot(olya, false);
    await host.page.keyboard.press('Escape');

    // Іван топить увесь флот: спершу через UI, решту сокетом
    await shoot(host, true);
    const r = await remote(w, host, id);
    while (s().phase === 'fire') await r.must({ type: 'fire', n: s().n, cell: s().fleets.b.flat().find((c) => !s().shots.b.includes(c))! });
    noLeaks(all);
    await synced(w, id, all);
    for (const p of all) await expect(p.page.locator('.res__t')).toHaveText('Помаранчеві');
    await expect(host.page.locator('.res__win')).toContainText('Іван');
    for (const t of ['a', 'b'] as const) await expect(ships(late, t)).toHaveCount(10);

    await btn(host, 'Ще раз').click();
    await synced(w, id, all);
    await expect.poll(() => s().first, 'реванш: першими інші').toBe('a');
    expect(s().teams[late.id], 'хто дивився, сідає в меншу команду').toBe('a');
    await expect(ships(late, 'a')).toHaveCount(10);
    noLeaks(all);
    await clean(all);
  } finally {
    await w.close();
  }
});

test('Морський бій: «Завершити партію» з меню корони закінчує без переможця, обидва флоти відкриті', async ({ browser }) => {
  const w = await world();
  try {
    const [host, olya] = await Promise.all([person(browser, w, 'Іван'), person(browser, w, 'Оля', true)]);
    const id = await makeRoom(w, host, 'battleship'), all = [host, olya];
    for (const p of all) await enter(w, p, id);
    await btn(host, 'Почати').click();
    await synced(w, id, all);
    await btn(host, 'Готово').click();
    await btn(olya, 'Готово').click();
    await synced(w, id, all);
    await host.page.locator('.crown-btn').first().click();
    const acts = host.page.locator('dialog[open] .pm__act');
    await acts.filter({ hasText: 'Завершити партію' }).click();
    await host.page.waitForTimeout(500);
    await acts.filter({ hasText: 'Так, завершити' }).click();
    await synced(w, id, all);
    for (const p of all) await expect(p.page.locator('.res__t')).toHaveText('Без переможця');
    for (const t of ['a', 'b'] as const) await expect(ships(host, t)).toHaveCount(10);
    noLeaks(all);
    await clean(all);
  } finally {
    await w.close();
  }
});

test('Морський бій боком на телефоні: поле, хід і кнопка на екрані разом', async ({ browser }) => {
  const w = await world();
  try {
    const [host, olya] = await Promise.all([person(browser, w, 'Іван'), person(browser, w, 'Оля', true)]);
    const id = await makeRoom(w, host, 'battleship'), all = [host, olya];
    for (const p of all) { await enter(w, p, id); await remote(w, p, id); }
    await host.remote!.must({ type: 'start' });
    for (const p of all) await p.remote!.must({ type: 'ready', on: true });
    await host.remote!.must({ type: 'skip', turns: truth<State>(w, id).turns });
    for (const [width, height] of [[667, 375], [844, 390], [932, 430]] as const) {
      await olya.page.setViewportSize({ width, height });
      await expect(sea(olya, 'a').locator('[data-i="99"]')).toBeInViewport({ ratio: 0.9 });
      await expect(sea(olya, 'a').locator('[data-i="0"]')).toBeInViewport({ ratio: 1 });
      await expect(btn(olya, 'Обери ціль')).toBeInViewport({ ratio: 1 });
      expect(await olya.page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    }
    await clean(all);
  } finally {
    await w.close();
  }
});
