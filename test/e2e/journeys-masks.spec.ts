// Подорож Балу масок (бриф t3/journeys): 4 люди в браузерах і бот. Перезавантаження на показі й у свій хід, вікно заперечення
// закривається за часом, навіть коли той, хто оголосив, сховав вкладку, а хтось без мережі; гравець іде посеред ходу (стілець),
// глядач посеред балу, той, хто керує, іде назавжди під час оголошення. Лиць масок посеред балу не отримує жоден кадр.
import { expect, test } from '@playwright/test';
import type { State } from '../../src/games/masks/types.ts';
import { closeContexts, setOffline } from './support.ts';
import { bot, clean, enter, hide, makeRoom, noLeaks, person, remote, synced, truth, world, type Person } from './journeys-kit.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

test('Бал масок: перезавантаження, вікно заперечення без двох, вихід посеред ходу, глядач, корона під час оголошення', async ({ browser }) => {
  test.setTimeout(240_000);
  const w = await world({ hostGrace: 2500 });
  try {
    const people = await Promise.all([['Іван', false], ['Оля', true], ['Марко', false], ['Денис', true], ['Таня', true]].map(([n, ph]) => person(browser, w, n as string, ph as boolean)));
    const [ivan, olia, , , tania] = people;
    let all: Person[] = people.slice(0, 4);
    const id = await makeRoom(w, ivan, 'masks');
    for (const p of all) await enter(w, p, id);
    for (const p of all) await remote(w, p, id);
    const b = await bot(w, 'Бот', id);
    const st = () => truth<State>(w, id);
    const by = (pid: string) => people.find((p) => p.id === pid) ?? (pid === b.id ? null : undefined);
    const rem = (pid: string) => by(pid)?.remote ?? b;
    await synced(w, id, all);
    expect(st().seats).toHaveLength(5);
    await ivan.remote!.must({ type: 'clock', start: 22 });
    await ivan.remote!.must({ type: 'start' });
    await synced(w, id, all);

    // ---------- показ: перезавантаження не губить показу, «Готово» від усіх ----------
    await olia.page.reload();
    await synced(w, id, [olia]);
    for (const p of st().seats) await rem(p).must({ type: 'ready' });
    await synced(w, id, all);
    expect(st().phase).toBe('turn');

    // ---------- той, чий хід, перезавантажує й підглядає; перше коло обмінами ----------
    const actor = () => st().seats[st().active];
    const a0 = by(actor());
    if (a0) { await a0.page.reload(); await synced(w, id, [a0]); }
    await rem(actor()).must({ type: 'peek', turn: st().turn });
    while (st().phase === 'turn' && st().step < st().seats.length) {
      const me = actor(), target = [...st().seats, ...st().chairs].find((x) => x !== me)!;
      await rem(me).must({ type: 'under', turn: st().turn, target });
      await rem(me).must({ type: 'swap', turn: st().turn, did: 0 });
    }
    await synced(w, id, all);

    // ---------- глядач посеред балу: дивиться, лиць не отримує ----------
    await enter(w, tania, id);
    await remote(w, tania, id);
    expect(st().seats).not.toContain(tania.id);
    all = [...all, tania];
    await synced(w, id, all);

    // ---------- оголошення: той, хто оголосив, ховає вкладку, один без мережі; вікно закривається за часом ----------
    const claimer = actor();
    await rem(claimer).must({ type: 'claim', turn: st().turn, mask: st().masks[0] });
    const cp = by(claimer);
    if (cp) await hide(cp.page, true);
    const offline = all.find((p) => p.id !== claimer && st().seats.includes(p.id) && p !== ivan)!;
    await setOffline(offline.page, true);
    await expect.poll(() => st().phase, { timeout: 25_000 }).not.toBe('claim');
    await setOffline(offline.page, false);
    if (cp) await hide(cp.page, false);
    await synced(w, id, all);

    // ---------- гравець іде посеред свого ходу: стілець з маскою, хід далі ----------
    if (st().phase === 'power') await ivan.remote!.must({ type: 'skip', turn: st().turn });
    await synced(w, id, all);
    if (st().phase === 'turn') {
      const leaver = all.find((p) => p.id === actor()) ?? all.find((p) => st().seats.includes(p.id) && p !== ivan)!;
      const chairs = st().chairs.length;
      expect((await leaver.remote!.send({ t: 'room.leave' })).ok).toBe(true);
      await leaver.page.waitForURL(`${w.base}/`);
      all = all.filter((p) => p !== leaver);
      await synced(w, id, all);
      if (st().phase !== 'over') expect(st().chairs.length).toBe(chairs + 1);
    }

    // ---------- той, хто керує, іде назавжди під час оголошення: вікно однаково закривається, корона переходить ----------
    if (st().phase === 'turn') await rem(actor()).must({ type: 'claim', turn: st().turn, mask: st().masks[1] });
    ivan.remote!.close();
    await ivan.page.close();
    all = all.filter((p) => p !== ivan);
    await expect.poll(() => st().phase, { timeout: 25_000 }).not.toBe('claim');
    const heir = all[0];
    await heir.remote!.until((r) => r.hostId !== ivan.id, 'корона пішла від Івана');
    const hostId = heir.remote!.room!.hostId;
    const host = all.find((p) => p.id === hostId)?.remote ?? b;
    if (st().phase !== 'over') await host.must({ type: 'endGame' });
    await synced(w, id, all);
    await host.must({ type: 'rematch' });
    await synced(w, id, all);
    noLeaks(people);
    await clean(all);
    b.close();
  } finally {
    await w.close();
  }
});
