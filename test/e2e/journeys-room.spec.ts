// Подорож кімнати (бриф t3/journeys): код з помилкою, повна кімната (24 учасники, 25-й бачить «Кімната повна»), той самий акаунт
// у двох браузерах, передача корони, вихід і повторний вхід того самого вечора, чат і реакції між сторінками.
import { expect, test } from '@playwright/test';
import { S } from '../../src/shared/strings/index.ts';
import { closeContexts } from './support.ts';
import { bot, clean, enter, live, makeRoom, person, remote, screenOf, synced, watchPage, world, type Person } from './journeys-kit.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

test('кімната: хибний код, той самий акаунт у двох браузерах, корона, вихід і повернення, чат', async ({ browser }) => {
  test.setTimeout(120_000);
  const w = await world();
  try {
    const [ivan, olia, marko] = await Promise.all(['Іван', 'Оля', 'Марко'].map((n) => person(browser, w, n)));
    const all: Person[] = [ivan, olia, marko];
    const id = await makeRoom(w, ivan, 'codenames');
    for (const p of all) await enter(w, p, id);
    for (const p of all) await remote(w, p, id);
    const code = live(w, id).code;

    // ---------- код з помилкою: 404 і посилання на неіснуючу кімнату веде на головну ----------
    const wrong = code === '1000' ? '1001' : '1000';
    expect((await olia.ctx.request.get(`${w.base}/api/rooms/${wrong}`)).status()).toBe(404);
    expect((await olia.ctx.request.get(`${w.base}/api/rooms/${code}`)).status()).toBe(200);
    const lost = await olia.ctx.newPage();
    await lost.goto(`${w.base}/r/ZZZZZZZZZZ`);
    await expect(lost).toHaveURL(/\/\?gone=$/);
    await lost.close();

    // ---------- той самий акаунт у другому браузері: та сама людина, не другий учасник ----------
    const twin = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await twin.addCookies(await olia.ctx.cookies(w.base));
    const tp = await twin.newPage();
    watchPage(olia, tp);
    await enter(w, olia, id, tp);
    expect(live(w, id).members.size).toBe(3);
    await synced(w, id, [olia.page, tp]);

    // ---------- корона: власник передає Олі; шеврон гри лише в того, хто керує ----------
    await expect(ivan.page.locator('.gpick')).toHaveCount(1);
    await expect(olia.page.locator('.gpick')).toHaveCount(0);
    expect((await ivan.remote!.send({ t: 'room.crown', user: olia.id })).ok).toBe(true);
    for (const page of [olia.page, tp]) await expect(page.locator('.gpick')).toHaveCount(1);
    await expect(ivan.page.locator('.gpick')).toHaveCount(0);
    expect((await ivan.remote!.send({ t: 'room.pick', game: 'masks' })).ok).toBe(false);
    expect((await olia.remote!.send({ t: 'room.pick', game: 'masks' })).ok).toBe(true);
    for (const page of [ivan.page, olia.page, marko.page, tp]) await expect(screenOf(page, 'masks')).toBeVisible();

    // ---------- чат і реакція: з другого браузера Олі, видно в усіх ----------
    expect((await olia.remote!.send({ t: 'chat.say', text: 'привіт з телефона' })).ok).toBe(true);
    for (const p of all) await expect.poll(() => p.frames.some((f) => f.m.t === 'chat' && f.m.line.text === 'привіт з телефона')).toBe(true);

    // ---------- Марко виходить і повертається того самого вечора: знову учасник, сторінка на тій самій грі ----------
    expect((await marko.remote!.send({ t: 'room.leave' })).ok).toBe(true);
    await marko.page.waitForURL(`${w.base}/`);
    expect(live(w, id).members.has(marko.id)).toBe(false);
    await enter(w, marko, id);
    await remote(w, marko, id);
    expect(live(w, id).members.has(marko.id)).toBe(true);
    await synced(w, id, all);
    // хто вийшов сам, не прибраний: повернення пускає, корону власник не втратив
    expect(live(w, id).ownerId).toBe(olia.id);

    // ---------- вихід з одного браузера Олі закриває й другий ----------
    expect((await olia.remote!.send({ t: 'room.leave' })).ok).toBe(true);
    for (const page of [olia.page, tp]) await page.waitForURL(`${w.base}/`);
    await clean(all.filter((p) => p !== olia));
    expect(olia.errors).toEqual([]);
  } finally {
    await w.close();
  }
});

test('кімната: 24 учасники, 25-й бачить «Кімната повна», учасник, що вийшов, звільняє місце', async ({ browser }) => {
  test.setTimeout(120_000);
  const w = await world();
  try {
    const host = await person(browser, w, 'Іван');
    const id = await makeRoom(w, host, 'codenames');
    await enter(w, host, id);
    const bots: Awaited<ReturnType<typeof bot>>[] = [];
    for (let i = 0; i < 23; i++) bots.push(await bot(w, `Бот${i}`, id));
    const late = await person(browser, w, 'Пізній', true);
    await late.page.goto(`${w.base}/r/${id}`);
    await expect(late.page.getByRole('heading', { name: S.roomFull })).toBeVisible();
    expect((await bots[0].send({ t: 'room.leave' })).ok).toBe(true);
    await enter(w, late, id);
    await synced(w, id, [host, late]);
    await clean([host, late]);
    for (const b of bots) b.close();
  } finally {
    await w.close();
  }
});
