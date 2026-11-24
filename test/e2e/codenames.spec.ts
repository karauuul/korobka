// Повна партія Кодових імен (spec v2 етап 4): 4 контексти через UI, справжній сервер і сокети.
// Кімната, профілі, вибір гри, запуск, лобі, дві підказки, мітки й відкриття, обрив одного гравця, рестарт сервера,
// перемога, підсумки аркушем над дошкою з ключем і +1, «У кімнату» того, хто керує, перемоги в кімнаті. Ключ бачить лише сторінка того, хто підказує.
// Знімки потоку: E2E_SHOTS=<тека> npx playwright test codenames.spec (1440x900 і 390x844).
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from '../../src/server/main.ts';
import { S } from '../../src/shared/strings/index.ts';

// Голий `node --test` за замовчуванням бере все з test/**; файл для Playwright, тож раннер Node його пропускає.
if (process.env.NODE_TEST_CONTEXT) process.exit(0);

const SHOTS = process.env.E2E_SHOTS;
const SIZES = [[1440, 900], [390, 844]] as const;
const REVEALED = /\bis-[abnx]\b/;
const OFFLINE = 'Немає зв’язку';

type P = { name: string; ctx: BrowserContext; page: Page };
type Team = 'a' | 'b';

/** Той самий крок на 1440x900 і 390x844: оболонка й гра перемикаються за matchMedia, тож контекст лишається той самий. */
async function shot(p: P, name: string) {
  if (!SHOTS) return;
  const was = p.page.viewportSize()!;
  for (const [width, height] of SIZES) {
    await p.page.setViewportSize({ width, height });
    await p.page.evaluate(() => document.fonts.ready);
    await p.page.waitForTimeout(250);
    await p.page.screenshot({ path: join(SHOTS, `${name}-${width}x${height}.png`), scale: 'css', animations: 'disabled' });
  }
  await p.page.setViewportSize(was);
}

async function player(browser: Browser, name: string, phone: boolean): Promise<P> {
  const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } });
  // сигнал «твій хід» рахуємо за вібрацією: стук іде з тим самим викликом, але без жесту AudioContext мовчить
  await ctx.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'vibrate', { configurable: true, value: () => { (window as { buzz?: number }).buzz = ((window as { buzz?: number }).buzz ?? 0) + 1; return true; } });
    // переворот плитки: початок, кінець і обрив анімації cn-flip з її власним часом (elapsedTime, мс), а не часом обробки події
    const w = window as { flips?: [string, number][] };
    for (const t of ['animationstart', 'animationend', 'animationcancel']) {
      document.addEventListener(t, (e) => {
        const a = e as AnimationEvent;
        if (a.animationName === 'cn-flip') (w.flips ??= []).push([t.slice(9), Math.round(a.elapsedTime * 1000)]);
      });
    }
  });
  return { name, ctx, page: await ctx.newPage() };
}
const buzz = (p: P) => p.page.evaluate(() => (window as { buzz?: number }).buzz ?? 0);
/** Перевороти плиток на сторінці від минулого виклику: подія (start, end, cancel) і скільки мілісекунд анімація вже йшла. */
const flips = (p: P) => p.page.evaluate(() => {
  const w = window as { flips?: [string, number][] }, f = w.flips ?? [];
  w.flips = [];
  return f;
});
/** Вкладка схована чи видна: document.hidden і visibilityState з подією, як при перемиканні вкладок. */
const hide = (p: P, hidden: boolean) => p.page.evaluate((h) => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
  document.dispatchEvent(new Event('visibilitychange'));
}, hidden);
const icon = (p: P) => p.page.locator('link[rel="icon"][type="image/svg+xml"]').getAttribute('href');
const GAME_TITLE = 'коробка · Кодові імена';

const tile = (p: P, i: number) => p.page.locator('.cn-board .tile').nth(i);
/** Ключ з дошки того, хто підказує: невідкриті k-*, відкриті is-*. В інших сторінках k-* немає. */
const keys = (p: P) => p.page.$$eval('.cn-board .tile', (ts) => ts.map((t) => t.className.match(/\b(?:k|is)-([abnx])\b/)?.[1] ?? null));
const opened = (p: P) => p.page.$$eval('.cn-board .tile', (ts) => ts.filter((t) => /\bis-[abnx]\b/.test(t.className)).length);
const words = (p: P) => p.page.$$eval('.cn-board .tile__w', (ts) => ts.map((t) => (t.textContent ?? '').toLocaleLowerCase('uk')));
const seat = (p: P) => p.page.evaluate(() => ({
  team: (document.querySelector<HTMLElement>('main[data-my-team]')?.dataset.myTeam ?? null) as Team | null,
  captain: !!document.querySelector('.cn-board .tile[class*="k-"]'),
}));

/** Підказка в смузі кожного, хто не підказує: слово ціле, слово, число й «Спроби» не налазять одне на одне, без горизонтального скролу. */
async function clueFits(p: P, word: string) {
  await expect(p.page.locator('.clue__word')).toHaveText(word);
  // нова підказка падає на смугу (scale 1.15 → 1): міряємо кінцеву розкладку, коли рух смуги скінчився
  const r = await p.page.evaluate(async () => {
    await Promise.allSettled(document.querySelector('.clue, .m-clue')!.getAnimations({ subtree: true }).map((a) => a.finished));
    const w = document.querySelector<HTMLElement>('.clue__word')!;
    const [a, b, c] = [w, w.nextElementSibling!, document.querySelector('.tries')!].map((e) => e.getBoundingClientRect());
    const hit = (x: DOMRect, y: DOMRect) => x.left < y.right && y.left < x.right && x.top < y.bottom && y.top < x.bottom;
    return { cut: w.scrollWidth - w.clientWidth, hit: hit(a, b) || hit(b, c) || hit(a, c), scroll: document.documentElement.scrollWidth - innerWidth };
  });
  expect(r.cut, `слово підказки обрізане: ${p.name}`).toBeLessThanOrEqual(0);
  expect(r.hit, `слово, число й «Спроби» налазять: ${p.name}`).toBe(false);
  expect(r.scroll, 'горизонтальний скрол').toBeLessThanOrEqual(0);
}

/** Капітан задумує плитки (число дорівнює їхній кількості) і надсилає підказку, якої немає на полі. */
async function giveClue(cap: P, targets: number[], word: string, all: P[], name: string) {
  expect(await words(cap)).not.toContain(word);
  await expect(cap.page.locator('.cmp__word')).toBeVisible();   // після промаху композер з’являється, коли плитка лягла
  for (const i of targets) await tile(cap, i).click();
  await cap.page.locator('.cmp__word').fill(word);
  await expect(cap.page.locator('.cmp__num .clue__n')).toHaveText(String(targets.length));
  await shot(cap, name);
  await cap.page.locator('button.btn--primary', { hasText: /надіслати/i }).click();   // «Все одно надіслати», якщо схоже на слово поля
  await expect(cap.page.locator('.cmp__word')).toHaveCount(0);
  for (const p of all) {
    await expect(p.page.locator('.clue__word + .clue__n')).toHaveText(String(targets.length));
    await clueFits(p, word);
  }
}

/** Мітка, яку бачить той, хто підказує, далі «Відкрити СЛОВО»; плитка відкривається в усіх, хто на зв’язку. */
async function guess(g: P, cap: P, i: number, live: P[], name?: string) {
  await tile(g, i).click();
  await expect(tile(g, i)).toHaveClass(/\bis-mine\b/);
  await expect(tile(cap, i).locator('.marks .av')).toHaveCount(1);
  if (name) {
    await shot(g, name);
    await shot(cap, `${name}-captain`);
  }
  const word = (await words(g))[i].toLocaleUpperCase('uk');
  await g.page.locator('button.btn--primary', { hasText: `Відкрити ${word}` }).click();
  for (const p of live) await expect(tile(p, i)).toHaveClass(REVEALED);
  await flipped(g);
}
/** Плитка лягла: на час перевороту натиски на дошці й кнопки ходу не діють. */
const flipped = (g: P) => expect(g.page.locator('.tile.is-flip')).toHaveCount(0);

const focused = (p: P) => p.page.evaluate(() => {
  const t = document.activeElement as HTMLElement | null;
  return t?.classList.contains('tile') ? Number(t.dataset.i) : null;
});

/** Те саме з клавіатури (spec 4.10): дошка одним Tab-зупином, стрілки до плитки, Space ставить чип, Enter відкриває. */
async function guessByKeys(g: P, cap: P, i: number, live: P[]) {
  const kb = g.page.keyboard;
  await g.page.locator('main[data-game="codenames"] > h1').focus();
  for (let n = 0; n < 10 && (await focused(g)) === null; n++) await kb.press('Tab');
  let at = await focused(g);
  expect(at, 'Tab доходить до дошки').not.toBeNull();
  await kb.press('Tab');
  expect(await focused(g), 'дошка це один Tab-зупин').toBeNull();
  await kb.press('Shift+Tab');
  expect(await focused(g)).toBe(at);
  while (at! % 5 !== i % 5) { await kb.press(at! % 5 < i % 5 ? 'ArrowRight' : 'ArrowLeft'); at = await focused(g); }
  while (at !== i) { await kb.press(at! < i ? 'ArrowDown' : 'ArrowUp'); at = await focused(g); }
  await kb.press('Space');
  await expect(tile(g, i)).toHaveClass(/\bis-mine\b/);
  await expect(tile(cap, i).locator('.marks .av')).toHaveCount(1);
  await kb.press('Enter');
  for (const p of live) await expect(tile(p, i)).toHaveClass(REVEALED);
  await flipped(g);
  expect(await focused(g), 'фокус лишається на відкритій плитці').toBe(i);
}

test('Кодові імена: повна партія на 4, обрив, рестарт сервера, перемоги', async ({ browser }) => {
  test.setTimeout(180_000);
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-cn-'));
  let srv = await start({ port: 0, dataDir });
  const port = srv.port, base = `http://localhost:${port}`;
  const all: P[] = [];
  try {
    // ---------- кімната і профілі ----------
    const host = await player(browser, 'Іван', false);
    all.push(host);
    await host.page.goto(base + '/');
    await host.page.fill('#nick', 'Іван');
    await host.page.getByRole('button', { name: 'Створити' }).click();
    await host.page.waitForURL(/\/r\/\d{4}$/);
    const url = host.page.url();
    await host.page.getByRole('button', { name: 'Профіль', exact: true }).click();
    await host.page.getByRole('button', { name: 'Сонце' }).click();
    await host.page.keyboard.press('Escape');
    await expect(host.page.locator('dialog.pf')).toHaveCount(0);
    await expect(host.page.locator('.hero__cta .btn--primary')).toHaveText('Запросити');
    await shot(host, '01-room-alone');

    const guests: [string, boolean, string, string][] = [['Оля', true, 'Корал', 'Кільце'], ['Марко', false, 'Небо', 'Трикутник'], ['Денис', true, 'М’ята', 'Хрест']];
    for (const [name, phone, color, shape] of guests) {
      const g = await player(browser, name, phone);
      all.push(g);
      await g.page.goto(url);
      await expect(g.page.locator('.door__party')).toContainText('Іван');
      await g.page.fill('#nick', name);
      await g.page.getByRole('button', { name: color }).click();
      await g.page.getByRole('button', { name: shape }).click();
      if (name === 'Оля') await shot(g, '02-profile-first');
      await g.page.getByRole('button', { name: 'Увійти' }).click();
      await expect(g.page.locator('main.room')).toBeVisible();
    }
    for (const p of all) {
      if (p.page.viewportSize()!.width < 768) await expect(p.page.locator('.party .player')).toHaveCount(4);
      else await expect(p.page.locator('.capsule .member')).toHaveCount(4);
    }
    await expect(host.page.locator('.capsule .member', { hasText: 'Оля' }).locator('.av')).toHaveAttribute('data-c', '2');

    // ---------- вибір гри і запуск ----------
    const [olia, marko] = [all[1], all[2]];
    // гру без екрана й правил на сервері (Детектив клуб) не обрати (аудит F04): у виборі вона лише «скоро»
    await expect(host.page.getByRole('button', { name: /Детектив клуб/ })).toBeDisabled();
    await expect(host.page.locator('.switch.is-soon')).toContainText('скоро');
    for (const p of all) await expect(p.page.locator('.hero__title')).toContainText('Кодові');
    await expect(marko.page.locator('.hold')).toContainText('Обирає Іван');
    await shot(host, '03-room-host');
    await shot(marko, '03-room-guest');
    await host.page.getByRole('button', { name: 'Грати' }).click();
    for (const p of all) await expect(p.page.locator('main.launch')).toBeVisible();
    await expect(marko.page.getByRole('button', { name: 'Почати' })).toHaveCount(0);
    await shot(host, '04-lobby-host');
    await shot(marko, '04-lobby-guest');
    // зміна розсадки видна: картка перелітає на нове місце в усіх, око й кубки команди на місці
    const guesser = await host.page.locator('.places li[data-fly]:not(:has(.capt)):not([data-me]) .place__n').first().textContent();
    const moved = all.find((p) => p.name === guesser)!;
    // кожен кадр дивимося, чи летить картка: під навантаженням опитування могло б проґавити 650 мс
    const watch = (p: P, sel: string) => p.page.evaluate((q) => {
      const w = window as unknown as { flew: boolean };
      w.flew = false;
      const tick = () => {
        if ([...document.querySelectorAll(q)].some((e) => e.getAnimations().length > 0)) w.flew = true;
        else requestAnimationFrame(tick);
      };
      tick();
    }, sel);
    const flew = (p: P) => p.page.evaluate(() => (window as unknown as { flew: boolean }).flew);
    const flying = (p: P, sel: string) => p.page.evaluate((q) => [...document.querySelectorAll(q)].some((e) => e.getAnimations().length > 0), sel);
    // поверх переходу кімната → лобі (shared/vt.ts) картки не летять: чекаємо, доки він скінчиться в обох
    for (const p of [host, moved]) await expect(p.page.locator('html')).not.toHaveClass(/\bis-vt\b/);
    for (let i = 0; i < 2; i++) {
      await watch(moved, '[data-me]');
      await watch(host, '[data-fly]');
      await host.page.getByRole('button', { name: new RegExp(`^${guesser}: перенести до `) }).click();
      await expect.poll(() => flew(moved)).toBe(true);
      await expect.poll(() => flew(host)).toBe(true);
    }
    await expect.poll(() => flying(host, '[data-fly]')).toBe(false);
    await host.page.getByRole('button', { name: 'Почати' }).click();
    for (const p of all) await expect(p.page.locator('.cn-board .tile')).toHaveCount(25);

    // ---------- хто де сидить: лише з DOM кожної сторінки ----------
    const seats = await Promise.all(all.map(seat));
    const find = (team: Team, captain: boolean) => all[seats.findIndex((s) => s.team === team && s.captain === captain)];
    const first = (await host.page.locator('.cn-board').getAttribute('class'))!.match(/\bis-([ab])\b/)![1] as Team;
    const second: Team = first === 'a' ? 'b' : 'a';
    const [cap1, g1, cap2, g2] = [find(first, true), find(first, false), find(second, true), find(second, false)];
    expect(new Set([cap1, g1, cap2, g2]).size).toBe(4);
    await expect(cap1.page.locator('.cmp__word')).toBeVisible();
    // старт із лобі: стук лише тому, хто підказує першим (spec v1 4.7 п. 15)
    expect(await Promise.all([cap1, g1, cap2, g2].map(buzz))).toEqual([1, 0, 0, 0]);

    // ---------- хід 1: дві плитки, обрив гравця суперників, «Завершити хід» ----------
    const key1 = await keys(cap1);
    expect(key1.filter((k) => k === first)).toHaveLength(9);
    const t1 = key1.flatMap((k, i) => (k === first ? [i] : [])).slice(0, 2);
    await giveClue(cap1, t1, 'кобзар', all, '05-clue-captain');
    await flips(g1);
    await guess(g1, cap1, t1[0], all, '06-guess');
    // прод-збірка пише --d-hero як `.64s`: запобіжник перевороту не обриває його раніше, переворот іде всю тривалість
    const f1 = await flips(g1);
    expect(f1.map(([t]) => t), 'переворот без обриву').toEqual(['start', 'end']);
    expect(f1[1][1], 'переворот на всю тривалість --d-hero').toBeGreaterThanOrEqual(600);

    // обрив: сокет падає одразу, рядок зв’язку за 1.5 с, гра під inert; хід іде без нього
    await g2.ctx.setOffline(true);
    await expect(g2.page.locator('.conn')).toHaveText(OFFLINE);
    await expect(g2.page.locator('.play')).toHaveAttribute('inert', '');
    await guessByKeys(g1, cap1, t1[1], [g1, cap1, cap2]);
    await expect(tile(g2, t1[1])).not.toHaveClass(REVEALED);
    // скрінрідер чує, чия плитка: прихований текст у рядку статусу
    await expect(g1.page.locator('.cn-say')).toContainText(`: ${first === 'a' ? 'помаранчеві' : 'сині'}`);
    await shot(g2, '07-offline');
    await g2.ctx.setOffline(false);
    await expect(g2.page.locator('.conn')).toHaveText('');
    await expect(tile(g2, t1[1])).toHaveClass(REVEALED);
    await expect(g2.page.locator('.play')).not.toHaveAttribute('inert', '');

    // за час ходу 1 відгадувач g1 мав рівно один сигнал, хоч знімків з його ходом було кілька
    expect(await buzz(g1)).toBe(1);

    // прихована вкладка (spec v1 4.8): хід перейшов, мітка в заголовку й favicon; повернення у вкладку знімає їх.
    // cap2 дивиться на кімнату («← Кімната» посеред партії): екран гри демонтовано, а хід однаково його кличе
    await cap2.page.locator('.capsule__back, button.back').click();
    await expect(cap2.page.locator('main.room')).toBeVisible();
    // пігулка живої гри на місці «←» і головної дії: стан партії від гри, хвилини партії поруч
    const live = cap2.page.locator('.live--lg');
    await expect(live).toHaveText(new RegExp(`^${first === 'a' ? 'Хід помаранчевих' : 'Хід синіх'} · \\d+ хв$`));
    await expect(cap2.page.locator('.live:not(.live--lg)')).toHaveAttribute('data-tone', first);
    await hide(cap2, true);
    await hide(g2, true);
    await g1.page.keyboard.press('e');   // E: «Завершити хід» (spec 4.9)
    await expect(cap2.page).toHaveTitle('● Твій хід · коробка');
    expect(await icon(cap2)).toBe('/favicon-turn.svg');
    await expect(g2.page).toHaveTitle(GAME_TITLE);   // хід команди g2, але чекають на того, хто підказує
    expect(await buzz(cap2)).toBe(1);
    await expect(g1.page.locator('.cn-say')).toContainText(second === 'a' ? 'Хід помаранчевих' : 'Хід синіх');
    await hide(cap2, false);
    await expect(cap2.page).toHaveTitle(/^коробка \d{4}$/);
    expect(await icon(cap2)).toBe('/favicon.svg');
    // хід перейшов до команди cap2: пігулка каже, хто підказує, кольором його команди
    await expect(live).toHaveText(new RegExp(`^Підказує ${cap2.name} · \\d+ хв$`));
    await expect(live).toHaveAttribute('data-tone', second);
    await expect(live).toHaveAttribute('aria-label', new RegExp(`^Повернутися: Підказує ${cap2.name} · \\d+ хв$`));
    await cap2.page.getByRole('button', { name: 'Повернутися' }).first().click();
    await expect(cap2.page.locator('.cmp__word')).toBeVisible();
    await expect(cap2.page).toHaveTitle(GAME_TITLE);
    expect(await buzz(cap2)).toBe(1);   // повернення в гру не стукає вдруге
    await hide(g2, false);

    // ---------- хід 2: усі 8 слів, рестарт сервера посеред відгадування ----------
    const t2 = (await keys(cap2)).flatMap((k, i) => (k === second ? [i] : []));
    expect(t2).toHaveLength(8);
    // хід g2 настав, поки його не було на зв’язку: перший знімок нового сокета не стукає
    await g2.ctx.setOffline(true);
    await expect(g2.page.locator('.conn')).toHaveText(OFFLINE);
    await giveClue(cap2, t2, 'велосипедист', [], '08-clue-captain-2');   // без g2 смуга каже «Нікому відгадувати», «Спроб» немає
    // нова підказка: подій для скрінрідера немає, але останнє відкриття з ключем лишається читабельним рядком логу (рев’ю #10)
    await expect(g1.page.locator('.cn-say')).toHaveText('');
    await expect(g1.page.locator('.log')).not.toHaveAttribute('aria-hidden', 'true');
    await expect(g1.page.locator('.log')).toContainText(`, ${first === 'a' ? 'помаранчеві' : 'сині'}`);
    await g2.ctx.setOffline(false);
    await expect(g2.page.locator('.conn')).toHaveText('');
    for (const p of all) await clueFits(p, 'велосипедист');
    expect(await buzz(g2)).toBe(0);
    for (const i of t2.slice(0, 3)) await guess(g2, cap2, i, all);
    await tile(g2, t2[3]).click();   // мітка до рестарту живе в стані сесії
    await expect(tile(cap2, t2[3]).locator('.marks .av')).toHaveCount(1);

    // тихий рестарт (bye): ні «Немає зв’язку», ні тьмяної кімнати, ні «не на зв’язку», склад капсули не скорочується;
    // лише іскра в рядку зв’язку і запечатана гра, поки сокет повертається
    for (const p of all) await p.page.evaluate(() => {
      const n = () => document.querySelectorAll('.capsule .member').length;
      const seen = { offline: false, dim: false, away: 0, members: n() };
      (window as unknown as { seen: typeof seen }).seen = seen;
      new MutationObserver(() => {
        if (document.querySelector('.conn')?.textContent) seen.offline = true;
        if (document.querySelector('.is-offline')) seen.dim = true;
        seen.away = Math.max(seen.away, document.querySelectorAll('.is-away').length);
        seen.members = Math.min(seen.members, n());
      }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    });
    const before = await Promise.all(all.map((p) => p.page.evaluate(() => (window as unknown as { seen: object }).seen)));
    await srv.close();
    for (const p of all) {
      await expect(p.page.locator('.conn--wait .spark')).toBeVisible();
      await expect(p.page.locator('.play')).toHaveAttribute('inert', '');
    }
    await shot(cap2, '09-restart');
    await host.page.waitForTimeout(2500);   // заміна контейнера на проді: 2–3 с, довше за поріг звичайного обриву
    srv = await start({ port, dataDir });
    for (const [i, p] of all.entries()) {
      await expect(p.page.locator('.conn')).toBeEmpty();
      await expect(p.page.locator('.play')).not.toHaveAttribute('inert', '');
      expect(await p.page.evaluate(() => (window as unknown as { seen: object }).seen), p.name).toEqual(before[i]);
      expect(await opened(p)).toBe(5);   // 2 у першому ході, 3 у другому
    }
    await expect(tile(cap2, t2[3]).locator('.marks .av')).toHaveCount(1);
    await expect(tile(g2, t2[3])).toHaveClass(/\bis-mine\b/);
    await g2.page.locator('button.btn--primary', { hasText: 'Відкрити' }).click();
    for (const p of all) await expect(tile(p, t2[3])).toHaveClass(REVEALED);
    await flipped(g2);
    expect(await buzz(g2)).toBe(0);  // ні рестарт сервера, ні знімки того самого ходу
    const den = all[3];   // не той, хто керує, і не Оля (її вкладку перезавантажують): лишається схованою до закриття сесії
    await hide(g1, true);
    await hide(den, true);
    for (const i of t2.slice(4)) await guess(g2, cap2, i, all);

    // ---------- підсумки: перемогли ті, хто відгадав усі 8 ----------
    const winners = [cap2.name, g2.name];
    // останнє слово відкрито тим самим знімком, що й кінець: діалог підсумків описує його скрінрідеру (рев’ю #10)
    await expect(g2.page.locator('dialog.res')).toHaveAttribute('aria-describedby', 'cn-res-fin');
    await expect(g2.page.locator('#cn-res-fin')).toContainText(`: ${second === 'a' ? 'помаранчеві' : 'сині'}. ${g2.name}`);
    for (const p of all) {
      await expect(p.page.locator('.res')).toBeVisible();
      await expect(p.page.locator('.res__win li')).toHaveCount(2);
      for (const n of winners) {
        const row = p.page.locator('.res__win li', { hasText: n });
        await expect(row.locator('.delta')).toHaveText('+1');
        await expect(row.locator('.res__w')).toContainText('1');
      }
      // вирішальний хід: підказка того, хто підказує, плитка останнього відкриття й той, хто її відкрив
      const move = p.page.locator('.res__move');
      await expect(move.locator('.res__clue')).toContainText('ВЕЛОСИПЕДИСТ8');
      await expect(move.locator('.res__key')).toHaveClass(new RegExp(`\\bis-${second}\\b`));
      await expect(move.locator('.res__by')).toContainText(g2.name);
      // для скрінрідера вирішальний хід лише в описі діалогу (підказка, слово, ключ, хто відкрив), сам рядок прихований
      await expect(move).toHaveAttribute('aria-hidden', 'true');
      await expect(p.page.locator('dialog.res')).toHaveAccessibleDescription(new RegExp(`^Підказка ${cap2.name}: велосипедист 8\\. .+: ${second === 'a' ? 'помаранчеві' : 'сині'}\\. ${g2.name}$`));
      // дошка лишається під аркушем живою: ключ невідкритих плиток тепер у кожного, гра не під inert
      await expect(p.page.locator('main[data-phase="over"]')).not.toHaveAttribute('inert');
      expect((await keys(p)).every((k) => k !== null), p.name).toBe(true);
    }
    await expect(host.page.getByRole('button', { name: 'Ще раз' })).toBeVisible();
    // кінець у прихованій вкладці: мітка без стуку
    await expect(g1.page).toHaveTitle('● Кінець · коробка');
    await expect(den.page).toHaveTitle('● Кінець · коробка');
    expect(await buzz(g1)).toBe(1);
    if (g1 !== den) {
      await hide(g1, false);
      await expect(g1.page).toHaveTitle(GAME_TITLE);
    }
    await shot(host, '10-results-host');
    const guest = [olia, marko, all[3]].find((p) => winners.includes(p.name))!;
    // гість без кнопок: замість них чип з короною того, хто вирішує (spec 2.7)
    for (const p of all.filter((x) => x !== host)) {
      await expect(p.page.getByRole('button', { name: 'Ще раз' })).toHaveCount(0);
      await expect(p.page.getByRole('button', { name: 'У кімнату' })).toHaveCount(0);
      await expect(p.page.locator('.res__hold')).toHaveText(`Вирішує ${host.name}`);
    }
    await expect(host.page.locator('.res__hold')).toHaveCount(0);
    await shot(guest, '10-results-guest');

    // рестарт на підсумках: аркуш у дереві гри, тож його запечатує inert предка; атрибут і на ньому самому
    await srv.close();
    for (const p of all) await expect(p.page.locator('dialog.res')).toHaveAttribute('inert', '');
    srv = await start({ port, dataDir });
    for (const p of all) await expect(p.page.locator('dialog.res')).not.toHaveAttribute('inert');

    // регресія r2: вкладка, перезавантажена на підсумках, бачить той самий «Вечір» і ті самі +1, що всі (тепер із сервера)
    await olia.page.reload();
    await expect(olia.page.locator('.res')).toBeVisible();

    // ---------- «←» гостя лише підглядає в кімнату, «У кімнату» того, хто керує, закриває сесію для всіх ----------
    await marko.page.locator('.capsule__back, .mbar .back').click();
    await expect(marko.page.locator('.live--lg')).toHaveText(/^Підсумки · \d+ хв$/);
    await expect(host.page.locator('dialog.res[open]')).toBeVisible();   // гість лише дивиться: підсумки в решти лишаються
    await host.page.getByRole('button', { name: 'У кімнату' }).click();
    // сесію закрито: мітка «Кінець» схованої вкладки йде разом із нею
    await expect(den.page).toHaveTitle(`коробка ${url.slice(-4)}`);
    await hide(den, false);
    for (const p of all) {
      await expect(p.page.locator('main.room')).toBeVisible();
      for (const n of winners) {
        const row = p.page.locator(p.page.viewportSize()!.width < 768 ? '.party .player' : '.lb__row', { hasText: n });
        await expect(row.locator('.delta')).toHaveText('+1');
        await expect(row.locator('.lb__w, .player__w > span:last-child')).toHaveText('1');
      }
    }
    for (const p of all) await expect(p.page.locator('.live')).toHaveCount(0);
    // «Вечір»: остання партія і стрічка з однією плиткою кольору переможців
    for (const p of [host, olia]) {
      await expect(p.page.locator('.last')).toContainText('Кодові імена');
      await expect(p.page.locator('.last__m')).toHaveText(/^1 партія · \d+ хв$/);
      await expect(p.page.locator('.eve__p')).toHaveCount(1);
      await expect(p.page.locator('.eve__p')).toHaveClass(new RegExp(`\\bis-${second}\\b.*\\bis-now\\b`));
      await expect(p.page.locator('.eve__p')).toContainText('8:');
    }
    await expect(host.page.locator('.hero__cta .btn--primary')).toHaveText('Грати');
    await shot(host, '11-room-after-host');
    await shot(olia, '11-room-after-guest');

    // сервер не повернувся за 10 с: звичайне «Немає зв’язку» і тьмяна кімната
    await srv.close();
    await expect(host.page.locator('.conn--wait .spark')).toBeVisible();
    await expect(host.page.locator('.hero__cta .btn--primary')).toBeDisabled();
    await host.page.waitForTimeout(8000);
    await expect(host.page.locator('.conn')).toBeEmpty();
    await expect(host.page.locator('.conn')).toHaveText(OFFLINE, { timeout: 4000 });
    await expect(host.page.locator('.app')).toHaveClass(/\bis-offline\b/);
    srv = await start({ port, dataDir });
    await expect(host.page.locator('.conn')).toBeEmpty({ timeout: 10_000 });
  } finally {
    for (const p of all) await p.ctx.close();
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

// bye дійшов, а close-фрейм ні (напіввідкрите з’єднання): дедлайн 10 с і перепідключення йдуть від bye, а не від watchdog за 60 с.
test('рестарт: bye без close-фрейму не чекає watchdog', async ({ browser }) => {
  test.setTimeout(60_000);
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-cn-'));
  let srv = await start({ port: 0, dataDir });
  const port = srv.port;
  const p = await player(browser, 'Іван', false);
  try {
    let first = true;
    await p.page.routeWebSocket(/\/ws/, (ws) => {
      const server = ws.connectToServer();
      if (first) server.onClose(() => {});   // close сервера не доходить до сторінки
      first = false;
    });
    await p.page.goto(`http://localhost:${port}/`);
    await p.page.fill('#nick', 'Іван');
    await p.page.getByRole('button', { name: 'Створити' }).click();
    await expect(p.page.locator('main.room')).toBeVisible();
    await srv.close();
    await expect(p.page.locator('.conn--wait .spark')).toBeVisible();
    await expect(p.page.locator('.conn')).toHaveText(OFFLINE, { timeout: 12_000 });
    srv = await start({ port, dataDir });
    await expect(p.page.locator('.conn')).toBeEmpty({ timeout: 10_000 });
    await expect(p.page.locator('.capsule .member')).toHaveCount(1);
  } finally {
    await p.ctx.close();
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

// Після рестарту повернувся лише той, хто керує: показані всі четверо, але «Грати» рахує тих, хто реально сяде за стіл.
test('рестарт: кнопка запуску рахує тих, хто повернувся, а не показаних', async ({ browser }) => {
  test.setTimeout(60_000);
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-cn-'));
  let srv = await start({ port: 0, dataDir });
  const port = srv.port;
  const all: P[] = [];
  try {
    const host = await player(browser, 'Іван', false);
    all.push(host);
    await host.page.goto(`http://localhost:${port}/`);
    await host.page.fill('#nick', 'Іван');
    await host.page.getByRole('button', { name: 'Створити' }).click();
    await host.page.waitForURL(/\/r\/\d{4}$/);
    for (const name of ['Оля', 'Марко', 'Денис']) {
      const g = await player(browser, name, false);
      all.push(g);
      await g.page.goto(host.page.url());
      await g.page.fill('#nick', name);
      await g.page.getByRole('button', { name: 'Увійти' }).click();
      await expect(g.page.locator('main.room')).toBeVisible();
    }
    const play = host.page.locator('.hero__cta .btn--primary');
    await expect(play).toHaveText('Грати');
    const guests = all.slice(1);
    for (const g of guests) await g.ctx.setOffline(true);
    await srv.close();
    srv = await start({ port, dataDir });
    await expect(host.page.locator('.conn')).toBeEmpty();
    await expect(host.page.locator('.capsule .member')).toHaveCount(4);
    await expect(play).toHaveText('Запросити');   // поки за стіл можуть сісти менше за мінімум, головна дія кличе людей, а не запускає
    await expect(host.page.locator('.fit__need')).toHaveText(S.seatsNeed(3));   // «ще N» теж з тих, хто повернувся, а не з показаних
    await expect(host.page.locator('.fit .seat--need')).toHaveCount(3);
    for (const g of guests) await g.ctx.setOffline(false);
    await expect(play).toHaveText('Грати', { timeout: 10_000 });
    await expect(host.page.locator('.fit__need')).toHaveCount(0);
    await expect(play).toBeEnabled();
  } finally {
    for (const p of all) await p.ctx.close();
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

// Регресії r1 і r2 на 6 гравцях (по троє в команді): той, хто підказує активній команді, закрив вкладку, і той, хто керує,
// садить підказувати одного з двох, хто відгадує (останнього не пропонує: інакше нікому відгадувати). Далі пішов і останній,
// хто відгадує: смуга каже «Нікому відгадувати» всім, а той, хто керує, садить відгадувати когось із суперників.
// Подвійний клік по «Завершити партію» в меню корони партію не завершує; після «Ще раз» пункт знову не озброєний.
test('Кодові імена: той, хто підказує, і ті, хто відгадує, зникли; той, хто керує, садить інших і завершує партію', async ({ browser }) => {
  test.setTimeout(120_000);
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-cn-'));
  const srv = await start({ port: 0, dataDir });
  const base = `http://localhost:${srv.port}`;
  const all: P[] = [];
  try {
    const host = await player(browser, 'Іван', false);
    all.push(host);
    await host.page.goto(base + '/');
    await host.page.fill('#nick', 'Іван');
    await host.page.getByRole('button', { name: 'Створити' }).click();
    await host.page.waitForURL(/\/r\/\d{4}$/);
    for (const [name, phone] of [['Оля', true], ['Марко', false], ['Денис', false], ['Катя', false], ['Тарас', false]] as const) {
      const g = await player(browser, name, phone);
      all.push(g);
      await g.page.goto(host.page.url());
      await g.page.fill('#nick', name);
      await g.page.getByRole('button', { name: 'Увійти' }).click();
      await expect(g.page.locator('main.room')).toBeVisible();
    }
    await host.page.getByRole('button', { name: 'Грати' }).click();
    await expect(host.page.locator('main.launch')).toBeVisible();
    // той, хто керує, не підказує і сидить у команді, що не починає: інакше нікому було б показати, що він робить
    const mineCapt = host.page.getByRole('button', { name: 'Підказує Іван, змінити' });
    if (await mineCapt.count()) await mineCapt.click();
    await expect(mineCapt).toHaveCount(0);
    const lobby = () => host.page.evaluate(() => [...document.querySelectorAll('section.team')].map((s) => ({
      t: s.className.match(/team--([ab])/)![1], first: !!s.querySelector('.chip'),
      guessers: [...s.querySelectorAll('.place:not(.place--free)')].filter((p) => !p.querySelector('.capt')).map((p) => p.querySelector('.place__n')!.textContent!),
    })));
    const firstTeam = (await lobby()).find((x) => x.first)!;
    if (firstTeam.guessers.includes('Іван')) {
      const to = firstTeam.t === 'a' ? 'синіх' : 'помаранчевих', back = firstTeam.t === 'a' ? 'помаранчевих' : 'синіх';
      void to;   // макети v6: свою команду міняють кнопкою «Змінити команду» в доці лобі
      await host.page.getByRole('button', { name: S.cnSwitchTeam }).click();
      await expect.poll(async () => (await lobby()).find((x) => x.first)!.guessers.includes('Іван')).toBe(false);
      const other = (await lobby()).find((x) => !x.first)!.guessers.find((n) => n !== 'Іван')!;
      await host.page.getByRole('button', { name: `${other}: перенести до ${back}` }).click();
      await expect.poll(async () => (await lobby()).map((x) => x.guessers.length)).toEqual([2, 2]);
    }
    await host.page.getByRole('button', { name: 'Почати' }).click();
    for (const p of all) await expect(p.page.locator('.cn-board .tile')).toHaveCount(25);

    const seats = await Promise.all(all.map(seat));
    const first = (await host.page.locator('.cn-board').getAttribute('class'))!.match(/\bis-([ab])\b/)![1] as Team;
    const second: Team = first === 'a' ? 'b' : 'a';
    const cap = all[seats.findIndex((s) => s.team === first && s.captain)];
    const [sub, last] = all.filter((_, i) => seats[i].team === first && !seats[i].captain);
    const rivals = all.filter((p, i) => seats[i].team === second && !seats[i].captain && p !== host);
    expect([cap, sub, last]).not.toContain(host);
    await expect(cap.page.locator('.cmp__word')).toBeVisible();

    // той, хто підказує, зник: за 5 с grace смуга каже це всім, а той, хто керує, бачить обох, хто відгадує
    await cap.ctx.close();
    all.splice(all.indexOf(cap), 1);
    const promote = host.page.getByRole('button', { name: `${sub.name}: підказувати` });
    await expect(promote).toBeVisible({ timeout: 15_000 });
    await expect(host.page.getByRole('button', { name: `${last.name}: підказувати` })).toBeVisible();
    await expect(host.page.locator('.clue__from')).toContainText('не на зв’язку');
    await promote.click();
    await expect(sub.page.locator('.cmp__word')).toBeVisible();
    await expect(sub.page.locator('.cn-board .tile[class*="k-"]')).not.toHaveCount(0);
    await expect(host.page.locator('.cands')).toHaveCount(0);
    const t1 = (await keys(sub)).flatMap((k, i) => (k === first ? [i] : [])).slice(0, 2);
    for (const i of t1) await tile(sub, i).click();
    const onBoard = await words(sub);
    const word = ['кобзар', 'тирлимбом', 'безмежжя'].find((w) => !onBoard.includes(w))!;
    await sub.page.locator('.cmp__word').fill(word);
    await sub.page.locator('button.btn--primary', { hasText: /надіслати/i }).click();
    await expect(last.page.locator('.clue__word')).toHaveText(word);

    // пішов і останній, хто відгадує: хід стоїть, і це видно всім; той, хто керує, садить відгадувати когось із суперників
    await last.ctx.close();
    all.splice(all.indexOf(last), 1);
    for (const p of all) await expect(p.page.locator('.cn-lack')).toHaveText('Нікому відгадувати', { timeout: 15_000 });
    const rival = rivals[0];
    await host.page.getByRole('button', { name: `${rival.name}: відгадувати` }).click();
    for (const p of all) await expect(p.page.locator('.cn-lack')).toHaveCount(0);
    await expect(rival.page.locator('main[data-my-team]')).toHaveAttribute('data-my-team', first);
    await tile(rival, t1[0]).click();
    await expect(tile(rival, t1[0])).toHaveClass(/\bis-mine\b/);

    // завершити партію з меню корони: подвійний клік лише озброює пункт; підтвердження не раніше ніж за 400 мс
    const crown = host.page.getByRole('button', { name: 'Керування' });
    await crown.click();
    const menu = host.page.getByRole('dialog', { name: 'Керування' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('button', { name: 'Перемішати' })).toHaveCount(0);   // лише в лобі
    await expect(menu.getByRole('link', { name: 'Правила' })).toHaveAttribute('href', '/rules/codenames');
    const end = menu.getByRole('button', { name: /завершити/i });
    await end.dblclick();
    await host.page.waitForTimeout(600);
    await expect(host.page.locator('.res')).toHaveCount(0);
    await expect(end).toHaveText('Так, завершити');
    await end.click();
    for (const p of all) await expect(p.page.locator('.res')).toContainText('Без переможця');
    await expect(host.page.locator('dialog.res')).toHaveAttribute('open', '');
    await expect(menu).toHaveCount(0);
    // аркуш не модальний: фокус на його заголовку, далі в порядку сторінки
    await expect(host.page.locator('#cn-res')).toBeFocused();
    // у решти корони немає: це меню лише того, хто керує
    for (const p of all.filter((x) => x !== host)) await expect(p.page.getByRole('button', { name: 'Керування' })).toHaveCount(0);

    // «Ще раз»: нова партія, пункт завершення в меню знову не озброєний, один тап його тільки озброює; Escape закриває меню
    await host.page.getByRole('button', { name: 'Ще раз' }).click();
    await expect(host.page.locator('.res')).toHaveCount(0);
    await crown.click();
    await expect(menu.getByRole('button', { name: 'Завершити партію' })).toBeVisible();
    await menu.getByRole('button', { name: 'Завершити партію' }).click();
    await host.page.waitForTimeout(300);
    await expect(host.page.locator('.res')).toHaveCount(0);
    await host.page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(crown).toBeFocused();
  } finally {
    for (const p of all) await p.ctx.close();
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

// Регресія r2: на телефоні «Грати» в доці кімнати й «Почати» в доці лобі стоять на тому самому місці. Подвійний тап запускав
// гру й одразу починав партію, минаючи лобі для всіх. Тепер другий тап у перші 500 мс лобі не рахується.
test('Кодові імена: подвійний тап «Грати» на телефоні лишає всіх у лобі', async ({ browser }) => {
  test.setTimeout(60_000);
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-cn-'));
  const srv = await start({ port: 0, dataDir });
  const base = `http://localhost:${srv.port}`;
  const all: P[] = [];
  try {
    const host = await player(browser, 'Іван', true);
    all.push(host);
    await host.page.clock.install();
    await host.page.goto(base + '/');
    await host.page.fill('#nick', 'Іван');
    await host.page.getByRole('button', { name: 'Створити' }).first().click();
    await host.page.waitForURL(/\/r\/\d{4}$/);
    for (const name of ['Оля', 'Марко', 'Денис']) {
      const g = await player(browser, name, false);
      all.push(g);
      await g.page.goto(host.page.url());
      await g.page.fill('#nick', name);
      await g.page.getByRole('button', { name: 'Увійти' }).click();
      await expect(g.page.locator('main.room')).toBeVisible();
    }
    const play = host.page.locator('.dock .btn--primary');
    await expect(play).toHaveText('Грати');
    const b = (await play.boundingBox())!;
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    // годинник сторінки стоїть: «другий тап» лягає на щойно появлену «Почати» за той самий проміжок незалежно від навантаження.
    // Лінивий чанк гри React показує через таймер, тож годинник просуваємо дрібно, разом не більше 300 мс
    await host.page.clock.pauseAt(await host.page.evaluate(() => Date.now()) + 1000);
    await host.page.touchscreen.tap(x, y);
    const launch = host.page.locator('main.launch');
    for (let i = 0; i < 6 && !(await launch.isVisible()); i++) {
      await host.page.waitForTimeout(250);
      if (!(await launch.isVisible())) await host.page.clock.runFor(50);
    }
    await expect(launch).toBeVisible();
    await host.page.touchscreen.tap(x, y);
    await host.page.waitForTimeout(800);
    for (const p of all) await expect(p.page.locator('main.launch')).toBeVisible();
    await expect(host.page.locator('.cn-board')).toHaveCount(0);
    // після паузи «Почати» працює як завжди
    await host.page.clock.runFor(600);
    await host.page.touchscreen.tap(x, y);
    for (const p of all) await expect(p.page.locator('.cn-board .tile')).toHaveCount(25);
  } finally {
    for (const p of all) await p.ctx.close();
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
