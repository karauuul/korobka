import { expect, test, type Page } from '@playwright/test';

// Рух головної: роздача, плита, що росте з плитки, кнопка, що чекає відповіді. Після будь-якого переривання сторінка чиста.
const SIZES = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 }, 320: { width: 320, height: 640 } } as const;
const clean = (p: Page) => expect.poll(() => p.evaluate(() => {
  const left = [...document.querySelectorAll('.is-swap,.is-deal,.is-over,.is-under,.gs-hole')].map((x) => x.className);
  const box = document.querySelector('.gbody')!;
  const run = document.getAnimations().filter((a) => { const e = (a.effect as KeyframeEffect).target; return e && box.contains(e) && a.effect!.getComputedTiming().iterations !== Infinity; }).length;
  return left.length || run ? `${left.join(' | ')} +${run}` : '';
})).toBe('');

for (const w of [1440, 390] as const) {
  test(`${w}: тап посеред роздачі відкриває саме ту гру, а перервана плита складається без сліду`, async ({ browser }) => {
    const p = await (await browser.newContext({ viewport: SIZES[w] })).newPage();
    await p.goto('/', { waitUntil: 'commit' });
    await expect(p.locator('.gbody.is-deal')).toHaveCount(1);
    await p.locator('.gs[data-g="whoami"] .gs-open').dispatchEvent('click');   // колода ще летить: чекати, доки плитка стане, не можна
    await expect(p.locator('.gs:visible')).toHaveCount(1);
    await expect(p.locator('.gs:visible .gs-n')).toHaveText('Хто я?');
    await clean(p);
    // назад і одразу в іншу, і ще раз назад посеред росту
    await p.evaluate(async () => {
      const tap = (s: string) => document.querySelector<HTMLElement>(s)!.click(), nap = (n: number) => new Promise((r) => setTimeout(r, n));
      tap('.gs[data-g="whoami"] .gall'); await nap(90);
      tap('.gs[data-g="masks"] .gs-open'); await nap(90);
      tap('.gs[data-g="masks"] .gall'); await nap(90);
      tap('.gs[data-g="detective"] .gs-open');
    });
    await expect(p.locator('.gs:visible')).toHaveCount(1);
    await expect(p.locator('.gs:visible .gs-n')).toHaveText('Змовник');
    await clean(p);
    await p.locator('.gs[data-g="detective"] .gall').click();
    await expect(p.locator('.gs:visible')).toHaveCount(4);
    await clean(p);
    // друге відкриття сторінки: колоду вже роздано
    await p.reload();
    await expect(p.locator('.gs:visible')).toHaveCount(4);
    await expect(p.locator('.gbody.is-deal')).toHaveCount(0);
  });
}

test('справжній тап по колоді посеред роздачі відкриває ту плитку, що під пальцем', async ({ browser }) => {
  const p = await (await browser.newContext({ viewport: SIZES[1440] })).newPage();
  await p.goto('/', { waitUntil: 'commit' });
  await expect(p.locator('.gbody.is-deal')).toHaveCount(1);
  const at = await p.evaluate(() => { const r = document.querySelector('.gbody')!.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  await p.evaluate(() => addEventListener('click', (e) => { (window as Window & { hit?: string }).hit = (e.target as Element).closest<HTMLElement>('.gs')?.dataset.g; }, { capture: true, once: true }));
  await p.mouse.click(at[0], at[1]);
  await expect(p.locator('.gs:visible')).toHaveCount(1);
  expect(await p.locator('.gs:visible').getAttribute('data-g')).toBe(await p.evaluate(() => (window as Window & { hit?: string }).hit));
  await clean(p);
});

test('на старті сторінка нічого не дотягує сама: фокус поля коду не намір', async ({ browser }) => {
  const x = await browser.newContext({ viewport: SIZES[1440] });
  await x.addInitScript(() => localStorage.setItem('kb_profile', JSON.stringify({ name: 'Оля', avatar: { c: 5, s: 'leaf', p: 'solid' } })));
  const p = await x.newPage(), got: number[] = [], t0 = Date.now();
  p.on('request', (r) => { if (r.resourceType() === 'fetch' && r.url().includes('/assets/')) got.push(Date.now() - t0); });
  await p.goto('/');
  await expect(p.locator('#code')).toBeFocused();
  await expect.poll(() => got.length).toBeGreaterThan(0);   // за 2 с простою
  expect(Math.min(...got)).toBeGreaterThan(1500);
});

test('зменшений рух: без роздачі й росту, одразу готовий стан', async ({ browser }) => {
  const p = await (await browser.newContext({ viewport: SIZES[390], reducedMotion: 'reduce' })).newPage();
  await p.goto('/');
  await expect(p.locator('.gs:visible')).toHaveCount(4);
  await expect(p.locator('.gbody.is-deal')).toHaveCount(0);
  await p.locator('.gs[data-g="codenames"] .gs-open').click();
  await expect(p.locator('.gs:visible')).toHaveCount(1);
  await clean(p);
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
  await p.locator('.gs[data-g="masks"] .gs-open').hover();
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
