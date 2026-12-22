// Повна партія Змовника через UI: 5 контекстів (телефони й десктоп), справжній сервер і сокети, колода заглушок поза продом.
// Кімната, вибір гри, лобі, коротка партія до підсумків. Що перевіряється з DOM кожної сторінки: слово бачать лише ведучий і детективи,
// конверт однаковий у всіх ролей, чужі картки до обговорення лежать сорочкою, голоси приховані до вердикту, штамп на змовнику.
// Окремо 8 гравців: на 375 без горизонтального скролу, на 1440 і 1024 без вертикального. Знімки: E2E_SHOTS=<тека> (390, 1024, 1440).
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from '../../src/server/main.ts';
import { closeContexts } from './support.ts';

test.afterEach(closeContexts);

if (process.env.NODE_TEST_CONTEXT) process.exit(0);

const SHOTS = process.env.E2E_SHOTS;
const SIZES = [[390, 844], [1024, 768], [1440, 900]] as const;
type P = { name: string; ctx: BrowserContext; page: Page };

/** Знімок кроку. Мобільний контекст знімається лише у своєму розмірі: зміна в’юпорту телефону до 1440 і назад лишає ширшу розкладку. */
async function shot(p: P, name: string, sizes: readonly (readonly [number, number])[] = SIZES) {
  if (!SHOTS) return;
  const was = p.page.viewportSize()!;
  // телефон: лише видиме, без зміни в’юпорту (fullPage і setViewportSize у мобільному контексті лишають ширшу розкладку)
  if (was.width < 768) {
    await p.page.waitForTimeout(300);
    return void await p.page.screenshot({ path: join(SHOTS, `dc-${name}-${was.width}.png`), scale: 'css', animations: 'disabled' });
  }
  for (const [width, height] of sizes) {
    await p.page.setViewportSize({ width, height });
    await p.page.evaluate(() => document.fonts.ready);
    await p.page.waitForTimeout(300);
    await p.page.screenshot({ path: join(SHOTS, `dc-${name}-${width}.png`), scale: 'css', animations: 'disabled' });
  }
  await p.page.setViewportSize(was);
}

/** Той самий крок з телефону (390) і з десктопу (1024, 1440). */
async function shotsOf(all: P[], name: string) {
  const phone = all.find((p) => p.page.viewportSize()!.width < 768), desk = all.find((p) => p.page.viewportSize()!.width >= 1024);
  if (phone) await shot(phone, name);
  if (desk) await shot(desk, name, SIZES.filter(([w]) => w >= 1024));
}

/** Знімок рівно того, що видно у в’юпорті (без fullPage): згин, липка смуга й док на своїх місцях. */
async function view(p: P, name: string) {
  if (!SHOTS) return;
  await p.page.waitForTimeout(500);
  await p.page.screenshot({ path: join(SHOTS, `dc-${name}-view-${p.page.viewportSize()!.width}.png`), scale: 'css', animations: 'disabled' });
}

/** Помилки сторінок (pageerror і console.error): партія має пройти без жодної. */
const errors: string[] = [];

async function player(browser: Browser, name: string, width: number): Promise<P> {
  const phone = width < 768;
  const ctx = await browser.newContext(phone ? { viewport: { width, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width, height: width < 1440 ? 768 : 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
  return { name, ctx, page };
}
/** Ширина сторінки не більша за екран (на телефоні innerWidth росте разом із вмістом, тож порівнюємо з розміром в’юпорту). */
const noSideScroll = async (p: P) => (await p.page.evaluate(() => document.documentElement.scrollWidth)) <= p.page.viewportSize()!.width;
/** Що вилазить за край в’юпорту (для повідомлення тесту). */
const wide = (p: P) => p.page.evaluate((w) => `${document.documentElement.scrollWidth} ${scrollX} ` + [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right + scrollX > w + 1 && !e.closest('.dc-hand__row')).slice(0, 6)
  .map((e) => `${e.tagName}.${e.className}:${Math.round(e.getBoundingClientRect().right + scrollX)}`).join(' '), p.page.viewportSize()!.width);
const phase = (p: P) => p.page.locator('main.dc').getAttribute('data-phase');
const role = (p: P) => p.page.locator('main.dc-play').getAttribute('data-role');
const html = (p: P) => p.page.evaluate(() => document.documentElement.outerHTML.toLocaleLowerCase('uk'));

/** Кімната на n гравців зі Змовником: той, хто керує, створює й обирає гру, решта входить посиланням. */
/** Десктоп (від 1024): партія у вікні без вертикального скролу, рука й головна дія видно цілком. */
/** Десктоп: на кожному кадрі найбільший вихід сторінки за низ вікна (перельоти й входи карток між замірами теж рахуються). */
async function watch(all: P[]) {
  for (const p of all) {
    if (p.page.viewportSize()!.width < 1024) continue;
    await p.page.evaluate(() => {
      const w = window as { over?: number };
      w.over = 0;
      const tick = () => { w.over = Math.max(w.over!, document.documentElement.scrollHeight - innerHeight); requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
  }
}
const overOf = (p: P, reset = false) => p.page.evaluate(async (reset) => {
  const w = window as { over?: number };
  if (reset) await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const o = w.over ?? 0;
  if (reset) w.over = 0;
  return o;
}, reset);

async function fits(all: P[], label: string, more: readonly (readonly [number, number])[] = []) {
  for (const p of all) {
    const was = p.page.viewportSize()!;
    if (was.width < 1024) continue;
    expect(await overOf(p), `${p.name} ${was.width}×${was.height}, ${label}: і між замірами жоден кадр не виходив за низ вікна`).toBeLessThanOrEqual(0);
    for (const [width, height] of [[was.width, was.height] as const, ...more]) {
      await p.page.setViewportSize({ width, height });
      const m = await p.page.evaluate(async () => {
        // аркуш підсумків наживо виїжджає після вироку (useEnding): міряємо, коли рух скінчився
        await Promise.all(document.getAnimations().filter((a) => Number.isFinite(Number(a.effect?.getComputedTiming().endTime))).map((a) => a.finished.catch(() => null)));
        const bottom = (q: string) => [...document.querySelectorAll(q)].reduce((b, e) => Math.max(b, e.getBoundingClientRect().bottom), 0);
        return { sh: document.documentElement.scrollHeight, ih: innerHeight, hand: bottom('.dc-hand .dc-card'), act: bottom('.dc-act .btn, .res__cta .btn, .res__cta .hold') };
      });
      const at = `${p.name} ${width}×${height}, ${label}`;
      expect(m.sh, `${at}: без вертикального скролу`).toBeLessThanOrEqual(m.ih);
      expect(m.hand, `${at}: рука у вікні`).toBeLessThanOrEqual(m.ih);
      expect(m.act, `${at}: дія у вікні`).toBeLessThanOrEqual(m.ih);
    }
    await p.page.setViewportSize(was);
    await overOf(p, true);
  }
}

async function room(browser: Browser, names: [string, number][], base: string): Promise<P[]> {
  const [[hn, hw], ...rest] = names;
  const host = await player(browser, hn, hw);
  await host.page.goto(base + '/');
  await host.page.fill('#nick', hn);
  await host.page.getByRole('button', { name: 'Створити кімнату' }).click();
  await host.page.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
  const url = host.page.url(), id = url.split('/').at(-1)!;
  const st = await host.page.evaluate(async (rid) => (await fetch(`/api/rooms/${rid}/pick`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ game: 'detective' }) })).status, id);
  expect(st).toBeLessThan(300);
  await expect(host.page.locator('main.dc-lobby')).toBeVisible();
  const all = [host];
  const colors = ['Корал', 'Небо', 'М’ята', 'Сонце', 'Корал', 'Небо', 'М’ята'];
  for (const [i, [name, w]] of rest.entries()) {
    const g = await player(browser, name, w);
    all.push(g);
    await g.page.goto(url);
    await g.page.fill('#nick', name);
    await g.page.getByRole('button', { name: colors[i] }).first().click();
    await g.page.getByRole('button', { name: 'Увійти' }).click();
    await expect(g.page.locator('main.dc-lobby')).toBeVisible();
  }
  for (const p of all) await expect(p.page.locator('.seat.pp')).toHaveCount(all.length);
  return all;
}

/** Сторінка, на якій зараз хід (за рядком стану). */
async function turnOf(all: P[], text: RegExp): Promise<P> {
  let found: P | undefined;
  await expect.poll(async () => {
    for (const p of all) if (await p.page.locator('.dc-say').filter({ hasText: text }).count()) { found = p; return true; }
    return false;
  }).toBe(true);
  return found!;
}

/** Утримати конверт і прочитати картку всередині: слово й роль. */
async function peek(p: P, shotName?: string): Promise<[string, string]> {
  const b = p.page.locator('main .dc-env__btn');
  await b.scrollIntoViewIfNeeded();
  const box = (await b.boundingBox())!;
  await p.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await p.page.mouse.down();
  await expect(p.page.locator('.dc-env__w')).toBeVisible();
  const out: [string, string] = [await p.page.locator('.dc-env__w').innerText(), await p.page.locator('.dc-env__r').innerText()];
  if (shotName) await view(p, shotName);
  await p.page.mouse.up();
  await expect(p.page.locator('.dc-env__w')).toHaveCount(0);
  return out;
}

const WORDS = ['Маяк', 'Туман', 'Відлуння', 'Пором', 'Кавун', 'Шепіт', 'Компас', 'Ліхтар'];

/** Один раунд: слово, коло за колом, обговорення, таємне голосування, вердикт. Повертає ведучого й змовника. */
async function round(all: P[], ri: number, shots: boolean) {
  const word = WORDS[ri % WORDS.length];
  const ap = await turnOf(all, /Твій хід: слово/);
  // поки ведучий думає, на його плиті лежить по конверту кожному, крім нього; однакові в усіх (хто змовник, ще ніхто не знає)
  if (ri === 0) for (const p of all) {
    await expect(p.page.locator('.dc-lets .dc-let')).toHaveCount(all.length - 1);
    const looks = await p.page.locator('.dc-lets .dc-let').evaluateAll((els) => els.map((e) => [e.className, e.childElementCount, (e as HTMLElement).offsetWidth, (e as HTMLElement).offsetHeight, getComputedStyle(e).backgroundColor].join('|')));
    expect(new Set(looks).size, `${p.name}: конверти однакові`).toBe(1);
  }
  // ведучий: картка з руки, слово, «Роздати конверти»
  await ap.page.locator('.dc-hand button.dc-hand__pick').first().click();
  await ap.page.locator('.dc-compose__f').fill(word);
  if (shots) await shot(ap, 'word-ap');
  await ap.page.getByRole('button', { name: 'Роздати конверти' }).click();
  for (const p of all) await expect.poll(() => phase(p)).toBe('play');
  await fits(all, 'хід');

  // ролі й слово лише з DOM кожної сторінки; конверт закритий однаковий у всіх
  const roles = await Promise.all(all.map(role));
  expect(roles.filter((r) => r === 'ap')).toHaveLength(1);
  expect(roles.filter((r) => r === 'conspirator')).toHaveLength(1);
  const sx = all[roles.indexOf('conspirator')];
  // розмір залежить лише від вікна: порівнюємо сторінки в однаковому
  const envs = await Promise.all(all.map((p) => p.page.locator('main .dc-env').evaluate((e) => {
    const b = e.querySelector<HTMLElement>('.dc-env__btn')!, st = getComputedStyle(b);
    return [e.className, e.querySelectorAll('*').length, b.innerText, st.backgroundColor, st.color, innerWidth > 1023 ? 'пк' : `${b.offsetWidth}×${b.offsetHeight}`].join('|');
  })));
  expect(new Set(envs.filter((_, i) => all[i].page.viewportSize()!.width < 768)).size, 'телефони: конверт однаковий у всіх ролей').toBe(1);
  expect(new Set(envs.filter((_, i) => all[i].page.viewportSize()!.width >= 768)).size, 'десктоп: конверт однаковий у всіх ролей').toBe(1);
  for (const [i, p] of all.entries()) {
    const has = (await html(p)).includes(word.toLocaleLowerCase('uk'));
    if (roles[i] === 'conspirator') expect(has, `${p.name}: змовник не має слова в DOM`).toBe(false);
    if (ri === 0 || roles[i] !== 'ap') {
      const phone = p.page.viewportSize()!.width < 768;
      const [w, r] = await peek(p, shots && phone ? `envelope-${roles[i]}` : undefined);
      expect(w).toBe(roles[i] === 'conspirator' ? 'Слова немає' : word.toLocaleUpperCase('uk'));
      expect(r).toBe({ ap: 'Ведучий', detective: 'Детектив', conspirator: 'Змовник' }[roles[i]!]);
    }
  }
  if (shots) {
    await shot(sx, 'play-conspirator');
  }

  // коло за колом: хто ходить, бере першу картку; чужі картки до обговорення сорочкою, ведучого лицем
  let n = 0;
  while ((await phase(all[0])) === 'play') {
    const p = await turnOf(all, /^Твій хід$/);
    const before = await p.page.locator('.dc-hand .dc-card').count();
    await p.page.locator('.dc-hand button.dc-hand__pick').first().click();
    if (shots && n === 2) await shot(p, 'play-pick');
    if (shots && p.page.viewportSize()!.width < 768) await view(p, `turn-${n}`);
    await p.page.getByRole('button', { name: 'Зіграти' }).click();
    await expect(p.page.locator('.dc-say')).not.toHaveText(/^Твій хід$/);
    // остання картка кола відкриває обговорення, а там руки немає
    if ((await phase(p)) === 'play') await expect(p.page.locator('.dc-hand .dc-card')).toHaveCount(before);
    n++;
    if (n === 3) {
      for (const [i, q] of all.entries()) {
        if (roles[i] === 'ap') continue;
        // у досьє інших лише сорочки: лицем тільки свої картки
        const faces = await q.page.locator('.dc-dos:not([data-me]) .dc-card.is-face').count();
        expect(faces, `${q.name}: чужі картки сорочкою`).toBe(0);
      }
    }
    if (n > 20) throw new Error('забагато ходів');
  }
  expect(n).toBe(2 * (all.length - 1) + 1);
  for (const p of all) await expect.poll(() => phase(p)).toBe('discuss');
  // виставка: з руки вже нічого не зіграти, тож в обговоренні її немає ніде, столу дістається вся висота
  for (const p of all) await expect(p.page.locator('.dc-hand')).toHaveCount(0);
  await fits(all, 'обговорення', ri === 0 ? [[1280, 720], [1920, 1080], [1024, 768], [1440, 900]] : []);
  // обговорення: слово відкрите всім, усі картки лицем
  for (const p of all) {
    await expect(p.page.locator('.dc-word')).toContainText(word.toLocaleUpperCase('uk'));
    await expect(p.page.locator('.dc-dossier .dc-card.is-back')).toHaveCount(0);
  }
  if (shots) await shotsOf(all, 'discuss');
  await ap.page.getByRole('button', { name: 'До голосування' }).click();
  for (const p of all) await expect.poll(() => phase(p)).toBe('vote');
  await fits(all, 'голосування');

  // таємне голосування: кожен детектив обирає досьє; до кінця жодна сторінка не бачить чужих голосів
  const voters = all.filter((_, i) => roles[i] !== 'ap');
  for (const [k, v] of voters.entries()) {
    const target = v.page.locator('button.dc-dos__pick').nth(k % 2);
    await target.click();
    if (k === 0) {
      // в обраному досьє тап по картці відкриває її на весь екран і не міняє, кого звинувачуєш
      const accuse = await v.page.getByRole('button', { name: /^Звинуватити: / }).innerText();
      await v.page.locator('.dc-dos.is-chosen .dc-card__open').first().click();
      await expect(v.page.locator('dialog.dc-zoom')).toBeVisible();
      await v.page.keyboard.press('Escape');
      await expect(v.page.locator('dialog.dc-zoom')).toHaveCount(0);
      await expect(v.page.getByRole('button', { name: /^Звинуватити: / })).toHaveText(accuse);
    }
    if (shots && k === 0) await shot(v, 'vote');
    await v.page.getByRole('button', { name: /^Звинуватити: / }).click();
    if (k === voters.length - 1) break;   // останній голос одразу дає вердикт
    await expect(v.page.getByRole('button', { name: /^Твій голос: / })).toBeVisible();
    for (const q of all) expect(await q.page.locator('.dc-dos__tokens .av').count(), `${q.name}: голоси приховані`).toBeLessThanOrEqual(1);
  }
  // вердикт: штамп на змовнику в усіх, слово видно, нові очки
  for (const p of all) {
    await expect.poll(() => phase(p)).toMatch(/^(word|over)$/);
    if ((await phase(p)) === 'word') await expect(p.page.locator('.dc-v .dc-stamp')).toHaveText('У змові');
  }
  // вхід штампа й дельт (зі scale) не розсуває телефон: анімацію знову з першого кадру й міряємо
  for (const p of all) {
    if (p.page.viewportSize()!.width >= 768 || (await phase(p)) !== 'word') continue;
    const w = await p.page.evaluate(() => {
      const els = [...document.querySelectorAll<HTMLElement>('.dc-v .dc-stamp, .dc-v .dc-delta')];
      for (const e of els) e.style.animation = 'none';
      void document.body.offsetWidth;
      for (const e of els) e.style.animation = '';
      return document.documentElement.scrollWidth;
    });
    expect(w, `${p.name}: штамп вердикту в межах екрана ${await wide(p)}`).toBeLessThanOrEqual(p.page.viewportSize()!.width);
  }
  if ((await phase(all[0])) === 'word') await fits(all, 'вердикт');
  if (shots) {
    await shotsOf(all, 'verdict');
    await view(all[1], 'verdict');
  }
  return { ap, sx };
}

test('Змовник: коротка партія на 5 до підсумків, таємниці лише з DOM', async ({ browser }) => {
  test.setTimeout(300_000);
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  const srv = await start({ port: 0, dataDir: mkdtempSync(join(tmpdir(), 'korobka-e2e-dc-')) });
  const base = `http://localhost:${srv.port}`;
  let all: P[] = [];
  try {
    all = await room(browser, [['Іван', 1440], ['Оля', 390], ['Марко', 1024], ['Денис', 390], ['Ліна', 375]], base);
    const [host, olia] = all;
    await expect(olia.page.locator('.hold__t')).toHaveText('Запускає Іван');
    await expect(olia.page.getByRole('button', { name: 'Почати' })).toHaveCount(0);
    // хто встав з-за столу, сідає назад з вільного місця: «Сісти» на сторінці одне, у доці лише «Дивитися» (скрін власника 06.12:
    // «Сісти» стояло і в плитці, і в доці). Ліна сидить останньою, тож порядок за столом той самий
    const lina = all[4];
    await lina.page.locator('.dc-dock').getByRole('button', { name: 'Дивитися' }).click();
    await expect(lina.page.getByRole('button', { name: /Сісти/ })).toHaveCount(1);
    await expect(lina.page.locator('.dc-dock').getByRole('button', { name: 'Дивитися' })).toHaveCount(0);
    await lina.page.locator('button.seat--free').click();
    for (const p of all) await expect(p.page.locator('.seat.pp')).toHaveCount(5);
    await host.page.getByRole('radio', { name: 'Коротка' }).click();
    for (const p of all) await expect(p.page.locator('.dc-len__n')).toHaveText('5 раундів');
    await shot(host, 'lobby-host');
    await shot(olia, 'lobby-guest', [[390, 844]]);
    await host.page.getByRole('button', { name: 'Почати' }).click();
    for (const p of all) await expect(p.page.locator('main.dc-play')).toBeVisible();
    await watch(all);
    for (const p of all) await expect(p.page.locator('.dc-hand .dc-card')).toHaveCount(6);
    // картка руки на весь екран і назад
    await olia.page.locator('.dc-hand .dc-card').first().waitFor();

    for (let ri = 0; ri < 5; ri++) {
      await round(all, ri, ri === 0);
      if (ri === 0) {
        // перегляд картки на весь екран тапом
        const card = olia.page.locator('.dc-v .dc-card__open, .dc-dossier .dc-card__open').first();
        await card.click();
        await expect(olia.page.locator('dialog.dc-zoom')).toBeVisible();
        await shot(olia, 'zoom', [[390, 844]]);
        await olia.page.keyboard.press('Escape');
        await expect(olia.page.locator('dialog.dc-zoom')).toHaveCount(0);
      }
      for (const p of all) expect(await noSideScroll(p), `${p.name}: без горизонтального скролу ${await wide(p)}`).toBe(true);
    }
    for (const p of all) await expect.poll(() => phase(p)).toBe('over');
    await fits(all, 'підсумки', [[1280, 720], [1024, 768]]);
    for (const p of all) await expect(p.page.locator('dialog.res .res__win li, dialog.res .res__rest .who')).toHaveCount(5);
    await shotsOf(all, 'final');
    await expect(olia.page.getByRole('button', { name: 'Ще раз' })).toHaveCount(0);
    await host.page.getByRole('button', { name: 'Ще раз' }).click();
    for (const p of all) await expect.poll(() => phase(p)).toBe('word');
    expect(errors, 'помилки на сторінках').toEqual([]);
  } finally {
    for (const p of all) await p.ctx.close();
    await srv.close();
  }
});

test('Змовник: 8 гравців, на 375 без горизонтального скролу, на десктопі без вертикального', async ({ browser }) => {
  test.setTimeout(180_000);
  const srv = await start({ port: 0, dataDir: mkdtempSync(join(tmpdir(), 'korobka-e2e-dc8-')) });
  const base = `http://localhost:${srv.port}`;
  let all: P[] = [];
  try {
    all = await room(browser, ['Іван', 'Оля', 'Марко', 'Денис', 'Ліна', 'Олександра-Марія', 'Тарас', 'Ніна'].map((n) => [n, n === 'Тарас' ? 1440 : 375] as [string, number]), base);
    expect(await noSideScroll(all[0])).toBe(true);
    await all[0].page.getByRole('button', { name: 'Почати' }).click();
    await watch(all);
    const ap = await turnOf(all, /Твій хід: слово/);
    await ap.page.locator('.dc-hand button.dc-hand__pick').first().click();
    await ap.page.locator('.dc-compose__f').fill('Маяк');
    await ap.page.getByRole('button', { name: 'Роздати конверти' }).click();
    for (let i = 0; i < 4; i++) {
      const p = await turnOf(all, /^Твій хід$/);
      await p.page.locator('.dc-hand button.dc-hand__pick').first().click();
      await p.page.getByRole('button', { name: 'Зіграти' }).click();
      await expect(p.page.locator('.dc-say')).not.toHaveText(/^Твій хід$/);
    }
    for (const p of all) expect(await noSideScroll(p), `${p.name}: без горизонтального скролу`).toBe(true);
    await fits(all, '8 гравців', [[1024, 768], [1280, 720]]);
    await shot(all[1], 'eight', [[375, 812]]);
    await shot(all[6], 'eight', [[1440, 900], [1024, 768]]);
  } finally {
    for (const p of all) await p.ctx.close();
    await srv.close();
  }
});
