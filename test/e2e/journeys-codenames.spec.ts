// Подорож Кодових імен (бриф t3/journeys): 5 людей у браузерах, кожна ще й сирим сокетом того самого акаунта. Перезавантаження
// посеред ходу в кожної ролі, вхід посеред партії, обрив мережі, схована вкладка, дві вкладки одного акаунта, одночасні ходи,
// прибрати гравця, той, хто керує, іде назавжди, «Ще раз», зміна гри, чат у кожній фазі. Приховане перевіряється в сирих кадрах.
import { expect, test } from '@playwright/test';
import type { State } from '../../src/games/codenames/types.ts';
import { closeContexts, setOffline } from './support.ts';
import { clean, enter, hide, live, makeRoom, noLeaks, person, remote, screenOf, synced, truth, watchPage, world, type Person } from './journeys-kit.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

const CLUES = ['хмарочос', 'пелюстка', 'джміль', 'ковзанка', 'черешня', 'маяк', 'бурштин'];

test('Кодові імена: перезавантаження кожної ролі, обрив, схована вкладка, дві вкладки, прибрати, корона, ще раз, інша гра', async ({ browser }) => {
  test.setTimeout(240_000);
  const w = await world({ hostGrace: 2500 });
  try {
    const [ivan, olia, marko, denys] = await Promise.all([['Іван', false], ['Оля', true], ['Марко', false], ['Денис', true]].map(([n, ph]) => person(browser, w, n as string, ph as boolean)));
    const all: Person[] = [ivan, olia, marko, denys];
    const id = await makeRoom(w, ivan, 'codenames');
    for (const p of all) await enter(w, p, id);
    for (const p of all) await remote(w, p, id);
    const st = () => truth<State>(w, id);
    const gone = new Set<Person>();   // прибрані й ті, хто пішов: їм чат більше не йде
    const by = (pid: string) => all.find((p) => p.id === pid)!;
    const say = async (p: Person, text: string) => {
      expect((await p.remote!.send({ t: 'chat.say', text })).ok).toBe(true);
      expect((await p.remote!.send({ t: 'chat.react', e: 0 })).ok).toBe(true);
      for (const q of all) if (!q.page.isClosed() && !gone.has(q)) await expect.poll(() => q.frames.some((f) => f.m.t === 'chat' && f.m.line.text === text), `${q.name} чат`).toBe(true);
    };
    await synced(w, id, all);
    await say(olia, 'лобі');

    // ---------- старт: розсадка без жодного дотику ----------
    expect(Object.values(st().seats).filter(Boolean)).toHaveLength(4);
    await ivan.remote!.must({ type: 'start' });
    await synced(w, id, all);
    const cap = (t: 'a' | 'b') => by(Object.keys(st().seats).find((p) => st().seats[p]?.team === t && st().seats[p]?.role === 'captain')!);
    const guessers = (t: 'a' | 'b') => Object.keys(st().seats).filter((p) => st().seats[p]?.team === t && st().seats[p]?.role === 'guesser').map(by);
    await say(marko, 'підказка');

    // ---------- капітан перезавантажує посеред підказки: ключ знову видно, підказка проходить ----------
    const c1 = cap(st().team);
    await c1.page.reload();
    await synced(w, id, [c1]);
    await expect(c1.page.locator('.cn-board .tile[class*="k-"]')).toHaveCount(25);
    const c2 = cap(st().team === 'a' ? 'b' : 'a');
    for (const p of all.filter((x) => x !== c1 && x !== c2)) await expect(p.page.locator('.cn-board .tile[class*="k-"]')).toHaveCount(0);
    const clue = async (number = 1) => {
      const s = st(), c = cap(s.team), on = s.board.map((t) => t.word);
      const target = s.board.findIndex((t) => t.by === null && t.key === s.team);
      await c.remote!.must({ type: 'clue', word: CLUES.find((x) => !on.includes(x))!, number, targets: [target] });
      return target;
    };
    // підказка зі сторінки капітана після перезавантаження: задумана плитка, слово, «Надіслати»
    const target = st().board.findIndex((t) => t.by === null && t.key === st().team);
    await c1.page.locator('.cn-board .tile').nth(target).click();
    await c1.page.locator('.cmp__word').fill(CLUES.find((x) => !st().board.some((t) => t.word === x))!);
    await c1.page.locator('button.btn--primary', { hasText: /надіслати/i }).click();
    await expect.poll(() => st().phase).toBe('guess');
    expect(st().clues.at(-1)!.targets).toEqual([target]);
    await synced(w, id, all);

    // ---------- вхід посеред партії: Таня відгадує в меншій команді, ключа не бачить ----------
    const tania = await person(browser, w, 'Таня', true);
    all.push(tania);
    await enter(w, tania, id);
    await remote(w, tania, id);
    await synced(w, id, all);
    expect(st().seats[tania.id]?.role).toBe('guesser');
    await expect(tania.page.locator('.cn-board .tile[class*="k-"]')).toHaveCount(0);
    await say(tania, 'відгадування');

    // ---------- той, хто відгадує, перезавантажує й відкриває плитку з UI ----------
    const g1 = guessers(st().team).find((p) => p !== tania)!;
    await g1.page.reload();
    await synced(w, id, [g1]);
    await g1.page.locator('.cn-board .tile').nth(target).click();
    const word = st().board[target].word.toLocaleUpperCase('uk');
    await g1.page.locator('button.btn--primary', { hasText: `Відкрити ${word}` }).click();
    await expect.poll(() => st().board[target].by).toBe(g1.id);
    for (const p of all) await expect(p.page.locator('.cn-board .tile').nth(target)).toHaveClass(/\bis-[ab]\b/);

    // ---------- обрив мережі в того, хто не ходить; схована вкладка в того, хто керує ----------
    const off = all.find((p) => p !== ivan && st().seats[p.id]?.team !== st().team && st().seats[p.id]?.role === 'guesser') ?? tania;
    await setOffline(off.page, true);
    await hide(ivan.page, true);
    await expect(off.page.locator('.conn--off.is-on')).toBeVisible({ timeout: 10_000 });
    const t0 = st().turn;
    await by(guessers(st().team)[0].id).remote!.must({ type: 'endTurn', turn: t0 });
    await clue(3);   // чотири спроби: двоє одночасних відкриттів нижче хід не закривають
    await setOffline(off.page, false);
    await hide(ivan.page, false);
    await expect(off.page.locator('.conn--off.is-on')).toHaveCount(0, { timeout: 15_000 });
    await synced(w, id, all);

    // ---------- дві вкладки одного акаунта: обидві в грі, дія з однієї видна в іншій ----------
    expect(st().phase).toBe('guess');
    const twin = guessers(st().team)[0];
    const tab2 = await twin.ctx.newPage();
    watchPage(twin, tab2);
    await enter(w, twin, id, tab2);
    await synced(w, id, [twin.page, tab2]);
    const mark = st().board.findIndex((t) => t.by === null);
    await twin.page.locator('.cn-board .tile').nth(mark).click();
    await expect(tab2.locator('.cn-board .tile').nth(mark)).toHaveClass(/\bis-mine\b/);
    await tab2.close();
    await synced(w, id, [twin]);

    // ---------- двоє тиснуть одночасно: дві різні плитки й «Завершити хід» разом ----------
    const gs = guessers(st().team);
    const free = st().board.map((t, i) => (t.by === null && t.key === st().team ? i : -1)).filter((i) => i >= 0);
    const turn = st().turn;
    // кожен, хто відгадує, своєю плиткою, і перший ще раз ту саму зі сторінки (подвійний тап двома вкладками)
    await Promise.all([...gs.map((g, k) => g.remote!.must({ type: 'reveal', card: free[k], turn })),
      gs[0].page.locator('.cn-board .tile').nth(free[0]).click({ force: true })]);
    await synced(w, id, all);
    expect(st().board.filter((t) => t.by !== null)).toHaveLength(1 + gs.length);
    expect(st().phase).toBe('guess');
    const t2 = st().turn;
    const ends = await Promise.all([...gs, gs[0]].map((g) => g.remote!.act({ type: 'endTurn', turn: t2 })));
    expect(ends.filter((r) => r === null)).toHaveLength(1);
    expect(ends.filter((r) => r !== null).every((r) => r === 'STALE' || r === 'PHASE')).toBe(true);
    await synced(w, id, all);
    await clue();
    await say(denys, 'посеред партії');

    // ---------- прибрати того, хто відгадує, посеред партії: його сторінка йде на головну й назад не пускає ----------
    const kicked = all.find((p) => p !== ivan && st().seats[p.id]?.role === 'guesser')!;
    expect((await ivan.remote!.send({ t: 'room.kick', user: kicked.id })).ok).toBe(true);
    await kicked.page.waitForURL(`${w.base}/`);
    gone.add(kicked);
    expect(Object.hasOwn(st().seats, kicked.id)).toBe(false);
    await kicked.page.goto(`${w.base}/r/${id}`);
    await kicked.page.waitForURL(`${w.base}/`, { timeout: 10_000 });
    const rest = all.filter((p) => p !== kicked);
    await synced(w, id, rest);

    // ---------- той, хто керує, іде назавжди: корона переходить, новий завершує партію ----------
    ivan.remote!.close();
    await ivan.page.close();
    gone.add(ivan);
    const heir = rest.filter((p) => p !== ivan).sort((a, b) => live(w, id).members.get(a.id)! - live(w, id).members.get(b.id)!)[0];
    // запас власника йде від закриття сокета, а навантажений браузер закриває сторінку й за 8 с після page.close()
    await expect.poll(() => [...live(w, id).clients].some((c) => c.user === ivan.id), { timeout: 30_000 }).toBe(false);
    await heir.remote!.until((r) => r.hostId === heir.id, 'корона в наступного');
    const stay = rest.filter((p) => p !== ivan);
    for (const p of stay) await expect.poll(() => p.remote!.room?.hostId).toBe(heir.id);
    if (st().phase === 'guess' || st().phase === 'clue') await heir.remote!.must({ type: 'endGame' });
    await synced(w, id, stay);
    await say(heir, 'підсумки');

    // ---------- «Ще раз»: нова партія (або лобі з причиною), усі на тому самому екрані ----------
    await heir.remote!.must({ type: 'rematch' });
    await synced(w, id, stay);
    if (st().phase !== 'setup') {
      await heir.remote!.must({ type: 'endGame' });
      await heir.remote!.must({ type: 'toSetup' });
    }
    await synced(w, id, stay);

    // ---------- Іван повертається того самого вечора: корона знову в нього (власник) ----------
    ivan.page = await ivan.ctx.newPage();
    watchPage(ivan, ivan.page);
    await enter(w, ivan, id);
    await remote(w, ivan, id);
    gone.delete(ivan);
    await ivan.remote!.until((r) => r.hostId === ivan.id, 'корона у власника');
    const back = [...stay, ivan];

    // ---------- зміна гри між партіями: усі переходять на Хто я? ----------
    expect((await ivan.remote!.send({ t: 'room.pick', game: 'whoami' })).ok).toBe(true);
    for (const p of back) await expect(screenOf(p.page, 'whoami')).toBeVisible();
    await synced(w, id, back);
    await say(back.find((p) => p !== ivan)!, 'інша гра');

    noLeaks(all);
    await clean(all);
  } finally {
    await w.close();
  }
});
