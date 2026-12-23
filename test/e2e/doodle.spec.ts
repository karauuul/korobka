// «Каляки» (docs/spec-doodle.md): повна партія зі сторінок з перезавантаженням посеред фрази й посеред малюнка, показ, сердечка,
// книжка, «Ще раз»; час скінчився: здається те, що є; хтось вийшов і хтось прийшов посеред партії. Чужих аркушів до показу немає в жодному кадрі.
import { expect, test, type Page } from '@playwright/test';
import type { State, View } from '../../src/games/doodle/types.ts';
import { INK_MAX, isInk, pack, unpack } from '../../src/games/doodle/ink.ts';
import { S } from '../../src/shared/strings/index.ts';
import { closeContexts, setOffline } from './support.ts';
import { bot, clean, enter, hide, makeRoom, neverSaw, noLeaks, person, remote, synced, truth, world, type Person } from './journeys-kit.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

const done = (p: Page) => p.getByRole('button', { name: S.dlDone, exact: true });
const pad = (p: Page) => p.getByRole('img', { name: S.dlSheet });
/** Лінія через аркуш, частки його сторони. */
async function line(p: Page, pts: [number, number][], up = true) {
  await expect(p.locator('.dl-sheet')).toHaveCSS('transform', 'none');
  await p.locator('.dl-sheet').evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished)));   // аркуш уже ліг
  const r = (await pad(p).boundingBox())!, at = ([x, y]: [number, number]) => [r.x + x * r.width, r.y + y * r.height] as const;
  await p.mouse.move(...at(pts[0]));
  await p.mouse.down();
  for (const q of pts.slice(1)) await p.mouse.move(...at(q), { steps: 6 });
  if (up) await p.mouse.up();
}
async function table(browser: import('@playwright/test').Browser, names: [string, boolean][]) {
  const w = await world();
  const all = await Promise.all(names.map(([n, ph]) => person(browser, w, n, ph)));
  const id = await makeRoom(w, all[0], 'doodle');
  for (const p of all) await enter(w, p, id);
  for (const p of all) await remote(w, p, id);
  await synced(w, id, all);
  return { w, id, all, st: () => truth<State>(w, id), by: (x: string) => all.find((p) => p.id === x)! };
}

test('Каляки: партія зі сторінок, перезавантаження, показ, сердечка, книжка, ще раз', async ({ browser }) => {
  test.setTimeout(150_000);
  const { w, id, all, st, by } = await table(browser, [['Іван', false], ['Оля', true], ['Марко', false]]);
  const [ivan, olia, marko] = all;
  try {
    await ivan.page.getByRole('button', { name: S.dlStart, exact: true }).click();
    await synced(w, id, all);

    // ---------- фраза: чернетка переживає перезавантаження, здане можна змінити ----------
    const field = (p: Person) => p.page.getByRole('textbox', { name: S.dlWrite });
    await expect(done(ivan.page)).toBeDisabled();
    await field(ivan).fill('Кіт миє посуд');
    await ivan.page.reload();
    await expect(field(ivan)).toHaveValue('Кіт миє посуд');
    await done(ivan.page).click();
    await ivan.page.getByRole('button', { name: S.dlEdit }).click();
    await field(ivan).fill('Кіт миє вікно');
    await field(ivan).press('Enter');
    await expect(ivan.page.locator('.dl-play')).toHaveAttribute('data-done', 'true');
    await olia.page.getByRole('button', { name: S.dlIdea }).click();
    await expect(field(olia)).not.toHaveValue('');
    await field(olia).fill('Дракон на самокаті');
    await done(olia.page).click();
    await field(marko).fill('Бабуся в космосі');
    await done(marko.page).click();
    await expect.poll(() => st().step).toBe(1);
    const order = st().order, first = st().chains.map((c) => c[0].v);
    expect([...first].sort()).toEqual(['Бабуся в космосі', 'Дракон на самокаті', 'Кіт миє вікно']);

    // ---------- малюнок: лінії, крок назад, колір, перезавантаження ----------
    for (const [i, pid] of order.entries()) {
      const p = by(pid).page, brief = first[(i + 2) % 3];
      await expect(p.locator('.dl-brief')).toHaveText(brief);
      await expect(done(p)).toBeDisabled();
      await line(p, [[0.2, 0.2], [0.8, 0.8]]);
      await p.getByRole('radio', { name: S.dlColors[1] }).click();
      await line(p, [[0.8, 0.2], [0.5, 0.5], [0.2, 0.8]]);
      await line(p, [[0.1, 0.5], [0.9, 0.5]]);
      await p.getByRole('button', { name: S.dlUndo }).click();
      if (i === 0) { await p.reload(); await expect(pad(p)).toBeVisible(); }
      await done(p).click();
      if (i < 2) await expect(p.locator('.dl-play')).toHaveAttribute('data-done', 'true');
    }
    await expect.poll(() => st().step).toBe(2);
    for (const c of st().chains) expect(unpack(c[1].v).map((s) => s.c)).toEqual([0, 1]);

    // ---------- опис: бачать малюнок, а не фразу ----------
    for (const [i, pid] of order.entries()) {
      const p = by(pid).page;
      await expect(p.getByRole('img', { name: S.dlGuess })).toBeVisible();
      await p.getByRole('textbox', { name: S.dlGuess }).fill(`Хрестик ${i}`);
      if (i === 2) order.forEach((x, k) => neverSaw(by(x), [first[(k + 1) % 3]]));   // фрази, яку описую, я ще не бачив
      await done(p).click();
    }
    await synced(w, id, all);
    expect(st().phase).toBe('show');

    // ---------- показ: веде автор, решта ставить сердечка, своєму не можна ----------
    for (let c = 0; c < 3; c++) {
      const lead = by(order[c]), painter = by(order[(c + 1) % 3]), poet = by(order[(c + 2) % 3]);
      const next = { click: async () => { await lead.page.waitForTimeout(600); await lead.page.locator('.dl-dock > .btn').click(); } };   // щойно відкритий аркуш тапів не приймає
      await expect(lead.page.locator('.dl-stage .dl-phrase')).toHaveText(first[c]);
      await next.click();
      const heart = (p: Person) => p.page.locator('.dl-heart');
      await expect(poet.page.locator('.dl-stage canvas')).toBeVisible();
      await expect(heart(painter)).toBeDisabled();
      if (c === 0) await heart(poet).click();
      if (c === 0) await expect(heart(lead)).toHaveText('1');
      await next.click();
      await expect(poet.page.locator('.dl-stage .dl-phrase')).toHaveText(st().chains[c][2].v);
      await next.click();
    }
    await synced(w, id, all);
    for (const p of all) {
      await expect(p.page.locator('.dl-chains > li')).toHaveCount(3);
      await expect(p.page.locator('dialog.res, .res').first()).toBeVisible();
    }
    expect(st().over!.winners).toEqual([order[1]]);
    noLeaks(all);
    await ivan.page.getByRole('button', { name: S.dlAgain }).click();
    await synced(w, id, all);
    expect(st().step).toBe(0);
    await expect(field(ivan)).toHaveValue('');
    await clean(all);
  } finally {
    await w.close();
  }
});

test('Каляки: час скінчився посеред фрази й штриха, вхід і вихід посеред партії', async ({ browser }) => {
  test.setTimeout(120_000);
  const { w, id, all, st, by } = await table(browser, [['Іван', false], ['Оля', false], ['Марко', false], ['Ліна', true]]);
  const [ivan, olia, marko, lina] = all;
  /** Лишається ms: відлік зсунуто на сервері, а знімок з ним везе порожнє «Змінити». */
  const rush = async (ms: number, p: Person) => { st().until = Date.now() + ms; await p.remote!.must({ type: 'edit', turn: st().turn }); };
  try {
    await ivan.remote!.must({ type: 'start' });
    await synced(w, id, all);
    await ivan.page.getByRole('textbox', { name: S.dlWrite }).fill('Недописана фра');
    // дивиться на кімнату, коли час скінчився: її чернетка теж здається
    await olia.page.getByRole('textbox', { name: S.dlWrite }).fill('Недописана з кімна');
    await olia.page.getByRole('button', { name: S.room, exact: true }).click();
    await expect(olia.page.locator('main[data-phase]')).toHaveAttribute('data-phase', 'peek');
    await rush(1500, ivan);
    await expect.poll(() => st().step, { timeout: 15_000 }).toBe(1);
    const order = [...st().order], texts = st().chains.map((c) => c[0].v), at = order.indexOf(ivan.id);
    expect(texts[at]).toBe('Недописана фра');
    expect(texts[order.indexOf(olia.id)]).toBe('Недописана з кімна');
    await olia.page.locator('main .live').click();
    await expect(olia.page.locator('main[data-phase]')).toHaveAttribute('data-phase', 'play');
    expect(texts.every((t) => t.length > 0)).toBe(true);   // решті дала фразу гра

    // той, хто прийшов, дивиться; той, хто малює, не відпустив мишу до самого кінця
    const denys = await person(browser, w, 'Денис');
    await enter(w, denys, id);
    await remote(w, denys, id);
    await expect(denys.page.locator('.dl-play')).toHaveAttribute('data-kind', 'none');
    const slow = by(order[(at + 1) % 4]), gone = by(order[(at + 2) % 4]);
    await rush(3500, slow);
    await line(slow.page, [[0.3, 0.3], [0.7, 0.4], [0.6, 0.7]], false);
    expect((await gone.remote!.send({ t: 'room.leave' })).ok).toBe(true);
    await expect.poll(() => st().step, { timeout: 15_000 }).toBe(2);
    await slow.page.mouse.up();
    expect(st().chains[at].map((x) => x.kind)).toEqual(['text', 'ink']);
    expect(st().chains.every((c, i) => i === at || c.length === 1)).toBe(true);   // порожні аркуші не лягли

    // далі: у кого фраза без малюнка, той знову малює, а глядач сяде в наступній партії
    const rest = [ivan, olia, marko, lina].filter((p) => p !== gone);
    await synced(w, id, [...rest, denys]);
    for (let k = 0; k < 2; k++) await ivan.remote!.must({ type: 'go', turn: st().turn });
    expect(st().phase).toBe('show');
    await synced(w, id, [...rest, denys]);
    await expect(denys.page.locator('.dl-heart')).toBeDisabled();
    noLeaks([...all, denys]);
    await ivan.remote!.must({ type: 'endGame' });
    await synced(w, id, [...rest, denys]);
    // хто зайшов по тому, не знає кольору того, хто вийшов: його фраза однаково на папері, а не темна на темному
    await ivan.page.reload();
    await expect(ivan.page.locator('.dl-page.is-text')).toHaveCount(st().chains.length);
    expect(await ivan.page.locator('.dl-page.is-text').evaluateAll((all) => all.map((e) => getComputedStyle(e, '::after').backgroundColor))).not.toContain('rgba(0, 0, 0, 0)');
    await ivan.remote!.must({ type: 'rematch' });
    expect(st().seats).toContain(denys.id);
    await clean([...rest, denys]);
  } finally {
    await w.close();
  }
});

test('Каляки: сторінку сховали чи весь стіл без мережі аж за нуль: аркуші однаково в ланцюжках; подвійний тап «Далі» відкриває один аркуш', async ({ browser }) => {
  test.setTimeout(120_000);
  const { w, id, all, st, by } = await table(browser, [['Іван', false], ['Оля', true], ['Марко', false]]);
  const field = (p: Person) => p.page.locator('.dl-field');
  try {
    await all[0].remote!.must({ type: 'start' });
    await synced(w, id, all);
    // ---------- мережа зникла в усіх довше за grace, нуль минув понад 4 с тому ----------
    for (const p of all) await field(p).fill(`Фраза ${p.name}`);
    st().until = Date.now() + 3000;   // нуль знають і сторінки: їхній відлік минув, поки зв’язку не було
    await all[0].remote!.must({ type: 'edit', turn: st().turn });
    for (const p of all) await expect(p.page.locator('.dl-clock')).toHaveClass(/is-low/);
    for (const p of all) { p.remote!.close(); await setOffline(p.page, true); }
    await expect(all[0].page.locator('.app')).toHaveClass(/is-offline/);
    await all[0].page.waitForTimeout(8000);
    expect(st().step).toBe(0);
    for (const p of all) await setOffline(p.page, false);
    await expect.poll(() => st().step, { timeout: 15_000 }).toBe(1);
    for (const p of all) expect(st().chains[st().order.indexOf(p.id)][0].v).toBe(`Фраза ${p.name}`);

    // ---------- телефон сховали посеред малюнка, зв’язок урвався, решта здала ----------
    const [a, b, c] = st().order.map(by);
    await line(c.page, [[0.2, 0.2], [0.8, 0.8]]);
    await hide(c.page, true);
    await expect.poll(() => st().made[c.id]?.open).toBe(true);
    await expect(a.page.locator('.dl-crew .is-ok')).toHaveCount(0);
    for (const p of [a, b]) { await line(p.page, [[0.2, 0.5], [0.8, 0.5]]); await done(p.page).click(); }
    await expect(b.page.locator('.dl-play')).toHaveAttribute('data-done', 'true');
    expect(st().step).toBe(1);
    await setOffline(c.page, true);
    await expect.poll(() => st().step, { timeout: 15_000 }).toBe(2);
    expect(st().chains.map((x) => x.length)).toEqual([2, 2, 2]);
    await setOffline(c.page, false);
    await hide(c.page, false);

    // ---------- показ: другий тап потрапляє вже на новий аркуш ----------
    for (const p of [a, b, c]) { await field(p).fill('Лінія'); await done(p.page).click(); }
    await synced(w, id, all);
    await a.page.waitForTimeout(600);
    await a.page.locator('.dl-dock > .btn').evaluate(async (e: HTMLElement) => {
      const n = () => document.querySelectorAll('.dl-strip button').length, was = n();
      e.click();
      while (n() === was) await new Promise(requestAnimationFrame);
      e.click();
    });
    await a.page.waitForTimeout(300);
    expect(st().at).toEqual({ c: 0, n: 2 });
    await clean(all);
  } finally {
    await w.close();
  }
});

test('Каляки: штрих пальцем не гортає сторінку, малюнок під саму стелю доходить', async ({ browser }) => {
  test.setTimeout(60_000);
  const w = await world();
  try {
    const olia = await person(browser, w, 'Оля', true), id = await makeRoom(w, olia, 'doodle');
    await enter(w, olia, id);
    const a = await bot(w, 'А', id), b = await bot(w, 'Б', id), st = () => truth<State>(w, id);
    await olia.page.getByRole('button', { name: S.dlStart, exact: true }).click();
    await a.until((r) => (r.session?.view as { phase?: string }).phase === 'play');
    await a.must({ type: 'submit', turn: st().turn, v: 'раз' }); await b.must({ type: 'submit', turn: st().turn, v: 'два' });
    await olia.page.locator('.dl-field').fill('три'); await olia.page.locator('.dl-done').click();
    await expect.poll(() => st().step).toBe(1);
    await olia.page.setViewportSize({ width: 390, height: 560 });   // сторінці є куди гортатись
    await olia.page.locator('.dl-sheet').evaluate((e) => Promise.all(e.getAnimations().map((x) => x.finished)));
    const r = (await olia.page.locator('.dl-pad canvas').boundingBox())!, c = await olia.ctx.newCDPSession(olia.page);
    const y0 = await olia.page.evaluate(() => scrollY);
    const at = (x: number, y: number) => [{ x: r.x + x * r.width, y: r.y + y * r.height }];
    await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0.3, 0.2) });
    for (let i = 1; i <= 20; i++) { await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(0.3 + i * 0.01, 0.2 + i * 0.03) }); await olia.page.waitForTimeout(16); }
    await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect(await olia.page.evaluate(() => [scrollY, String(getSelection())])).toEqual([y0, '']);
    // великий палець тримає телефон за край: другий однаково малює
    const thumb = { x: 3, y: 540, id: 1 }, two = (x: number) => [thumb, { ...at(x, 0.5)[0], id: 2 }];
    await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [thumb] });
    await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: two(0.2) });
    for (let i = 1; i <= 10; i++) await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: two(0.2 + i * 0.05) });
    await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await olia.page.locator('.dl-done').click();
    await expect.poll(() => Boolean(st().made[olia.id])).toBe(true);
    const got = unpack(st().made[olia.id].v);
    expect(got).toHaveLength(2);
    expect([...got[0].p.slice(0, 2), ...got[0].p.slice(-2)].map((x) => Math.round(x / 100))).toEqual([3, 2, 5, 8]);
    const p: number[] = []; let ink = '';
    for (let i = 0; ; i++) { p.push(500 + 480 * Math.cos(i * 1.7), 500 + 480 * Math.sin(i * 2.3)); const n = pack([{ c: 1, s: 1, p }]); if (n.length > INK_MAX) break; ink = n; }
    expect(isInk(ink)).toBe(true);
    for (const x of [a, b]) await x.must({ type: 'submit', turn: st().turn, v: ink });
    await expect.poll(() => st().step).toBe(2);
    expect([a.closed, b.closed]).toEqual([null, null]);
    await expect(olia.page.locator('.dl-sheet canvas')).toBeVisible();
    // клавіатура вбудованого браузера вкорочує сторінку: малюнок, який описують, лишається видним
    await olia.page.setViewportSize({ width: 390, height: 400 });
    expect((await olia.page.locator('.dl-sheet').boundingBox())!.width).toBeGreaterThanOrEqual(230);
    expect(olia.errors).toEqual([]);
  } finally {
    await w.close();
  }
});

test('Каляки: за повним столом усе для ходу на екрані, боком і в низькому вікні; фраза не рветься посеред слова', async ({ browser }) => {
  test.setTimeout(120_000);
  const w = await world();
  try {
    const olia = await person(browser, w, 'Оля'), id = await makeRoom(w, olia, 'doodle'), p = olia.page, st = () => truth<State>(w, id);
    await enter(w, olia, id);
    const all = [await remote(w, olia, id)];
    for (let i = 1; i < 10; i++) all.push(await bot(w, i === 1 ? 'Наталія-Вікторія' : `Гравець ${i}`, id));
    /** Усі здають крок. */
    const step = async (text: string) => {
      const { turn } = st();
      for (const x of all) {
        await x.until((r) => (r.session?.view as { turn?: number }).turn === turn);
        await x.must({ type: 'submit', turn, v: x.view<View>().task!.kind === 'ink' ? pack([{ c: 1, s: 2, p: [100, 100, 900, 900] }]) : text });
      }
      expect(st().turn).toBe(turn + 1);
    };
    /** Кожен з sel цілком у вікні, аркуш не дрібний, сторінка не гортається. */
    const fits = async (sizes: number[][], paper: string, sel: string[]) => {
      for (const [width, height] of sizes) {
        await p.setViewportSize({ width, height });
        await expect.poll(() => p.evaluate(({ paper, sel }) => {
          const bad = sel.filter((s) => { const q = [...document.querySelectorAll(s)].map((e) => e.getBoundingClientRect()); return !q.length || q.some((r) => !r.width || r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight); });
          if (document.querySelector(paper)!.getBoundingClientRect().width < 230) bad.push('дрібний аркуш');
          if (document.documentElement.scrollHeight > innerHeight) bad.push('прокрутка');
          return bad;
        }, { paper, sel }), { message: `${width}x${height}` }).toEqual([]);
      }
    };
    const LOW = [[667, 375], [740, 360], [844, 390], [932, 430]], LAPTOP = [[1366, 625], [1280, 600]], head = ['.dl-step', '.dl-label', '.dl-clock', '.dl-sheet', '.dl-done'];
    await all[0].must({ type: 'start' });
    await synced(w, id, [olia]);
    await fits([...LOW, ...LAPTOP], '.dl-sheet', head);
    await step('Динозавр і маленька парасолька під мостом у Кропивницькому');
    await expect(p.locator('.dl-brief')).toBeVisible();
    await fits([...LOW, ...LAPTOP, [768, 1024]], '.dl-sheet', [...head, '.dl-brief', '.dl-cr', '.dl-sizes button', '.dl-undo button']);
    for (const [width, height] of [[768, 1024], [820, 1180], [1024, 768], [844, 390]]) {
      await p.setViewportSize({ width, height });
      expect(await p.locator('.dl-brief').evaluate((e) => {
        const t = e.firstChild!, r = document.createRange();
        return [...t.textContent!.matchAll(/\S+/g)].filter((m) => { r.setStart(t, m.index); r.setEnd(t, m.index + m[0].length); return r.getClientRects().length > 1; }).map(String);
      }), `${width}x${height}`).toEqual([]);
    }
    await step('');
    await expect(p.locator('.dl-answer')).toBeVisible();
    await fits([...LOW, ...LAPTOP], '.dl-sheet', [...head, '.dl-answer']);
    while (st().phase === 'play') await step('Хрестик');
    await synced(w, id, [olia]);
    await fits(LOW, '.dl-page.is-big', ['.dl-step', '.dl-page.is-big', '.dl-heart', '.dl-strip', '.dl-dock .btn']);
    expect(olia.errors).toEqual([]);
  } finally {
    await w.close();
  }
});
