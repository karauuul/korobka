// Дуель, що кінчає бал: до вироку її не виказує ніщо (висота столу, рядок ходу, гаманці, підсумки), прихована вкладка й перезавантаження
// показують підсумок одразу, а «Ще раз» посеред дуелі не лишає її слідів.
import { expect, test } from '@playwright/test';
import { S } from '../../src/shared/strings/index.ts';
import type { Mask, State } from '../../src/games/masks/types.ts';
import { enter, makeRoom, person, remote, truth, world, type Person } from './journeys-kit.ts';
import { closeContexts } from './support.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

test('Бал масок: дуель, що кінчає бал, мовчить до вироку; перервана показує підсумок одразу', async ({ browser }) => {
  test.setTimeout(120_000);
  const w = await world({});
  try {
    const all: Person[] = [];
    for (const [n, phone] of [['Іван', false], ['Оля', true], ['Марко', false], ['Денис', false]] as const) all.push(await person(browser, w, n, phone));
    const id = await makeRoom(w, all[0], 'masks');
    for (const p of all) await enter(w, p, id);
    for (const p of all) await remote(w, p, id);
    const st = () => truth<State>(w, id), by = (x: string) => all.find((p) => p.id === x)!, phone = all[1].page;
    /** Показ, коло підглядань і оголошення «Лев» з двома заперечниками: перший з них власник, другий платить останній дукат. */
    const toDuel = async () => {
      for (const p of all) await p.remote!.must({ type: 'ready' });
      while (st().step < st().seats.length) await by(st().seats[st().active]).remote!.must({ type: 'peek', turn: st().turn });
      const s = st(), a = by(s.seats[s.active]), os = all.filter((p) => p !== a), at = s.at, had = Object.keys(at).find((x) => at[x] === 'lion')!;
      [at[had], at[os[0].id!]] = [at[os[0].id!], at[had]];
      s.coins[os[1].id!] = 1;
      await a.remote!.must({ type: 'claim', turn: s.turn, mask: 'lion' });
      for (const p of os.slice(0, 2)) await p.remote!.must({ type: 'answer', turn: st().turn, contest: true });
      await expect(phone.locator('.mk-rival')).toHaveCount(2);
      return () => os[2].remote!.must({ type: 'answer', turn: st().turn, contest: false });
    };
    await all[0].remote!.must({ type: 'start' });
    let last = await toDuel();
    // зі столу на телефоні: кожен кадр від дуелі до першої печатки
    const seen = phone.evaluate(() => new Promise<{ views: string[]; early: boolean }>((ok) => {
      const views = new Set<string>(), text = (q: string) => [...document.querySelectorAll(q)].map((e) => e.textContent).join(' ');
      const f = () => {
        if (document.querySelector('.mk-stamp')) return ok({ views: [...views], early: !!document.querySelector('dialog.res[open]') });
        if (document.querySelector('.is-duel')) views.add([document.querySelector<HTMLElement>('.mk-stage')!.offsetHeight, text('.mk-spot .mk-purse, .mk-pot, .mk-dock, main [role=status]')].join('|'));
        requestAnimationFrame(f);
      };
      f();
    }));
    const tall = await phone.locator('.mk-stage').evaluate((e) => (e as HTMLElement).offsetHeight);
    await last();
    expect(st().phase).toBe('over');
    const { views, early } = await seen;
    expect(views).toHaveLength(1);
    expect(views[0]).toContain(`${tall}|`);
    expect(early).toBe(false);
    // остання мить: усі шість масок лицем і причина в рядку ходу, далі аркуш
    await expect(phone.locator('.mk-spot .mk-card.is-face')).toHaveCount(6);
    await expect(phone.locator('dialog.res')).toContainText(S.mkReason.broke);
    await expect(phone.locator('.mk-coin--fly')).toHaveCount(0);

    // «Ще раз» посеред дуелі: чистий показ без печаток
    await all[0].remote!.must({ type: 'rematch' });
    last = await toDuel();
    await last();
    await expect(phone.locator('.is-duel').first()).toBeVisible();
    await all[0].remote!.must({ type: 'rematch' });
    await expect(phone.locator('main.mk[data-phase="show"]')).toBeVisible();
    await expect(phone.locator('.mk-stamp, .is-duel, .mk-big, .mk-coin--fly')).toHaveCount(0);

    // прихована вкладка не чекає вироку; перезавантажена показує його одразу
    last = await toDuel();
    await last();
    await expect(all[0].page.locator('.is-duel').first()).toBeVisible();
    await all[0].page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    await expect(all[0].page.locator('.is-duel')).toHaveCount(0, { timeout: 400 });
    await phone.reload();
    await expect(phone.locator('dialog.res')).toBeVisible();
    await expect(phone.locator('.is-duel')).toHaveCount(0);
    for (const p of all) expect(p.errors).toEqual([]);
  } finally { await w.close(); }
});

test('Бал масок: «Полонез» після дуелі везе відкриті лиця разом з масками; гравець, що пішов у дуелі, лишає стілець', async ({ browser }) => {
  test.setTimeout(120_000);
  const w = await world({});
  try {
    const all: Person[] = [];
    for (const [n, phone] of [['Іван', false], ['Оля', true], ['Марко', false], ['Денис', false], ['Катя', false]] as const) all.push(await person(browser, w, n, phone));
    const id = await makeRoom(w, all[0], 'masks');
    for (const p of all) await enter(w, p, id);
    for (const p of all) await remote(w, p, id);
    const st = () => truth<State>(w, id), by = (x: string) => all.find((p) => p.id === x)!;
    await all[0].remote!.must({ type: 'start' });
    for (const p of all) await p.remote!.must({ type: 'ready' });
    const peek = () => by(st().seats[st().active]).remote!.must({ type: 'peek', turn: st().turn });
    while (st().step < st().seats.length) await peek();
    /** Дуель за маску mask: власник перший з тих, хто заперечує; rival другий. */
    const duel = async (mask: Mask, rival?: Person) => {
      const s = st(), a = by(s.seats[s.active]), os = all.filter((p) => p !== a && s.seats.includes(p.id)), at = s.at;
      if (!s.masks.includes(mask)) { const x = Object.keys(at).find((q) => at[q] !== 'lion')!; s.masks[s.masks.indexOf(at[x])] = mask; at[x] = mask; }
      const own = os.find((p) => p !== rival)!, other = rival ?? os.find((p) => p !== own)!, had = Object.keys(at).find((x) => at[x] === mask)!;
      [at[had], at[own.id]] = [at[own.id], at[had]];
      await a.remote!.must({ type: 'claim', turn: s.turn, mask });
      for (const p of os) await p.remote!.must({ type: 'answer', turn: st().turn, contest: p === own || p === other });
    };
    const faces = (p: Person) => p.page.$$eval('.mk-spot', (els) => els.flatMap((e) => { const m = e.querySelector<HTMLElement>('.mk-spot__card .mk-card')?.dataset.m; return m ? [[(e as HTMLElement).dataset.spot!, m]] : []; }));

    await duel('moth');
    await Promise.all(all.slice(0, 2).map(async (p) => {
      await p.page.waitForFunction(() => document.querySelectorAll('.mk-stamp').length === 3);   // щокадру: печатки стоять 0,7 с, а expect питає раз на секунду
      await expect(p.page.locator('.mk-stamp')).toHaveCount(0, { timeout: 8000 });   // полонез почався: печатки лишаються в минулому ході
      const f = await faces(p);
      expect(f).toHaveLength(3);
      for (const [x, m] of f) expect(m).toBe(st().at[x]);
    }));

    // хто заперечив, іде посеред дуелі: її слідів немає, місце стає стільцем
    while (st().seats[st().active] === all[4].id) await peek();
    await duel('lion', all[4]);
    await expect(all[0].page.locator('.is-duel').first()).toBeVisible();
    expect((await all[4].remote!.send({ t: 'room.leave' })).ok).toBe(true);
    for (const p of all.slice(0, 2)) {
      await expect(p.page.locator('.mk-spot.is-chair')).toHaveCount(st().chairs.length);
      await expect(p.page.locator('.is-duel, .mk-big, .mk-coin--fly')).toHaveCount(0);
      expect(p.errors).toEqual([]);
    }
  } finally { await w.close(); }
});
