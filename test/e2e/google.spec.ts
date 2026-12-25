import { expect, test, type Browser, type Page } from '@playwright/test';
import { READY } from '../../src/games/meta.ts';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from '../../src/server/main.ts';
import { openDb } from '../../src/server/db.ts';
import { fakeGoogle, type FakeGoogle } from '../fake-google.ts';
import { clipboard, closeContexts, copied, openGame } from './support.ts';

// Голий `node --test` за замовчуванням бере все з test/**; файл для Playwright, тож раннер Node його пропускає.
if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

// Вхід через Google з підставним провайдером (test/fake-google.ts): гість входить, лишається собою, друзі після спільної партії,
// чемпіон на плитці, вихід. Справжній сервер на окремому порту з тимчасовою БД.
let srv: Awaited<ReturnType<typeof start>>, fg: FakeGoogle, dataDir = '', base = '';
test.beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-google-'));
  fg = await fakeGoogle();
  srv = await start({ port: 0, dataDir, google: fg.conf });
  base = `http://127.0.0.1:${srv.port}`;
});
test.afterEach(async () => {
  await srv.close();
  await fg.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const VP = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 } } as const;
async function guest(browser: Browser, w: 1440 | 390, nick: string) {
  const p = await (await browser.newContext({ baseURL: base, viewport: VP[w], isMobile: w === 390, hasTouch: w === 390 })).newPage();
  await p.goto('/');
  await p.locator('#nick').fill(nick);
  await expect.poll(async () => (await p.request.get('/api/me')).status()).toBe(200);
  return p;
}
async function signIn(p: Page, sub: string) {
  fg.state.sub = sub;
  await p.locator('.top a[href^="/auth/google"]').click();
  await p.waitForURL(`${base}/`);
  await expect(p.locator('.top a[href^="/auth/google"]')).toHaveCount(0);
}
const meId = async (p: Page) => (await (await p.request.get('/api/me')).json()).id as string;

for (const w of [1440, 390] as const) {
  test(`${w}: гість входить через Google і лишається собою, у профілі «Вийти», після виходу знову гість`, async ({ browser }) => {
    const p = await guest(browser, w, 'Іван');
    const id = await meId(p);
    await expect(p.locator('.top a[href^="/auth/google"]')).toHaveText(w === 390 ? 'Google' : 'Увійти через Google');
    await signIn(p, 'sub-ivan');
    expect(await meId(p)).toBe(id);
    await expect(p.locator('#nick')).toHaveValue('Іван');
    await p.locator('.meb').click();
    const sheet = p.getByRole('dialog');
    await expect(sheet.locator('a.gbtn')).toHaveCount(0);
    await sheet.getByRole('button', { name: 'Вийти' }).click();
    await expect(p.locator('.top a[href^="/auth/google"]')).toBeVisible();
    expect((await p.request.get('/api/me')).status()).toBe(401);
  });
}

test('друзі після спільної партії: «+» у профілі, «Прийняти» в друга, чемпіон на плитці з рейтингом', async ({ browser }) => {
  const a = await guest(browser, 1440, 'Аня'), b = await guest(browser, 390, 'Богдан');
  await signIn(a, 'sub-a');
  await signIn(b, 'sub-b');
  const [ia, ib] = [await meId(a), await meId(b)];
  const db = openDb(dataDir);
  const match = (won: string[]) => db.addMatch(null as unknown as string, 'codenames', [ia, ib].map((id) => ({ id, won: won.includes(id) ? 1 : 0, place: won.includes(id) ? 1 : 2 })), JSON.stringify({ players: [ia, ib], winners: won }), 1, Date.now());
  match([ib]);
  match([ib]);
  match([ia]);
  db.close();

  await a.reload();
  await a.locator('.meb').click();
  const sa = a.getByRole('dialog');
  await sa.getByRole('button', { name: 'Друзі' }).click();
  // запит не дійшов: кнопка лишається й знову жива
  const add = sa.getByRole('button', { name: 'Додати в друзі: Богдан' });
  await a.route('**/api/friends/ask', (r) => r.abort(), { times: 1 });
  const lost = a.waitForEvent('requestfailed');
  await add.click();
  await lost;
  await expect(add).not.toHaveAttribute('aria-busy');
  await add.click();
  await expect(sa.locator('.fr-r', { hasText: 'Богдан' })).toContainText('Запит');
  // запит видно з головної: число на фішці в шапці, профіль відкривається на друзях
  await b.reload();
  await expect(b.locator('.meb>i')).toHaveText('1');
  const ready = b.waitForResponse('**/api/friends');
  await b.reload();
  await ready;
  await b.getByRole('button', { name: 'Профіль, запитів у друзі: 1' }).click();
  const sb = b.getByRole('dialog');
  // відхилити: число на фішці зникає. В Ані запит ще на екрані: скасувати вже нічого, але список оживає, і можна покликати знову
  await sb.getByRole('button', { name: 'Відхилити запит: Аня' }).click();
  await expect(sb.getByRole('button', { name: 'Прийняти' })).toHaveCount(0);
  await expect(b.locator('.meb>i')).toHaveCount(0);
  await sa.getByRole('button', { name: 'Скасувати запит: Богдан' }).click();
  await add.click();
  await expect(sa.getByRole('button', { name: 'Скасувати запит: Богдан' })).toBeVisible();
  const again = b.waitForResponse('**/api/friends');
  await b.reload();
  await again;
  await b.getByRole('button', { name: 'Профіль, запитів у друзі: 1' }).click();
  await sb.getByRole('button', { name: 'Прийняти' }).click();
  await expect(sb.locator('.fr-r', { hasText: 'Аня' })).toBeVisible();
  await expect(sb.getByRole('button', { name: 'Прийняти' })).toHaveCount(0);
  await expect(b.locator('.meb>i')).toHaveCount(0);
  await sb.getByRole('button', { name: 'Рейтинг' }).click();
  await expect(sb.locator('.rr')).toHaveCount(2);
  await expect(sb.locator('.rr').first()).toContainText('Богдан');

  // під назвою Кодових імен: чемпіон серед друзів, поповер з рейтингом і спільними партіями
  await a.keyboard.press('Escape');
  await a.reload();
  await openGame(a);
  const champ = a.locator('.gm .champ');
  await expect(champ).toBeVisible();
  await expect(champ.locator('b')).toHaveText('2');
  await champ.click();
  const pop = a.locator('#pop');
  await expect(pop.locator('.rr')).toHaveCount(2);
  await expect(pop.locator('.rr').nth(1)).toBeInViewport({ ratio: 1 });
  await expect(pop.locator('.rr').nth(0)).toContainText('Богдан');
  await expect(pop.locator('.rr').nth(0)).toContainText('з 3');
  await expect(pop.locator('.rr.is-me')).toContainText('Аня');

  // прибрати друга: хрестик перепитує, подвійний тап не підтверджує
  await sb.getByRole('button', { name: 'Друзі' }).click();
  await sb.getByRole('button', { name: 'Прибрати друга: Аня' }).dblclick();
  await b.waitForTimeout(450);
  await sb.getByRole('button', { name: 'Так, прибрати' }).click();
  await expect(sb.getByRole('button', { name: 'Додати в друзі: Аня' })).toBeVisible();
});

test('вбудований браузер месенджера: кнопки входу немає ні в шапці, ні в профілі', async ({ browser }) => {
  for (const [userAgent, n] of [['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22A Instagram 350.0', 0], [undefined, 1]] as const) {
    const p = await (await browser.newContext({ userAgent })).newPage();
    await p.goto(`${base}/`);
    await p.locator('.meb').click();
    await expect(p.getByRole('dialog').getByRole('switch', { name: 'Звук' })).toBeVisible();
    await expect(p.locator('a[href^="/auth/google"]')).toHaveCount(n * 2);
  }
});

test('без налаштованого Google кнопки входу немає', async ({ browser }) => {
  const offDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-google-off-'));
  const off = await start({ port: 0, dataDir: offDir, google: null });
  try {
    const p = await (await browser.newContext()).newPage();
    await p.goto(`http://127.0.0.1:${off.port}/`);
    await expect(p.locator('.tab')).toHaveCount(READY.length);
    await expect(p.locator('a[href^="/auth/google"]')).toHaveCount(0);
    await p.locator('.meb').click();
    await expect(p.getByRole('dialog').locator('a.gbtn')).toHaveCount(0);
  } finally {
    await off.close();
    rmSync(offDir, { recursive: true, force: true });
  }
});

test('профіль акаунта: історія партій, друг «на сайті» й «Покликати» посиланням кімнати; кубок біля числа чемпіона', async ({ browser }) => {
  const a = await guest(browser, 1440, 'Аня'), b = await guest(browser, 390, 'Богдан');
  await clipboard(a.context());
  await signIn(a, 'sub-a');
  await signIn(b, 'sub-b');
  const [ia, ib] = [await meId(a), await meId(b)];
  const db = openDb(dataDir);
  const match = (won: string[], at: number) => db.addMatch(null as unknown as string, 'codenames', [ia, ib].map((id) => ({ id, won: won.includes(id) ? 1 : 0, place: won.includes(id) ? 1 : 2 })), JSON.stringify({ players: [ia, ib], winners: won }), at - 1, at);
  match([ib], Date.now() - 3 * 86_400_000);
  match([ia], Date.now() - 60_000);
  db.close();
  expect((await a.request.post('/api/friends/ask', { data: { id: ib }, headers: { origin: base } })).status()).toBe(200);
  expect((await b.request.post('/api/friends/accept', { data: { id: ia }, headers: { origin: base } })).status()).toBe(200);
  // Аня у своїй кімнаті цього вечора, Богдан на головній
  await a.getByRole('button', { name: 'Створити кімнату' }).click();
  await a.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
  const link = a.url();
  await a.goto('/');
  await b.reload();

  // кубок стоїть між фішками чемпіонів і числом
  await openGame(a);
  await expect(a.locator('.gm .champ .i-cup')).toBeVisible();
  await a.locator('.meb').click();
  const sheet = a.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Друзі' }).click();
  await expect(sheet.locator('.fr-r')).toHaveCount(1);
  await a.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  // друзі вже є, а свіжа відповідь спізнюється
  let late!: () => void;
  const held = new Promise<void>((r) => { late = r; });
  await a.route('**/api/friends', async (r) => { await held; await r.continue(); });
  const asked = a.waitForRequest('**/api/friends');
  await a.locator('.meb').click();
  await asked;
  await sheet.getByRole('button', { name: 'Друзі' }).click();
  const row = sheet.locator('.fr-r', { hasText: 'Богдан' });
  await expect(row.locator('small')).toHaveText('на сайті');
  await row.getByRole('button', { name: 'Покликати в кімнату: Богдан' }).click();
  await expect(row.locator('.inv')).toHaveClass(/is-done/);
  // список, що прийшов тим часом без змін, «Скопійовано» не стирає
  const came = a.waitForResponse('**/api/friends');
  late();
  await (await came).finished();
  await a.waitForTimeout(100);
  expect(await row.locator('.inv').getAttribute('class')).toContain('is-done');
  expect(await copied(a)).toBe(link);
  // історія: лише своя участь, від найсвіжішої
  await sheet.getByRole('button', { name: 'Партії' }).click();
  await expect(sheet.locator('.hi-r')).toHaveCount(2);
  await expect(sheet.locator('.hi-r').nth(0)).toContainText('Кодові імена');
  await expect(sheet.locator('.hi-r').nth(0)).toContainText('перемога');
  await expect(sheet.locator('.hi-r').nth(1)).toContainText('поразка');
  // звук і вихід на вкладці вигляду, без гортання
  await sheet.getByRole('button', { name: 'Вигляд' }).click();
  await expect(sheet.locator('.hi-r')).toHaveCount(0);
  await expect(sheet.getByRole('switch', { name: 'Звук' })).toBeInViewport({ ratio: 1 });
  await expect(sheet.getByRole('button', { name: 'Вийти' })).toBeInViewport({ ratio: 1 });
});
