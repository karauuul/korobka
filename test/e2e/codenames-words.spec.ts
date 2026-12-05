// Кодові імена: слова компанії й спірна підказка (spec v1 5.8 v2). Той, хто керує, додає слово в лобі, кількість бачать усі,
// слово переживає рестарт сервера й потрапляє на поле. Підказка, схожа на слово поля, має позначку «≈ СЛОВО» в усіх: смуга й історія.
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from '../../src/server/main.ts';
import { similarOnBoard } from '../../src/games/codenames/clue.ts';
import { ownWord } from '../../src/games/codenames/words.ts';
import { closeContexts } from './support.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

type P = { name: string; ctx: BrowserContext; page: Page; phone: boolean };
type Team = 'a' | 'b';

async function player(browser: Browser, name: string, phone: boolean): Promise<P> {
  const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } });
  return { name, ctx, page: await ctx.newPage(), phone };
}
const tile = (p: P, i: number) => p.page.locator('.cn-board .tile').nth(i);
const words = (p: P) => p.page.$$eval('.cn-board .tile__w', (ts) => ts.map((t) => (t.textContent ?? '').toLocaleLowerCase('uk')));
const keys = (p: P) => p.page.$$eval('.cn-board .tile', (ts) => ts.map((t) => t.className.match(/\b(?:k|is)-([abnx])\b/)?.[1] ?? null));
const seat = (p: P) => p.page.evaluate(() => ({
  team: (document.querySelector<HTMLElement>('main[data-my-team]')?.dataset.myTeam ?? null) as 'a' | 'b' | null,
  captain: !!document.querySelector('.cn-board .tile[class*="k-"]'),
}));

test('Кодові імена: слова компанії в лобі, рестарт, поле; позначка спірної підказки', async ({ browser }) => {
  test.setTimeout(120_000);
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-words-'));
  let srv = await start({ port: 0, dataDir });
  const port = srv.port, base = `http://localhost:${port}`;
  const all: P[] = [];
  try {
    const host = await player(browser, 'Іван', false);
    all.push(host);
    await host.page.goto(base + '/');
    await host.page.fill('#nick', 'Іван');
    await host.page.getByRole('button', { name: 'Покликати друзів' }).click();
    await host.page.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
    const url = host.page.url();
    for (const [name, phone] of [['Оля', true], ['Марко', false], ['Денис', true]] as const) {
      const g = await player(browser, name, phone);
      all.push(g);
      await g.page.goto(url);
      await g.page.fill('#nick', name);
      await g.page.getByRole('button', { name: 'Увійти' }).click();
      await expect(g.page.locator('main.launch')).toBeVisible();
    }
    for (const p of all) await expect(p.page.locator('main.launch')).toBeVisible();

    // ---------- лобі: лише той, хто керує, відкриває панель ----------
    for (const p of all.slice(1)) await expect(p.page.getByRole('button', { name: 'Свої слова' })).toHaveCount(0);
    await host.page.getByRole('button', { name: 'Свої слова' }).click();
    const panel = host.page.locator('dialog.cn-words');
    await expect(panel).toBeVisible();
    const field = panel.getByRole('textbox', { name: 'Слово' });
    await field.fill('Борщик');
    await field.press('Enter');
    await expect(panel.locator('.cn-words__l li')).toHaveText(['борщик']);
    await expect(field).toHaveValue('');
    await expect(panel.locator('.cn-words__head .num')).toHaveText('1');
    // словникове, задовге й два слова сервер не бере, відмова під полем, слово лишається в полі
    for (const [w, msg] of [['ліс', 'Таке слово вже є'], ['вишиванка', 'Задовге для плитки'], ['нью-йорк', 'Одне слово, лише літери']]) {
      await field.fill(w);
      await field.press('Enter');
      await expect(panel.locator('.pm__msg')).toHaveText(msg);
      await expect(field).toHaveValue(w);
    }
    // вставлений список: годяться додаються, решта лишається
    await field.fill('дача ліс гамак');
    await field.press('Enter');
    await expect(panel.locator('.cn-words__l li')).toHaveText(['гамак', 'дача', 'борщик']);
    await expect(field).toHaveValue('ліс');
    await panel.getByRole('button', { name: 'Прибрати дача' }).click();
    await panel.getByRole('button', { name: 'Прибрати гамак' }).click();
    await expect(panel.locator('.cn-words__l li')).toHaveText(['борщик']);
    // та сама людина в другій вкладці додає слово: список оновлюється, а ненадісланий чорновик першої вкладки лишається
    await field.fill('чернетка');
    const tab = await host.ctx.newPage();
    await tab.goto(url);
    await expect(tab.locator('main.launch')).toBeVisible();
    await tab.getByRole('button', { name: 'Свої слова' }).click();
    const tabField = tab.locator('dialog.cn-words').getByRole('textbox', { name: 'Слово' });
    await tabField.fill('гамак');
    await tabField.press('Enter');
    await expect(panel.locator('.cn-words__l li')).toHaveText(['гамак', 'борщик']);
    await expect(field).toHaveValue('чернетка');
    await tab.locator('dialog.cn-words').getByRole('button', { name: 'Прибрати гамак' }).click();
    await expect(panel.locator('.cn-words__l li')).toHaveText(['борщик']);
    await tab.close();
    await expect(field).toHaveValue('чернетка');
    await field.fill('');

    // 35 коротких слів однією вставкою: одна дія addWords, сокет не впирається в ліміт частоти (раніше дія на слово й FLOOD)
    const many = [...'абвгдежзиклмнопрстуфхцчшщюяєїґ'].flatMap((x) => [...'абвгд'].map((y) => `мур${x}${y}`))
      .filter((w) => 'word' in ownWord(w, [])).slice(0, 35);
    await field.fill(many.join(' '));
    await field.press('Enter');
    await expect(panel.locator('.cn-words__head .num')).toHaveText('36');
    await expect(field).toHaveValue('');
    await expect(host.page.locator('.conn')).toBeEmpty();
    await host.page.waitForTimeout(1500);
    await expect(host.page.locator('.conn')).toBeEmpty();
    await host.page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    for (const p of all) await expect(p.page.locator('.band .meta')).toContainText('36 своїх слів');

    // ---------- рестарт: слова живуть у кімнаті ----------
    await srv.close();
    srv = await start({ port, dataDir });
    for (const p of all) {
      await expect(p.page.locator('.conn')).toBeEmpty({ timeout: 15_000 });
      await expect(p.page.locator('.band .meta')).toContainText('36 своїх слів');
    }

    // ---------- партія: своє слово на полі ----------
    await host.page.getByRole('button', { name: 'Почати' }).click();
    for (const p of all) await expect(p.page.locator('.cn-board .tile')).toHaveCount(25);
    const board = await words(host);
    const own = board.filter((w) => w === 'борщик' || many.includes(w));
    expect(own, 'третина поля зі слів компанії').toHaveLength(8);
    const seats = await Promise.all(all.map(seat));
    const first = (await host.page.locator('.cn-board').getAttribute('class'))!.match(/\bis-([ab])\b/)![1] as Team;
    const find = (team: Team, captain: boolean) => all[seats.findIndex((s) => s.team === team && s.captain === captain)];
    const [cap, guesser] = [find(first, true), find(first, false)];

    // ---------- спірна підказка: слово компанії з поля плюс «ики» ----------
    const clueWord = `${own[0]}ики`;
    const similar = similarOnBoard(clueWord, board)!;
    expect(similar).not.toBeNull();
    const key = await keys(cap);
    const mine = key.findIndex((k) => k === first);
    await tile(cap, mine).click();
    await cap.page.locator('.cmp__word').fill(clueWord);
    await cap.page.getByRole('button', { name: 'Все одно надіслати' }).click();
    const mark = `≈ ${similar.toLocaleUpperCase('uk')}`;
    for (const p of all) {
      const sim = p.page.locator(p.phone ? '.m-clue .cn-sim' : '.clue .cn-sim');
      await expect(sim, p.name).toHaveText(mark);
      await expect(sim).toHaveAttribute('aria-label', `Схоже на ${similar}`);
      await expect(p.page.getByRole('img', { name: `Схоже на ${similar}` })).toHaveCount(1);
    }
    // хід переходить: позначка лишається в історії
    const miss = key.findIndex((k) => k === 'n');
    await tile(guesser, miss).click();
    await guesser.page.locator('button.btn--primary', { hasText: /^Відкрити / }).click();
    for (const p of all) {
      await expect(p.page.locator(p.phone ? '.m-hist .cn-sim' : '.history .cn-sim'), p.name).toHaveText(mark);
      await expect(p.page.locator('.clue .cn-sim, .m-clue .cn-sim')).toHaveCount(0);
    }
  } finally {
    for (const p of all) await p.ctx.close();
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
