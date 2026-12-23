import { expect, test } from '@playwright/test';
import { openDb } from '../../src/server/db.ts';
import { S } from '../../src/shared/strings/index.ts';
import { fakeGoogle } from '../fake-google.ts';
import { enter, makeRoom, person, remote, watchPage, world } from './journeys-kit.ts';
import { closeContexts } from './support.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

test('друзі одразу після партії: «+» у підсумках, запит приходить наживо, «Прийняти», у гостя кнопки немає', async ({ browser }) => {
  const fg = await fakeGoogle(), w = await world({ google: fg.conf });
  const h = await person(browser, w, 'Соломія', true), o = await person(browser, w, 'Оля'), g = await person(browser, w, 'Гість');
  const db = openDb(w.dataDir);
  db.setGoogle('sub-h', h.id);
  db.setGoogle('sub-o', o.id);
  db.close();
  const id = await makeRoom(w, h, 'whoami');
  for (const p of [h, o, g]) await enter(w, p, id);
  await remote(w, h, id);
  await h.remote!.until((x) => x.members.length === 3, 'усі');
  const btn = (p: typeof h) => p.page.locator('dialog.res .fr-b');
  await expect(h.page.locator('.fr-b')).toHaveCount(0);   // ще не грали разом
  await h.remote!.must({ type: 'start' });
  await h.remote!.must({ type: 'endGame' });

  // кнопка нічого не витискає з «Ще раз»
  await expect(btn(h)).toBeVisible();
  for (const [width, height] of [[320, 568], [375, 667], [844, 390], [1024, 768], [390, 844]]) {
    await h.page.setViewportSize({ width, height });
    expect(await h.page.locator('.res__again').evaluate((e) => {
      const b = e.getBoundingClientRect();
      return [...e.children].filter((c) => !c.classList.contains('sr-only')).every((c) => { const r = c.getBoundingClientRect(); return r.left >= b.left && r.right <= b.right; });
    }), `${width}x${height}`).toBe(true);
  }
  await btn(h).click();
  const dh = h.page.getByRole('dialog', { name: S.friends });
  await expect(dh.locator('.pm__row')).toHaveCount(1);   // гостя без акаунта в списку немає
  await expect(btn(o)).toBeVisible();
  await expect(btn(o).locator('.fr-b__n')).toHaveCount(0);
  await dh.getByRole('button', { name: S.addFriend('Оля') }).click();
  await expect(dh.locator('.pm__row')).toContainText(S.asked);

  await h.page.keyboard.press('Escape');
  await expect(btn(h)).toHaveCount(0);   // додавати більше нікого
  await expect(btn(o).locator('.fr-b__n')).toHaveText('1');
  await btn(o).click();
  // відхилений запит зникає, і покликати можна ще раз; подвійний тап по хрестику не кличе сам: «+» стає на його місце
  await o.page.getByRole('dialog', { name: S.friends }).getByRole('button', { name: S.declineAria('Соломія') }).dblclick({ delay: 80 });
  await o.page.waitForTimeout(500);
  await expect(o.page.getByRole('dialog', { name: S.friends }).getByRole('button', { name: S.addFriend('Соломія') })).toBeVisible();
  await expect(o.page.locator('.fr-b__n')).toHaveCount(0);
  await btn(h).click();
  await dh.getByRole('button', { name: S.addFriend('Оля') }).click();
  await h.page.keyboard.press('Escape');
  await o.page.getByRole('dialog', { name: S.friends }).getByRole('button', { name: S.accept }).click();
  await expect(o.page.locator('.fr-d').getByRole('img', { name: S.friends })).toBeVisible();
  await o.page.keyboard.press('Escape');
  await expect(o.page.locator('.fr-b')).toHaveCount(0);   // додавати більше нікого
  await expect(g.page.locator('dialog.res')).toBeVisible();
  await expect(g.page.locator('.fr-b')).toHaveCount(0);
  // гість увійшов через Google, поки всі ще в підсумках: його одразу можна додати
  const own = `http://127.0.0.1:${w.srv.port}`;
  await g.ctx.addCookies((await g.ctx.cookies(w.base)).map(({ name, value }) => ({ name, value, url: own })));
  fg.state.sub = 'sub-g';
  await g.ctx.request.get(`${own}/auth/google`);
  for (const p of [h, o, g]) await expect(btn(p)).toBeVisible();
  await btn(h).click();
  await dh.getByRole('button', { name: S.addFriend('Гість') }).click();
  await expect(btn(g).locator('.fr-b__n')).toHaveText('1');
  expect([...h.errors, ...o.errors, ...g.errors]).toEqual([]);
  await w.close();
  await fg.close();
});

test('той самий профіль деінде: стіл і головна беруть новий нік самі, а незбережена правка не відкочується', async ({ browser }) => {
  const w = await world();
  const h = await person(browser, w, 'Соломія'), o = await person(browser, w, 'Оля');
  const id = await makeRoom(w, h, 'whoami');
  for (const p of [h, o]) await enter(w, p, id);
  const home = await h.ctx.newPage();
  watchPage(h, home);
  await home.goto(`${w.base}/`);
  await expect(home.locator('.ps-name', { hasText: 'Соломія' })).toBeVisible();
  const server = async () => ((await (await h.ctx.request.get(`${w.base}/api/me`)).json()) as { name: string; avatar: { c: number; s: string } });
  /** Інший пристрій того самого профілю. */
  const elsewhere = (name: string, c: number) => h.ctx.request.post(`${w.base}/api/profile`, { data: { name, avatar: { c, s: 'leaf', p: 'solid' } }, headers: { origin: w.base } });
  const chip = h.page.locator('.me-chip'), nick = h.page.locator('#pf-nick'), look = (f: string, i: number) => h.page.locator(`dialog.pf .mk-row[data-field="${f}"] button`).nth(i);

  // шторки відкриті, поле ніка на ПК у фокусі: обидві показують новий нік, і зміна вигляду його не повертає
  await chip.getByRole('button').click();
  await home.locator('.meb').click();
  await expect(home.locator('#acNick')).toBeFocused();
  await elsewhere('Капітан', 7);
  await expect(chip.locator('.me-chip__t')).toHaveText('Капітан');
  await expect(nick).toHaveValue('Капітан');
  await expect(home.locator('#acNick')).toHaveValue('Капітан');
  await look('s', 2).click();
  await expect.poll(async () => (await server()).avatar.s).not.toBe('leaf');
  expect(await server()).toMatchObject({ name: 'Капітан', avatar: { c: 7 } });
  await expect(home.locator('.panel .ac-h .av')).toHaveAttribute('data-shape', (await server()).avatar.s);
  await home.locator('.pk--c button').nth(1).click();
  await expect.poll(async () => (await server()).avatar.c).not.toBe(7);
  expect((await server()).name).toBe('Капітан');

  // запит ще летить, а нік уже дописують: профіль з іншого пристрою не чіпає ні поля, ні фішки, а останнім на сервер іде дописане
  for (const [page, field, face, name] of [[h.page, nick, chip.locator('.me-chip__t'), 'Марічка'], [home, home.locator('#acNick'), home.locator('.ps-name').first(), 'Меланія']] as const) {
    let open = () => {};
    const gate = new Promise<void>((r) => { open = r; });
    await page.route('**/api/profile', async (r) => { await gate; await r.continue(); });
    const sent = page.waitForRequest('**/api/profile');
    await field.fill(name.slice(0, -2));
    await sent;
    await field.press('End');
    await field.pressSequentially(name.slice(-2));
    const heard = page === home ? home.waitForResponse('**/api/boot') : expect.poll(() => h.frames.some(({ m }) => m.t === 'me' && m.me.name === 'Телефон')).toBe(true);
    await elsewhere('Телефон', 3);
    await heard;
    await page.waitForTimeout(200);   // відповідь дійшла: має час (не) застосуватись
    await expect(field).toHaveValue(name);
    await expect(face).toHaveText(name);
    open();
    await expect.poll(async () => (await server()).name).toBe(name);
    for (const f of [nick, home.locator('#acNick')]) await expect(f).toHaveValue(name);
    await expect(chip.locator('.me-chip__t')).toHaveText(name);
    await page.unroute('**/api/profile');
  }

  // головна перечитує boot після власного збереження: пробіл посеред недописаного ніка лишається в полі
  await home.locator('#acNick').fill('Соня ');
  await expect(chip.locator('.me-chip__t')).toHaveText('Соня');
  await home.waitForTimeout(600);   // сигнал з кімнати, 120 мс debounce і boot
  await expect(home.locator('#acNick')).toHaveValue('Соня ');

  // правка збережена: далі сервер знову головний. Чужий профіль іншим не йде
  await elsewhere('Соломія', 5);
  await expect(nick).toHaveValue('Соломія');
  await expect(chip.locator('.me-chip__t')).toHaveText('Соломія');
  expect(o.frames.some(({ m }) => m.t === 'me')).toBe(false);
  expect([...h.errors, ...o.errors]).toEqual([]);
  await w.close();
});

test('сокет повільніший за POST: луна власної правки не відкочує ніка, який ще дописують', async ({ browser }) => {
  const w = await world(), h = await person(browser, w, 'Соломія'), id = await makeRoom(w, h, 'whoami');
  await h.page.routeWebSocket(/\/ws\?room=/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => server.send(m));
    server.onMessage((m) => void setTimeout(() => ws.send(m), 300));
  });
  await enter(w, h, id);
  await h.page.locator('.me-chip').getByRole('button').click();
  const nick = h.page.locator('#pf-nick');
  await nick.fill('');
  // паузи то довші, то коротші за debounce 400 мс: збереження і луни перемежовуються з літерами
  for (const [i, ch] of [...'Меланія'].entries()) {
    await nick.press('End');
    await h.page.keyboard.type(ch);
    await h.page.waitForTimeout(i % 2 ? 250 : 450);
    expect(await nick.inputValue()).toBe('Меланія'.slice(0, i + 1));
  }
  await h.page.waitForTimeout(800);
  await expect(nick).toHaveValue('Меланія');
  // луна дійшла: зміна з іншого пристрою знову діє
  await h.ctx.request.post(`${w.base}/api/profile`, { data: { name: 'Капітан', avatar: { c: 7, s: 'leaf', p: 'solid' } }, headers: { origin: w.base } });
  await expect(nick).toHaveValue('Капітан');
  await w.close();
});

test('рейтинг: свій рядок видно, хоч би скільки друзів попереду', async ({ browser }) => {
  const fg = await fakeGoogle(), w = await world({ google: fg.conf });
  const a = await person(browser, w, 'Аня'), ids = [a.id];
  for (let i = 0; i < 7; i++) ids.push((await person(browser, w, `Друг${i}`)).id);
  const room = await makeRoom(w, a, 'codenames'), db = openDb(w.dataDir);
  ids.forEach((id, i) => {
    db.setGoogle(`sub-${i}`, id);
    if (i) { db.askFriend(a.id, id, 1); db.acceptFriend(id, a.id, 2); }
  });
  db.addMatch(room, 'codenames', ids.map((id, i) => ({ id, won: i ? 1 : 0, place: i ? 1 : 2 })), '{}', Date.now() - 1000, Date.now());
  db.close();
  await a.page.goto(`${w.base}/`);
  await a.page.locator('.champ').click();
  await expect(a.page.locator('#pop .rr')).toHaveCount(7);
  await expect(a.page.locator('#pop .rr.is-me .rk')).toHaveText('8');
  await expect(a.page.locator('#pop .rr.is-me')).toBeInViewport({ ratio: 1 });
  await a.page.keyboard.press('Escape');
  await a.page.locator('.meb').click();
  await a.page.getByRole('button', { name: S.rating }).click();
  await expect(a.page.locator('.panel .rr')).toHaveCount(6);
  await expect(a.page.locator('.panel .rr.is-me .rk')).toHaveText('8');
  await w.close();
  await fg.close();
});
