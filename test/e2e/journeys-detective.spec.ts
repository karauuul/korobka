// Подорож Змовника (бриф t3/journeys): 5 за столом і глядач у браузерах. Перезавантаження ведучого й змовника посеред раунду
// (змовник далі ходить зі сторінки), глядач посеред раунду, «Пропустити» навздогін за ходом гравця (застарілий, а не пропуск
// наступного), той, за кого голосували, іде посеред голосування (голос знято, сторінка дає обрати знову), хтось без мережі
// голосує зі сторінки після повернення, змовник іде; повний стіл 8 і дев’ятий. Слово змовник і глядач не отримують жодним кадром.
import { expect, test, type Page } from '@playwright/test';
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
    const people = await Promise.all([['Іван', false], ['Оля', true], ['Щедрик Жмурівна', false], ['Святослав Ждан', true], ['Наталія-Вікторія', false], ['Петро', true]]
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

    // ---------- «Далі» з довгим ніком на вузькому телефоні: початок напису на кнопці, обрізано лише кінець ----------
    const speakers = [st().r!.ap, ...st().r!.queue.slice(0, 4)];
    while (by(speakers[st().r!.speaker + 1]).name.length < 10) await ivan.remote!.must({ type: 'speak', index: st().r!.speaker + 1 });
    await ivan.page.setViewportSize({ width: 360, height: 640 });
    const next1 = ivan.page.getByRole('button', { name: S.dcNext(by(speakers[st().r!.speaker + 1]).name) });
    await expect(next1).toBeVisible();
    expect(await next1.evaluate((b) => {
      const r = document.createRange();
      r.selectNodeContents(b);
      return r.getBoundingClientRect().left - b.getBoundingClientRect().left;
    })).toBeGreaterThanOrEqual(0);
    await ivan.page.setViewportSize({ width: 1440, height: 900 });

    // ---------- голосування: A звинувачує T зі сторінки, T іде, голос A знято, A обирає знову; off без мережі голосує після ----------
    await by(st().r!.ap).remote!.must({ type: 'toVote' });
    await synced(w, id, all);
    const r = st().r!, x = by(r.conspirator!), voters = r.voters.map(by);
    const T = voters.find((p) => p !== x)!, A = voters.find((p) => p !== x && p !== T)!, off = voters.find((p) => p !== T && p !== A)!, V = voters.find((p) => p !== T && p !== A && p !== off)!;
    await setOffline(off.page, true);
    await accuse(A, T);
    // V обрав T, але ще не звинуватив
    await V.page.locator(`button.dc-dos__pick[aria-label="${T.name}"]`).click();
    await expect(V.page.getByRole('button', { name: S.dcAccuse(T.name) })).toBeEnabled();
    expect((await T.remote!.send({ t: 'room.leave' })).ok).toBe(true);
    await T.page.waitForURL(`${w.base}/`);
    expect(T.errors).toEqual([]);
    all = all.filter((p) => p !== T);
    expect(st().phase).toBe('vote');
    expect(Object.hasOwn(st().r!.votes, A.id)).toBe(false);
    for (const p of [A, V]) await expect(p.page.getByRole('button', { name: S.dcWhom })).toBeDisabled();
    await V.remote!.must({ type: 'vote', target: V === x ? A.id : x.id, turn: st().turn });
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

/** Кроки сцени (data-beat), які сторінка справді показала. */
const beats = (page: Page) => page.evaluate(() => (window as unknown as { beats: string[] }).beats.splice(0));

test('Змовник: розкриття й вирок по черзі, рука стоїть, картка наперед, телефон не гортається, останній вирок перед підсумками', async ({ browser }) => {
  test.setTimeout(120_000);
  const w = await world();
  try {
    const [ivan, olia, marko] = await Promise.all([person(browser, w, 'Іван'), person(browser, w, 'Олександрина', true), person(browser, w, 'Марко')]);
    const ps = [ivan, olia, marko];
    await marko.page.emulateMedia({ reducedMotion: 'reduce' });
    const id = await makeRoom(w, ivan, 'detective');
    for (const p of ps) { await enter(w, p, id); await remote(w, p, id); }
    const b = await bot(w, 'Всеволод', id);
    const st = () => truth<State>(w, id);
    const by = (pid: string) => (pid === b.id ? b : ps.find((p) => p.id === pid)!.remote!);
    const turn = () => st().r!.queue[st().r!.qi];
    const word = async (t: string) => { const ap = st().r!.ap; await by(ap).must({ type: 'chooseWord', card: st().hands[ap][0], word: t }); };
    const playOne = async () => { const p = turn(); await by(p).must({ type: 'playCard', card: st().hands[p][0], turn: st().turn }); };
    const accuse = async () => {
      await by(st().r!.ap).must({ type: 'toVote' });
      const { voters, conspirator: x } = st().r!;
      for (const v of voters) await by(v).must({ type: 'vote', target: v === x ? voters.find((q) => q !== x)! : x!, turn: st().turn });
    };
    await ivan.remote!.must({ type: 'length', value: 'short' });
    await ivan.remote!.must({ type: 'start' });
    await synced(w, id, ps);
    for (const p of ps) await p.page.evaluate(() => {
      const seen: string[] = ((window as unknown as { beats: string[] }).beats = []);
      new MutationObserver(() => { const x = document.querySelector<HTMLElement>('main.dc-play')?.dataset.beat; if (x && seen.at(-1) !== x) seen.push(x); }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-beat'] });
    });

    // ---------- телефон: картка обрана, поки ходять інші; у свій хід нічого не гортається, картки ведучого на екрані ----------
    await word('маяк');
    if (turn() === olia.id) await playOne();
    await synced(w, id, ps);
    const hand = () => olia.page.locator('.dc-hand__pick').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.card!));
    const pick = olia.page.locator('.dc-hand__pick').nth(2), was = await hand();
    await pick.click();
    await expect(pick).toHaveAttribute('aria-pressed', 'true');
    await expect(olia.page.getByRole('button', { name: S.dcPlay })).toHaveCount(0);
    while (turn() !== olia.id) await playOne();
    await expect(olia.page.getByRole('button', { name: S.dcPlay })).toBeEnabled();
    expect(await olia.page.evaluate(() => scrollY), 'сторінка не погорталась сама').toBe(0);
    for (const c of await olia.page.locator('.dc-plate__cards .dc-card').all()) await expect(c).toBeInViewport({ ratio: 1 });
    await olia.page.getByRole('button', { name: S.dcPlay }).click();
    await expect.poll(async () => (await hand())[2]).not.toBe(was[2]);
    expect((await hand()).toSpliced(2, 1), 'решта руки стоїть, нова картка на місці зіграної').toEqual(was.toSpliced(2, 1));

    // ---------- розкриття: слово останнім; без руху одразу кінець ----------
    while (st().phase === 'play') await playOne();
    await expect.poll(() => ivan.page.locator('main.dc-play').getAttribute('data-beat')).toBeNull();
    for (const p of ps) { await expect(p.page.locator('.dc-word')).toBeVisible(); await expect(p.page.locator('.dc-dos .dc-card.is-back')).toHaveCount(0); await expect(p.page.locator('main.dc-play')).not.toHaveAttribute('data-beat'); }
    expect((await beats(ivan.page)).at(-1)).toBe('t2');
    expect(await beats(marko.page), 'без руху сцени немає').toEqual([]);

    // ---------- вирок: голоси, змовник, плакат, штамп ----------
    await accuse();
    for (const p of ps) await expect(p.page.locator('.dc-v .dc-stamp')).toBeVisible();
    await expect(ivan.page.locator('main.dc-play')).not.toHaveAttribute('data-beat');
    // завантажена машина може злити два кроки в один кадр: перевіряємо початок, порядок і штамп у кінці
    const seen = await beats(ivan.page);
    expect(seen).toEqual([...seen].sort());
    expect([seen[0], seen.at(-1)]).toEqual(['v0', 'v3']);
    expect(await beats(marko.page)).toEqual([]);

    // ---------- вкладку сховали посеред розкриття: стіл одразу в кінцевому вигляді ----------
    await word('пором');
    while (st().r!.qi < st().r!.queue.length - 1) await playOne();
    await playOne();
    await expect.poll(() => olia.page.locator('main.dc-play').getAttribute('data-beat')).toMatch(/^t/);
    await hide(olia.page, true);
    await expect(olia.page.locator('main.dc-play')).not.toHaveAttribute('data-beat', { timeout: 300 });   // сама сцена йде довше секунди
    await expect(olia.page.locator('.dc-word')).toBeVisible();
    await hide(olia.page, false);
    await accuse();

    // ---------- останній раунд: спершу вирок, далі підсумки ----------
    while (st().phase !== 'over') { await word('ліхтар'); while (st().phase === 'play') await playOne(); await accuse(); }
    await expect(marko.page.locator('dialog.res')).toBeVisible();
    await expect(ivan.page.locator('main.dc-play[data-phase="over"] .dc-v .dc-stamp')).toBeVisible();
    await expect(ivan.page.locator('dialog.res')).toHaveCount(0);
    for (const p of ps) await expect(p.page.locator('dialog.res')).toBeVisible();
    noLeaks(ps);
    await clean(ps);
    b.close();
  } finally {
    await w.close();
  }
});

test('Змовник: слово й картка чекають під «← Кімната»; подвійний тап «Далі» не перескакує того, хто пояснює', async ({ browser }) => {
  test.setTimeout(90_000);
  const w = await world();
  try {
    const olia = await person(browser, w, 'Оля', true), id = await makeRoom(w, olia, 'detective'), p = olia.page, st = () => truth<State>(w, id);
    await enter(w, olia, id);
    const all = [Object.assign(await remote(w, olia, id), { id: olia.id })];
    for (const n of ['А', 'Б', 'В']) all.push(await bot(w, n, id));
    const by = (x: string) => all.find((b) => b.id === x)!;
    const playOne = async () => { const s = st(), x = by(s.r!.queue[s.r!.qi]); await x.must({ type: 'playCard', card: s.hands[x.id][0], turn: s.turn }); };
    await all[0].must({ type: 'start' });
    while (st().r!.ap !== olia.id) await all[0].must({ type: 'skip', turn: st().turn });
    await synced(w, id, [olia]);

    // ---------- кімната посеред вибору слова ----------
    const field = p.getByRole('textbox', { name: S.dcWordField }).first(), picked = p.locator('.dc-hand__pick[aria-pressed="true"]');
    await p.locator('.dc-hand__pick').first().click();
    await field.fill('перон');
    await p.getByRole('button', { name: S.room, exact: true }).click();
    await expect(p.locator('main[data-phase]')).toHaveAttribute('data-phase', 'peek');
    await p.locator('main .live').click();
    await expect(field).toHaveValue('перон');
    await expect(picked).toHaveCount(1);
    // дивиться на кімнату, а раунд пішов далі: старе слово наступного разу не чекає
    await p.getByRole('button', { name: S.room, exact: true }).click();
    await all[0].must({ type: 'chooseWord', card: st().hands[olia.id][0], word: 'перон' });
    await p.locator('main .live').click();
    await expect(picked).toHaveCount(0);

    // ---------- обговорення: другий тап падає на кнопку вже з наступним ----------
    while (st().phase === 'play') await playOne();
    await expect(p.locator('main.dc-play')).not.toHaveAttribute('data-beat');
    await p.waitForTimeout(600);
    const twice = (was: string) => p.getByRole('button', { name: was }).evaluate(async (e: HTMLElement) => {
      const box = e.parentElement!, t = box.textContent;
      e.click();
      while (box.textContent === t) await new Promise(requestAnimationFrame);
      box.querySelector('button')!.click();
    });
    const name = (i: number) => by([st().r!.ap, ...st().r!.queue][i]).name;
    await twice(S.dcNext(name(1)));
    await p.waitForTimeout(600);
    expect(st().r!.speaker).toBe(1);
    await p.getByRole('button', { name: S.dcNext(name(2)) }).click();
    await expect(p.getByRole('button', { name: S.dcNext(name(3)) })).toBeVisible();
    await p.waitForTimeout(600);
    await twice(S.dcNext(name(3)));   // останній: на місці «Далі» вже «До голосування»
    await p.waitForTimeout(600);
    expect([st().phase, st().r!.speaker]).toEqual(['discuss', 3]);
    await p.getByRole('button', { name: S.dcToVote }).click();
    await expect.poll(() => st().phase).toBe('vote');
    await clean([olia]);
  } finally {
    await w.close();
  }
});
