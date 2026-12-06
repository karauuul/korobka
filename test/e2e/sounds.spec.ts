// Звуки столу (spec v1 1.7, src/shared/audio.ts): шпигун на play() бачить сигнали подій головної й кімнати, шторки мовчать,
// лічильник AudioBufferSourceNode.start бачить, що семпл справді декодовано й він грає, а з вимкненим звуком не грає нічого.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts, openGame } from './support.ts';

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
    // буфер сигналу впізнаємо за ним самим: перше джерело з цим буфером іде за викликом play() його сигналу
    const of = new WeakMap<AudioBuffer, string>();
    let asked = '';
    w.__sfx = { push: (s) => { asked = s; w.sfxLog(s); } };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a: Parameters<typeof start>) {
      const b = this.buffer!;
      if (!of.has(b)) of.set(b, asked);
      w.srcLog(of.get(b)!);
      return start.apply(this, a);
    };
    // контекст і декодовані семпли на виду в тесту: розігрів чекає їхнього стану, а не часу
    const r = window as unknown as { __ac?: AudioContext; __bufs: number };
    r.__bufs = 0;
    const AC = window.AudioContext;
    window.AudioContext = class extends AC { constructor(o?: AudioContextOptions) { super(o); r.__ac = this; } };
    const dec = BaseAudioContext.prototype.decodeAudioData;
    BaseAudioContext.prototype.decodeAudioData = function (d: ArrayBuffer) { return dec.call(this, d).then((b) => { r.__bufs++; return b; }); };
    if (off) localStorage.setItem('kb_sound', 'off');
  }, muted);
  return { page: await ctx.newPage(), sfx, src };
}
/** Нейтральний жест (Z без гарячої дії) розблоковує звук. Перший звучний тап далі не залежить від вікна 300 мс: resume() на
 *  CI без звукового пристрою буває довшим, тож чекаємо самого стану (контекст грає, усі 7 семплів декодовано), а не часу. */
async function warm(p: Page) {
  await p.keyboard.press('z');
  await p.waitForFunction(() => {
    const r = window as unknown as { __ac?: AudioContext; __bufs: number };
    return r.__ac?.state === 'running' && r.__bufs >= 7;
  });
}
const code = async (p: Page) => (await p.title()).match(/\d{4}/)![0];

test('головна й кімната звучать лише на значущих подіях, шторки мовчать', async ({ browser }) => {
  const a = await ear(browser);
  await a.page.goto('/');
  await warm(a.page);
  await openGame(a.page);
  await expect.poll(() => a.src).toEqual(['wood']);   // тап по плиті гри звучить (wood); джерело стартує не одразу
  a.sfx.length = a.src.length = 0;
  // шторка правил мовчить
  await a.page.locator('.gs[data-g="codenames"] .hrules').click();
  await expect(a.page.locator('dialog.rs')).toBeVisible();
  await a.page.keyboard.press('Escape');
  await expect(a.page.locator('dialog.rs')).toHaveCount(0);
  expect(a.sfx).toEqual([]);
  await a.page.fill('#nick', 'Іван');
  await a.page.locator('.gs[data-g="codenames"] button.go').click();   // натиск на плиту гри
  await a.page.waitForURL(/\/r\/\w+$/);
  expect(a.sfx).toEqual(['wood']);
  await expect.poll(() => a.src).toEqual(['wood']);   // семпл справді декодовано й він заграв

  // шторка профілю кімнати мовчить
  await a.page.getByRole('button', { name: 'Профіль', exact: true }).click();
  await expect(a.page.locator('dialog.pf')).toBeVisible();
  await a.page.keyboard.press('Escape');
  await expect(a.page.locator('dialog.pf')).toHaveCount(0);

  // друг вводить код: штамп у нього; його прихід у кімнаті мовчить (видно в смузі)
  const b = await ear(browser);
  await b.page.goto('/');
  await warm(b.page);
  await b.page.fill('#nick', 'Оля');
  await b.page.locator('#code').click();
  await b.page.keyboard.type(await code(a.page));
  await b.page.waitForURL(/\/r\/\w+$/);
  expect(b.sfx).toEqual(['stamp']);
  await expect(a.page.getByText('Оля').first()).toBeVisible();
  await expect.poll(() => b.src).toEqual(['stamp']);
  expect(a.sfx).toEqual(['wood']);
  await a.page.context().close();
  await b.page.context().close();
});

test('вимкнений звук: сигнали є, джерел немає, головна й кімната працюють', async ({ browser }) => {
  const a = await ear(browser, true);
  await a.page.goto('/');
  await a.page.fill('#nick', 'Іван');
  await openGame(a.page);
  await a.page.locator('.gs[data-g="codenames"] button.go').click();
  await a.page.waitForURL(/\/r\/\w+$/);
  await expect(a.page.locator('main.launch')).toBeVisible();
  await a.page.getByRole('button', { name: 'Профіль', exact: true }).click();
  await a.page.keyboard.press('Escape');
  await expect(a.page.locator('dialog.pf')).toHaveCount(0);
  expect(a.sfx).toEqual(['wood', 'wood']);   // плита гри й «Грати»; шторка профілю мовчить
  expect(a.src).toEqual([]);
  await a.page.context().close();
});
