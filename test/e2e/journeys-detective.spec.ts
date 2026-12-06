// Подорож Змовника (бриф t3/journeys): 4 люди в браузерах. Перезавантаження ведучого й змовника посеред раунду, глядач посеред
// раунду, «Пропустити» того, хто керує, навздогін за ходом гравця (застарілий, а не пропуск наступного), змовник іде, хтось
// втрачає мережу під час голосу; повний стіл 8 і дев’ятий у лобі. Слово змовник і глядач не отримують жодним кадром.
import { expect, test } from '@playwright/test';
import type { State } from '../../src/games/detective/types.ts';
import { closeContexts, setOffline } from './support.ts';
import { bot, clean, enter, hide, makeRoom, neverSaw, noLeaks, person, remote, synced, truth, world, type Person } from './journeys-kit.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

const WORDS = ['туман', 'перон', 'гірчиця', 'ліхтар', 'шепіт', 'кордон', 'пісок', 'вітрило'];

test('Змовник: перезавантаження ведучого й змовника, глядач, пропуск навздогін, змовник іде, обрив під час голосу', async ({ browser }) => {
  test.setTimeout(240_000);
  const w = await world();
  try {
    const people = await Promise.all([['Іван', false], ['Оля', true], ['Марко', false], ['Денис', true], ['Таня', false]].map(([n, ph]) => person(browser, w, n as string, ph as boolean)));
    const [ivan, , , , tania] = people;
    let all: Person[] = people.slice(0, 4);
    const id = await makeRoom(w, ivan, 'detective');
    for (const p of all) await enter(w, p, id);
    for (const p of all) await remote(w, p, id);
    const st = () => truth<State>(w, id);
    const by = (pid: string) => people.find((p) => p.id === pid)!;
    let wi = 0;
    const word = async () => {
      const s = st(), ap = by(s.r!.ap);
      await ap.remote!.must({ type: 'chooseWord', card: s.hands[ap.id][0], word: WORDS[wi++ % WORDS.length] });
      return ap;
    };
    const playOne = async () => {
      const s = st(), p = by(s.r!.queue[s.r!.qi]);
      await p.remote!.must({ type: 'playCard', card: s.hands[p.id][0], turn: s.turn });
    };
    await synced(w, id, all);
    await ivan.remote!.must({ type: 'length', value: 'short' });
    await ivan.remote!.must({ type: 'start' });
    await synced(w, id, all);

    // ---------- ведучий перезавантажує, поки обирає слово ----------
    const ap0 = by(st().r!.ap);
    await ap0.page.reload();
    await synced(w, id, [ap0]);
    await expect(ap0.page.locator('main[data-role]')).toHaveAttribute('data-role', 'ap');
    await word();
    await synced(w, id, all);
    const secret = st().r!.word!;
    const consp = by(st().r!.conspirator!);
    await expect(consp.page.locator('main[data-role]')).toHaveAttribute('data-role', 'conspirator');

    // ---------- змовник перезавантажує посеред ходу: роль та сама, слова немає ----------
    await consp.page.reload();
    await synced(w, id, [consp]);
    await expect(consp.page.locator('main[data-role]')).toHaveAttribute('data-role', 'conspirator');
    neverSaw(consp, [secret]);

    // ---------- глядач заходить посеред раунду: дивиться, слова не отримує ----------
    await enter(w, tania, id);
    await remote(w, tania, id);
    await expect(tania.page.locator('main[data-role]')).toHaveAttribute('data-role', 'spectator');
    expect(st().seats).not.toContain(tania.id);
    neverSaw(tania, [secret]);
    all = [...all, tania];

    // ---------- «Пропустити» навздогін: гравець встиг покласти картку, пропуск застарів і наступного не чіпає ----------
    const seen = st().turn, next = st().r!.queue[1];
    await playOne();
    expect(await ivan.remote!.act({ type: 'skip', turn: seen })).toBe('STALE');
    expect(st().r!.queue[st().r!.qi]).toBe(next);
    await synced(w, id, all);

    // ---------- схована вкладка ведучого, решта ходить ----------
    await hide(by(st().r!.ap).page, true);
    while (st().r!.qi < st().r!.queue.length - 1) await playOne();
    await expect.poll(() => tania.frames.length).toBeGreaterThan(0);
    const seenTill = tania.frames.length;
    await playOne();
    await hide(by(st().r!.ap).page, false);
    await synced(w, id, all);
    expect(st().phase).toBe('discuss');
    neverSaw(tania, [secret], 0, seenTill);   // до обговорення глядач слова не отримав; з обговорення воно відкрите

    // ---------- голос: один втрачає мережу, решта голосує, після повернення він голосує сам ----------
    await by(st().r!.ap).remote!.must({ type: 'toVote' });
    await synced(w, id, all);
    const voters = st().r!.voters.map(by), off = voters[0];
    await setOffline(off.page, true);
    for (const v of voters.slice(1)) await v.remote!.must({ type: 'vote', target: st().r!.voters.find((x) => x !== v.id)!, turn: st().turn });
    await setOffline(off.page, false);
    await synced(w, id, all);
    await off.remote!.must({ type: 'vote', target: st().r!.voters.find((x) => x !== off.id)!, turn: st().turn });
    await synced(w, id, all);
    expect(st().phase).toBe('word');

    // ---------- змовник іде посеред раунду: раунд анулюється, гра йде далі ----------
    await word();
    const gone = by(st().r!.conspirator!);
    const ri = st().ri;
    expect((await gone.remote!.send({ t: 'room.leave' })).ok).toBe(true);
    await gone.page.waitForURL(`${w.base}/`);
    all = all.filter((p) => p !== gone);
    await synced(w, id, all);
    expect(st().phase === 'word' || st().phase === 'over').toBe(true);
    if (st().phase === 'word') expect(st().ri).toBe(ri);

    // ---------- завершити, «Ще раз» з глядачем, що тепер сідає ----------
    const host = by(all[0].remote!.room!.hostId);
    if (st().phase !== 'over') await host.remote!.must({ type: 'endGame' });
    await host.remote!.must({ type: 'rematch' });
    await synced(w, id, all);
    expect(st().seats).toContain(tania.id);
    noLeaks(people);
    await clean(all);
  } finally {
    await w.close();
  }
});

test('Змовник: 8 за столом, 9-й у лобі дивиться, після старту теж; хтось встає, і 9-й сідає', async ({ browser }) => {
  test.setTimeout(120_000);
  const w = await world();
  try {
    const host = await person(browser, w, 'Іван');
    const id = await makeRoom(w, host, 'detective');
    await enter(w, host, id);
    await remote(w, host, id);
    const bots: Awaited<ReturnType<typeof bot>>[] = [];
    for (let i = 0; i < 7; i++) bots.push(await bot(w, `Бот${i}`, id));
    const ninth = await person(browser, w, 'Дев’ятий', true);
    await enter(w, ninth, id);
    await remote(w, ninth, id);
    const st = () => truth<State>(w, id);
    expect(st().seats).toHaveLength(8);
    expect(await ninth.remote!.act({ type: 'seat', on: true })).toBe('TABLE_FULL');
    await bots[0].must({ type: 'seat', on: false });
    await ninth.remote!.must({ type: 'seat', on: true });
    expect(st().seats).toContain(ninth.id);
    await host.remote!.must({ type: 'start' });
    await synced(w, id, [host, ninth]);
    await expect(ninth.page.locator('main[data-role]')).not.toHaveAttribute('data-role', 'spectator');
    noLeaks([host, ninth]);
    await clean([host, ninth]);
    for (const b of bots) b.close();
  } finally {
    await w.close();
  }
});
