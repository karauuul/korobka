// Подорож «Хто я?» (бриф t3/journeys): мінімальний стіл на 3 зі своїми картками, перезавантаження того, хто пише й хто питає,
// обрив під час голосу, вхід посеред партії, вихід того, хто питає, «Ще раз»; повний стіл на 10 з глядачем 11-м.
// Своєї картки не бачить жоден кадр сокета, ні сторінки, ні сирої вкладки.
import { expect, test } from '@playwright/test';
import type { State } from '../../src/games/whoami/types.ts';
import { S } from '../../src/shared/strings/index.ts';
import { closeContexts, setOffline } from './support.ts';
import { bot, clean, enter, makeRoom, neverSaw, noLeaks, person, remote, synced, truth, world, type Person } from './journeys-kit.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

test('Хто я?: 3 гравці, свої картки, перезавантаження, обрив, вхід і вихід посеред партії, ще раз', async ({ browser }) => {
  test.setTimeout(180_000);
  const w = await world();
  try {
    const [ivan, olia, marko] = await Promise.all([['Іван', false], ['Оля', true], ['Марко', false]].map(([n, ph]) => person(browser, w, n as string, ph as boolean)));
    let all: Person[] = [ivan, olia, marko];
    const id = await makeRoom(w, ivan, 'whoami');
    for (const p of all) await enter(w, p, id);
    for (const p of all) await remote(w, p, id);
    const st = () => truth<State>(w, id);
    const by = (pid: string) => all.find((p) => p.id === pid)!;
    await synced(w, id, all);

    // ---------- свої картки: той, хто пише, перезавантажує й бачить, кому пише ----------
    await ivan.remote!.must({ type: 'deck', deck: 'own' });
    await ivan.remote!.must({ type: 'start' });
    await synced(w, id, all);
    expect(st().phase).toBe('write');
    await olia.remote!.must({ type: 'write', word: 'Шевченко' });
    await olia.page.reload();
    await synced(w, id, [olia]);
    // «← Кімната» посеред написання не стирає чернетку
    const field = (p: Person) => p.page.locator('.wh-pen__f input');
    for (const p of all) await field(p).fill('Дід Панас');
    await marko.page.locator('.capsule__back').click();
    await marko.page.locator('.live--lg').click();
    await expect(field(marko)).toHaveValue('Дід Панас');
    await ivan.remote!.must({ type: 'write', word: 'Бджола' });
    await marko.remote!.must({ type: 'write', word: 'Кавун' });
    await synced(w, id, all);
    expect(st().phase).toBe('play');
    // хто що отримав: власник картки її слова не бачив ні разу
    for (const p of all) neverSaw(p, [st().cards[p.id].word]);

    // ---------- той, хто питає, перезавантажує посеред питання; той, хто відповідає, втрачає мережу ----------
    const asker = by(st().asker!);
    await asker.page.reload();
    await synced(w, id, all);
    const voter = all.find((p) => p !== asker)!, other = all.find((p) => p !== asker && p !== voter)!;
    const q = st().q;
    await setOffline(voter.page, true);
    await other.remote!.must({ type: 'vote', q, answer: 'no' });
    await setOffline(voter.page, false);
    await synced(w, id, all);
    expect(st().q).toBe(q);   // 1 з 2 не більшість, а той, хто без мережі, повернувся в межах grace
    await expect(voter.page.getByRole('img', { name: `${other.name}: ${S.whAnswer.no}` })).toBeVisible();   // сокет знову живий: голос, поданий без мене, вже видно
    // після повернення відповідає зі сторінки: голоси обох, питання закрито, «ні» передає хід
    await voter.page.getByRole('button', { name: new RegExp(`^${S.whAnswer.no}`) }).click();
    await expect.poll(() => st().q).toBe(q + 1);
    expect(st().asker).not.toBe(asker.id);
    await synced(w, id, all);

    // ---------- вхід посеред партії: Денис сідає в кінець черги зі стандартною карткою ----------
    const denys = await person(browser, w, 'Денис', true);
    all = [...all, denys];
    await enter(w, denys, id);
    await remote(w, denys, id);
    await synced(w, id, all);
    expect(st().seats).toContain(denys.id);
    neverSaw(denys, [st().cards[denys.id].word]);

    // ---------- той, хто питає, виходить: хід переходить, гра не стоїть ----------
    const leaving = by(st().asker!);
    expect((await leaving.remote!.send({ t: 'room.leave' })).ok).toBe(true);
    await leaving.page.waitForURL(`${w.base}/`);
    all = all.filter((p) => p !== leaving);
    await synced(w, id, all);
    if (st().phase === 'play') expect(st().seats).toContain(st().asker);

    // ---------- до кінця: усі здаються по черзі ----------
    for (let i = 0; i < 12 && st().phase === 'play'; i++) await by(st().asker!).remote!.must({ type: 'giveUp', q: st().q });
    await synced(w, id, all);
    expect(st().phase).toBe('over');
    const host = by(all.map((p) => p.id).find((pid) => pid === all[0].remote!.room!.hostId) ?? all[0].id);
    await host.remote!.must({ type: 'rematch' });
    await synced(w, id, all);
    for (const p of all) await expect(field(p)).toHaveValue('');   // чернетка минулої партії в нову не йде
    noLeaks([ivan, olia, marko, denys]);
    await clean([ivan, olia, marko, denys]);
  } finally {
    await w.close();
  }
});

test('Хто я?: повний стіл на 10, 11-й дивиться, бачить усі картки, не сідає', async ({ browser }) => {
  test.setTimeout(120_000);
  const w = await world();
  try {
    const host = await person(browser, w, 'Іван');
    const id = await makeRoom(w, host, 'whoami');
    await enter(w, host, id);
    await remote(w, host, id);
    const bots: Awaited<ReturnType<typeof bot>>[] = [];
    for (let i = 0; i < 9; i++) bots.push(await bot(w, `Бот${i}`, id));
    const watcher = await person(browser, w, 'Глядач', true);
    await enter(w, watcher, id);
    await remote(w, watcher, id);
    const st = () => truth<State>(w, id);
    expect(st().seats).toHaveLength(10);
    expect(st().seats).not.toContain(watcher.id);
    await host.remote!.must({ type: 'start' });
    await synced(w, id, [host, watcher]);
    expect(st().seats).not.toContain(watcher.id);
    expect(Object.values(watcher.remote!.view<{ cards: Record<string, { word: string | null }> }>().cards).every((c) => c.word !== null)).toBe(true);
    await synced(w, id, [watcher]);
    noLeaks([host, watcher]);
    await clean([host, watcher]);
    for (const b of bots) b.close();
  } finally {
    await w.close();
  }
});
