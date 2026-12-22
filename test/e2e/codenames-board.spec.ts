// Підгонка слів на дошці Кодових імен (spec 4.6, 5.10 п. 8): стенд фікстур на Vite dev, бо в прод-збірку він не входить.
// Кожна плитка: один кегль на дошку, ≥ 13 px від 360, слово в один рядок і всередині плитки, чипи й знак ключа не лягають на слово.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import { S } from '../../src/shared/strings/index.ts';
import { closeContexts } from './support.ts';

// Голий `node --test` за замовчуванням бере все з test/**; файл для Playwright, тож раннер Node його пропускає.
if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

let server: ViteDevServer;
let base = '';
test.beforeAll(async () => {
  server = await createServer({ logLevel: 'error', server: { port: 5292 } });
  await server.listen();
  base = (server.resolvedUrls?.local[0] ?? '').replace(/\/$/, '');
});
test.afterAll(async () => {
  await server?.close();
});

const SIZES: [number, number][] = [[320, 640], [360, 640], [360, 780], [375, 553], [390, 664], [390, 844], [667, 375], [740, 360], [844, 390], [768, 1024], [1024, 768], [1280, 800], [1440, 900]];
for (const f of ['wide', 'own-wide', 'guess', 'guess-captain', 'guess-tight', 'guess-all', 'clue-captain']) {
  for (const [width, height] of SIZES) {
    test(`${f} ${width}x${height}`, async ({ browser }) => {
      const phone = width < 768;
      const ctx = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone });
      const page = await ctx.newPage();
      await page.goto(`${base}/src/games/codenames/fixture.html?f=${f}`);
      await page.waitForSelector('.tile');
      await page.evaluate(() => document.fonts.ready);
      const tiles = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.tile')].map((t) => {
        const cs = getComputedStyle(t);
        const w = t.querySelector<HTMLElement>('.tile__w')!;
        const wr = w.getBoundingClientRect();
        const mr = t.querySelector('.marks')?.getBoundingClientRect();
        const gr = t.querySelector('.tile__g')?.getBoundingClientRect();
        return {
          word: w.textContent ?? '', size: parseFloat(cs.fontSize), lines: w.getClientRects().length,
          scrollW: t.scrollWidth, clientW: t.clientWidth, wordW: wr.width,
          room: t.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight),
          // макети v6: фішки пропозицій у правому верхньому куті, знак ключа в лівому
          overlap: mr ? mr.bottom > wr.top + 0.5 && mr.left < wr.right : false,
          glyph: gr ? gr.bottom > wr.top + 0.5 && gr.right > wr.left : false,
          glyphs: !!gr,
        };
      }));
      expect(tiles).toHaveLength(25);
      expect(new Set(tiles.map((t) => t.size)).size, 'один кегль на дошку').toBe(1);
      if (width >= 360) expect(tiles[0].size).toBeGreaterThanOrEqual(13);
      for (const t of tiles) {
        expect(t.lines, t.word).toBe(1);
        expect(t.scrollW, t.word).toBeLessThanOrEqual(t.clientW);
        // Chrome під Linux (CI) округлює ширину кожного гліфа до цілого пікселя: слово може зайти у відступ плитки,
        // але не за її межу. На Windows, macOS, iOS і Android ширини дробові, там тримаємо строгий запас 0.5 px.
        expect(t.wordW, t.word).toBeLessThanOrEqual(process.platform === 'linux' ? t.clientW : t.room + 0.5);
        expect(t.overlap, `чипи на слові ${t.word}`).toBe(false);
        expect(t.glyph, `знак ключа на слові ${t.word}`).toBe(false);
      }
      // відкриті плитки (і ключ того, хто підказує) мають знак: команди не лише кольором (spec 4.10)
      expect(tiles.filter((t) => t.glyphs).length, 'знаки ключа').toBeGreaterThanOrEqual(f.includes('captain') ? 25 : 10);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'горизонтальний скрол').toBeLessThanOrEqual(0);
      // аудит F03: на телефоні нижній ряд дошки не ховається під кнопки дока, навіть з довгою підказкою і стрічкою підказок
      const under = await page.evaluate(() => {
        const btn = document.querySelector('.cn-dock .btn');
        return btn ? document.querySelector('.cn-board')!.getBoundingClientRect().bottom - btn.getBoundingClientRect().top : null;
      });
      if (under !== null) expect(under, 'дошка під доком').toBeLessThanOrEqual(0.5);
      await ctx.close();
    });
  }
}

// Кегль дошки від дока не залежить: слова не міняють розміру щоходу
for (const [width, height] of [[375, 553], [360, 640], [390, 664]] as const) {
  test(`кегль дошки ${width}x${height} той самий у кожного ходу`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage(), sizes = new Set<string>();
    for (const f of ['clue-wait', 'clue-captain', 'guess', 'end']) {
      await page.goto(`${base}/src/games/codenames/fixture.html?f=${f}`);
      await page.waitForSelector('.tile');
      await page.evaluate(() => document.fonts.ready);
      sizes.add(await page.locator('.tile').first().evaluate((t) => getComputedStyle(t).fontSize));
    }
    expect([...sizes]).toHaveLength(1);
    await ctx.close();
  });
}

// Телефон з рядком браузера (iPhone 390×664): чекаю підказку чи відгадую, поле того самого розміру
for (const [width, height] of [[360, 640], [390, 664], [390, 844]] as const) {
  test(`поле ${width}x${height} не стрибає між ходами`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage(), sizes = new Set<number>();
    for (const f of ['clue-wait', 'guess']) {
      await page.goto(`${base}/src/games/codenames/fixture.html?f=${f}`);
      await page.waitForSelector('.tile');
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(100);   // useRow міряє ще раз наступним кадром
      sizes.add(await page.locator('.cn-board').evaluate((b) => (b as HTMLElement).offsetHeight));
    }
    expect([...sizes]).toHaveLength(1);
    await ctx.close();
  });
}

// Підказка це головне слово ходу: на телефоні вона завжди ціла, без трикрапки
for (const [width, height] of [[360, 560], [360, 640], [390, 664], [390, 844]] as const) {
  test(`довга підказка ${width}x${height} ціла`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    for (const f of ['guess-word', 'guess-word-wait']) {
      await page.goto(`${base}/src/games/codenames/fixture.html?f=${f}`);
      await page.waitForSelector('.clue__word');
      await page.evaluate(() => document.fonts.ready);
      expect(await page.locator('.clue__word').evaluate((w) => w.scrollWidth - w.clientWidth), f).toBeLessThanOrEqual(1);
    }
    await ctx.close();
  });
}

// Планшет: плашка ходу посередині шапки не лягає на профіль із роллю
for (const [width, height] of [[768, 1024], [1024, 768]] as const) {
  test(`плашка ходу й профіль ${width}x${height} не накладаються`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height } });
    const page = await ctx.newPage();
    for (const f of ['guess-rival', 'clue-captain']) {
      await page.goto(`${base}/src/games/codenames/fixture.html?f=${f}`);
      await page.waitForSelector('.tile');
      await page.evaluate(() => document.fonts.ready);
      // найдовші написи разом: у профілі «Помаранчеві · підказуєш», у плашці (у стенді ходять сині) теж вони
      await page.locator('.turn').evaluate((t) => { t.textContent = 'Хід помаранчевих'; });
      // 56 px: кнопка звуку з відступом, якої в шапці стенда нема
      const gap = await page.evaluate(() => Math.min(...[...document.querySelectorAll('.bar button')].map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.left > innerWidth / 2).map((r) => r.left)) - document.querySelector('.turn')!.getBoundingClientRect().right);
      expect(gap, f).toBeGreaterThanOrEqual(56);
    }
    await ctx.close();
  });
}

// «Хто я?»: найдовший нік на сцені цілий і на найвужчому телефоні
test('«Хто я?» 360x640: нік на 12 літер на сцені цілий', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto(`${base}/src/games/whoami/fixture.html?f=play-nick`);
  await page.waitForSelector('.wh-card.is-stage .wh-nick');
  await page.evaluate(() => document.fonts.ready);
  expect(await page.locator('.wh-card.is-stage .wh-nick').evaluate((n) => [n.textContent, n.scrollWidth - n.clientWidth])).toEqual(['Максиміліана', 0]);
  await ctx.close();
});

// Повна кімната посеред партії (#29): на 768–1279 склад команд над полем переноситься, а не ховає тих, хто не влазить;
// на 1280 рейки вужчі, і в доці «ще 2» не налазить на «Завершити хід»
for (const [width, height] of [[768, 1024], [1024, 768], [1280, 800], [1440, 900]] as const) {
  test(`guess-full ${width}x${height}: видно всіх 12, док без накладань`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height } });
    const page = await ctx.newPage();
    await page.goto(`${base}/src/games/codenames/fixture.html?f=guess-full`);
    await page.waitForSelector('.tile');
    await page.evaluate(() => document.fonts.ready);
    const r = await page.evaluate(() => {
      const shown = [...document.querySelectorAll<HTMLElement>('.cn .roster li')].filter((li) => {
        const x = li.getBoundingClientRect();
        const hit = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2);
        return x.width > 0 && !!hit && li.contains(hit);
      }).length;
      const box = (el: Element | null) => el?.getBoundingClientRect();
      const tries = box(document.querySelector('.cn-bar .tries'))!, word = box(document.querySelector('.cn-bar .clue__word'))!;
      const btn = Math.min(...[...document.querySelectorAll('.cn-bar .btn')].map((b) => b.getBoundingClientRect().left));
      return { shown, gap: btn - tries.right, word: word.right <= tries.left + 0.5, size: parseFloat(getComputedStyle(document.querySelector('.clue__word')!).fontSize) };
    });
    expect(r.shown, 'видно всіх за столом').toBe(12);
    expect(r.gap, '«ще 2» не налазить на кнопки дока').toBeGreaterThanOrEqual(12);
    expect(r.word, 'слово підказки не налазить на «ще 2»').toBe(true);
    expect(r.size, 'слово підказки читається').toBeGreaterThanOrEqual(16);
    await ctx.close();
  });
}

// Двійники в рейці: основа ніку ріжеться трьома крапками, хвіст « 2» видно цілим (ui.tsx Nick)
for (const [width, height] of [[1280, 800], [1440, 900]] as const) {
  test(`guess-twins ${width}x${height}: хвіст « 2» видно`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height } });
    const page = await ctx.newPage();
    await page.goto(`${base}/src/games/codenames/fixture.html?f=guess-twins`);
    await page.evaluate(() => document.fonts.ready);
    // на 1280 рейка вужча за звичайну: ім’я точно не влазить
    if (width === 1280) await page.addStyleTag({ content: '.cn{--rail:150px}' });
    const n = page.locator('.roster__n', { hasText: 'Максиміліан-Ґудз 2' });
    await expect(n.locator('.nk > span').nth(1)).toHaveText(' 2');
    const r = await n.evaluate((el) => {
      const [a, b] = [...el.querySelectorAll<HTMLElement>('.nk > span')], box = el.getBoundingClientRect(), t = b.getBoundingClientRect();
      return { inside: t.left >= box.left - 0.5 && t.right <= box.right + 0.5, cut: a.scrollWidth > a.clientWidth, tail: t.width };
    });
    expect(r.inside, 'хвіст у межах імені').toBe(true);
    expect(r.tail).toBeGreaterThan(8);
    if (width === 1280) expect(r.cut, 'основа ріжеться').toBe(true);
    await ctx.close();
  });
}

test('чат збоку: у того, хто керує і підказує, вміщається назва команди з діями', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${base}/src/games/codenames/fixture.html?f=lobby-host`);
  await page.locator('.launch').waitFor();
  await page.addStyleTag({ url: `${base}/src/room/chat.css?direct` });
  await page.evaluate(() => { document.documentElement.classList.add('chat-side'); return document.fonts.ready; });
  for (const team of ['Сині', 'Помаранчеві']) {
    await page.getByRole('button', { name: 'Перемішати' }).click();
    await expect(page.locator('.ldock__me')).toContainText(team + 'Підказуєш');
    for (const width of [1340, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const extra = await page.locator('.lob-dock > *').evaluateAll(els => Math.max(...els.map(el => el.scrollWidth - el.clientWidth)));
      expect(extra, team + ' ' + width).toBeLessThanOrEqual(1);
    }
  }
});

// Лобі боком лишається телефонним (рев’ю #38): дерево широкого екрана бере лише партія, тож у сітці лобі немає зайвих елементів
for (const [width, height] of [[667, 375], [740, 360]] as const) {
  test(`lobby-host ${width}x${height}: лобі телефонне, без бічної прокрутки`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    await page.goto(`${base}/src/games/codenames/fixture.html?f=lobby-host`);
    await page.locator('.launch').waitFor();
    await expect(page.locator('.band__games')).toHaveCount(0);
    expect(await page.locator('.launch').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length), 'дві колонки телефонного лобі').toBe(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await ctx.close();
  });
}

// Клавіатура на дошці (рев’ю #10): з модифікаторами дошка не відкриває й не ходить (Alt+← це «Назад» браузера),
// E не завершує хід за модальним діалогом. Стенд застосовує mark і reveal до знімка й пише кожну дію в консоль
test('клавіатура: модифікатори й E за модальним діалогом', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const sent: string[] = [];
  page.on('console', async (m) => { if (m.text().startsWith('send')) sent.push((await m.args()[1]?.jsonValue())?.type); });
  await page.goto(`${base}/src/games/codenames/fixture.html?f=guess`);
  await page.waitForSelector('.tile');
  const mine = page.locator('.tile[data-i="12"]');
  await expect(mine).toHaveClass(/\bis-mine\b/);
  await mine.focus();
  await page.keyboard.press('Control+Enter');
  await page.keyboard.press('Alt+ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  await page.waitForTimeout(200);
  expect(sent, 'Ctrl+Enter не відкриває').toEqual([]);
  await expect(mine).toHaveClass(/\bis-mine\b/);
  await expect(mine).toBeFocused();
  await page.evaluate(() => {
    const d = document.body.appendChild(document.createElement('dialog'));
    d.innerHTML = '<button type="button">x</button>';
    d.showModal();
  });
  await page.keyboard.press('e');
  await page.waitForTimeout(200);
  expect(sent, 'E за модальним діалогом').toEqual([]);
  await page.evaluate(() => document.querySelector('dialog')!.close());
  await mine.focus();
  await page.keyboard.press('e');
  await expect.poll(() => sent).toEqual(['endTurn']);
  await ctx.close();
});

// v7: док тримає одну висоту всю партію, тож поле телефона між ходами не стрибає й доходить до самої смуги
test('телефон 390x844: поле одного розміру в усіх фазах ролі й без порожнечі над доком', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  for (const role of [['clue-wait', 'clue-away', 'guess', 'guess-full', 'guess-long'], ['clue-captain', 'guess-captain', 'guess-rival']]) {
    const rows = new Set<number>();
    for (const f of role) {
      await page.goto(`${base}/src/games/codenames/fixture.html?f=${f}`);
      await page.waitForSelector('.tile');
      await page.evaluate(() => document.fonts.ready);
      await expect.poll(() => page.evaluate(() => {
        const r = (q: string) => document.querySelector(q)!.getBoundingClientRect();
        return Math.round(r('.cn-dock__in').top - r('.cn-board').bottom);
      }), f).toBeLessThanOrEqual(52);   // рядок історії 28 px, його проміжки й решта від ділення на п’ять рядків
      rows.add(await page.evaluate(() => document.querySelector('.cn-board')!.getBoundingClientRect().height));
    }
    expect(rows.size, role.join(', ')).toBe(1);
  }
  await ctx.close();
});

test('десктоп: без кнопки смуга така сама завширшки, як поле', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/src/games/codenames/fixture.html?f=clue-wait`);
  await page.waitForSelector('.tile');
  const w = await page.evaluate(() => ['.clue', '.cn-board'].map((q) => document.querySelector(q)!.getBoundingClientRect().width));
  expect(Math.abs(w[0] - w[1])).toBeLessThanOrEqual(0.5);
  await ctx.close();
});

// spec v2 3.2: горизонтального скролу немає ніде, зокрема в лобі з 12 гравцями й довгими ніками і в підсумках
for (const f of ['lobby-full', 'lobby-one', 'lobby-host', 'lobby-guest', 'end']) {
  test(`${f} 320x640 без горизонтального скролу`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    await page.goto(`${base}/src/games/codenames/fixture.html?f=${f}`);
    await page.waitForSelector('.app main');
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    // док фіксований, тож його переповнення скролу не дає: кнопки в межах дока, напис «Почати» цілий
    expect(await page.evaluate(() => {
      const dock = document.querySelector('.dock__in');
      if (!dock) return 0;
      const r = dock.getBoundingClientRect();
      const out = [...dock.children].flatMap((b) => (getComputedStyle(b).display === 'contents' ? [...b.children] : [b])).map((b) => b.getBoundingClientRect()).some((b) => b.left < r.left - 0.5 || b.right > r.right + 0.5);
      const cut = [...dock.querySelectorAll('.btn')].some((b) => b.scrollWidth > b.clientWidth + 1);
      return Number(out) + Number(cut);
    })).toBe(0);
    await ctx.close();
  });
}

// Спірна підказка на телефоні: позначка «≈ КОРОНА» не лягає на піпи спроб за будь-якого числа, з коротким і довгим словом
for (const f of ['guess-similar', 'guess-similar-short']) {
  for (const width of [320, 390]) {
    test(`${f} ${width}: позначка спірної підказки не на «Спробах» для чисел 3–9`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width, height: 700 }, isMobile: true, hasTouch: true });
      const page = await ctx.newPage();
      for (let n = 3; n <= 9; n++) {
        await page.goto(`${base}/src/games/codenames/fixture.html?f=${f}&n=${n}`);
        await page.waitForSelector('.m-clue .cn-sim');
        await page.evaluate(() => document.fonts.ready);
        const r = await page.evaluate(() => {
          const box = (q: string) => document.querySelector(q)!.getBoundingClientRect();
          const [sim, tries, strip] = [box('.m-clue .cn-sim'), box('.m-clue .tries'), box('.m-clue')];
          const hit = sim.left < tries.right && tries.left < sim.right && sim.top < tries.bottom && tries.top < sim.bottom;
          return { hit, out: sim.left < strip.left || sim.right > strip.right, scroll: document.documentElement.scrollWidth - innerWidth };
        });
        expect(r, `n=${n}`).toEqual({ hit: false, out: false, scroll: 0 });
      }
      await ctx.close();
    });
  }
}

// Панель слів компанії: showModal виводить діалог з-під inert гри, тож запечатана гра (офлайн, рестарт) запечатує й панель
test('панель слів компанії запечатується разом із грою', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/src/games/codenames/fixture.html?f=lobby-host`);
  await page.getByRole('button', { name: 'Свої слова' }).click();
  const panel = page.locator('dialog.cn-words');
  await expect(panel).toBeVisible();
  await expect(panel).not.toHaveAttribute('inert');
  await page.evaluate(() => (window as unknown as { seal: () => void }).seal());
  await expect(panel).toHaveAttribute('inert', '');
  await ctx.close();
});

// Лобі: переліт карток після «Перемішати» (стенд пересаджує по колу). Без замірів між animate() одного пакета,
// і після зміни ширини вікна кожна картка стартує зі свого справжнього старого місця.
test.describe('лобі: переліт', () => {
  const open = async (browser: Browser, width: number) => {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await ctx.newPage();
    await page.goto(`${base}/src/games/codenames/fixture.html?f=lobby-host`);
    await page.waitForSelector('.places [data-fly]');
    await page.evaluate(() => document.fonts.ready);
    return { ctx, page };
  };
  const flying = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.places [data-fly]')].some((e) => e.getAnimations().length > 0));

  test('зсуви пораховано до першого animate()', async ({ browser }) => {
    const { ctx, page } = await open(browser, 1440);
    await page.evaluate(() => {
      const w = window as unknown as { batch: boolean; late: number };
      w.batch = false;
      w.late = 0;
      const rect = Element.prototype.getBoundingClientRect, animate = Element.prototype.animate;
      Element.prototype.getBoundingClientRect = function () {
        if (w.batch) w.late++;
        return rect.call(this);
      };
      Element.prototype.animate = function (...a: Parameters<Element['animate']>) {
        if (!w.batch) queueMicrotask(() => { w.batch = false; });   // пакет: усе до кінця поточного завдання
        w.batch = true;
        return animate.apply(this, a);
      };
    });
    await page.getByRole('button', { name: 'Перемішати' }).click();
    await expect.poll(() => flying(page)).toBe(true);
    expect(await page.evaluate(() => (window as unknown as { late: number }).late)).toBe(0);
    await ctx.close();
  });

  const places = (page: Page): Promise<Record<string, number[]>> => page.evaluate(() => Object.fromEntries([...document.querySelectorAll<HTMLElement>('.places [data-fly]')]
    .map((e) => { const r = e.getBoundingClientRect(); return [e.dataset.fly!, [r.left + scrollX, r.top + scrollY]]; })));
  /** Перемішати й порівняти кадр 0 кожного перельоту з місцями до кліку. */
  async function fliesFrom(page: Page, before: Record<string, number[]>) {
    await page.getByRole('button', { name: 'Перемішати' }).click();
    await expect.poll(() => flying(page)).toBe(true);
    const start: Record<string, number[]> = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll<HTMLElement>('.places [data-fly]')].flatMap((e) => {
      const a = e.getAnimations()[0];
      if (!a) return [];
      a.pause();
      a.currentTime = 0;
      const r = e.getBoundingClientRect();
      return [[e.dataset.fly!, [r.left + scrollX, r.top + scrollY]]];
    })));
    expect(Object.keys(start).length).toBeGreaterThan(0);
    for (const [id, [x, y]] of Object.entries(start)) {
      expect(Math.abs(x - before[id][0]), id).toBeLessThan(1);
      expect(Math.abs(y - before[id][1]), id).toBeLessThan(1);
    }
  }

  test('зміна ширини посеред перельоту: наступний переліт теж зі справжніх місць', async ({ browser }) => {
    const { ctx, page } = await open(browser, 1440);
    await page.getByRole('button', { name: 'Перемішати' }).click();
    await expect.poll(() => flying(page)).toBe(true);
    await page.setViewportSize({ width: 1100, height: 900 });
    await expect.poll(() => flying(page)).toBe(false);
    await page.waitForTimeout(100);
    await fliesFrom(page, await places(page));
    await ctx.close();
  });

  test('після зміни ширини вікна картка летить зі свого місця', async ({ browser }) => {
    const { ctx, page } = await open(browser, 1440);
    await page.setViewportSize({ width: 1100, height: 900 });
    await page.waitForTimeout(200);
    await fliesFrom(page, await places(page));
    await ctx.close();
  });
});

// Рев’ю PR #7: найдовша підказка у вирішальному ході не розпирає підсумки й не обрізається: усе всередині картки
for (const width of [320, 375]) {
  test(`end-long ${width}: вирішальний хід усередині підсумків`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height: 640 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    await page.goto(`${base}/src/games/codenames/fixture.html?f=end-long`);
    await page.waitForSelector('.res__move');
    await page.evaluate(() => document.fonts.ready);
    const r = await page.evaluate(() => {
      const res = document.querySelector<HTMLElement>('.res')!, box = res.getBoundingClientRect(), cs = getComputedStyle(res);
      const [l, rt] = [box.left + parseFloat(cs.paddingLeft), box.right - parseFloat(cs.paddingRight)];
      const parts = [...document.querySelectorAll<HTMLElement>('.cn-fin__clue, .cn-fin__clue > *, .cn-fin__card, .cn-fin__by')].map((e) => e.getBoundingClientRect());
      const cw = document.querySelector<HTMLElement>('.cn-fin__w')!;
      return {
        page: document.documentElement.scrollWidth - innerWidth, res: res.scrollWidth - res.clientWidth,
        out: parts.filter((p) => p.left < l - 0.5 || p.right > rt + 0.5).length,
        clipped: cw.scrollWidth - cw.clientWidth, size: parseFloat(getComputedStyle(cw).fontSize),
      };
    });
    expect(r).toMatchObject({ page: 0, res: 0, out: 0 });
    expect(r.clipped).toBeLessThanOrEqual(0);
    expect(r.size).toBeGreaterThanOrEqual(10);
    await ctx.close();
  });
}

// Підсумки на десктопі: смуга під дошкою, жодної плитки ключа не закрито, усе всередині смуги
for (const [width, height] of [[1440, 900], [1280, 720], [1024, 768]] as const) for (const f of ['end', 'end-guest', 'end-black', 'end-none']) {
  test(`${f} ${width}: підсумки не закривають поле`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height } });
    const page = await ctx.newPage();
    await page.goto(`${base}/src/games/codenames/fixture.html?f=${f}`);
    await page.waitForSelector('.res');
    await page.evaluate(() => document.fonts.ready);
    const r = await page.evaluate(() => {
      const box = (e: Element) => e.getBoundingClientRect(), bar = box(document.querySelector('.res')!), foot = box(document.querySelector('.res__cta')!);
      const body = [...document.querySelectorAll('.res__top, .res__win li')].filter((e) => e.getClientRects().length).map(box);   // без переможця плит на десктопі немає: люди в рейках
      return {
        tiles: [...document.querySelectorAll('.cn-board .tile')].filter((t) => box(t).bottom > bar.top).length,
        out: body.filter((b) => b.top < bar.top || b.bottom > bar.bottom || b.right > foot.left).length,
        low: bar.bottom <= innerHeight && foot.right <= bar.right,
        shrunk: bar.top - box(document.querySelector('.cn-board')!).bottom > 40,   // смуга стає на місце рядка підказки: поле не меншає
        scroll: document.documentElement.scrollHeight - innerHeight,
      };
    });
    expect(r).toEqual({ tiles: 0, out: 0, low: true, shrunk: false, scroll: 0 });
    await ctx.close();
  });
}

// Рух від подій (UX PR 8, рев’ю #24). Стенд застосовує reveal, window.give і window.rebase до знімка
type W = Window & { give: (w: string, n: number) => void; rebase: () => void; redraw: () => void };
/** Скільки слів лишилось обом командам (макети v6: «ще 4», точок немає). */
const scores = (page: Page) => page.evaluate(() => (['a', 'b'] as const).map((t) => {
  const panel = document.querySelector(`main .team--${t}`)!;
  return panel.querySelector('.score__d')!.textContent;
}));
const fixture = async (browser: Browser, width: number, height: number, f = 'guess') => {
  const phone = width < 768;
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone });
  const page = await ctx.newPage();
  await page.goto(`${base}/src/games/codenames/fixture.html?f=${f}`);
  await page.waitForSelector('.tile');
  return { ctx, page };
};
/** Прозорість зараз: рахунок, схований до кінця руху, мав би 0. */
const shown = (page: Page, q: string) => page.evaluate((q) => getComputedStyle(document.querySelector(q)!).opacity, q);
/** Синя «хмара» (плитка 2): позначити й відкрити. */
async function revealBlue(page: Page) {
  await page.locator('.tile[data-i="2"]').click();
  await expect(page.locator('.tile[data-i="2"]')).toHaveClass(/\bis-mine\b/);
  await page.locator('button.btn--primary', { hasText: 'Відкрити' }).click();
}

for (const [width, height] of [[1440, 900], [375, 553]] as const) {
  test(`відкриття: доки плитка не лягла, рахунок і точки обох команд як до відкриття ${width}x${height}`, async ({ browser }) => {
    const { ctx, page } = await fixture(browser, width, height);
    const before = await scores(page);
    await page.locator('.tile[data-i="2"]').click();
    await expect(page.locator('.tile[data-i="2"]')).toHaveClass(/\bis-mine\b/);
    // натиск і замір одним кроком сторінки: між ними лише рендер знімка, тож плитка ще перевертається
    const mid = await page.evaluate(async () => {
      [...document.querySelectorAll<HTMLButtonElement>('button.btn--primary')].find((b) => b.textContent?.startsWith('Відкрити'))!.click();
      await new Promise((r) => setTimeout(r, 120));
      return {
        flip: !!document.querySelector('.tile[data-i="2"].is-flip'),
        // ключ у тексті: мітка плитки, оголошення cn-say і рядок логу
        text: [document.querySelector('.tile[data-i="2"]')!.getAttribute('aria-label'), document.querySelector('.cn-say')!.textContent,
          document.querySelector('.log')?.textContent ?? ''].join(' | '),
        s: (['a', 'b'] as const).map((t) => {
          const panel = document.querySelector(`main .team--${t}`)!;
          return panel.querySelector('.score__d')!.textContent;
        }),
      };
    });
    expect(mid.flip, 'плитка ще перевертається').toBe(true);
    expect(mid.s, 'колір ключа не видно до кінця перевороту').toEqual(before);
    expect(mid.text, 'текст не називає ключ до кінця перевороту').not.toContain(S.cnKey.b);
    await expect.poll(() => scores(page)).toEqual([before[0], '4']);
    await expect(page.locator('.tile[data-i="2"]')).toHaveAttribute('aria-label', new RegExp(`${S.cnOpen}, ${S.cnKey.b}`));
    await expect(page.locator('.cn-say')).toContainText(S.cnKey.b);
    await ctx.close();
  });
}

// Клич (agent/design/v7/clue-*): стрічка поверх поля лише для ока. Тап по плитці під нею ставить чип і веде слово на місце
for (const [width, height] of [[1440, 900], [390, 844], [360, 640]] as const) {
  test(`клич: стрічка на всю ширину, слово влазить, тап крізь неї доходить до плитки ${width}x${height}`, async ({ browser }) => {
    const { ctx, page } = await fixture(browser, width, height);
    const r = await page.evaluate(async () => {
      (window as unknown as W).give('електрокардіостимулятор', 2);
      await new Promise((r) => setTimeout(r, 450));
      const c = document.querySelector('.cry')!.getBoundingClientRect(), w = document.querySelector('.cry__w')!.getBoundingClientRect();
      const x = innerWidth / 2, y = c.top + c.height / 2, t = document.elementFromPoint(x, y)?.closest<HTMLElement>('.tile');
      return { full: c.left <= 0 && c.right >= innerWidth, fits: w.left >= 0 && w.right <= innerWidth, x, y, i: t?.dataset.i, on: t?.ariaPressed, wait: getComputedStyle(document.querySelector('.clue__word')!).opacity };
    });
    expect(r).toMatchObject({ full: true, fits: true, wait: '0' });
    expect(r.i, 'під стрічкою плитка').toBeDefined();
    await page.mouse.click(r.x, r.y);
    await expect(page.locator(`.tile[data-i="${r.i}"]`)).toHaveAttribute('aria-pressed', String(r.on !== 'true'), { timeout: 250 });
    await expect(page.locator('.cry')).toHaveCount(0, { timeout: 700 });
    expect(await shown(page, '.clue__word')).toBe('1');
    await ctx.close();
  });
}
// Роздача (deal.ts): з лобі стіл встає з порожніми плитками, «Ще раз» спершу вертає старі слова. Мітки для скрінрідера одразу справжні
type D = Window & { show: (f: string, mix?: boolean) => void; look: (on: boolean) => void };
const dealt = (page: Page) => page.evaluate(() => ({
  deal: document.querySelector('.cn-board')?.hasAttribute('data-deal'), blank: document.querySelectorAll('.tile[data-blank]').length, old: document.querySelectorAll('.tile__o').length,
  moved: getComputedStyle(document.querySelector('.cn .table') ?? document.querySelector('.cn-board')!).transform !== 'none',
}));
const REST = { deal: false, blank: 0, old: 0, moved: false };
for (const [width, height] of [[1440, 900], [390, 844]] as const) {
  test(`роздача: з лобі й «Ще раз» хвилею, «← Кімната» і перепідключення без неї ${width}x${height}`, async ({ browser }) => {
    const phone = width < 768;
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone });
    const page = await ctx.newPage();
    await page.goto(`${base}/src/games/codenames/fixture.html?f=lobby-host`);
    await page.waitForSelector('main.launch .board');
    // той, хто підказує: доки плитка порожня, кольору ключа на ній немає
    const at = await page.evaluate(() => {
      (window as unknown as D).show('clue-captain');
      return new Promise<unknown>((ok) => requestAnimationFrame(function first() {
        const ts = [...document.querySelectorAll('.tile:is(.k-a,.k-b,.k-n,.k-x)')];   // на фікстурі є й відкриті, у справжній роздачі їх нема
        if (!ts.length) return requestAnimationFrame(first);   // React ще не поставив поле
        ok({ faces: new Set(ts.map((t) => getComputedStyle(t, '::after').backgroundColor)).size, words: ts.filter((t) => t.querySelector('.tile__w')!.checkVisibility({ visibilityProperty: true })).length, label: ts[0].getAttribute('aria-label') });
      }));
    });
    expect(at).toMatchObject({ faces: 1, words: 0 });
    expect(await dealt(page)).toMatchObject({ deal: true, moved: true });
    // дошка жива одразу: задумати плитку можна й під час роздачі
    const free = page.locator('.tile:not([aria-disabled])').last();
    await free.evaluate((t) => (t as HTMLElement).click());
    await expect(free).toHaveClass(/\bis-target\b/, { timeout: 300 });
    await expect.poll(() => dealt(page), { timeout: 3000 }).toEqual(REST);
    const row = await page.locator('.tile').first().evaluate((t) => (t as HTMLElement).offsetHeight);
    await page.evaluate(() => (window as unknown as D).look(true));
    await expect(page.locator('main.launch')).toBeVisible();
    await page.evaluate(() => (window as unknown as D).look(false));
    expect(await dealt(page), 'з «← Кімната» партія просто стоїть').toEqual(REST);
    expect(await page.locator('.tile').first().evaluate((t) => (t as HTMLElement).offsetHeight), 'рядок під час роздачі той самий').toBe(row);
    await page.evaluate(() => (window as unknown as D).show('clue-captain', true));
    expect(await dealt(page)).toMatchObject({ deal: true, old: 25, moved: false });
    await expect.poll(() => dealt(page), { timeout: 3000 }).toEqual(REST);
    await page.evaluate(() => { (window as unknown as W).rebase(); (window as unknown as D).show('clue-captain'); });
    expect(await dealt(page), 'перший знімок нового сокета').toEqual(REST);
    await ctx.close();
  });
}
test('роздача: відкриття посеред неї одразу все ставить на місце, reduced motion без неї', async ({ browser }) => {
  const { ctx, page } = await fixture(browser, 1440, 900);
  await page.evaluate(() => (window as unknown as D).show('guess', true));
  expect(await dealt(page)).toMatchObject({ deal: true, old: 25 });
  await page.evaluate(() => (window as unknown as { reveal: (i: number) => void }).reveal(0));
  await expect.poll(() => dealt(page), { timeout: 200 }).toEqual(REST);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => (window as unknown as D).show('guess'));
  expect(await dealt(page)).toEqual(REST);
  await ctx.close();
});
test('клич: перший знімок нового сокета й reduced motion без стрічки', async ({ browser }) => {
  const { ctx, page } = await fixture(browser, 1440, 900);
  await page.evaluate(() => (window as unknown as W).give('ліс', 1));
  await expect(page.locator('.cry')).toHaveCount(1);
  await page.evaluate(() => { (window as unknown as W).rebase(); (window as unknown as W).redraw(); });
  await expect(page.locator('.cry')).toHaveCount(0, { timeout: 200 });
  expect(await shown(page, '.clue__word')).toBe('1');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => (window as unknown as W).give('море', 2));
  await expect(page.locator('.clue__word')).toHaveText('море');
  await expect(page.locator('.cry')).toHaveCount(0);
  await ctx.close();
});

test('перепідключення посеред падіння підказки: перший знімок нового сокета без руху', async ({ browser }) => {
  const { ctx, page } = await fixture(browser, 1440, 900);
  await page.evaluate(() => (window as unknown as W).give('ліс', 1));
  await expect(page.locator('main.cn')).toHaveClass(/\bis-drop\b/);
  await page.evaluate(() => { (window as unknown as W).rebase(); (window as unknown as W).give('море', 2); });
  await expect(page.locator('.clue__word')).toHaveText('море');
  await expect(page.locator('main.cn')).not.toHaveClass(/\bis-drop\b/, { timeout: 300 });
  await ctx.close();
});

test('перепідключення посеред відкриття з тим самим знімком: відкриття одразу кінцеве', async ({ browser }) => {
  const { ctx, page } = await fixture(browser, 1440, 900);
  await revealBlue(page);
  await page.evaluate(() => { (window as unknown as W).rebase(); (window as unknown as W).redraw(); });
  await expect(page.locator('.tile.is-flip')).toHaveCount(0, { timeout: 300 });
  await expect(page.locator('.cn-fly')).toHaveCount(0, { timeout: 300 });
  await expect(page.locator('main .team--b .score__d')).toHaveText('4', { timeout: 300 });
  expect((await scores(page))[1]).toBe('4');
  expect(await shown(page, 'main .team--b .score__d')).toBe('1');
  await expect(page.locator('.cn-say')).toContainText(S.cnKey.b);
  await ctx.close();
});

test('reduced motion посеред відкриття: рахунок одразу кінцевий, очко не летить', async ({ browser }) => {
  const { ctx, page } = await fixture(browser, 1440, 900);
  await revealBlue(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('main .team--b .score__d')).toHaveText('4', { timeout: 400 });
  await expect(page.locator('.cn-fly')).toHaveCount(0);
  await expect(page.locator('.tile.is-flip')).toHaveCount(0);
  expect((await scores(page))[1]).toBe('4');
  expect(await shown(page, 'main .team--b .score__d')).toBe('1');
  await ctx.close();
});

test('ширина перемкнула дерево посеред відкриття: рахунок кінцевий, переворот не починається знову', async ({ browser }) => {
  const { ctx, page } = await fixture(browser, 1440, 900);
  await revealBlue(page);
  await page.setViewportSize({ width: 600, height: 900 });
  await expect(page.locator('main.cn-m .team--b .score__d')).toHaveText('4', { timeout: 400 });
  await expect(page.locator('.cn-fly')).toHaveCount(0);
  await expect(page.locator('.tile.is-flip')).toHaveCount(0);
  expect(await shown(page, 'main.cn-m .team--b .score__d')).toBe('1');
  await ctx.close();
});

// Рев’ю PR #32: той, хто підказує, не на зв’язку тримає місце за собою (сервер відмовив би SEAT_TAKEN), тож «Підказувати» на нього
// не пропонуємо; чого бракує, каже кнопка запуску
test('підготовка, той, хто підказує, не на зв’язку: «Підказувати» на зайняте місце немає', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/src/games/codenames/fixture.html?f=lobby-capt-away`);
  await page.waitForSelector('main.launch');
  await expect(page.getByRole('button', { name: S.cnBeCaptain, exact: true })).toHaveCount(0);
  await expect(page.locator('.place--free')).toHaveCount(0);
  await expect(page.locator('.lob-dock .btn--primary')).toBeDisabled();
  await expect(page.locator('.lob-dock .btn--primary')).toHaveText(S.cnNeedCaptain);
  await expect(page.locator('main.launch .place', { hasText: 'Оля' })).toContainText(S.away);
  await ctx.close();
});

// Хвости #24: відкриття, що закінчило хід, передає його, лише коли плитка лягла; подія відкриття для скрінрідера не губиться,
// коли за переворот прийшла нова підказка. Стенд передає хід тим самим знімком, що й відкриття чужої чи нейтральної плитки
/** Що видно про хід: чип і колір смуги, рейка, рух передачі, хто підказує, слово підказки, кнопки ходу, композер і оголошення. */
const turnState = () => {
  const strip = document.querySelector(':is(.clue,.m-clue)')!;
  return {
    flip: !!document.querySelector('.tile.is-flip'),
    chip: document.querySelector('main .turn')!.textContent,
    strip: (strip.className.match(/\bis-[ab]\b/) ?? [''])[0],
    rail: [...document.querySelectorAll('main .team.is-turn')].map((x) => (x.className.match(/\bteam--[ab]\b/) ?? [''])[0]),
    pass: document.querySelector('main')!.classList.contains('is-pass'),
    from: strip.querySelector('.clue__from')?.textContent ?? '',
    word: strip.querySelector('.clue__word')?.textContent ?? '',
    end: [...document.querySelectorAll('button')].some((b) => b.textContent === 'Завершити хід'),
    composer: !!document.querySelector('.cmp__word'),
    say: document.querySelector('.cn-say')!.textContent,
  };
};
type Turn = ReturnType<typeof turnState>;
/** then (код сторінки, напр. «window.give(…)») за 120 мс після start, далі кадр і замір: переворот ще йде. */
const midFlip = (page: Page, start: string, then = '') => page.evaluate(async ([start, then, state]) => {
  new Function(start)();
  await new Promise((r) => setTimeout(r, 120));
  new Function(then)();
  await new Promise((r) => requestAnimationFrame(r));
  return new Function(`return (${state})()`)() as Turn;
}, [start, then, turnState.toString()] as const);
const CLICK_REVEAL = "[...document.querySelectorAll('button.btn--primary')].find((b) => b.textContent.startsWith('Відкрити')).click()";
/** Позначити плитку й відкрити її за UI. */
async function revealMid(page: Page, card: number, then = '') {
  await page.locator(`.tile[data-i="${card}"]`).click();
  await expect(page.locator(`.tile[data-i="${card}"]`)).toHaveClass(/\bis-mine\b/);
  return midFlip(page, CLICK_REVEAL, then);
}
const NEUTRAL = 0;   // «скеля»
const missed = `${S.cnSay('Скеля', S.cnKey.n, 'Іван')}. ${S.cnTurn.a}`;

for (const [width, height] of [[1440, 900], [375, 553]] as const) {
  test(`промах: хід переходить, коли плитка лягла ${width}x${height}`, async ({ browser }) => {
    const { ctx, page } = await fixture(browser, width, height);
    const mid = await revealMid(page, NEUTRAL);
    expect(mid.flip, 'плитка ще перевертається').toBe(true);
    expect(mid, 'до кінця перевороту хід синіх').toMatchObject({ chip: S.cnTurn.b, strip: 'is-b', rail: ['team--b'], pass: false, word: 'птах', end: true, say: '' });
    expect(mid.from).toContain('Оля');
    await expect.poll(() => page.evaluate(turnState)).toMatchObject({ flip: false, chip: S.cnTurn.a, strip: 'is-a', rail: ['team--a'], word: '', end: false, say: missed });
    await expect(page.locator('main')).toHaveClass(/\bis-pass\b/);
    expect((await page.evaluate(turnState)).from).toContain('Марко');
    await ctx.close();
  });
}

test('промах під reduced motion: хід переходить одразу', async ({ browser }) => {
  const { ctx, page } = await fixture(browser, 1440, 900);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const mid = await revealMid(page, NEUTRAL);
  expect(mid).toMatchObject({ flip: false, chip: S.cnTurn.a, strip: 'is-a', rail: ['team--a'], pass: false, say: missed });
  await ctx.close();
});

test('композер того, хто підказує далі, з’являється, коли плитка лягла, і надсилає', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/src/games/codenames/fixture.html?f=guess-rival`);
  await page.waitForSelector('.tile');
  const mid = await midFlip(page, `window.reveal(${NEUTRAL})`);
  expect(mid).toMatchObject({ flip: true, chip: S.cnTurn.b, composer: false });
  const input = page.locator('.cmp__word');
  await expect(input).toBeVisible();
  expect((await page.evaluate(turnState)).chip).toBe(S.cnTurn.a);
  await input.fill('море');
  await page.locator('.tile[data-i="4"]').click();
  await page.locator('button', { hasText: S.cnSend }).click();
  await expect(page.locator('.clue__word')).toHaveText('море');
  await ctx.close();
});

/** Стенд guess-rival (після промаху синіх хід того, хто підказує в помаранчевих), де кожна вібрація пам’ятає, чи плитка ще перевертається. */
async function rival(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'vibrate', { configurable: true, value: () => {
      const w = window as { buzz?: boolean[] };
      (w.buzz ??= []).push(!!document.querySelector('.tile.is-flip'));
      return true;
    } });
  });
  const page = await ctx.newPage();
  await page.goto(`${base}/src/games/codenames/fixture.html?f=guess-rival`);
  await page.waitForSelector('.tile');
  const signal = () => page.evaluate(() => ({ flip: !!document.querySelector('.tile.is-flip'), call: !!document.querySelector('.is-call'), buzz: (window as { buzz?: boolean[] }).buzz ?? [] }));
  return { ctx, page, signal };
}
/** Вкладка схована чи видна (код сторінки): document.hidden і visibilityState з подією, як при перемиканні вкладок. */
const HIDE = (h: boolean) => `Object.defineProperty(document, 'hidden', { configurable: true, get: () => ${h} });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => '${h ? 'hidden' : 'visible'}' });
  document.dispatchEvent(new Event('visibilitychange'));`;

test('промах: вібрація й світіння того, хто підказує далі, чекають, доки плитка ляже', async ({ browser }) => {
  const { ctx, page, signal } = await rival(browser);
  expect((await midFlip(page, `window.reveal(${NEUTRAL})`)).flip, 'плитка ще перевертається').toBe(true);
  const mid = await signal();
  if (mid.flip) expect(mid, 'до кінця перевороту тихо').toMatchObject({ call: false, buzz: [] });
  await expect.poll(async () => (await signal()).buzz).toEqual([false]);
  await expect(page.locator('.is-call')).toHaveCount(1);
  await ctx.close();
});

test('промах у прихованій вкладці: вібрація одразу, а світіння після повернення чекає, доки плитка ляже', async ({ browser }) => {
  const { ctx, page, signal } = await rival(browser);
  expect((await midFlip(page, `${HIDE(true)} window.reveal(${NEUTRAL})`, HIDE(false))).flip, 'плитка ще перевертається').toBe(true);
  const mid = await signal();
  if (mid.flip) expect(mid, 'вкладка видна, плитка ще перевертається').toMatchObject({ call: false, buzz: [true] });
  await expect(page.locator('.is-call')).toHaveCount(1);
  expect((await signal()).buzz, 'другої вібрації немає').toEqual([true]);
  await ctx.close();
});

test('свою плитку відкрито: на час перевороту натиск на плитку й E не діють', async ({ browser }) => {
  const { ctx, page } = await fixture(browser, 1440, 900);
  const sent: string[] = [];
  page.on('console', async (m) => { if (m.text().startsWith('send')) sent.push((await m.args()[1]?.jsonValue())?.type); });
  const mid = await revealMid(page, 2, `
    document.querySelector('.tile[data-i="4"]').click();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', code: 'KeyE' }));`);
  expect(mid).toMatchObject({ flip: true, chip: S.cnTurn.b, end: true });
  await expect(page.locator('.tile.is-flip')).toHaveCount(0);
  await page.waitForTimeout(200);
  expect(sent, 'лише позначка й відкриття').toEqual(['mark', 'reveal']);
  await expect(page.locator('.tile[data-i="4"]')).not.toHaveClass(/\bis-mine\b/);
  expect((await page.evaluate(turnState)).chip).toBe(S.cnTurn.b);
  // плитка лягла: дошка й E знову діють
  await page.locator('.tile[data-i="4"]').click();
  await expect(page.locator('.tile[data-i="4"]')).toHaveClass(/\bis-mine\b/);
  await page.keyboard.press('e');
  await expect.poll(() => sent).toEqual(['mark', 'reveal', 'mark', 'endTurn']);
  await ctx.close();
});

test('нова підказка посеред перевороту: відкриття й хід оголошено, коли плитка лягла', async ({ browser }) => {
  const { ctx, page } = await fixture(browser, 1440, 900);
  const mid = await revealMid(page, NEUTRAL, "window.give('море', 2)");
  expect(mid).toMatchObject({ flip: true, say: '', chip: S.cnTurn.b, word: 'птах' });
  await expect(page.locator('.cn-say')).toHaveText(missed);
  await expect(page.locator('.clue__word')).toHaveText('море');
  // наступний знімок знову з хвоста логу: нова підказка подій для скрінрідера не має
  await page.evaluate(() => (window as unknown as W).give('ліс', 1));
  await expect(page.locator('.cn-say')).toHaveText('');
  await ctx.close();
});

test('свою плитку відкрили, хід завершили й дали підказку посеред перевороту: оголошення не губиться', async ({ browser }) => {
  const { ctx, page } = await fixture(browser, 1440, 900);
  const mid = await revealMid(page, 2, "window.pass(); window.give('море', 2)");
  expect(mid).toMatchObject({ flip: true, say: '' });
  await expect(page.locator('.cn-say')).toHaveText(`${S.cnSay('Хмара', S.cnKey.b, 'Іван')}. ${S.cnTurn.a}`);
  await expect(page.locator('.clue__word')).toHaveText('море');
  await ctx.close();
});

// Стіл не видає раніше за картку (v7): доки плитка не лягла, усе, крім неї, таке саме, як до відкриття, хоч би що під нею було
const tableau = (skip: number) => {
  const box = (e: Element | null) => { const r = e?.getBoundingClientRect(); return r && [r.left, r.top, r.width, r.height].map(Math.round).join(); };
  const strip = document.querySelector(':is(.clue,.m-clue)')!;
  return {
    phase: document.querySelector<HTMLElement>('main')!.dataset.phase, chip: document.querySelector('main .turn')?.textContent, res: !!document.querySelector('.res'),
    strip: [strip.className, strip.textContent, box(strip)], buttons: [...document.querySelectorAll(':is(.foot,.cn-acts) button')].map((b) => [b.textContent, b.classList.contains('is-off'), box(b)]),
    teams: [...document.querySelectorAll('main .team')].map((t) => [t.className, t.querySelector('.score__d')?.textContent ?? '']), board: box(document.querySelector('.cn-board')),
    tiles: [...document.querySelectorAll<HTMLElement>('.cn-board .tile')].flatMap((t, i) => (i === skip ? [] : [[t.className.replace(' is-last', ''), t.getAttribute('aria-label'), box(t), getComputedStyle(t).color, getComputedStyle(t, '::after').backgroundColor]])),
  };
};
for (const [width, height] of [[1440, 900], [390, 844]] as const) {
  test(`доки плитка не лягла, решта столу як до відкриття: своя, чужа, нейтральна, чорна, остання ${width}x${height}`, async ({ browser }) => {
    for (const how of [2, 4, NEUTRAL, 'win', 'black'] as const) {
      const { ctx, page } = await fixture(browser, width, height);
      await page.evaluate(() => document.fonts.ready);
      const card = typeof how === 'number' ? how : -1;
      if (card >= 0) {
        await page.locator(`.tile[data-i="${card}"]`).click();
        await expect(page.locator(`.tile[data-i="${card}"]`)).toHaveClass(/\bis-mine\b/);
        await page.waitForTimeout(450);   // чип долетів
      }
      const r = await page.evaluate(async ([card, how, code]) => {
        const look = new Function(`return ${code}`)() as (i: number) => unknown, w = window as unknown as { win: (b?: boolean) => void };
        const all = [...Array(25).keys()].map(look);
        if (card >= 0) (document.querySelector('.cn-rev') as HTMLElement).click(); else w.win(how === 'black');
        await new Promise((r) => setTimeout(r, 300));
        const i = Number(document.querySelector<HTMLElement>('.tile.is-flip')?.dataset.i ?? -1);
        return { i, before: all[i], mid: look(i) };
      }, [card, String(how), tableau.toString()] as const);
      expect(r.i, `${how}: плитка в повітрі`).toBeGreaterThanOrEqual(0);
      expect(r.mid, String(how)).toEqual(r.before);
      // чорна й остання: і коли лягла, до хвилі ключа поле тієї самої величини, підсумків ще немає
      if (card < 0) {
        const board = () => page.locator('.cn-board').evaluate((b) => [b.clientWidth, b.clientHeight].join());
        const size = await board();
        // у першому ж кадрі після посадки, на сторінці: опитування Playwright могло б прийти вже після хвилі
        expect(await page.evaluate(() => new Promise((ok) => requestAnimationFrame(function down() {
          if (document.querySelector('.tile.is-flip')) return requestAnimationFrame(down);
          ok([document.querySelector<HTMLElement>('main')!.dataset.phase, !!document.querySelector('.res')]);
        })))).toEqual(['play', false]);
        await expect(page.locator('dialog.res[open]')).toBeVisible();
        await expect(page.locator('.res')).not.toHaveClass(/\bis-live\b/, { timeout: 6000 });
        expect(await board(), 'поле не міняє розміру').toBe(size);
      }
      await ctx.close();
    }
  });
}


// Удвох те саме, і ще суворіше: в обох свій ключ, тож з-під однакового лиця стіл відповідає агентом, нейтральною, чорною чи останнім
// агентом. До ребра однакове геть усе, і сама плитка: класи тут уже різні, тож дивимось на те, що видно (piece). Рахунок, ходи,
// мітки й кнопки чекають посадки, спільної для всіх
const piece = (i: number) => {
  const t = document.querySelectorAll<HTMLElement>('.cn-board .tile')[i], css = (e: Element, p: string | null, ks: string[]) => { const s = getComputedStyle(e, p) as unknown as Record<string, string>; return ks.map((k) => s[k]).join('|'); };
  return [css(t, null, ['color', 'padding', 'opacity', 'outlineColor', 'outlineStyle']), css(t, '::after', ['backgroundColor', 'inset', 'boxShadow', 'outlineColor']), css(t, '::before', ['display', 'opacity', 'inset']), t.getAttribute('aria-label')!.replace(/^[^,]*/, ''),
    [...t.querySelectorAll('.k-mark')].filter((m) => getComputedStyle(m).opacity !== '0').map((m) => [m.className, css(m, null, ['color', 'left', 'top'])]), t.querySelectorAll('.av,.tile__pin,.duo-by').length,
    t.getAnimations({ subtree: true }).map((a) => [(a as CSSAnimation).animationName ?? '', a.effect!.getComputedTiming().duration]).sort()];
};
for (const [width, height] of [[1440, 900], [390, 844]] as const) {
  test(`удвох замах однаковий: агент, нейтральна, чорна, остання ${width}x${height}`, async ({ browser }) => {
    // own: чим плитка є в моєму ключі. Лице до ребра міняється від нього, а від відповіді столу (k) ні
    const airs: Record<string, unknown[]> = { n: [], b: [], x: [] };
    for (const [own, k, f] of [['n', 'b', 'duo-guess'], ['n', 'n', 'duo-guess'], ['n', 'x', 'duo-guess'], ['n', 'b', 'duo-last'], ['b', 'b', 'duo-guess'], ['b', 'n', 'duo-guess'], ['b', 'x', 'duo-guess'], ['x', 'b', 'duo-guess'], ['x', 'n', 'duo-guess'], ['x', 'x', 'duo-guess']] as const) {
      const { ctx, page } = await fixture(browser, width, height, f);
      await page.evaluate(() => document.fonts.ready);
      const card = await page.evaluate(([k, own]) => (window as unknown as { duoCard: (k: string, own: string) => number }).duoCard(k, own), [k, own]);
      expect(card).toBeGreaterThanOrEqual(0);
      await page.locator(`.tile[data-i="${card}"]`).click();
      await expect(page.locator(`.tile[data-i="${card}"]`)).toHaveClass(/\bis-mine\b/);
      await page.waitForTimeout(450);
      const r = await page.evaluate(async ([card, look, piece]) => {
        const all = new Function(`return ${look}`)() as (i: number) => Record<string, unknown>, one = new Function(`return ${piece}`)() as (i: number) => unknown;
        const pips = () => [document.querySelectorAll('.duo-pips .is-on').length, document.querySelector('.score__d')!.textContent, document.querySelectorAll('.duo-no').length, !!document.querySelector('.res')];
        const before = [all(card), pips()];
        (document.querySelector('.cn-rev') as HTMLElement).click();
        // годинник анімацій, а не стіна: завмерли на 200 мс замаху (ребро на 278)
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const held = document.querySelector('.cn-board')!.getAnimations({ subtree: true });
        for (const a of held) { a.pause(); a.currentTime = 200; }
        await new Promise((r) => setTimeout(r, 200));   // кнопка відтиснулась
        const mid = [all(card), pips()], air = one(card);
        for (const a of held) a.play();
        return { before, mid, air };
      }, [card, tableau.toString(), piece.toString()] as const);
      expect(r.mid, `${f} ${own} ${k}`).toEqual(r.before);
      airs[own].push(r.air);
      if (own === 'n' && k === 'n') {
        // нейтральна лежить відкритою, далі закривається з фішкою того, хто пробував; хід передано вже з посадкою
        await expect(page.locator(`.tile[data-i="${card}"].is-n`)).toBeVisible();
        await expect(page.locator(`.tile[data-i="${card}"] .duo-no .av`)).toHaveCount(1);
        await expect(page.locator('.duo-pips .is-on')).toHaveCount(5);
      }
      if (f === 'duo-last') {
        // перемога: п’ятнадцять плиток кольорами двох, кожна зі знаком того, хто її знайшов; рух нічого по собі не лишає
        await expect(page.locator('dialog.res[open]')).toBeVisible();
        await expect(page.locator('.cn-board .tile.is-by .duo-by')).toHaveCount(15);
        await expect(page.locator('.cn-board .tile[data-plain]')).toHaveCount(0);
        expect(new Set(await page.$$eval('.tile.is-by', (ts) => ts.map((t) => getComputedStyle(t, '::after').backgroundColor))).size).toBe(2);
      }
      await ctx.close();
    }
    for (const own in airs) for (const a of airs[own]) expect(a, own).toEqual(airs[own][0]);
    expect(airs.b[0]).not.toEqual(airs.n[0]);   // порівнюємо справді видне: свій агент і до ребра синій
  });
}

// Фінал над дошкою (UX PR 10): відкриття, що закінчило партію, перевертає плитку, ключ невідкритих плиток проявляється хвилею
// по діагоналі (--d = рядок + стовпчик), аркуш підсумків виїжджає; reduced motion і перший знімок після перепідключення без руху
for (const mode of ['live', 'reduce', 'rebase'] as const) {
  test(`кінець партії: ключ хвилею, аркуш над дошкою (${mode})`, async ({ browser }) => {
    const { ctx, page } = await fixture(browser, 1440, 900);
    if (mode === 'reduce') await page.emulateMedia({ reducedMotion: 'reduce' });
    const shut = await page.$$eval('.cn-board .tile', (ts) => ts.flatMap((t, i) => (/\b(?:k|is)-[abnx]\b/.test(t.className) ? [] : [i])));
    await page.evaluate((m) => {
      const w = window as unknown as W & { win: () => void };
      if (m === 'rebase') w.rebase();
      w.win();
    }, mode);
    // доки вирішальна плитка летить, підсумків і ключа ще немає
    const mid = await page.evaluate(() => ({ flip: document.querySelectorAll('.cn-board .tile.is-flip').length, res: !!document.querySelector('.res'), phase: document.querySelector<HTMLElement>('main')!.dataset.phase }));
    expect(mid).toEqual(mode === 'live' ? { flip: 1, res: false, phase: 'play' } : { flip: 0, res: true, phase: 'over' });
    await expect(page.locator('dialog.res[open]')).toBeVisible();
    const r = await page.evaluate(() => ({
      last: Number(document.querySelector<HTMLElement>('.cn-board .tile.is-last')!.dataset.i),
      wave: [...document.querySelectorAll<HTMLElement>('.cn-board .tile.is-wave')].map((t) => [Number(t.dataset.i), Number(t.style.getPropertyValue('--d'))]),
      res: document.querySelector('.res')!.className,
      keyed: document.querySelectorAll('.cn-board .tile[class*="k-"]').length,
    }));
    expect(r.keyed, 'ключ невідкритих у кожного').toBe(shut.length - 1);
    if (mode === 'live') {
      expect(r.wave.map(([i]) => i)).toEqual(shut.filter((i) => i !== r.last));
      for (const [i, d] of r.wave) expect(d, `плитка ${i}`).toBe(Math.floor(i / 5) + (i % 5));
      expect(r.res).toMatch(/\bis-live\b.*\bis-rise\b/);
      // рух скінчився: класів руху немає, кінцевий стан той самий
      await expect(page.locator('.cn-board .tile.is-wave')).toHaveCount(0, { timeout: 5000 });
      await expect(page.locator('.res')).not.toHaveClass(/\bis-live\b/);
    } else {
      expect(r.wave).toEqual([]);
      expect(r.res).not.toMatch(/\bis-(?:live|rise)\b/);
    }
    await expect(page.locator('#cn-res')).toBeFocused();
    await ctx.close();
  });
}
