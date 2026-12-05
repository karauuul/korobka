// Звуки столу (spec v1 1.7, src/shared/audio.ts): шпигун на play() бачить сигнали подій головної, шторок і кімнати,
// лічильник AudioBufferSourceNode.start бачить, що звук справді грає, а з вимкненим звуком не грає нічого і сайт працює.
import { expect, test, type Browser, type Page } from '@playwright/test';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);

type Ear = { page: Page; sfx: string[]; src: () => number };
/** Сторінка з вухами: сигнали play() і запущені джерела звуку, через навігації між головною й кімнатою. */
async function ear(browser: Browser, muted = false): Promise<Ear> {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const sfx: string[] = [];
  let src = 0;
  await ctx.exposeBinding('sfxLog', (_s, sig: string) => void sfx.push(sig));
  await ctx.exposeBinding('srcLog', () => void src++);
  await ctx.addInitScript((off) => {
    const w = window as unknown as { __sfx: { push(s: string): void }; sfxLog(s: string): void; srcLog(): void };
    w.__sfx = { push: (s) => w.sfxLog(s) };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a: Parameters<typeof start>) { w.srcLog(); return start.apply(this, a); };
    if (off) localStorage.setItem('kb_sound', 'off');
  }, muted);
  return { page: await ctx.newPage(), sfx, src: () => src };
}
/** Нейтральний довірений жест (Shift) розблоковує звук; чекаємо чанк синтезу, щоб перший звучний тап не залежав від вікна 300 мс. */
async function warm(p: Page) {
  const chunk = p.waitForResponse(/\/assets\/sfx-[\w-]+\.js$/);
  await p.keyboard.press('Shift');
  await chunk;
}
const code = async (p: Page) => (await p.title()).match(/\d{4}/)![0];

test('головна, шторки й кімната звучать на своїх подіях', async ({ browser }) => {
  const a = await ear(browser);
  await a.page.goto('/');
  await warm(a.page);
  // шторка правил: аркуш виїхав і ліг назад
  await a.page.locator('.gs[data-g="codenames"] .hrules').click();
  await expect(a.page.locator('dialog.rs')).toBeVisible();
  await a.page.keyboard.press('Escape');
  await expect(a.page.locator('dialog.rs')).toHaveCount(0);
  await expect.poll(() => a.sfx).toEqual(['whff', 'thup']);
  await a.page.fill('#nick', 'Іван');
  await a.page.locator('.gs[data-g="codenames"] button.go').click();   // натиск на плиту гри
  await a.page.waitForURL(/\/r\/\w+$/);
  expect(a.sfx).toContain('wood');
  await expect.poll(() => a.src()).toBe(3);   // кожен сигнал справді заграв

  // шторка профілю кімнати
  await a.page.getByRole('button', { name: 'Профіль', exact: true }).click();
  await expect(a.page.locator('dialog.pf')).toBeVisible();
  await a.page.keyboard.press('Escape');
  await expect(a.page.locator('dialog.pf')).toHaveCount(0);
  await expect.poll(() => a.sfx.slice(-2)).toEqual(['whff', 'thup']);

  // друг вводить код: штамп у нього; він прийшов: тихий стук у кімнаті
  const b = await ear(browser);
  await b.page.goto('/');
  await warm(b.page);
  await b.page.fill('#nick', 'Оля');
  await b.page.locator('#code').click();
  await b.page.keyboard.type(await code(a.page));
  await b.page.waitForURL(/\/r\/\w+$/);
  expect(b.sfx).toEqual(['stamp']);
  await expect.poll(() => a.sfx.at(-1)).toBe('tuk');
  await expect.poll(() => b.src()).toBe(1);
  await a.page.context().close();
  await b.page.context().close();
});

test('вимкнений звук: сигнали є, джерел немає, головна й кімната працюють', async ({ browser }) => {
  const a = await ear(browser, true);
  await a.page.goto('/');
  await a.page.fill('#nick', 'Іван');
  await a.page.locator('.gs[data-g="codenames"] button.go').click();
  await a.page.waitForURL(/\/r\/\w+$/);
  await expect(a.page.locator('main.launch')).toBeVisible();
  await a.page.getByRole('button', { name: 'Профіль', exact: true }).click();
  await a.page.keyboard.press('Escape');
  await expect(a.page.locator('dialog.pf')).toHaveCount(0);
  expect(a.sfx).toEqual(['wood', 'whff', 'thup']);
  expect(a.src()).toBe(0);
  await a.page.context().close();
});
