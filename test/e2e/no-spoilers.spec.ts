// «Стіл не видає раніше за картку» (agent/design/v7/brief.md): від знімка, що кінчає партію, і доки картка не лягла, ніщо поза нею не
// міняється: ні шапка, ні заголовок, ні док, ні розмір столу, ні фокус, ні рядок скрінрідера. Перехід між екранами теж був би знаком.
import { expect, test, type Page } from '@playwright/test';
import type { State as Dc } from '../../src/games/detective/types.ts';
import type { State as Mk } from '../../src/games/masks/types.ts';
import type { State as Wh } from '../../src/games/whoami/types.ts';
import type { GameId } from '../../src/games/meta.ts';
import { enter, makeRoom, person, remote, truth, world, type Person } from './journeys-kit.ts';
import { closeContexts } from './support.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

/** Кожен кадр від дії до появи landed: різні вигляди всього, що не картка (має бути один), і чи стартував перехід. */
async function quiet(p: Page, landed: string, act: () => Promise<unknown>) {
  await p.evaluate((sel) => {
    const w = window as unknown as { q: Promise<string[]> }, views = new Set<string>();
    const text = (q: string) => [...document.querySelectorAll<HTMLElement>(q)].map((e) => e.textContent).join(' ');
    w.q = new Promise((ok) => {
      const f = () => {
        if (document.querySelector(sel)) return ok([...views]);
        const st = document.querySelector<HTMLElement>('.mk-stage, .wh-table'), a = document.activeElement;
        views.add(JSON.stringify([document.title, document.querySelector('.app')!.className, text('.app > header'), st?.offsetHeight,
          !!document.querySelector('.wh-dock, .mk-dock, .dc-play'), a?.id || a?.tagName, text('.dc-say'), document.documentElement.classList.contains('is-vt')]));
        requestAnimationFrame(f);
      };
      f();
    });
  }, landed);
  await act();
  return p.evaluate(() => (window as unknown as { q: Promise<string[]> }).q);
}

async function table(browser: import('@playwright/test').Browser, game: GameId, names: string[]) {
  const w = await world({}), all: Person[] = [];
  for (const n of names) all.push(await person(browser, w, n));
  const id = await makeRoom(w, all[0], game);
  for (const p of all) await enter(w, p, id);
  for (const p of all) await remote(w, p, id);
  return { w, id, all, by: (x: string | null) => all.find((p) => p.id === x)! };
}

test('«Хто я?»: остання картка партії', async ({ browser }) => {
  const { w, id, all, by } = await table(browser, 'whoami', ['Іван', 'Оля', 'Марко']);
  try {
    const st = () => truth<Wh>(w, id);
    let end = all[0];
    for (const p of all) await p.page.evaluate(() => {
      const w = window as unknown as { heard: [string, boolean][]; __sfx: { push(s: string): void } };
      w.heard = [];
      w.__sfx = { push: (s) => { w.heard.push([s, !document.querySelector('.wh-dock')]); } };
    });
    const got = async () => { const s = st(); for (const p of all) if (p.id !== s.asker && st().q === s.q && st().phase === 'play') await p.remote!.must({ type: 'vote', q: s.q, answer: 'got' }); };
    await all[0].remote!.must({ type: 'start' });
    for (let left = 3; left > 0; left--) {
      const a = by(st().asker);
      await expect(a.page.locator('.wh-seat.is-asker.is-me')).toHaveCount(1);
      await a.page.waitForTimeout(1500);   // попередній хід догорів
      if (Object.values(st().cards).filter((c) => c.status === 'in').length > 1) { await got(); continue; }
      end = a;
      const views = await quiet(a.page, '.wh-seat.is-asker .wh-card:not(.is-back)', got);
      expect(st().phase).toBe('over');
      expect(views).toHaveLength(1);
      await expect(a.page.locator('dialog.res')).toBeVisible();
      await expect(a.page.locator('#wh-res')).toBeFocused();
      await expect.poll(() => a.page.evaluate(() => (window as unknown as { heard: [string, boolean][] }).heard.map((x) => x[0]))).toContain('end');
      break;
    }
    // звук кінця разом із підсумками, а не поки картка ще лягає
    const heard = await end.page.evaluate(() => (window as unknown as { heard: [string, boolean][] }).heard);
    expect(heard).toContainEqual(['end', true]);
    for (const p of all) expect(p.errors).toEqual([]);
  } finally { await w.close(); }
});

test('Бал масок: дуель, що кінчає бал', async ({ browser }) => {
  const { w, id, all, by } = await table(browser, 'masks', ['Іван', 'Оля', 'Марко', 'Денис']);
  try {
    const st = () => truth<Mk>(w, id);
    await all[0].remote!.must({ type: 'start' });
    for (const p of all) await p.remote!.must({ type: 'ready' });
    while (st().step < st().seats.length) await by(st().seats[st().active]).remote!.must({ type: 'peek', turn: st().turn });
    const s = st(), a = by(s.seats[s.active]), os = all.filter((p) => p !== a), had = Object.keys(s.at).find((x) => s.at[x] === 'lion')!;
    [s.at[had], s.at[os[0].id]] = [s.at[os[0].id], s.at[had]];
    s.coins[os[1].id] = 1;
    await a.remote!.must({ type: 'claim', turn: s.turn, mask: 'lion' });
    for (const p of os.slice(0, 2)) await p.remote!.must({ type: 'answer', turn: st().turn, contest: true });
    await a.page.waitForTimeout(600);
    const views = await quiet(a.page, '.mk-stamp', () => os[2].remote!.must({ type: 'answer', turn: st().turn, contest: false }));
    expect(st().phase).toBe('over');
    expect(views).toHaveLength(1);
  } finally { await w.close(); }
});

test('Змовник: слово й вирок скрінрідеру не раніше за картки, останній вирок теж сказано', async ({ browser }) => {
  test.setTimeout(90_000);
  const { w, id, all, by } = await table(browser, 'detective', ['Іван', 'Оля', 'Марко', 'Денис']);
  try {
    const st = () => truth<Dc>(w, id), p = all[0].page;
    await all[0].remote!.must({ type: 'length', value: 'short' });
    await all[0].remote!.must({ type: 'start' });
    const play = async () => { const s = st(), q = by(s.r!.queue[s.r!.qi]); await q.remote!.must({ type: 'playCard', card: s.hands[q.id][0], turn: s.turn }); };
    for (let r = 1; r <= 4; r++) {
      const s = st();
      await by(s.r!.ap).remote!.must({ type: 'chooseWord', card: s.hands[s.r!.ap][0], word: 'туман' });
      while (st().r!.qi < st().r!.queue.length - 1) await play();
      if (r === 1) {
        await p.waitForTimeout(500);
        await expect(p.locator('.dc-say')).not.toContainText('ТУМАН');
        const views = await quiet(p, '.dc-play[data-stage="talk"]:not([data-beat])', play);
        expect(views.filter((x) => x.includes('ТУМАН'))).toEqual([]);
        await expect(p.locator('.dc-say')).toContainText('ТУМАН');
      } else await play();
      await by(st().r!.ap).remote!.must({ type: 'toVote' });
      const vs = all.filter((x) => x.id !== st().r!.ap), vote = (x: Person) => x.remote!.must({ type: 'vote', target: vs.find((y) => y !== x)!.id, turn: st().turn });
      for (const x of vs.slice(1)) await vote(x);
      if (r !== 1 && r !== 4) { await vote(vs[0]); continue; }
      await expect(p.locator('.dc-play')).not.toHaveAttribute('data-beat');
      const views = await quiet(p, '.dc-play[data-stage="verdict"]', () => vote(vs[0]));
      expect(st().phase).toBe(r === 4 ? 'over' : 'word');
      expect(views).toHaveLength(1);
      await expect(p.locator('.dc-say')).toContainText(st().history.at(-1)!.caught ? 'Спіймали' : 'Не спіймали');
      await expect(p.locator('.dc-play')).not.toHaveAttribute('data-beat', { timeout: 8000 });
    }
  } finally { await w.close(); }
});

test('Бал масок з клавіатури: «Обмін» веде фокус на першу ціль, Escape знімає вибір', async ({ browser }) => {
  const { w, id, all } = await table(browser, 'masks', ['Іван', 'Оля', 'Марко', 'Денис']);
  try {
    const st = () => truth<Mk>(w, id), p = all[0].page;
    await all[0].remote!.must({ type: 'start' });
    for (const x of all) await x.remote!.must({ type: 'ready' });
    while (st().step < st().seats.length || st().seats[st().active] !== all[0].id) await all.find((x) => x.id === st().seats[st().active])!.remote!.must({ type: 'peek', turn: st().turn });
    await p.getByRole('button', { name: 'Обмін' }).press('Enter');
    await expect(p.locator('.mk-pick').first()).toBeFocused();
    await p.keyboard.press('Escape');
    await expect(p.locator('.mk-pick')).toHaveCount(0);
    await expect(p.getByRole('button', { name: 'Обмін' })).toBeVisible();
  } finally { await w.close(); }
});
