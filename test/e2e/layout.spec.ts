import { expect, test, type Browser, type Page } from '@playwright/test';
import { S } from '../../src/shared/strings/index.ts';
import { bot, enter, makeRoom, person, remote, truth, world, type Remote } from './journeys-kit.ts';
import { closeContexts, net } from './support.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

// Розкладка, яку знайшов аудит 06.12 (docs/decisions-log.md): на 1024×768 дія не йде під край, лобі не лягає на док,
// на планшеті стоячи картки не дрібні, на телефоні «← Кімната» з підписом. Справжній сервер, гравці через UI.

const NAMES = ['Іван', 'Оля', 'Марко', 'Наталія-Вікторія', 'Денис', 'Катя', 'Христофор', 'Святослав'];
const TITLE = { codenames: /Кодові імена/, whoami: /Хто я\?/, masks: /Бал масок/, detective: /Змовник/, doodle: /Каляки/, witness: /Свідки/, battleship: /Морський бій/ } as const;
// свій IP на кожну кімнату й гостя: ліміт 10 нових кімнат і 60 профілів з адреси за хвилину інакше ловить інші спеки того ж прогону
let ip = 0;

/** Кімната на n гравців: той, хто керує, на viewport, решта на 390; обрана гра. */
async function table(browser: Browser, n: number, game: keyof typeof TITLE, viewport: { width: number; height: number }) {
  const host = await (await browser.newContext({ viewport, extraHTTPHeaders: { 'x-real-ip': `10.89.${net}.${++ip}` } })).newPage();
  await host.goto('/');
  await host.fill('#nick', NAMES[0]);
  await host.getByRole('button', { name: 'Створити кімнату' }).click();
  await host.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
  const guests: Page[] = [];
  for (let i = 1; i < n; i++) {
    const g = await (await browser.newContext({ viewport: { width: 390, height: 844 }, extraHTTPHeaders: { 'x-real-ip': `10.89.${net}.${++ip}` } })).newPage();
    await g.goto(host.url());
    await g.fill('#nick', NAMES[i]);
    await g.getByRole('button', { name: 'Увійти' }).click();
    await expect(g.locator('.play main')).toBeVisible();
    guests.push(g);
  }
  await host.locator('.gpick').first().click();
  await host.getByRole('dialog').getByRole('button', { name: TITLE[game] }).click();
  return { host, guests };
}
const scroll = (p: Page) => p.evaluate(() => document.documentElement.scrollHeight - innerHeight);

// Одна сітка кімнати: знак, перший блок і ширина не стрибають між запрошенням, лобі й столом (рев’ю 22.12: лобі 2000, столи 1360).
// Головна-коробка масштабується з вікном, її знак стає на це місце разом з лобі-коробкою
test('каркас: знак і краї змісту на тих самих місцях на 2000 і 1440; на 360 код не під чатом, назви ігор у виборі над обкладинкою', async ({ browser }) => {
  test.setTimeout(90_000);
  const { host, guests } = await table(browser, 4, 'codenames', { width: 2000, height: 990 });
  const url = host.url(), door = await (await browser.newContext({ viewport: { width: 2000, height: 990 } })).newPage();
  await door.goto(url);
  await host.locator('.launch').waitFor();
  const logo = (p: Page) => p.locator('.logo').first().evaluate((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; });
  const span = (p: Page) => p.evaluate(() => { const l = document.querySelector('.logo')!.getBoundingClientRect().left; return Math.round(innerWidth - 2 * l); });
  for (const [width, height] of [[2000, 990], [1440, 900]]) {
    for (const p of [host, door]) await p.setViewportSize({ width, height });
    await expect.poll(() => logo(host), `лобі ${width}`).toEqual(await logo(door));
    expect((await host.locator('.launch').boundingBox())!.width, `лобі ${width}`).toBeCloseTo(await span(door), -1);
  }
  await host.setViewportSize({ width: 360, height: 640 });
  await expect.poll(async () => { const a = (await host.locator('.mbar .invite').boundingBox())!, b = (await host.locator('.chat-btn').boundingBox())!; return a.x + a.width <= b.x; }).toBe(true);
  // поле лежить під налаштуваннями, а не на них
  expect(await host.evaluate(() => document.querySelector('.band')!.getBoundingClientRect().bottom <= document.querySelector('.band__art .board')!.getBoundingClientRect().top + 1)).toBe(true);
  await host.locator('.gpick').first().click();
  for (const top of await host.locator('.gpick__l .switch').evaluateAll((l) => l.map((e) => e.querySelector('.switch__l')!.getBoundingClientRect().top - e.getBoundingClientRect().top))) expect(top).toBeLessThan(4);
  await host.keyboard.press('Escape');
  await host.setViewportSize({ width: 2000, height: 990 });
  await host.getByRole('button', { name: 'Почати' }).click();
  await expect(host.locator('.cn-board .tile')).toHaveCount(25);
  await expect.poll(() => host.locator('.app>*').evaluateAll((l) => Math.round(Math.max(...l.map((e) => e.getBoundingClientRect().width))))).toBeGreaterThan(1900);
  expect(guests.length).toBe(3);
});

test('«Хто я?» на 6: на 1024×768 голоси у вікні; на телефоні «← Кімната» з підписом', async ({ browser }) => {
  test.setTimeout(90_000);
  const { host, guests } = await table(browser, 6, 'whoami', { width: 1024, height: 768 });
  await host.getByRole('button', { name: 'Почати' }).click();
  await expect(host.locator('main.wh-play[data-phase="play"]')).toBeVisible();
  await expect.poll(() => scroll(host)).toBeLessThanOrEqual(0);
  const back = guests[0].locator('.mbar .back');
  await expect(back.locator('.back__t')).toBeVisible();
  await expect(back).toHaveAccessibleName(S.room);
});

test('Кодові імена на 8: лобі 1024×768 не лягає на док, поле партії з діями у вікні', async ({ browser }) => {
  test.setTimeout(90_000);
  const { host } = await table(browser, 8, 'codenames', { width: 1024, height: 768 });
  await expect(host.locator('.places .place').first()).toBeVisible();
  const dock = (await host.locator('.lob-dock').boundingBox())!;
  for (const r of await host.locator('.places .place').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().bottom))) expect(r).toBeLessThanOrEqual(dock.y);
  // довгий нік правої команди скорочується в межах картки
  for (const [nick, card] of await host.locator('.team--b .place').evaluateAll((els) => els.map((e) => [e.querySelector('.place__n')!.getBoundingClientRect().left, e.getBoundingClientRect().left])))
    expect(nick).toBeGreaterThanOrEqual(card);
  await host.getByRole('button', { name: 'Почати' }).click();
  await expect(host.locator('.cn-board .tile')).toHaveCount(25);
  await expect.poll(() => scroll(host)).toBeLessThanOrEqual(0);
});

test('Бал масок на 8: на планшеті стоячи картки не дрібні, сторінка без прокрутки', async ({ browser }) => {
  test.setTimeout(90_000);
  const { host } = await table(browser, 8, 'masks', { width: 820, height: 1180 });
  await host.getByRole('button', { name: 'Почати' }).click();
  await expect(host.locator('.mk-spot')).toHaveCount(8);
  await expect.poll(async () => (await host.locator('.mk-spot__card').first().boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(100);
  expect(await host.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('Бал масок на 6 на телефоні: маски на столі, більші, центр столу їх не торкається', async ({ browser }) => {
  test.setTimeout(90_000);
  const { host } = await table(browser, 6, 'masks', { width: 390, height: 844 });
  await host.getByRole('button', { name: 'Почати' }).click();
  await expect(host.locator('.mk-spot')).toHaveCount(6);
  await expect.poll(async () => (await host.locator('.mk-spot__card').first().boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(88);
  // маски роздаються через середину: чекаємо, поки ляжуть
  await expect.poll(() => host.evaluate(() => {
    const box = (e: Element) => e.getBoundingClientRect(), felt = box(document.querySelector('.mk-felt')!), mid = [...document.querySelectorAll('.mk-dial, .mk-pot')].map(box);
    const spots = [...document.querySelectorAll('.mk-spot__card, .mk-spot .mk-purse')].map(box);
    return { off: spots.filter((s) => s.top < felt.top || s.bottom > felt.bottom || s.left < felt.left || s.right > felt.right).length,
      hit: spots.filter((s) => mid.some((m) => s.bottom > m.top && s.top < m.bottom && s.right > m.left && s.left < m.right)).length };
  })).toEqual({ off: 0, hit: 0 });
});

// Низьке вікно ноута (1366×768 і 1280×720 мінус панелі браузера): «Почати» лишається в кадрі, сторінка гортається під доком;
// поле Кодових імен з підказкою стоїть у вікні без прокрутки
const inView = async (p: Page, name: string) => {
  // після зміни вікна «Хто я?» перемикає док (48 → 52 px) і кнопка на мить зникає: чекаємо, поки стане
  await expect.poll(async () => { const r = await p.getByRole('button', { name }).boundingBox(); return r ? r.y + r.height - await p.evaluate(() => innerHeight) : 1e3; }).toBeLessThanOrEqual(0);
};
test('низький ноут: «Почати» в кадрі в лобі кожної гри, поле Кодових імен на 8 без прокрутки', async ({ browser }) => {
  test.setTimeout(150_000);
  const { host } = await table(browser, 8, 'codenames', { width: 1366, height: 625 });
  await expect(host.locator('.places .place').first()).toBeVisible();
  await inView(host, 'Почати');
  for (const g of ['whoami', 'masks', 'doodle'] as const) {
    await host.locator('.gpick').first().click();
    await host.getByRole('dialog').getByRole('button', { name: TITLE[g] }).click();
    await expect(host.locator(`.app[data-game="${g}"]`)).toBeVisible();   // «Почати» є і в попередньому лобі: без цього меню відкривалось у ньому й зникало зі зміною гри
    await expect(host.getByRole('button', { name: 'Почати' })).toBeVisible();
    await host.setViewportSize({ width: 1280, height: 600 });
    await inView(host, 'Почати');
    await host.setViewportSize({ width: 1366, height: 625 });
  }
  await host.locator('.gpick').first().click();
  await host.getByRole('dialog').getByRole('button', { name: TITLE.codenames }).click();
  await expect(host.locator('.app[data-game="codenames"]')).toBeVisible();
  await host.getByRole('button', { name: 'Почати' }).click();
  await expect(host.locator('.cn-board .tile')).toHaveCount(25);
  for (const [width, height] of [[1366, 625], [1280, 600], [1024, 640]]) {
    await host.setViewportSize({ width, height });
    await expect.poll(() => scroll(host)).toBeLessThanOrEqual(0);
  }
});

/** Вміст кнопки в її межах (аудит 06.12: «Почати» і «Запросити +3» у доці Змовника ширші за кнопку на 320–390). */
const spill = (p: Page, sel: string) => p.locator(sel).evaluate((b) => {
  const r = b.getBoundingClientRect();
  return [...b.querySelectorAll('*')].filter((k) => k.getClientRects().length && !k.classList.contains('sr-only'))
    .some((k) => { const q = k.getBoundingClientRect(); return q.left < r.left - 1 || q.right > r.right + 1; });
});

test('тісний телефон: док Змовника вміщає дії, пігулка ходу не лягає на чат', async ({ browser }) => {
  test.setTimeout(120_000);
  const dc = await table(browser, 1, 'detective', { width: 320, height: 640 });
  await expect(dc.host.locator('.dc-lobby .dock .btn--more')).toBeVisible();
  await expect(dc.host.locator('.dc-lobby .gpick'), 'зі Змовника можна змінити гру, як з інших лобі').toBeVisible();
  expect(await spill(dc.host, '.dc-lobby .dock .btn--more')).toBe(false);
  for (let i = 1; i < 4; i++) {
    const g = await (await browser.newContext({ viewport: { width: 320, height: 640 }, extraHTTPHeaders: { 'x-real-ip': `10.89.${net}.${++ip}` } })).newPage();
    await g.goto(dc.host.url()); await g.fill('#nick', NAMES[i]); await g.getByRole('button', { name: 'Увійти' }).click();
    await expect(g.locator('.play main')).toBeVisible();
    dc.guests.push(g);
  }
  const start = dc.host.locator('.dc-lobby .dock .btn--primary');
  await expect(start).toHaveText(S.dcStart);
  expect(await spill(dc.host, '.dc-lobby .dock .btn--primary')).toBe(false);
  const hold = await dc.guests[0].locator('.dc-lobby .dock .hold__t').evaluate((e) => e.scrollWidth <= e.clientWidth);
  expect(hold, '«Запускає Іван» без трьох крапок на 320').toBe(true);

  const cn = await table(browser, 4, 'codenames', { width: 360, height: 700 });
  await cn.host.getByRole('button', { name: S.cnStart }).click();
  for (const p of [cn.host, cn.guests[0]]) {
    await p.setViewportSize({ width: 360, height: 700 });
    const turn = await p.locator('.turn').boundingBox(), chat = await p.locator('.mbar .chat-btn').boundingBox();
    expect(turn!.x + turn!.width, 'пігулка ходу закінчується до чату').toBeLessThanOrEqual(chat!.x);
  }
});

test('Змовник на низькому екрані: картки ведучого видно в ході й обговоренні, рука ціла', async ({ browser }) => {
  test.setTimeout(60_000);
  const w = await world();
  try {
    const host = await person(browser, w, 'Іван'), id = await makeRoom(w, host, 'detective'), hands = new Map<string, Remote>();
    await enter(w, host, id);
    hands.set(host.id, await remote(w, host, id));
    for (const n of NAMES.slice(1, 5)) { const b = await bot(w, n, id); hands.set(b.id, b); }
    await host.remote!.until((r) => r.members.length === 5, 'п’ятеро');
    await host.remote!.must({ type: 'start' });
    const st = () => truth<{ phase: string; turn: number; hands: Record<string, string[]>; r: { ap: string; queue: string[]; qi: number } }>(w, id);
    const width = async (sel: string, min: number) => {
      for (const [width, height] of [[844, 390], [960, 540], [1000, 640]]) {
        await host.page.setViewportSize({ width, height });
        await expect.poll(() => host.page.locator(sel).first().evaluate((e) => (e as HTMLElement).offsetWidth), `${st().phase} ${sel} ${width}x${height}`).toBeGreaterThanOrEqual(min);
      }
    };
    await width('.dc-hand__pick', 60);
    const { ap } = st().r;
    await hands.get(ap)!.must({ type: 'chooseWord', card: st().hands[ap][0], word: 'туман' });
    const play = async () => { const s = st(), p = s.r.queue[s.r.qi]; await hands.get(p)!.must({ type: 'playCard', card: s.hands[p][0], turn: s.turn }); };
    await play();
    await width('.dc-plate__slot .dc-card', 70);
    while (st().phase === 'play') await play();
    await width('.dc-plate__slot .dc-card', 70);
  } finally {
    await w.close();
  }
});

test('Змовник на 9 у телефоні: з глядачем «Правила» в лобі лишаються на екрані', async ({ browser }) => {
  const w = await world();
  try {
    const host = await person(browser, w, 'Іван', true), id = await makeRoom(w, host, 'detective');
    await enter(w, host, id); await remote(w, host, id);
    for (const n of [...NAMES.slice(1), 'Зайвий']) await bot(w, n, id);
    await host.remote!.until((r) => r.members.length === NAMES.length + 1, 'усі');
    for (const width of [360, 390]) {
      await host.page.setViewportSize({ width, height: 740 });
      const b = (await host.page.locator('.lob .meta a').boundingBox())!;
      expect(b.x + b.width, String(width)).toBeLessThanOrEqual(width);
    }
  } finally {
    await w.close();
  }
});

test('«Хто я?» на 8: у того, хто здався, на малій картці видно нік', async ({ browser }) => {
  test.setTimeout(60_000);
  const w = await world();
  try {
    const host = await person(browser, w, 'Іван'), id = await makeRoom(w, host, 'whoami'), all = new Map<string, Remote>();
    await enter(w, host, id);
    all.set(host.id, await remote(w, host, id));
    for (const n of NAMES.slice(1)) { const b = await bot(w, n, id); all.set(b.id, b); }
    await host.remote!.until((r) => r.members.length === NAMES.length, 'усі');
    await host.remote!.must({ type: 'start' });
    const st = () => truth<{ asker: string; q: number }>(w, id);
    for (let i = 0; i < 4; i++) await all.get(st().asker)!.must({ type: 'giveUp', q: st().q });
    await host.page.setViewportSize({ width: 390, height: 844 });
    const nicks = host.page.locator('.wh-seat:has(.is-missed) .wh-card:not(.is-stage, .is-wide) .wh-nick');
    await expect.poll(() => nicks.count()).toBeGreaterThan(1);
    await expect.poll(() => nicks.evaluateAll((l) => Math.min(...l.map((e) => e.getBoundingClientRect().width)))).toBeGreaterThan(20);
  } finally {
    await w.close();
  }
});
