// Моя фішка на плитці з самого тапу: сервер мовчить (кадри до сторінки затримано), а фішка вже стоїть там, де тицьнули востаннє.
// Відмова на перший тап, що запізнилась, другого не знімає.
import { expect, test } from '@playwright/test';
import type { State } from '../../src/games/codenames/types.ts';
import { closeContexts } from './support.ts';
import { clean, enter, makeRoom, person, remote, synced, truth, world } from './journeys-kit.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

test('Кодові імена: фішка з тапу, запізніла відмова не знімає наступної', async ({ browser }) => {
  const w = await world();
  try {
    const all = await Promise.all([['Іван', false], ['Оля', true], ['Марко', false], ['Денис', false]].map(([n, ph]) => person(browser, w, n as string, ph as boolean)));
    const id = await makeRoom(w, all[0], 'codenames');
    let held: (() => void)[] | null = null;
    const net = new Map(all.map((p) => [p, { ids: [] as string[], refuse: () => {} }]));
    for (const p of all) {
      const n = net.get(p)!;
      await p.page.routeWebSocket(/\/ws\?room=/, (ws) => {
        const server = ws.connectToServer();
        ws.onMessage((m) => {
          const a = JSON.parse(String(m)) as { id: string; a?: { type: string } };
          if (a.a?.type === 'mark' && n.ids.push(a.id) === 1) return;   // перший тап до сервера не доходить: відмову на нього дає сам тест
          server.send(m);
        });
        server.onMessage((m) => { if (held) held.push(() => ws.send(m)); else ws.send(m); });
        n.refuse = () => ws.send(JSON.stringify({ t: 'ack', id: n.ids[0], ok: false, code: 'PHASE' }));
      });
      await enter(w, p, id);
      await remote(w, p, id);
    }
    await all[0].remote!.must({ type: 'start' });
    await synced(w, id, all);
    // ті, кого розсадило: хто підказує першим і хто з ним відгадує
    const st = () => truth<State>(w, id), role = (r: string) => all.find((p) => st().seats[p.id]?.team === st().team && st().seats[p.id]?.role === r)!;
    const olia = role('guesser');
    await role('captain').remote!.must({ type: 'clue', word: 'шурхіт', number: 2, targets: [] });
    const shut = [3, 14], chip = (i: number) => olia.page.locator(`.cn-board .tile[data-i="${i}"] .marks .av`);
    await expect(olia.page.locator('.cn-rev')).toBeVisible();

    held = [];
    await olia.page.locator(`.tile[data-i="${shut[0]}"]`).click();
    await expect(chip(shut[0]), 'фішка ще до відповіді сервера').toHaveCount(1);
    await olia.page.locator(`.tile[data-i="${shut[1]}"]`).click();
    await expect(chip(shut[1])).toHaveCount(1);
    await expect(chip(shut[0]), 'фішка одна').toHaveCount(0);
    net.get(olia)!.refuse();
    await olia.page.waitForTimeout(150);
    await expect(chip(shut[1]), 'відмова на перший тап').toHaveCount(1);
    await expect(olia.page.locator('.tile.is-mine')).toHaveAttribute('data-i', String(shut[1]));
    for (const f of held) f();
    held = null;
    await expect.poll(() => st().marks[olia.id]).toBe(shut[1]);
    await expect(chip(shut[1])).toHaveCount(1);
    await clean(all);
  } finally { await w.close(); }
});
