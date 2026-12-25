import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts, net } from './support.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

// Скрін власника 07.12: «деякі кнопки це не кнопки, іноді текст і кнопки однакові», «консистентність в усіх іграх».
// Правило читання (base.css): усе, що натискається, стоїть на плашці, а текст без плашки ніколи не натискається. Лобі кожної гри
// складене з тих самих шарів (room/lobby.tsx): факти, налаштування того, хто керує, док.

const GAMES = { codenames: /Кодові імена/, masks: /Бал масок/, detective: /Змовник/, whoami: /Хто я\?/, doodle: /Каляки/, witness: /Свідки/, battleship: /Морський бій/ } as const;
const NAMES = ['Іван', 'Оля', 'Марко', 'Ліна'];
let ip = 0;

async function lobby(browser: Browser, game: keyof typeof GAMES) {
  const host = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, extraHTTPHeaders: { 'x-real-ip': `10.91.${net}.${++ip}` } })).newPage();
  await host.goto('/');
  await host.fill('#nick', NAMES[0]);
  await host.getByRole('button', { name: 'Створити кімнату' }).click();
  await host.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
  const guests: Page[] = [];
  for (const [i, width] of [[1, 390], [2, 1440], [3, 390]] as const) {
    const g = await (await browser.newContext({ viewport: { width, height: width < 768 ? 844 : 900 } })).newPage();
    await g.goto(host.url());
    await g.fill('#nick', NAMES[i]);
    await g.getByRole('button', { name: 'Увійти' }).click();
    await expect(g.locator('.play main')).toBeVisible();
    guests.push(g);
  }
  await host.locator('.gpick').first().click();
  await host.getByRole('dialog').getByRole('button', { name: GAMES[game] }).click();
  for (const p of [host, ...guests]) await expect(p.locator('main .meta')).toBeVisible();
  // сісти, де місце треба брати самому
  for (const p of [host, ...guests]) await p.getByRole('button', { name: /^Сісти/ }).first().click({ timeout: 1500 }).catch(() => {});
  return { host, guests };
}

/** Видимі кнопки й посилання сторінки, крім тих, що мають власне лице: місця гравців, ямки вибору, плитки ігор, логотип, фішка профілю. */
const audit = (p: Page) => p.evaluate(() => {
  const own = '.me-btn, .lseg, .place, .seat, .who, .switch, .logo, .me-chip, .invite, dialog, .chat, .dock .live, .ldock .live';
  const alpha = (c: string) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return 0; const v = m[1].split(/[ ,/]+/).filter(Boolean); return v.length > 3 ? Number(v[3]) : 1; };
  const bare: string[] = [];
  for (const el of document.querySelectorAll<HTMLElement>('button, a[href]')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden' || el.closest(own)) continue;
    const cs = getComputedStyle(el);
    // лице може малювати псевдоелемент (головна: лице над гранню в ::before)
    const face = [cs, getComputedStyle(el, '::before'), getComputedStyle(el, '::after')].some((c) => alpha(c.backgroundColor) > 0.03 || c.backgroundImage !== 'none');
    if (!face) bare.push(`${el.className || el.tagName} «${el.textContent?.trim() || el.getAttribute('aria-label')}»`);
  }
  // факти без плашки: інакше читаються кнопками
  const facts = [...document.querySelectorAll<HTMLElement>('main .meta > span')].filter((e) => alpha(getComputedStyle(e).backgroundColor) > 0).map((e) => e.textContent);
  return { bare, facts, meta: document.querySelectorAll('main .meta').length, set: document.querySelectorAll('main .lset').length, dock: document.querySelectorAll('main .ldock').length };
});

for (const game of Object.keys(GAMES) as (keyof typeof GAMES)[]) {
  test(`лобі ${game}: усе, що натискається, на плашці; ті самі шари в ведучого й гостя`, async ({ browser }) => {
    test.setTimeout(90_000);
    const { host, guests } = await lobby(browser, game);
    for (const [p, who, isHost] of [[host, 'ведучий 1440', true], [guests[0], 'гість 390', false], [guests[1], 'гість 1440', false]] as const) {
      const a = await audit(p);
      expect(a.bare, `${who}: кнопки без плашки`).toEqual([]);
      expect(a.facts, `${who}: факти з плашкою`).toEqual([]);
      expect(a.meta, `${who}: один рядок фактів`).toBe(1);
      expect(a.set, `${who}: налаштування лише в того, хто керує`).toBe(isHost && game !== 'witness' ? 1 : 0);
      expect(a.dock, `${who}: один док`).toBe(1);
    }
    // ведучий з телефона: та сама сторінка вузько
    await host.setViewportSize({ width: 390, height: 844 });
    expect((await audit(host)).bare, 'ведучий 390: кнопки без плашки').toEqual([]);
    // ямка вибору розтягнута на всю ширину: підпис посередині свого пункту, а не біля лівого краю
    const off = await host.locator('.lset .lseg button').evaluateAll((els) => els.map((el) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      const t = r.getBoundingClientRect(), b = el.getBoundingClientRect();
      return Math.abs(t.left + t.right - b.left - b.right) / 2;
    }));
    expect(Math.max(0, ...off), 'ведучий 390: підписи вибору по центру').toBeLessThan(1);
  });
}

test('Кодові імена в партії на телефоні: пігулка ходу не лягає на плашки шапки', async ({ browser }) => {
  test.setTimeout(90_000);
  const { host, guests } = await lobby(browser, 'codenames');
  await host.getByRole('button', { name: 'Почати' }).click();
  await host.setViewportSize({ width: 390, height: 844 });   // з короною: ліворуч дві плашки
  for (const p of [guests[0], guests[2], host]) {
    await expect(p.locator('.turn')).toBeVisible();
    for (const width of [390, 360, 320]) {
      await p.setViewportSize({ width, height: 800 });
      const hit = await p.evaluate(() => {
        const t = document.querySelector('.turn')!.getBoundingClientRect();
        return [...document.querySelectorAll<HTMLElement>('.mbar .btn, .mbar .crown-btn')].filter((b) => {
          const r = b.getBoundingClientRect();
          return r.width > 0 && r.left < t.right && r.right > t.left && r.top < t.bottom && r.bottom > t.top;
        }).map((b) => b.getAttribute('aria-label') ?? b.textContent);
      });
      expect(hit, `${width}: плашки під пігулкою`).toEqual([]);
    }
  }
});
