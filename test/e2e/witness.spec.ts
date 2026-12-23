// «Свідки» на справжніх сторінках (docs/spec-witness.md): питання в три тапи, нотатник, хибна й правильна відповідь, запізнілий, хто пішов, «Ще раз».
import { test, expect, type Page } from '@playwright/test';
import { bot, clean, enter, makeRoom, noLeaks, person, remote, synced, truth, world, type Person } from './journeys-kit.ts';
import { closeContexts } from './support.ts';
import { S } from '../../src/shared/strings/index.ts';
import { DECK, type State } from '../../src/games/witness/types.ts';
if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

/** Назвати свої: обрати три картки в нотатнику й підтвердити двома тапами. */
async function name(p: Page, cards: string[]) {
  await p.locator('.wt-name').click();
  for (const c of cards) {
    const b = p.locator(`.wt-n[data-id="${c}"]`);
    if ((await b.getAttribute('aria-pressed')) !== 'true') await b.click();
  }
  await p.locator('.wt-go').click();
  await expect(p.locator('.wt-go')).toHaveText('Точно ці?');
  await p.waitForTimeout(450);   // захист від подвійного тапу (useSure)
  await p.locator('.wt-go').click();
}

for (const phone of [false, true]) test(`партія ${phone ? 'з телефона' : 'з комп’ютера'}: питання, нотатник, помилка, перемога, «Ще раз»`, async ({ browser }) => {
  test.setTimeout(90_000);
  const w = await world();
  try {
    const olia = await person(browser, w, 'Оля', phone), marko = await person(browser, w, 'Марко'), id = await makeRoom(w, olia, 'witness');
    await enter(w, olia, id);
    await enter(w, marko, id);
    const all = [olia, marko], raw = [await remote(w, olia, id), await remote(w, marko, id)], lina = await bot(w, 'Ліна', id);
    const st = () => truth<State>(w, id);
    const must = (p: string, a: Record<string, unknown>) => (p === lina.id ? lina : raw[all.findIndex((x) => x.id === p)]).must({ ...a, turns: st().turns });
    /** Хід доходить до p, решта питає одне й те саме. */
    const turnTo = async (p: Person) => { while (st().turn !== p.id) { const t = st().turn!; await must(t, { type: 'ask', to: st().seats.find((x) => x !== t && x !== p.id), is: 'red', cat: null }); } };

    await olia.page.getByRole('button', { name: 'Почати' }).click();
    await synced(w, id, all);
    const pg = olia.page, mine = st().racks[olia.id];
    await expect(pg.locator('.wt-rack')).toHaveCount(2);
    for (const c of [st().racks[marko.id][0], st().alibi[olia.id][0]]) await expect(pg.locator(`.wt-n[data-id="${c}"]`)).toBeDisabled();
    for (const c of mine) await expect(pg.locator(`.wt-n[data-id="${c}"]`)).toBeEnabled();

    // питання: кого, що, серед яких; відповідь і «у тебе N» бачать ті, кого не питали
    await turnTo(olia);
    const go = pg.locator('.wt-go');
    await expect(go).toBeDisabled();
    await pg.locator('.wt-racks [data-id="' + marko.id + '"] button').click();
    await pg.getByRole('radio', { name: 'нічні' }).click();
    await pg.getByRole('radio', { name: 'Хто' }).click();
    await go.click();
    const q = () => st().log.findLast((e) => e.kind === 'ask' && e.by === olia.id) as Extract<State['log'][number], { kind: 'ask' }>;
    await expect.poll(() => q()?.is).toBe('night');
    expect(q()).toMatchObject({ to: marko.id, cat: 'who' });
    await expect(pg.locator('.wt-said')).toContainText(`бачить ${q().answer}`);
    await expect(pg.locator('.wt-said')).toContainText(`у тебе ${q().selfs![olia.id]}`);
    await expect(marko.page.locator('.wt-said')).toContainText(`бачить ${q().answer}`);
    await expect(marko.page.locator('.wt-said .wt-self')).toHaveCount(0);

    // своя позначка живе після перезавантаження
    const free = pg.locator('.wt-n:enabled[aria-pressed="false"]').first(), note = pg.locator(`.wt-n[data-id="${await free.getAttribute('data-id')}"]`);
    await note.click();
    await expect(note).toHaveClass(/is-x/);
    await pg.reload();
    await synced(w, id, [olia]);
    await expect(note).toHaveClass(/is-x/);
    await note.click();
    await expect(note).not.toHaveClass(/is-x/);
    expect(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    // Марко помиляється: поза грою, свої картки видно йому одразу
    await turnTo(marko);
    const his = st().racks[marko.id], seen = new Set([...Object.values(st().racks).flat(), ...st().alibi[marko.id]]);
    const wrong = await marko.page.locator('.wt-n:enabled').evaluateAll((xs) => xs.map((x) => (x as HTMLElement).dataset.id!));
    const cards = his.map((c, i) => (i ? c : wrong.find((x) => x.split(':')[0] === c.split(':')[0] && !seen.has(x)) ?? DECK.find((d) => d.cat === 'who' && d.id !== c)!.id));
    if (wrong.includes(cards[0])) await name(marko.page, cards); else await must(marko.id, { type: 'name', cards });
    await expect(marko.page.locator('.wt-me')).toHaveCount(0);
    await expect(marko.page.locator(`.wt-racks [data-id="${marko.id}"] .wt-card`)).toHaveCount(3);
    await expect(pg.locator(`.wt-racks [data-id="${marko.id}"]`)).toContainText('поза грою');

    // Оля називає свої й виграє
    await turnTo(olia);
    await name(pg, mine);
    await synced(w, id, all);
    await expect(pg.locator('dialog.res .res__win')).toContainText('Оля');
    await expect(pg.locator('.wt-rack')).toHaveCount(3);
    noLeaks(all);

    await pg.getByRole('button', { name: /Ще раз/ }).click();
    await synced(w, id, all);
    await expect(pg.locator('.wt-n[aria-pressed="true"]')).toHaveCount(0);
    noLeaks(all);
    await clean(all);
  } finally { await w.close(); }
});

test('запізнілий дивиться без нотатника; картки того, хто пішов, відкриті; останній, хто не помилився, виграє', async ({ browser }) => {
  test.setTimeout(60_000);
  const w = await world();
  try {
    const olia = await person(browser, w, 'Оля'), id = await makeRoom(w, olia, 'witness');
    await enter(w, olia, id);
    const r = await remote(w, olia, id), a = await bot(w, 'Марко', id), b = await bot(w, 'Ліна', id), c = await bot(w, 'Ян', id);
    const st = () => truth<State>(w, id);
    await r.must({ type: 'start' });
    await synced(w, id, [olia]);
    const late = await person(browser, w, 'Гість', true);
    await enter(w, late, id);
    await expect(late.page.locator('.wt-rack')).toHaveCount(4);
    await expect(late.page.locator('.wt-rack .wt-card')).toHaveCount(12);
    await expect(late.page.locator('.wt-me, .wt-go')).toHaveCount(0);

    const left = st().racks[c.id];
    await c.send({ t: 'room.leave' });
    await expect.poll(() => st().gone).toEqual(left);
    await expect(olia.page.locator('.wt-rack')).toHaveCount(2);
    await expect(olia.page.locator('.wt')).toContainText('поза столом');
    for (const x of left) await expect(olia.page.locator(`.wt-n[data-id="${x}"]`)).toBeDisabled();

    for (const p of [a, b]) {
      while (st().turn !== p.id) await r.must({ type: 'skip', turns: st().turns });
      const [who, ...rest] = st().racks[p.id];
      await p.must({ type: 'name', turns: st().turns, cards: [who === 'who:0' ? 'who:1' : 'who:0', ...rest] });
    }
    await synced(w, id, [olia, late]);
    await expect(olia.page.locator('dialog.res .res__win')).toContainText('Оля');
    noLeaks([olia, late]);
    await clean([olia, late]);
  } finally { await w.close(); }
});

test('меню корони: «Пропустити хід» передає хід, «Завершити партію» закінчує без переможця', async ({ browser }) => {
  const w = await world();
  try {
    const olia = await person(browser, w, 'Оля', true), id = await makeRoom(w, olia, 'witness');
    await enter(w, olia, id);
    const r = await remote(w, olia, id);
    for (const n of ['Марко', 'Ліна']) await bot(w, n, id);
    await r.must({ type: 'start' });
    await synced(w, id, [olia]);
    const st = () => truth<State>(w, id), pg = olia.page, first = st().turn, acts = pg.locator('dialog[open] .pm__act');
    await pg.locator('.crown-btn').first().click();
    await acts.filter({ hasText: S.wtSkip }).click();
    await expect.poll(() => st().turn).not.toBe(first);
    await expect(acts).toHaveCount(0);
    await pg.locator('.crown-btn').first().click();
    await acts.filter({ hasText: S.endGame }).click();
    await pg.waitForTimeout(450);
    await acts.filter({ hasText: S.endGameSure }).click();
    await synced(w, id, [olia]);
    await expect(pg.locator('dialog.res')).toContainText(S.wtNobody);
    await expect(pg.locator('.wt-rack')).toHaveCount(3);
    await clean([olia]);
  } finally { await w.close(); }
});
