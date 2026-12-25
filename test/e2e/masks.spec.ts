// Повна партія Балу масок (docs/spec-masks.md): 4 контексти через UI, справжній сервер і сокети.
// Кімната, вибір гри шевроном, короткий бал з 22:00, показ, підглядання, обмін під столом з «Міняти» і «Лишити», оголошення з
// запереченням і відкриттям, північ, підсумки з +1, «Ще раз», завершення з корони, «До кімнати». Чужих масок сторінка не бачить.
// Знімки: E2E_SHOTS=<тека> npx playwright test masks.spec (1440x900, 1024x768 і 390x844).
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from '../../src/server/main.ts';
import { S } from '../../src/shared/strings/index.ts';
import type { Mask } from '../../src/games/masks/types.ts';
import { closeContexts } from './support.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

const SHOTS = process.env.E2E_SHOTS;
type P = { name: string; ctx: BrowserContext; page: Page; id?: string };

/** Три вікна: на 1440 і 1024 сторінка без вертикального скролу; з E2E_SHOTS ще й знімок viewport. quick: лише зі знімками (у вікні заперечення час іде). */
async function shot(p: P, name: string, quick = false) {
  if (quick && !SHOTS) return;
  const was = p.page.viewportSize()!;
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844]] as const) {
    await p.page.setViewportSize({ width, height });
    await p.page.waitForTimeout(400);
    if (width >= 1024) expect(await p.page.evaluate(() => document.documentElement.scrollHeight - innerHeight), `${name} ${width}x${height}`).toBeLessThanOrEqual(0);
    if (SHOTS) await p.page.screenshot({ path: join(SHOTS, `mk-${name}-${width}x${height}.png`), scale: 'css', animations: 'disabled' });
  }
  await p.page.setViewportSize(was);
}
async function player(browser: Browser, name: string, phone: boolean): Promise<P> {
  const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => { (window as { __sfx?: string[] }).__sfx = []; });   // шпигун звуків столу (audio.ts play)
  return { name, ctx, page: await ctx.newPage() };
}
const sfx = (p: P) => p.page.evaluate(() => (window as { __sfx?: string[] }).__sfx ?? []);
/** Звуки столу без «твій хід» (knock): той іде від оболонки за чергою, а не від подій гри. */
const heard = async (p: P) => (await sfx(p)).filter((x) => x !== 'knock');
/** Маски лицем догори на столі цієї сторінки: місце → маска. */
const faces = (p: P) => p.page.$$eval('.mk-spot', (els) => Object.fromEntries(els.flatMap((e) => {
  const m = e.querySelector<HTMLElement>('.mk-spot__card .mk-card')?.dataset.m;
  return m ? [[(e as HTMLElement).dataset.spot!, m]] : [];
})));
/** Що сторінка знає про свою маску (значок на моєму місці), null якщо не знає. */
const known = async (p: P) => {
  const k = p.page.locator('.mk-spot.is-me .mk-know');
  return (await k.count()) ? await k.getAttribute('aria-label') : null;
};
const mineLabel = (m: string) => `${S.mkMine}: ${S.mkMask[m as Mask]}`;

test('Бал масок: повна партія на 4, обмін під столом, заперечення, північ, ще раз, до кімнати', async ({ browser }) => {
  test.setTimeout(240_000);
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-mk-'));
  const srv = await start({ port: 0, dataDir });
  const base = `http://localhost:${srv.port}`;
  const all: P[] = [];
  try {
    // ---------- кімната, гравці, вибір гри ----------
    const host = await player(browser, 'Іван', false);
    all.push(host);
    await host.page.goto(base + '/');
    await host.page.fill('#nick', 'Іван');
    await host.page.getByRole('button', { name: 'Створити кімнату' }).click();
    await host.page.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
    for (const [name, phone] of [['Оля', true], ['Марко', false], ['Денис', true]] as const) {
      const g = await player(browser, name, phone);
      all.push(g);
      await g.page.goto(host.page.url());
      await g.page.fill('#nick', name);
      await g.page.getByRole('button', { name: 'Увійти' }).click();
      await expect(g.page.locator('main.launch')).toBeVisible();
    }
    // шеврон біля назви лише в того, хто керує
    for (const p of all.slice(1)) await expect(p.page.locator('.gpick')).toHaveCount(0);
    await host.page.locator('.gpick').click();
    await host.page.getByRole('dialog').getByRole('button', { name: /Бал масок/ }).click();
    for (const p of all) {
      await expect(p.page.locator('main.mk-lobby')).toBeVisible();
      await expect(p.page.locator('.seat.pp')).toHaveCount(4);
    }
    // хто встав, сідає назад з вільного місця: «Сісти» на сторінці одне (скрін власника 06.12); Денис сидить останнім, порядок той самий
    const den = all[3];
    await den.page.locator('.mk-ldock').getByRole('button', { name: 'Дивитися' }).click();
    await expect(den.page.getByRole('button', { name: /Сісти/ })).toHaveCount(1);
    await den.page.locator('button.seat--free').click();
    for (const p of all) await expect(p.page.locator('.seat.pp')).toHaveCount(4);
    await expect(all[2].page.getByRole('button', { name: S.mkStart })).toHaveCount(0);
    // правила шторкою поверх лобі: сила кожної маски там, сокет живий
    await host.page.locator('.mk-lobby a[href="/rules/masks"]').click();
    const sheet = host.page.locator('dialog.rs[open]');
    await expect(sheet.locator('.rs__title')).toHaveText('Бал масок');
    await expect(sheet.locator('.rs__mt b').getByText(S.mkMask.owl, { exact: true })).toBeVisible();
    await host.page.keyboard.press('Escape');
    await expect(host.page.locator('dialog.rs')).toHaveCount(0);
    await host.page.getByRole('radio', { name: '22:00' }).click();
    await expect(all[1].page.locator('.mk-lobby .meta')).toContainText('22:00');
    await shot(host, '01-lobby-host');
    await shot(all[1], '01-lobby-guest');
    await host.page.getByRole('button', { name: S.mkStart }).click();

    // ---------- показ: усі бачать усі маски, однаково ----------
    for (const p of all) await expect(p.page.locator('main.mk[data-phase="show"]')).toBeVisible();
    await expect.poll(async () => Object.keys(await faces(host)).length).toBe(6);   // 4 гравці й 2 стільці
    const deal = await faces(host);
    for (const p of all) {
      expect(await faces(p)).toEqual(deal);
      p.id = await p.page.locator('.mk-spot.is-me').getAttribute('data-spot') ?? undefined;
    }
    expect(Object.values(deal)).toContain('lion');
    await shot(all[1], '02-show');
    for (const p of all) await p.page.getByRole('button', { name: S.mkReady }).click();

    // ---------- маски лягають: жодного чужого лиця; свою кожен пам’ятає з показу ----------
    for (const p of all) {
      await expect(p.page.locator('main.mk[data-phase="turn"]')).toBeVisible();
      await expect.poll(() => faces(p)).toEqual({});
      expect(await known(p)).toBe(mineLabel(deal[p.id!]));
    }
    // чий хід: сторінка з «Підглянути»; prev (хто щойно ходив) не береться, поки його DOM ще не оновився
    const actor = async (prev?: P) => {
      let who: P | undefined;
      await expect.poll(async () => {
        for (const p of all) if (p !== prev && await p.page.getByRole('button', { name: S.mkPeek }).count()) { who = p; return p.name; }
        return null;
      }).not.toBeNull();
      return who!;
    };

    // хід 1: підглянути. У першому колі оголошувати не можна
    const a1 = await actor();
    await shot(a1, '02b-turn');
    await expect(a1.page.getByRole('button', { name: S.mkClaim })).toBeDisabled();
    await a1.page.getByRole('button', { name: S.mkPeek }).click();
    // підглянута маска на мить лицем догори лише в того, хто підглядав; у решти стіл без лиць
    await expect(a1.page.locator(`.mk-spot[data-spot="${a1.id}"] .mk-card[data-m="${deal[a1.id!]}"]`)).toBeVisible();
    for (const p of all.filter((x) => x !== a1)) expect(await faces(p)).toEqual({});
    await expect.poll(() => known(a1)).toBe(mineLabel(deal[a1.id!]));
    // підглядання, обмін і «Лишити» мовчать (audio.ts: часті, свої видно під пальцем); однакова тиша не видає, чи міняли
    const before = await Promise.all(all.map(heard));

    // хід 2: під стіл з гравцем і «Міняти». Обмін бачать усі однаково; хто втратив маску з очей, її не знає
    const a2 = await actor(a1);
    await a2.page.getByRole('button', { name: S.mkSwap }).click();
    const t2 = all.find((p) => p !== a2)!;
    await a2.page.locator(`.mk-spot[data-spot="${t2.id}"] .mk-pick`).click();
    for (const p of all.filter((x) => x !== a2)) await expect(p.page.locator('.mk-dock')).toContainText(S.mkUnder);
    await expect(a2.page.locator('.mk-spot__card.is-under')).toHaveCount(2);
    for (const p of all) await expect(p.page.locator('.mk-spot__card.is-under')).toHaveCount(2);
    await shot(a2, '03-under');
    await a2.page.getByRole('button', { name: S.mkDoSwap }).click();
    await expect.poll(() => known(a2)).toBe(mineLabel(deal[t2.id!]));
    await expect.poll(() => known(t2)).toBeNull();
    for (const p of all.filter((x) => x !== a2 && x !== t2)) expect(await known(p)).toBe(mineLabel(deal[p.id!]));
    let truth: Record<string, string> = { ...deal, [a2.id!]: deal[t2.id!], [t2.id!]: deal[a2.id!] };

    // хід 3: під стіл зі стільцем і «Лишити»: для інших так само, як обмін
    const a3 = await actor(a2);
    await a3.page.getByRole('button', { name: S.mkSwap }).click();
    const chair = Object.keys(deal).find((x) => x.startsWith('#'))!;
    await a3.page.locator(`.mk-spot[data-spot="${chair}"] .mk-pick`).click();
    await a3.page.getByRole('button', { name: S.mkKeep }).click();
    let prev = await actor(a3);
    if (a3 !== t2) expect(await known(a3)).toBe(mineLabel(truth[a3.id!]));
    for (const [i, p] of all.entries()) expect(await heard(p), p.name).toEqual(before[i]);

    // доходимо коло підгляданням
    for (let i = 0; i < 8; i++) {
      if (!(await prev.page.getByRole('button', { name: S.mkClaim }).isDisabled())) break;
      await prev.page.getByRole('button', { name: S.mkPeek }).click();
      await expect.poll(async () => (await known(prev)) !== null).toBe(true);
      prev = await actor(prev);
    }

    // ---------- оголошення «Лев» і заперечення: обидва відкриваються, самозванець платить ----------
    const c = prev;
    await c.page.getByRole('button', { name: S.mkClaim }).click();
    await shot(c, '04a-fan');   // віяло масок посеред столу
    await c.page.locator('.mk-fan__b', { hasText: S.mkMask.lion }).click();
    for (const p of all) await expect(p.page.locator('main.mk[data-phase="claim"]')).toBeVisible();
    await expect(c.page.locator('.mk-big')).toContainText(S.mkMask.lion);
    const [rival, ...rest] = all.filter((p) => p !== c);
    await rival.page.getByRole('button', { name: S.mkItsMe }).click();
    await shot(rest[0], '04-claim', true);
    // останній мовчить: вікно закривається за часом дією клієнта (сервер без таймерів), а не висить
    const silent = rest[rest.length - 1];
    for (const p of rest.slice(0, -1)) await p.page.getByRole('button', { name: S.mkPass }).click();
    await expect(silent.page.getByRole('button', { name: S.mkItsMe })).toBeVisible();
    // дуель мовчить до вироку: поки немає печатки, гаманці, обводка й рядок ходу ті самі в кожному кадрі
    const quiet = rest[0].page.evaluate(() => new Promise<string[]>((ok) => {
      const seen = new Set<string>(), text = (q: string) => [...document.querySelectorAll(q)].map((e) => e.textContent).join(' ');
      const f = () => {
        if (document.querySelector('.mk-stamp')) return ok([...seen]);
        seen.add([text('.mk-spot .mk-purse, .mk-pot'), document.querySelector<HTMLElement>('.mk-spot.is-active')?.dataset.spot, text('.mk-dock'), text('[role=status]')].join('|'));
        requestAnimationFrame(f);
      };
      f();
    }));
    const t0 = Date.now();
    for (const p of all) await expect(p.page.locator('.mk-stamp.is-true, .mk-stamp.is-false')).toHaveCount(2, { timeout: 20_000 });
    expect(await quiet).toHaveLength(1);
    expect(Date.now() - t0).toBeGreaterThan(3000);   // не раніше, ніж вийшов час (вікно 12 с від оголошення)
    for (const p of all) {
      const f = await faces(p);
      expect(Object.keys(f).sort()).toEqual([c.id!, rival.id!].sort());
      for (const [x, m] of Object.entries(f)) if (x !== chair) expect(m).toBe(truth[x]);
    }
    await shot(c, '05-reveal');
    // відкриття масок на слух в усіх: кожен переворот (snap) і одна печатка (stamp); оголошення й дукати мовчать
    for (const [i, p] of all.entries()) await expect.poll(() => heard(p), p.name).toEqual([...before[i], 'snap', 'snap', 'stamp']);
    truth = {};

    // ---------- далі до півночі: кожен хід підглядання (вікно сили, якщо випало, закриває той, хто оголосив) ----------
    for (let i = 0; i < 40; i++) {
      if (await host.page.locator('dialog.res').count()) break;
      let moved = false;
      for (const p of all) {
        const peek = p.page.getByRole('button', { name: S.mkPeek });
        if (await peek.count()) { await peek.click({ timeout: 1500 }).catch(() => {}); moved = true; break; }
        // сила після відкриття: обрати першу ціль (і маску для Сови)
        const spot = p.page.locator('.mk-pick').first();
        if (await spot.count()) {
          await spot.click({ timeout: 1500 }).catch(() => {});
          const fan = p.page.locator('.mk-fan__b').first();
          if (await fan.count()) await fan.click({ timeout: 1500 }).catch(() => {});
          moved = true;
          break;
        }
      }
      if (!moved) await host.page.waitForTimeout(300);
    }

    // ---------- підсумки: північ, переможці з +1, вирішує той, хто керує ----------
    for (const p of all) {
      await expect(p.page.locator('dialog.res')).toBeVisible();
      await expect(p.page.locator('.res__s')).toContainText(S.mkReason.midnight);
      await expect(p.page.locator('.res__win li, .res__rest .who')).toHaveCount(4);
      await expect(p.page.locator('.res__win li .delta')).not.toHaveCount(0);
    }
    await expect.poll(async () => Object.keys(await faces(host)).length).toBe(6);   // наприкінці всі маски лицем догори
    for (const p of all) await expect.poll(() => sfx(p), p.name).toContain('end');
    await expect(all[1].page.locator('dialog.res')).toContainText(S.resDecides('Іван'));
    await shot(host, '06-results');
    // «Хочу ще» гостя: голос видно в гнізді кнопки того, хто керує; повторний тап знімає, «Ще раз» скидає всі
    const voter = all[1].page.getByRole('button', { name: S.resWant });
    await voter.click();
    await expect(voter).toHaveAttribute('aria-pressed', 'true');
    await expect(host.page.locator('.res__again .res__sock .av:not(.is-out)')).toHaveCount(1);
    await expect(host.page.locator('.res__sock')).toHaveCount(3);
    await voter.click();
    await expect(host.page.locator('.res__again .res__sock .av')).toHaveCount(0);
    await voter.click();
    await expect(host.page.locator('.res__again .res__sock .av:not(.is-out)')).toHaveCount(1);

    // голос за іншу гру замінює «Хочу ще» і сидить фішкою на її плитці; повернувся до «Хочу ще»: плитка порожня
    const tile = (p: P) => p.page.locator('.res__game', { hasText: S.title('whoami') });
    await expect(host.page.locator('.res__game')).toHaveText([S.title('codenames'), S.title('whoami'), S.title('detective'), S.title('doodle'), S.title('witness'), S.title('battleship')]);
    await tile(all[1]).click();
    await expect(tile(all[1])).toHaveAttribute('aria-pressed', 'true');
    await expect(voter).toHaveAttribute('aria-pressed', 'false');
    await expect(tile(host).locator('.av')).toHaveCount(1);
    await expect(host.page.locator('.res__again .res__sock .av')).toHaveCount(0);
    await voter.click();
    await expect(tile(host).locator('.av')).toHaveCount(0);

    // «Ще раз»: новий показ у всіх
    await host.page.getByRole('button', { name: S.mkAgain }).click();
    for (const p of all) await expect(p.page.locator('main.mk[data-phase="show"]')).toBeVisible();
    for (const p of all) await expect(p.page.locator('dialog.res')).toHaveCount(0);

    // завершити з корони: підсумки без переможця, далі «До кімнати»
    await host.page.getByRole('button', { name: 'Керування' }).click();
    const end = host.page.getByRole('dialog', { name: 'Керування' }).getByRole('button', { name: /завершити/i });
    await end.click();
    await host.page.waitForTimeout(450);
    await end.click();
    for (const p of all) await expect(p.page.locator('dialog.res')).toContainText(S.mkNoWinner);
    await host.page.getByRole('button', { name: S.mkToRoom }).click();
    for (const p of all) await expect(p.page.locator('main.mk-lobby')).toBeVisible();
    await expect(host.page.locator('.seat.pp')).toHaveCount(4);

    // інша гра прямо з підсумків: один тап того, хто керує, і всі в її лобі
    await host.page.getByRole('button', { name: S.mkStart }).click();
    await expect(host.page.locator('main.mk[data-phase="show"]')).toBeVisible();
    await host.page.getByRole('button', { name: 'Керування' }).click();
    await end.click();
    await host.page.waitForTimeout(450);
    await end.click();
    await tile(host).click();
    for (const p of all) await expect(p.page.locator('main.wh-lobby')).toBeVisible();
  } finally {
    for (const p of all) await p.ctx.close();
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
