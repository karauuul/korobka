// Подорож Змовника (бриф t3/journeys): 5 за столом і глядач у браузерах. Перезавантаження ведучого й змовника посеред раунду
// (змовник далі ходить зі сторінки), глядач посеред раунду, «Пропустити» навздогін за ходом гравця (застарілий, а не пропуск
// наступного), той, за кого голосували, іде посеред голосування (голос знято, сторінка дає обрати знову), хтось без мережі
// голосує зі сторінки після повернення, змовник іде; повний стіл 8 і дев’ятий. Слово змовник і глядач не отримують жодним кадром.
import { expect, test } from '@playwright/test';
import type { State } from '../../src/games/detective/types.ts';
import { S } from '../../src/shared/strings/index.ts';
import { closeContexts, setOffline } from './support.ts';
import { bot, clean, enter, hide, makeRoom, neverSaw, noLeaks, person, remote, synced, truth, world, type Person } from './journeys-kit.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

const WORDS = ['туман', 'перон', 'гірчиця', 'ліхтар', 'шепіт', 'кордон', 'пісок', 'вітрило'];

test('Змовник: перезавантаження, глядач, пропуск навздогін, голос за того, хто пішов, обрив під час голосу, змовник іде', async ({ browser }) => {
  test.setTimeout(240_000);
  const w = await world();
  try {
    const people = await Promise.all([['Іван', false], ['Оля', true], ['Марко', false], ['Денис', true], ['Таня', false], ['Петро', true]]
      .map(([n, ph]) => person(browser, w, n as string, ph as boolean)));
    const [ivan, , , , , petro] = people;
    let all: Person[] = people.slice(0, 5);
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
    /** Голос зі сторінки: досьє того, кого звинувачують, далі кнопка дії. */
    const accuse = async (p: Person, target: Person) => {
      await p.page.locator(`button.dc-dos__pick[aria-label="${target.name}"]`).click();
      await p.page.getByRole('button', { name: S.dcAccuse(target.name) }).click();
      await expect.poll(() => st().r?.votes[p.id] ?? st().last?.votes[p.id]).toBe(target.id);
    };
    await synced(w, id, all);
    expect(st().seats).toHaveLength(5);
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

    // ---------- змовник перезавантажує посеред ходу: роль та сама, слова немає, свою картку кладе зі сторінки ----------
    await consp.page.reload();
    await synced(w, id, [consp]);
    await expect(consp.page.locator('main[data-role]')).toHaveAttribute('data-role', 'conspirator');
    neverSaw(consp, [secret]);
    while (st().r!.queue[st().r!.qi] !== consp.id) await playOne();
    const plays = st().r!.plays.length;
    await consp.page.locator('.dc-hand__pick').first().click();
    await consp.page.getByRole('button', { name: S.dcPlay }).click();
    await expect.poll(() => st().r!.plays.length).toBe(plays + 1);
    expect(st().r!.plays.at(-1)!.by).toBe(consp.id);

    // ---------- глядач заходить посеред раунду: дивиться, слова не отримує ----------
    await enter(w, petro, id);
    await remote(w, petro, id);
    await expect(petro.page.locator('main[data-role]')).toHaveAttribute('data-role', 'spectator');
    expect(st().seats).not.toContain(petro.id);
    neverSaw(petro, [secret]);
    all = [...all, petro];

    // ---------- «Пропустити» навздогін: гравець встиг покласти картку, пропуск застарів і наступного не чіпає ----------
    expect(st().r!.qi).toBeLessThan(st().r!.queue.length - 2);
    const seen = st().turn, next = st().r!.queue[st().r!.qi + 1];
    await playOne();
    expect(await ivan.remote!.act({ type: 'skip', turn: seen })).toBe('STALE');
    expect(st().r!.queue[st().r!.qi]).toBe(next);
    await synced(w, id, all);

    // ---------- схована вкладка ведучого, решта ходить ----------
    await hide(by(st().r!.ap).page, true);
    while (st().r!.qi < st().r!.queue.length - 1) await playOne();
    await expect.poll(() => petro.frames.length).toBeGreaterThan(0);
    const seenTill = petro.frames.length;
    await playOne();
    await hide(by(st().r!.ap).page, false);
    await synced(w, id, all);
    expect(st().phase).toBe('discuss');
    neverSaw(petro, [secret], 0, seenTill);   // до обговорення глядач слова не отримав; з обговорення воно відкрите

    // ---------- голосування: A звинувачує T зі сторінки, T іде, голос A знято, A обирає знову; off без мережі голосує після ----------
    await by(st().r!.ap).remote!.must({ type: 'toVote' });
    await synced(w, id, all);
    const r = st().r!, x = by(r.conspirator!), voters = r.voters.map(by);
    const T = voters.find((p) => p !== x)!, A = voters.find((p) => p !== x && p !== T)!, off = voters.find((p) => p !== T && p !== A)!;
    await setOffline(off.page, true);
    await accuse(A, T);
    for (const v of voters) if (v !== off && v !== A && v !== T) await v.remote!.must({ type: 'vote', target: v === x ? A.id : x.id, turn: st().turn });
    expect((await T.remote!.send({ t: 'room.leave' })).ok).toBe(true);
    await T.page.waitForURL(`${w.base}/`);
    expect(T.errors).toEqual([]);
    all = all.filter((p) => p !== T);
    expect(st().phase).toBe('vote');
    expect(Object.hasOwn(st().r!.votes, A.id)).toBe(false);
    await expect(A.page.getByRole('button', { name: S.dcWhom })).toBeDisabled();
    await accuse(A, x);
    expect(st().phase).toBe('vote');
    await setOffline(off.page, false);
    await synced(w, id, all);
    await accuse(off, off === x ? A : x);
    await synced(w, id, all);
    expect(st().phase).toBe('word');
    expect(st().last!.votes[A.id]).toBe(x.id);

    // ---------- змовник іде посеред раунду: раунд анулюється (чи кінець, якщо замало), гра не стоїть ----------
    await word();
    const gone = by(st().r!.conspirator!);
    const ri = st().ri;
    expect((await gone.remote!.send({ t: 'room.leave' })).ok).toBe(true);
    await gone.page.waitForURL(`${w.base}/`);
    all = all.filter((p) => p !== gone);
    await synced(w, id, all);
    expect(['word', 'over']).toContain(st().phase);
    if (st().phase === 'word') expect(st().ri).toBe(ri);

    // ---------- завершити, «Ще раз»: глядач тепер сідає ----------
    const host = by(all[0].remote!.room!.hostId);
    if (st().phase !== 'over') await host.remote!.must({ type: 'endGame' });
    await host.remote!.must({ type: 'rematch' });
    await synced(w, id, all);
    expect(st().seats).toContain(petro.id);
    noLeaks(people);
    await clean(people);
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
