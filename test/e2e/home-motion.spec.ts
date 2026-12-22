import { expect, test, type Page } from '@playwright/test';

// Рух головної: світ гри відкривається з точки натиску, кнопка чекає відповіді. Після будь-якого переривання лишається один світ.
const SIZES = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 }, 320: { width: 320, height: 640 } } as const;
/** Один світ, обраний герой на місці, скінченних анімацій на сцені немає. */
const calm = (p: Page, g: string) => expect.poll(() => p.evaluate(() => {
  const run = document.querySelector('#stage')!.getAnimations({ subtree: true }).filter((a) => a.effect!.getComputedTiming().endTime !== Infinity && a.playState === 'running').length;
  return [document.querySelectorAll('.world').length, document.querySelector<HTMLElement>('.hero.is-on')!.dataset.g, run].join();
})).toBe(`1,${g},0`);

for (const w of [1440, 390] as const) {
  test(`${w}: вибір гри одразу після відкриття й кілька поспіль: перемагає останній, старих світів не лишається`, async ({ browser }) => {
    const p = await (await browser.newContext({ viewport: SIZES[w] })).newPage();
    await p.goto('/', { waitUntil: 'commit' });
    await p.locator('.tab[data-g="whoami"]').dispatchEvent('click');   // перший світ ще встає: чекати на нього не можна
    await expect(p.locator('#game-t')).toHaveText('Хто я?');
    await p.evaluate(async () => {
      for (const g of ['masks', 'detective', 'codenames', 'detective']) {
        document.querySelector<HTMLElement>(`.tab[data-g="${g}"]`)!.click();
        await new Promise((r) => setTimeout(r, 90));
      }
    });
    await expect(p.locator('#game-t')).toHaveText('Змовник');
    await calm(p, 'detective');
  });
}

test('рух миші сцену не рухає', async ({ browser }) => {
  const p = await (await browser.newContext({ viewport: SIZES[1440] })).newPage();
  await p.goto('/');
  await calm(p, 'codenames');
  const at = () => p.evaluate(() => [...document.querySelectorAll('.ly, .hero, #front, #head')].map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y].map(Math.round).join(); }).join(' '));
  const was = await at();
  for (const [x, y] of [[100, 200], [1300, 300], [700, 120]]) { await p.mouse.move(x, y, { steps: 4 }); expect(await at()).toBe(was); }
});

test('на старті сторінка нічого не дотягує сама: фокус поля коду не намір', async ({ browser }) => {
  const x = await browser.newContext({ viewport: SIZES[1440] });
  await x.addInitScript(() => localStorage.setItem('kb_profile', JSON.stringify({ name: 'Оля', avatar: { c: 5, s: 'leaf', p: 'solid' } })));
  const p = await x.newPage(), got: number[] = [], t0 = Date.now();
  p.on('request', (r) => { if (r.resourceType() === 'fetch' && r.url().includes('/assets/')) got.push(Date.now() - t0); });
  await p.goto('/');
  await expect(p.locator('#code')).toBeFocused();
  await expect.poll(() => got.length).toBeGreaterThan(0);   // за 1 с
  expect(Math.min(...got)).toBeGreaterThan(900);
});

test('зменшений рух: одразу готовий стан', async ({ browser }) => {
  const p = await (await browser.newContext({ viewport: SIZES[390], reducedMotion: 'reduce' })).newPage();
  await p.goto('/');
  await p.locator('.tab[data-g="masks"]').click();
  // ніщо не їде: лишається тільки коротке проступання (втиск самої кнопки під пальцем не рахується)
  expect(await p.evaluate(() => [document.querySelectorAll('.world').length, ...document.querySelector('#stage')!.getAnimations({ subtree: true })
    .filter((x) => !(x.effect as KeyframeEffect).target!.matches('button')).flatMap((x) => (x.effect as KeyframeEffect).getKeyframes().flatMap((k) => ['transform', 'translate', 'scale', 'clipPath'].filter((n) => n in k)))])).toEqual([1]);
});

test('сам на головній: нік з 12 літер цілий у полі на 320, 390 і 1440', async ({ browser }) => {
  for (const w of [320, 390, 1440] as const) {
    const p = await (await browser.newContext({ viewport: SIZES[w] })).newPage();
    await p.goto('/');
    const nick = p.locator('#nick');
    await nick.fill('Максимільяна');
    await expect.poll(() => nick.evaluate((e) => e.scrollWidth - e.clientWidth), `${w}`).toBeLessThanOrEqual(0);
    expect(await nick.evaluate((e) => parseFloat(getComputedStyle(e).fontSize)), `${w}`).toBeGreaterThanOrEqual(16);
    // найширші літери: на телефоні кегль тримає 16 px (iOS інакше наближає сторінку), тож там поле гортається
    if (w === 1440) {
      await nick.fill('ЩЩЩЩЩЩЩЩЩЩЩЩ');
      await expect.poll(() => nick.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
    }
    await p.context().close();
  }
});

test('намір: миша на грі дотягує кімнату й цю гру; кнопка лишається втиснутою до відповіді й відпускає після відмови', async ({ browser }) => {
  const p = await (await browser.newContext({ viewport: SIZES[1440] })).newPage();
  const got: string[] = [];
  p.on('request', (r) => { if (r.resourceType() === 'fetch') got.push(new URL(r.url()).pathname); });
  await p.goto('/');
  await p.locator('#nick').fill('Оля');
  const files = await p.evaluate(() => JSON.parse(document.getElementById('boot')!.dataset.warm!) as Record<string, string[]>);
  const own = files.masks.filter((f) => !files.codenames.includes(f));   // поле ніка вже потягло кімнату й «Кодові імена», спільне з ними
  expect(own.length).toBeGreaterThan(0);
  expect(got.filter((f) => own.includes(f))).toEqual([]);
  await p.locator('.tab[data-g="masks"]').hover();
  await expect.poll(() => [...files.room, ...files.masks].every((f) => got.includes(f))).toBe(true);
  expect(got.filter((f) => files.masks.includes(f)).length, 'кожен файл раз').toBe(files.masks.length);

  let free = () => {};
  const gate = new Promise<void>((r) => { free = r; });
  await p.route('**/api/rooms', async (r) => { await gate; await r.fulfill({ status: 503, body: '{}' }); });
  const call = p.locator('#slot .call');
  await call.click();
  await expect(call).toHaveAttribute('aria-busy', 'true');
  await p.waitForTimeout(300);
  await expect(call).toHaveAttribute('data-down', '');
  free();
  await expect(p.locator('#slot')).toHaveClass(/is-err/);
  await expect(call).not.toHaveAttribute('aria-busy', 'true');
  await expect(call).not.toHaveAttribute('data-down', '');
});
