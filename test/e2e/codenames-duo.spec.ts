// Кодові імена вдвох: дві справжні сторінки (ноут і телефон) натискають усе самі, від «Почати» до перемоги й до поразки.
// Правда сервера (truth) лише обирає плитки. Ключ партнера не приходить у жодному кадрі, глядач не бачить жодного ключа.
import { expect, test, type Page } from '@playwright/test';
import type { State, View } from '../../src/games/codenames/types.ts';
import { TURNS } from '../../src/games/codenames/duo.ts';
import { S } from '../../src/shared/strings/index.ts';
import type { RoomView } from '../../src/shared/protocol.ts';
import { closeContexts } from './support.ts';
import { clean, enter, makeRoom, noLeaks, person, synced, truth, world, type Person } from './journeys-kit.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

const WORDS = ['хмарочос', 'пелюстка', 'джміль', 'ковзанка', 'черешня', 'маяк', 'бурштин', 'веслування', 'оркестр'];

test('удвох: перемога, поразка, перезавантаження, глядач, ключ партнера ніде', async ({ browser }) => {
  test.setTimeout(180_000);
  const w = await world();
  try {
    const ivan = await person(browser, w, 'Іван'), olia = await person(browser, w, 'Оля', true), marko = await person(browser, w, 'Марко', true);
    const all: Person[] = [ivan, olia];
    const id = await makeRoom(w, ivan, 'codenames');
    for (const p of all) await enter(w, p, id);
    const st = () => truth<State>(w, id);
    const side = (p: Person) => st().seats[p.id]!.team, giver = () => all.find((p) => side(p) === st().team)!, mate = () => all.find((p) => side(p) !== st().team)!;
    const tile = (p: Page, i: number) => p.locator('.cn-board .tile').nth(i);
    const pick = (k: 'b' | 'n' | 'x') => { const s = st(), g = s.team, t = g === 'a' ? 'b' : 'a'; return s.duo!.keys[g].flatMap((x, i) => (x === k && s.board[i].by === null && !s.duo!.tried[t].includes(i) ? [i] : [])); };

    const clue = async (targets: number[]) => {
      const s = st(), p = giver().page, shut = s.board.map((t) => t.word);
      for (const i of targets) await tile(p, i).click();
      await p.locator('.cmp__word').fill(WORDS.find((x) => !shut.includes(x) && !s.clues.some((c) => c.word.toLocaleLowerCase('uk') === x))!);
      await p.locator('button.btn--primary', { hasText: 'Надіслати' }).click();
      await expect.poll(() => st().phase).toBe('guess');
    };
    const reveal = async (i: number) => {
      const p = mate().page, n = st().log.length;
      await expect(p.locator('.turn')).toContainText('Відгадуєш');
      await tile(p, i).click();
      await expect(tile(p, i)).toHaveAttribute('aria-pressed', 'true');
      await expect(p.locator('.cn-rev')).not.toHaveAttribute('aria-disabled', 'true');
      await p.locator('.cn-rev').click();
      await expect.poll(() => st().log.length).toBeGreaterThan(n);
    };
    const stop = async () => { const t = st().turn; await mate().page.getByRole('button', { name: 'Завершити хід' }).click(); await expect.poll(() => st().turn).not.toBe(t); };
    const start = async () => { await synced(w, id, all); await expect(ivan.page.locator('main.duo[data-phase="play"]')).toBeVisible(); await expect(olia.page.locator('main.duo[data-phase="play"]')).toBeVisible(); };

    // ---------- лобі: двоє за столом, починає той, хто керує ----------
    await expect(olia.page.getByRole('button', { name: 'Почати' })).toHaveCount(0);
    await ivan.page.getByRole('button', { name: 'Почати' }).click();
    await expect.poll(() => st().phase).toBe('clue');
    await start();
    // телефон: дошка, підказка й дії цілком на екрані й не лягають одне на одне, від 390×844 до 375×553
    for (const [width, height] of [[360, 640], [375, 553], [390, 844]]) {
      await olia.page.setViewportSize({ width, height });
      for (const x of ['.cn-board .tile:nth-of-type(25)', '.m-clue']) await expect(olia.page.locator(x)).toBeInViewport({ ratio: 1 });
      const [board, dock] = await Promise.all(['.cn-board', '.duo-dock'].map((x) => olia.page.locator(x).boundingBox()));
      expect(board!.y + board!.height).toBeLessThanOrEqual(dock!.y);
      expect(dock!.y + dock!.height).toBeLessThanOrEqual(height);
      if (process.env.SHOT) await olia.page.screenshot({ path: `${process.env.SHOT}/fit-${width}.png` });
    }
    // у кожного свій ключ на екрані: 9 агентів і 3 чорні
    for (const p of all) { await expect(p.page.locator('.cn-board .tile.k-b')).toHaveCount(9); await expect(p.page.locator('.cn-board .tile.k-x')).toHaveCount(3); }

    // «← Кімната» посеред підказки не стирає ні слова, ні задуманих плиток
    const g0 = giver().page, plan = tile(g0, pick('b')[0]);
    await plan.click();
    await g0.locator('.cmp__word').fill('чернетка');
    await g0.locator('.capsule__back, .mbar .back').click();
    await g0.locator('.live--lg').click();
    await expect(g0.locator('.cmp__word')).toHaveValue('чернетка');
    await expect(plan).toHaveClass(/\bis-target\b/);
    await plan.click();

    // ---------- нейтральна закінчує хід і лишає фішку, партнер цю саму плитку ще може відкрити ----------
    await clue(pick('b').slice(0, 2));
    const spent = st().duo!.turns, missed = mate(), miss = pick('n').find((i) => st().duo!.keys[side(missed)][i] === 'b')!;
    await reveal(miss);
    expect(st().duo!.turns).toBe(spent - 1);
    expect(st().board[miss].by).toBeNull();
    for (const p of all) await expect(tile(p.page, miss).locator('.duo-no .av')).toHaveCount(1);
    await expect(tile(giver().page, miss)).toHaveAccessibleName(new RegExp(`${missed.name}: нейтральна`));
    await expect(ivan.page.locator('.duo-pips .is-on')).toHaveCount(TURNS - 1);

    // ---------- перезавантаження обох і глядач посеред партії ----------
    for (const p of all) { await p.page.reload(); await expect(p.page.locator('.cn-board .tile.k-b')).toHaveCount(9); }
    await enter(w, marko, id);
    await expect(marko.page.locator('.cn-board .tile')).toHaveCount(25);
    await expect(marko.page.locator('.cn-board .tile[class*="k-"]')).toHaveCount(0);
    await expect(marko.page.locator('.cn-acts, .cmp__word')).toHaveCount(0);

    // ---------- перемога ----------
    for (let i = 0; st().phase !== 'over' && i < TURNS; i++) {
      const todo = pick('b').slice(0, 5);
      await clue(todo.slice(0, 1));
      for (const c of todo) if (st().phase === 'guess') await reveal(c);
      if (st().phase === 'guess') await stop();
    }
    expect(st().over).toMatchObject({ winner: 'b' });
    expect([...st().over!.players].sort()).toEqual([ivan.id, olia.id].sort());
    for (const p of all) await expect(p.page.locator('.res')).toContainText('Перемога', { timeout: 15_000 });
    for (const p of all) await expect(p.page.locator('.res__win li')).toHaveCount(2);
    // слово, що його один відкрив нейтральним, а другий знайшов, рахується раз
    const words = await ivan.page.locator('.res__win li').allTextContents();
    expect(words.reduce((n, x) => n + Number(x.match(/(\d+)\s+сл/)?.[1] ?? 0), 0), words.join(' | ')).toBe(15);
    // після кінця видно обидва ключі
    await expect(ivan.page.locator('.duo-mate')).toHaveCount(10);

    // ---------- «Ще раз» знову вдвох (глядач дивиться), чорна картка: програли обоє ----------
    await ivan.page.getByRole('button', { name: 'Ще раз' }).click();
    await expect.poll(() => st().phase).toBe('clue');
    await start();
    await clue(pick('b').slice(0, 1));
    await reveal(pick('b')[0]);
    await reveal(pick('x')[0]);
    expect(st().over).toMatchObject({ winner: null, reason: 'black' });
    for (const p of [...all, marko]) await expect(p.page.locator('.res')).toContainText('Поразка', { timeout: 15_000 });
    await expect(ivan.page.locator('.res__win .delta')).toHaveCount(0);
    // друга партія вечора: картинка вечора працює і з перемогою двох, і без переможця
    await ivan.page.locator('dialog.res').getByRole('button', { name: S.eveningCard }).click();
    await expect(ivan.page.locator('dialog.evc').getByRole('img')).toHaveAttribute('aria-label', /Оля/);
    await expect(ivan.page.locator('dialog.evc').getByRole('button', { name: S.eveningSave })).toBeEnabled();
    if (process.env.SHOT) await ivan.page.screenshot({ path: `${process.env.SHOT}/evening-d.png` });
    await ivan.page.keyboard.press('Escape');

    // ---------- ключ партнера: у кадрах гравця лише свій, у глядача жодного ----------
    noLeaks([...all, marko]);
    for (const p of all) {
      let seen = 0;
      const s = st(), words = s.board.map((t) => t.word).join(), mine = s.duo!.keys[side(p)];
      const views = p.frames.flatMap(({ m }) => (m.t === 'room.state' ? [(m.room as RoomView).session?.view as unknown as View | undefined] : []));
      const boards = new Set<string>();
      for (const v of views) if (v?.duo && v.phase !== 'over') {
        const k = v.board.map((t) => t.word).join();
        boards.add(k);
        expect(v.duo.keys).toBeNull();
        if (k !== words) continue;
        v.board.forEach((t, i) => t.by === null && expect(t.key).toBe(mine[i]));
        seen++;
      }
      expect(seen).toBeGreaterThan(2);
      expect(boards.size).toBe(2);
    }
    await clean([...all, marko]);
  } finally {
    await w.close();
  }
});
