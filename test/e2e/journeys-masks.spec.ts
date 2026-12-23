// Подорож Балу масок (бриф t3/journeys): рівно 4 за столом і глядач, усі в браузерах. Перезавантаження на показі й у свій хід
// (далі «Готово» і «Підглянути» зі сторінки), вікно заперечення закривається за часом, коли той, хто оголосив, сховав вкладку,
// а хтось без мережі, «Це я!» зі сторінки; гравець іде посеред свого ходу (стілець), глядач посеред балу, той, хто керує, іде
// назавжди під час оголошення. Лиць масок посеред балу не отримує жоден кадр.
import { expect, test } from '@playwright/test';
import type { State } from '../../src/games/masks/types.ts';
import { S } from '../../src/shared/strings/index.ts';
import { closeContexts, setOffline } from './support.ts';
import { clean, enter, hide, makeRoom, noLeaks, person, remote, synced, truth, world, type Person } from './journeys-kit.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

test('Бал масок на 4: перезавантаження, вікно заперечення без двох, вихід посеред ходу, глядач, корона під час оголошення', async ({ browser }) => {
  test.setTimeout(240_000);
  const w = await world({ hostGrace: 2500 });
  try {
    const people = await Promise.all([['Іван', false], ['Оля', true], ['Марко', false], ['Денис', true], ['Таня', true]].map(([n, ph]) => person(browser, w, n as string, ph as boolean)));
    const [ivan, olia, , , tania] = people;
    let all: Person[] = people.slice(0, 4);
    const id = await makeRoom(w, ivan, 'masks');
    for (const p of all) await enter(w, p, id);
    for (const p of all) await remote(w, p, id);
    const st = () => truth<State>(w, id);
    const by = (pid: string) => people.find((p) => p.id === pid)!;
    const actor = () => by(st().seats[st().active]);
    await synced(w, id, all);
    expect(st().seats).toHaveLength(4);
    await ivan.remote!.must({ type: 'clock', start: 22 });
    await ivan.remote!.must({ type: 'start' });
    await synced(w, id, all);

    // ---------- показ: перезавантаження не губить показу, «Готово» зі сторінки ----------
    await olia.page.reload();
    await synced(w, id, [olia]);
    await olia.page.getByRole('button', { name: S.mkReady }).click();
    await expect.poll(() => st().ready).toContain(olia.id);
    // решта не готова, а кінець показу минув, поки всі сторінки без мережі: після повернення показ закривається сам
    st().deadline = Date.now() + 4000;
    await ivan.remote!.must({ type: 'ready' });
    for (const p of all) await expect(p.page.locator('.mk-ok')).toHaveCount(2);
    await Promise.all(all.map((p) => setOffline(p.page, true)));
    await ivan.page.waitForTimeout(st().deadline - Date.now() + 3000);
    expect(st().phase).toBe('show');
    await Promise.all(all.map((p) => setOffline(p.page, false)));
    await expect.poll(() => st().phase, { timeout: 15_000 }).toBe('turn');
    await synced(w, id, all);

    // ---------- той, чий хід, перезавантажує й підглядає зі сторінки; перше коло обмінами без обміну ----------
    const a0 = actor();
    await a0.page.reload();
    await synced(w, id, [a0]);
    await a0.page.getByRole('button', { name: S.mkPeek }).click();
    await expect.poll(() => st().step).toBe(1);
    while (st().step < st().seats.length) {
      const me = actor(), target = [...st().seats, ...st().chairs].find((x) => x !== me.id)!;
      await me.remote!.must({ type: 'under', turn: st().turn, target });
      await me.remote!.must({ type: 'swap', turn: st().turn, did: 0 });
    }
    await synced(w, id, all);

    // ---------- глядач посеред балу: дивиться, лиць не отримує ----------
    await enter(w, tania, id);
    await remote(w, tania, id);
    expect(st().seats).not.toContain(tania.id);
    all = [...all, tania];
    await synced(w, id, all);

    // ---------- оголошення: той, хто оголосив, ховає вкладку, один без мережі, один тисне «Це я!» зі сторінки; вікно за часом ----------
    const claimer = actor();
    await claimer.remote!.must({ type: 'claim', turn: st().turn, mask: st().masks[0] });
    await hide(claimer.page, true);
    const [rival, offline] = all.filter((p) => p !== claimer && st().seats.includes(p.id));
    await setOffline(offline.page, true);
    await rival.page.getByRole('button', { name: S.mkItsMe }).click();
    await expect.poll(() => st().claim?.answers[rival.id]).toBe(true);
    await expect.poll(() => st().phase, { timeout: 25_000 }).not.toBe('claim');
    await setOffline(offline.page, false);
    await hide(claimer.page, false);
    await synced(w, id, all);
    if (st().phase === 'power') await by(w.srv.hub.live.get(id)!.host!).remote!.must({ type: 'skip', turn: st().turn });
    await synced(w, id, all);
    expect(st().phase).toBe('turn');

    // ---------- гравець іде посеред свого ходу: стілець з маскою, хід далі ----------
    if (actor() === ivan) await ivan.remote!.must({ type: 'peek', turn: st().turn });
    const leaver = actor(), chairs = st().chairs.length;
    expect((await leaver.remote!.send({ t: 'room.leave' })).ok).toBe(true);
    await leaver.page.waitForURL(`${w.base}/`);
    expect(leaver.errors).toEqual([]);
    all = all.filter((p) => p !== leaver);
    await synced(w, id, all);
    expect(st().phase).toBe('turn');
    expect(st().chairs.length).toBe(chairs + 1);
    expect(st().seats).toHaveLength(3);

    // ---------- той, хто керує, іде назавжди під час оголошення: корона переходить, новий завершує бал ----------
    await actor().remote!.must({ type: 'claim', turn: st().turn, mask: st().masks[1] });
    ivan.remote!.close();
    await ivan.page.close();
    all = all.filter((p) => p !== ivan);
    const heir = all[0];
    await heir.remote!.until((r) => r.hostId !== ivan.id, 'корона пішла від Івана');
    const host = by(heir.remote!.room!.hostId);
    // закрита вкладка не вихід, а власника не прибрати: Іван сидить, і новий хост сам завершує бал
    expect(st().seats).toContain(ivan.id);
    expect((await host.remote!.send({ t: 'room.kick', user: ivan.id })).ok).toBe(false);
    await host.remote!.must({ type: 'endGame' });
    expect(st().phase).toBe('over');
    await synced(w, id, all);
    await host.remote!.must({ type: 'rematch' });
    await synced(w, id, all);
    expect(st().phase).toBe('setup');
    noLeaks(people);
    await clean(people);
  } finally {
    await w.close();
  }
});
