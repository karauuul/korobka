// Максимальні столи (бриф t3/journeys): Кодові імена на 12 і Бал масок на 8, кожен з глядачем у браузері понад стіл. Боти ходять
// лише за тим, що бачать у своєму view, до підсумків і «Ще раз»; сторінки в тій самій фазі, що сервер, без помилок і без чужого таємного.
import { expect, test } from '@playwright/test';
import type { State as CnState } from '../../src/games/codenames/types.ts';
import type { State as MkState, View as MkView } from '../../src/games/masks/types.ts';
import { botMove, seeded, type Mind } from '../../src/games/masks/bots.ts';
import { closeContexts } from './support.ts';
import { bot, clean, enter, live, makeRoom, noLeaks, person, remote, synced, truth, world } from './journeys-kit.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

test('Кодові імена на 12: 13-й дивиться, партія до чорної плитки, «Ще раз», глядач лишається глядачем без ключа', async ({ browser }) => {
  test.setTimeout(120_000);
  const w = await world();
  try {
    const host = await person(browser, w, 'Іван');
    const id = await makeRoom(w, host, 'codenames');
    await enter(w, host, id);
    await remote(w, host, id);
    const bots: Awaited<ReturnType<typeof bot>>[] = [];
    for (let i = 0; i < 11; i++) bots.push(await bot(w, `Бот${i}`, id));
    const watcher = await person(browser, w, 'Тринадцятий', true);
    await enter(w, watcher, id);
    await remote(w, watcher, id);
    const st = () => truth<CnState>(w, id);
    expect(Object.values(st().seats).filter(Boolean)).toHaveLength(12);
    expect(st().seats[watcher.id]).toBeNull();
    await host.remote!.must({ type: 'start' });
    await synced(w, id, [host, watcher]);
    const rem = (pid: string) => (pid === host.id ? host.remote! : bots.find((b) => b.id === pid)!);
    // капітан підказує, той, хто відгадує, відкриває чорну
    const s = st(), cap = Object.keys(s.seats).find((p) => s.seats[p]?.team === s.team && s.seats[p]?.role === 'captain')!;
    const on = s.board.map((t) => t.word);
    await rem(cap).must({ type: 'clue', word: ['хмарочос', 'пелюстка', 'джміль'].find((x) => !on.includes(x))!, number: 1, targets: [] });
    const g = Object.keys(st().seats).find((p) => st().seats[p]?.team === st().team && st().seats[p]?.role === 'guesser')!;
    await rem(g).must({ type: 'reveal', card: st().board.findIndex((t) => t.key === 'x'), turn: st().turn });
    await synced(w, id, [host, watcher]);
    expect(st().phase).toBe('over');
    await host.remote!.must({ type: 'rematch' });
    await synced(w, id, [host, watcher]);
    expect(st().seats[watcher.id]).toBeNull();
    await expect(watcher.page.locator('.cn-board .tile[class*="k-"]')).toHaveCount(0);
    noLeaks([host, watcher]);
    await clean([host, watcher]);
    for (const b of bots) b.close();
  } finally {
    await w.close();
  }
});

test('Бал масок на 8: 9-й дивиться, бал ботами до півночі, «Ще раз», лиць посеред балу не отримує ніхто', async ({ browser }) => {
  test.setTimeout(180_000);
  const w = await world();
  try {
    const host = await person(browser, w, 'Іван');
    const id = await makeRoom(w, host, 'masks');
    await enter(w, host, id);
    await remote(w, host, id);
    const bots: Awaited<ReturnType<typeof bot>>[] = [];
    for (let i = 0; i < 7; i++) bots.push(await bot(w, `Бот${i}`, id));
    const watcher = await person(browser, w, 'Дев’ятий', true);
    await enter(w, watcher, id);
    await remote(w, watcher, id);
    const st = () => truth<MkState>(w, id);
    expect(st().seats).toHaveLength(8);
    expect(st().seats).not.toContain(watcher.id);
    await host.remote!.must({ type: 'clock', start: 22 });
    await host.remote!.must({ type: 'start' });
    await synced(w, id, [host, watcher]);
    // кожен гравець (Іван теж) ходить ботом зі свого сирого сокета
    const players = [{ id: host.id, r: host.remote! }, ...bots.map((b) => ({ id: b.id, r: b }))];
    const minds = new Map<string, Mind>(players.map((p) => [p.id, { seen: {} }]));
    const rng = seeded(7);
    for (let i = 0; i < 400 && st().phase !== 'over'; i++) {
      let moved = false;
      for (const p of players) {
        const v = p.r.view<MkView>();
        if (!v) continue;
        const a = botMove(v, p.id, minds.get(p.id)!, rng);
        if (!a) continue;
        if ((await p.r.act(a as unknown as Record<string, unknown>)) === null) { moved = true; break; }
      }
      if (!moved) {
        // вікно заперечення чи показ: закриваються за часом; чекаємо дедлайну й закриваємо
        const s = st();
        if (s.phase === 'claim' || s.phase === 'show') {
          await expect.poll(() => Date.now() >= (s.phase === 'claim' ? s.claim!.deadline : s.deadline), { timeout: 15_000 }).toBe(true);
          await host.remote!.act({ type: s.phase === 'claim' ? 'close' : 'flip', turn: s.turn });
        } else await host.remote!.act({ type: 'skip', turn: s.turn });
      }
      const rev = live(w, id).rev;
      await expect.poll(() => players.every((p) => (p.r.room?.rev ?? 0) >= rev)).toBe(true);
    }
    expect(st().phase).toBe('over');
    await synced(w, id, [host, watcher]);
    await host.remote!.must({ type: 'rematch' });
    await synced(w, id, [host, watcher]);
    expect(st().seats).not.toContain(watcher.id);
    noLeaks([host, watcher]);
    await clean([host, watcher]);
    for (const b of bots) b.close();
  } finally {
    await w.close();
  }
});
