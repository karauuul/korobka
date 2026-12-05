// Звуки столу (spec v1 1.7, src/shared/audio.ts): шпигун на play() бачить сигнали подій головної, шторок і кімнати,
// лічильник AudioBufferSourceNode.start бачить, що звук справді грає, а з вимкненим звуком не грає нічого і сайт працює.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts } from './support.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

/** sfx: що просили зіграти (шпигун на вході play); src: що справді заграло (джерело стартувало з буфером цього сигналу). */
type Ear = { page: Page; sfx: string[]; src: string[] };
/** Сторінка з вухами: сигнали play() і запущені джерела звуку, через навігації між головною й кімнатою. */
// свій IP: спільний сервер пускає 10 нових кімнат на хвилину з IP, а повний прогін їх створює більше (тоді «Грати» отримує 429)
let ip = 0;
async function ear(browser: Browser, muted = false): Promise<Ear> {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, extraHTTPHeaders: { 'x-real-ip': `10.78.0.${++ip}` } });
  const sfx: string[] = [];
  const src: string[] = [];
  await ctx.exposeBinding('sfxLog', (_s, sig: string) => void sfx.push(sig));
  await ctx.exposeBinding('srcLog', (_s, sig: string) => void src.push(sig));
  await ctx.addInitScript((off) => {
    const w = window as unknown as { __sfx: { push(s: string): void }; sfxLog(s: string): void; srcLog(s: string): void };
    // буфер сигналу впізнаємо за довжиною: у кожного своя тривалість (sfx.ts), а виклик play() передує його джерелу
    const len = new Map<number, string>();
    let asked = '';
    w.__sfx = { push: (s) => { asked = s; w.sfxLog(s); } };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a: Parameters<typeof start>) {
      const n = this.buffer?.length ?? 0;
      if (!len.has(n)) len.set(n, asked);
      w.srcLog(len.get(n)!);
      return start.apply(this, a);
    };
    // контекст і синтез на виду в тесту: розігрів чекає їхнього стану, а не часу
    const r = window as unknown as { __ac?: AudioContext; __bufs: number };
    r.__bufs = 0;
    const AC = window.AudioContext;
    window.AudioContext = class extends AC { constructor(o?: AudioContextOptions) { super(o); r.__ac = this; } };
    const mk = BaseAudioContext.prototype.createBuffer;
    BaseAudioContext.prototype.createBuffer = function (...a: Parameters<typeof mk>) { r.__bufs++; return mk.apply(this, a); };
    if (off) localStorage.setItem('kb_sound', 'off');
  }, muted);
  return { page: await ctx.newPage(), sfx, src };
}
/** Нейтральний жест (Z без гарячої дії) розблоковує звук. Перший звучний тап далі не залежить від вікна 300 мс: resume() на
 *  CI без звукового пристрою буває довшим, тож чекаємо самого стану (контекст грає, синтез уже рахує буфери), а не чанка. */
async function warm(p: Page) {
  await p.keyboard.press('z');
  await p.waitForFunction(() => {
    const r = window as unknown as { __ac?: AudioContext; __bufs: number };
    return r.__ac?.state === 'running' && r.__bufs > 0;
  });
}
/** Шторка доїхала (рух входу скінчився): лише тоді її закривають, інакше закриття за 120 мс після whff законно з’їдає тротлінг. */
const landed = (p: Page, sel: string) => p.waitForFunction((q) => {
  const d = document.querySelector(q);
  return !!d && d.getAnimations({ subtree: true }).every((x) => x.playState !== 'running');
}, sel);
const code = async (p: Page) => (await p.title()).match(/\d{4}/)![0];

test('головна, шторки й кімната звучать на своїх подіях', async ({ browser }) => {
  const a = await ear(browser);
  await a.page.goto('/');
  await warm(a.page);
  // шторка правил: аркуш виїхав і ліг назад
  await a.page.locator('.gs[data-g="codenames"] .hrules').click();
  await expect(a.page.locator('dialog.rs')).toBeVisible();
  await landed(a.page, 'dialog.rs');
  await a.page.keyboard.press('Escape');
  await expect(a.page.locator('dialog.rs')).toHaveCount(0);
  await expect.poll(() => a.sfx).toEqual(['whff', 'thup']);
  await a.page.fill('#nick', 'Іван');
  await a.page.locator('.gs[data-g="codenames"] button.go').click();   // натиск на плиту гри
  await a.page.waitForURL(/\/r\/\w+$/);
  expect(a.sfx).toContain('wood');
  await expect.poll(() => a.src).toEqual(['whff', 'thup', 'wood']);   // кожен сигнал справді заграв

  // шторка профілю кімнати
  await a.page.getByRole('button', { name: 'Профіль', exact: true }).click();
  await expect(a.page.locator('dialog.pf')).toBeVisible();
  await landed(a.page, 'dialog.pf');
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
  await expect.poll(() => b.src).toEqual(['stamp']);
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
  expect(a.src).toEqual([]);
  await a.page.context().close();
});
