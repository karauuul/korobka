// Чат і реакції столу (decisions-log 2026-12-05): 4 контексти через UI, справжній сервер і сокети.
// Реакція видна в інших над фішкою того, хто кинув; повідомлення доходить лише текстом; лічильник непрочитаного; глядач позначений;
// перепідключення віддає історію й рахує пропущене; Enter шле, Esc закриває; шторка телефона над клавіатурою; віконце на десктопі не рухає гри.
// Знімки: E2E_SHOTS=<тека> npx playwright test chat.spec (390x844, 1024x768, 1440x900).
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from '../../src/server/main.ts';
import { S } from '../../src/shared/strings/index.ts';
import { bot, enter, makeRoom, person, world } from './journeys-kit.ts';
import { offlineable, setOffline } from './support.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);

const SHOTS = process.env.E2E_SHOTS;
type P = { name: string; ctx: BrowserContext; page: Page };

async function player(browser: Browser, name: string, size: [number, number]): Promise<P> {
  const phone = size[0] < 768;
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
  await ctx.addInitScript(() => { (window as { __sfx?: string[] }).__sfx = []; });   // шпигун звуків столу (audio.ts play)
  await offlineable(ctx);   // у WebKit setOffline сокета не рве
  return { name, ctx, page: await ctx.newPage() };
}
async function shot(p: P, name: string) {
  if (!SHOTS) return;
  await p.page.evaluate(() => document.fonts.ready);
  await p.page.waitForTimeout(300);
  const { width, height } = p.page.viewportSize()!;
  await p.page.screenshot({ path: join(SHOTS, `${name}-${width}x${height}.png`) });
}
const sfx = (p: P) => p.page.evaluate(() => (window as { __sfx?: string[] }).__sfx ?? []);
const hush = (ps: P[]) => Promise.all(ps.map((p) => p.page.evaluate(() => { (window as { __sfx?: string[] }).__sfx = []; })));
const btn = (p: P) => p.page.locator('.chat-btn');
const panel = (p: P) => p.page.locator('#chat');
const open = async (p: P) => {
  await btn(p).click();
  await expect(panel(p)).toHaveClass(/\bis-open\b/);
};
/** Що вилазить за 390 на телефоні: порожньо, коли сторінка не ширша за вікно. Інакше найглибші елементи, чия коробка або вміст
 *  (текст, ::before/::after, перетворені нащадки: їх видно лише через scrollWidth) за краєм; fixed іде за вікном і не винен. */
const wide = (p: P) => p.page.evaluate(() => {
  if (document.documentElement.scrollWidth <= 390 && innerWidth === 390) return [];
  const fixed = (e: Element | null): boolean => !!e && (getComputedStyle(e).position === 'fixed' || fixed(e.parentElement));
  const depth = (e: Element | null): number => (e ? 1 + depth(e.parentElement) : 0);
  const out = [...document.querySelectorAll<HTMLElement>('body *')]
    .filter((e) => { const r = e.getBoundingClientRect(); return (r.right > 390.01 || r.left + e.scrollWidth > 390.5) && !fixed(e); })
    .sort((a, b) => depth(b) - depth(a)).slice(0, 4)
    .map((e) => { const r = e.getBoundingClientRect(); return `${e.tagName}.${e.className}:${r.left.toFixed(0)}..${r.right.toFixed(0)} вміст ${e.scrollWidth}/${e.clientWidth}`; });
  return [`${innerWidth}/${document.documentElement.scrollWidth}`, ...out];
});
const rect = (p: P, sel: string) => p.page.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; });
const hit = (a: { l: number; r: number; t: number; b: number }, b: typeof a) => a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1;

test('чат і реакції столу: лобі й партія, 4 контексти, перепідключення, клавіатура телефона', async ({ browser }) => {
  test.setTimeout(240_000);
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-chat-'));
  const srv = await start({ port: 0, dataDir });
  const base = `http://localhost:${srv.port}`;
  const all: P[] = [];
  try {
    const host = await player(browser, 'Іван', [1440, 900]);
    all.push(host);
    await host.page.goto(base + '/');
    await host.page.fill('#nick', 'Іван');
    await host.page.getByRole('button', { name: 'Створити кімнату' }).click();
    await host.page.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
    const url = host.page.url();
    for (const [name, size] of [['Оля', [390, 844]], ['Марко', [1024, 768]], ['Денис', [390, 844]]] as const) {
      const g = await player(browser, name, [...size]);
      all.push(g);
      await g.page.goto(url);
      await g.page.fill('#nick', name);
      await g.page.getByRole('button', { name: 'Увійти' }).click();
      await expect(g.page.locator('main.launch')).toBeVisible();
    }
    const [, olia, marko, denys] = all;
    for (const p of all) await expect(p.page.locator('main.launch .place:not(.place--free)')).toHaveCount(4);
    for (const p of all) await expect(btn(p)).toBeVisible();

    // реакція: Оля з телефона, інші бачать наліпку над її фішкою, і злітає воно саме з неї
    await open(olia);
    await shot(olia, 'chat-01-lobby-sheet');
    await hush(all);
    // реакція живе 1.5 с, а між тапом і заміром ще й перевірка звуку: на завантаженій машині вона встигає згаснути.
    // Тож місце реакції й фішки Олі записує спостерігач у мить появи
    await Promise.all([host, marko].map((p) => p.page.evaluate(() => {
      const w = window as unknown as { pops: { t: string; x: number; l: number; r: number }[] };
      w.pops = [];
      new MutationObserver((ms) => {
        for (const m of ms) for (const n of m.addedNodes) {
          if (!(n instanceof HTMLElement) || !n.matches('.tfx__at')) continue;
          const av = [...document.querySelectorAll('.place')].find((x) => x.textContent?.includes('Оля'))?.querySelector('[data-who]')?.getBoundingClientRect();
          w.pops.push({ t: n.querySelector('.tfx__r')?.getAttribute('data-r') ?? '', x: parseFloat(n.style.left), l: av?.left ?? NaN, r: av?.right ?? NaN });
        }
      }).observe(document.body, { childList: true, subtree: true });
    })));
    await olia.page.getByRole('button', { name: 'Реакція вогонь' }).click();
    await Promise.all([host, marko].map(async (p) => {
      const pop = p.page.locator('.tfx__r[data-r="вогонь"]');
      const at = await (await p.page.waitForFunction(() => (window as unknown as { pops: { t: string; x: number; l: number; r: number }[] }).pops
        .find((x) => x.t === 'вогонь'), undefined, { timeout: 10_000 })).jsonValue() as { x: number; l: number; r: number };
      expect(at.x, `${p.name}: реакція над фішкою Олі`).toBeGreaterThanOrEqual(at.l);
      expect(at.x).toBeLessThanOrEqual(at.r);
      await expect(pop).toHaveCount(0, { timeout: 3000 });   // тане за 1.7 с
    }));
    // кілька поспіль розходяться, не лягають одна на одну
    await olia.page.evaluate(() => { for (const b of [...document.querySelectorAll<HTMLButtonElement>('.chat__e')].slice(0, 3)) b.click(); });   // три тапи поспіль
    // центр, а не лівий край: наліпка посеред анімації масштабу, і край зсувається від scale, а центр лише від зсуву віяла.
    // Усі три одним знімком, щойно з’явились, і з межею часу: живуть 1.5 с
    const xs = await (await host.page.waitForFunction(() => {
      const es = [...document.querySelectorAll('.tfx__r')];
      const going = es.every((e) => e.getAnimations().some((a) => Number(a.currentTime) > 80));   // віяло вже розкрилось
      return es.length === 3 && going ? es.map((e) => { const r = e.getBoundingClientRect(); return r.left + r.width / 2; }) : null;
    }, undefined, { polling: 'raf', timeout: 10_000 })).jsonValue() as number[];
    expect(new Set(xs.map(Math.round)).size, 'реакції поспіль розходяться віялом').toBe(3);
    await shot(host, 'chat-02-lobby-reactions');
    // реакції мовчать (audio.ts: часті, їх видно над фішкою)
    for (const p of all) expect(await sfx(p), p.name).toEqual([]);

    // повідомлення: Enter шле, лише текст; у закритих лічильник і бульбашка біля фішки
    await open(host);
    await expect(host.page.locator('.chat__in')).toBeFocused();
    await host.page.locator('.chat__in').fill('Привіт <b>усім</b>');
    await hush(all);
    await host.page.keyboard.press('Enter');
    // повідомлення на слух (audio.ts tuk, тихо): в усіх, крім автора
    for (const p of [olia, marko, denys]) await expect.poll(() => sfx(p), p.name).toEqual(['tuk']);
    expect(await sfx(host)).toEqual([]);
    await expect(host.page.locator('.chat__in')).toHaveValue('');
    await expect(olia.page.locator('.chat__t').last()).toHaveText('Привіт <b>усім</b>');
    await expect(olia.page.locator('.chat__t b')).toHaveCount(0);
    for (const p of [marko, denys]) {
      await expect(btn(p).locator('.chat-btn__n')).toHaveText('1');
      await expect(btn(p)).toHaveAttribute('aria-label', 'Чат, нових 1');
    }
    await expect(marko.page.locator('.tfx__b')).toHaveText('Привіт <b>усім</b>');
    await shot(marko, 'chat-03-lobby-bubble');
    await expect(olia.page.locator('.chat-btn__n')).toHaveCount(0);   // відкрита шторка: прочитано одразу
    await open(marko);
    await expect(marko.page.locator('.chat-btn__n')).toHaveCount(0);
    await expect(marko.page.locator('.chat__t')).toHaveText(['Привіт <b>усім</b>']);
    // віконце над лобі: смуга «Почати» не стиснута до накладання, віконце не на ній
    for (const p of [host, marko]) {
      await expect.poll(() => p.page.evaluate(() => {
        const ks = [...document.querySelectorAll<HTMLElement>('.lob-dock > :not(.ct)')].filter((e) => e.getBoundingClientRect().width > 0);
        const bad: string[] = [];
        for (const [i, a] of ks.entries()) for (const b of ks.slice(i + 1)) {
          const x = a.getBoundingClientRect(), y = b.getBoundingClientRect();
          if (x.left < y.right - 0.5 && y.left < x.right - 0.5 && x.top < y.bottom - 0.5 && y.top < x.bottom - 0.5) bad.push(`${a.className} × ${b.className}`);
        }
        for (const e of ks) if (e.scrollWidth > e.clientWidth + 1) bad.push(`${e.className}: текст ширший за місце`);
        return bad;
      }), { message: `${p.name}: смуга лобі з панеллю` }).toEqual([]);
      expect(hit(await rect(p, '#chat'), await rect(p, '.lob-dock')), `${p.name}: панель не на смузі лобі`).toBe(false);
    }
    await shot(host, 'chat-04-lobby-panel');
    // Esc закриває, фокус повертається на кнопку
    await host.page.keyboard.press('Escape');
    await expect(panel(host)).not.toHaveClass(/\bis-open\b/);
    await expect(btn(host)).toBeFocused();
    await marko.page.keyboard.press('Escape');

    // глядач позначений у чаті: п’ята людина сідає й одразу обирає «Дивитися», розсадка четвірки та сама
    const tania = await player(browser, 'Таня', [1440, 900]);
    all.push(tania);
    await tania.page.goto(url);
    await tania.page.fill('#nick', 'Таня');
    await tania.page.getByRole('button', { name: 'Увійти' }).click();
    await tania.page.getByRole('button', { name: 'Дивитися' }).click();
    for (const p of all) await expect(p.page.locator('main.launch .place:not(.place--free)')).toHaveCount(4);
    await open(tania);
    await tania.page.locator('.chat__in').fill('я дивлюсь');
    await tania.page.getByRole('button', { name: 'Надіслати' }).click();
    await expect(olia.page.locator('.chat__l', { hasText: 'я дивлюсь' }).locator('.chat__w')).toHaveText('дивиться');
    // новенька могла сісти підказувати, і її команда тепер без того, хто підказує: той, хто керує, перемішує, доки не можна почати
    await olia.page.getByRole('button', { name: 'Закрити' }).click();
    const start = host.page.getByRole('button', { name: 'Почати' });
    // хоч раз: перемішування пересаджує, і кільце «моє місце» на правій картці телефона не має розширювати сторінку (.app clip)
    for (let i = 0; i < 6 && (i === 0 || !(await start.isVisible())); i++) {
      await host.page.getByRole('button', { name: 'Перемішати' }).click();
      await host.page.waitForTimeout(400);
    }
    await expect(start).toBeEnabled();
    await shot(olia, 'chat-04-phone-shuffle');
    await expect.poll(() => wide(olia), { timeout: 5000 }).toEqual([]);
    await open(olia);

    // сторінка телефона не ширша за вікно (інакше мобільний в’юпорт зменшує масштаб і клавіатура рахується криво); у звіті те, що вилазить
    await expect.poll(() => wide(olia), { timeout: 5000 }).toEqual([]);
    // телефон: клавіатура (visualViewport стає нижчим) піднімає шторку, поле над клавіатурою, сторінка не їде вбік
    await olia.page.locator('.chat__in').focus();
    await olia.page.evaluate(() => {
      const vv = window.visualViewport!;
      Object.defineProperty(vv, 'height', { configurable: true, get: () => 844 - 320 });
      vv.dispatchEvent(new Event('resize'));
    });
    // низ видимої області: верх клавіатури (visualViewport), шторка стоїть на ньому
    const kbTop = await olia.page.evaluate(() => visualViewport!.height + visualViewport!.offsetTop);
    await olia.page.waitForTimeout(400);
    await expect.poll(() => rect(olia, '#chat').then((r) => Math.abs(r.b - kbTop))).toBeLessThanOrEqual(1);
    const sheet = await rect(olia, '#chat'), field = await rect(olia, '.chat__in');
    expect(sheet.t).toBeGreaterThanOrEqual(0);
    expect(field.b).toBeLessThanOrEqual(kbTop);
    await expect.poll(() => wide(olia), { timeout: 5000 }).toEqual([]);
    await shot(olia, 'chat-05-phone-keyboard');
    await olia.page.evaluate(() => {
      const vv = window.visualViewport!;
      Object.defineProperty(vv, 'height', { configurable: true, get: () => 844 });
      vv.dispatchEvent(new Event('resize'));
    });

    // партія: кнопка під рукою, віконце від 1024 не рухає гри
    await host.page.getByRole('button', { name: 'Почати' }).click();
    for (const p of all) await expect(p.page.locator('.cn-board .tile')).toHaveCount(25);   // і глядач
    for (const p of all) await expect(btn(p)).toBeVisible();
    await host.page.waitForTimeout(1200);   // поле доростає з лобі
    for (const p of [host, marko]) {
      const spots = () => p.page.evaluate(() => ['.app', '.bar', '.cn-board', '.cn-bar, .cn-dock', '.me-chip'].map((s) => { const r = document.querySelector(s)!.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round); }));
      const was = await spots();
      await open(p);
      expect(await spots(), `${p.name}: чат не рухає гри`).toEqual(was);
    }
    // від 1280 віконце стає рівно на рейку, поле ціле
    await expect.poll(async () => hit(await rect(host, '#chat'), await rect(host, '.cn-board')), 'віконце не на дошці').toBe(false);
    for (const p of [host, marko]) {
      await expect.poll(async () => hit(await rect(p, '#chat'), await rect(p, '.cn-bar, .cn-dock')), `${p.name}: панель не на смузі ходу`).toBe(false);
      // поле не стиснуте понад найвужчу природну розкладку (стос на 768: колонка 688, поле на плиті 656 px), смуга ходу без обрізаного
      // poll: одразу після «Почати» поле ще росте з лобі переходом
      await expect.poll(() => rect(p, '.cn-board').then((b) => b.r - b.l), `${p.name}: ширина поля з панеллю`).toBeGreaterThanOrEqual(650);
      expect(await p.page.locator('.cn-bar, .cn-dock').first().evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
      // шапка з панеллю: чат, звук і фішка профілю на місці, нічим не накриті; у звіті те, що лежить зверху
      await expect.poll(() => p.page.evaluate(() => ['.bar .chat-btn', '.bar .snd', '.bar .me-chip'].flatMap((sel) => {
        const e = document.querySelector<HTMLElement>(sel);
        if (!e) return [`${sel}: немає`];
        const r = e.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        const turn = document.querySelector('.turn')?.getBoundingClientRect();
        if (turn && turn.right > r.left && r.right > turn.left && turn.bottom > r.top && r.bottom > turn.top) return [`${sel}: під пігулкою ходу`];
        return r.width > 0 && top && e.contains(top) ? [] : [`${sel}: ${Math.round(r.left)}+${Math.round(r.width)} під ${top?.tagName}.${top?.className}`];
      })), { message: `${p.name}: шапка з панеллю` }).toEqual([]);
    }
    await olia.page.getByRole('button', { name: 'Реакція браво' }).click();
    await expect(host.page.locator('.tfx__r[data-r="браво"]')).toHaveCount(1);
    await shot(host, 'chat-06-game-panel');
    await shot(marko, 'chat-06-game-panel');
    await shot(olia, 'chat-06-game-sheet');
    await olia.page.getByRole('button', { name: 'Закрити' }).click();
    await shot(olia, 'chat-07-game-phone');
    // клавіша 4 поза полем кидає «вогонь» у того, на кого чекає стіл (Throw.tsx), у полі чату це просто цифра
    await host.page.locator('.chat__in').fill('');
    await host.page.locator('.chat__in').press('4');
    await expect(host.page.locator('.chat__in')).toHaveValue('4');
    await host.page.locator('.chat__in').fill('');
    await host.page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await host.page.keyboard.press('4');
    await expect(marko.page.locator('.tfx__r[data-r="вогонь"], .thr')).toHaveCount(1);

    // перепідключення: Марко без мережі пропускає повідомлення, після повернення історія з ним і лічильник
    await marko.page.keyboard.press('Escape');
    await setOffline(marko.ctx, true);
    await expect(marko.page.locator('.conn.is-on')).toBeVisible();
    await host.page.locator('.chat__in').fill('поки тебе не було');
    await host.page.keyboard.press('Enter');
    await expect(olia.page.locator('.chat-btn__n')).toHaveText('1');
    await setOffline(marko.ctx, false);
    await expect(marko.page.locator('.chat-btn__n')).toHaveText('1', { timeout: 15_000 });
    await open(marko);
    await expect(marko.page.locator('.chat__t')).toHaveText(['Привіт <b>усім</b>', 'я дивлюсь', 'поки тебе не було']);
    // перезавантаження: та сама історія, уся прочитана
    await denys.page.reload();
    await expect(btn(denys)).toBeVisible();
    await expect(denys.page.locator('.chat-btn__n')).toHaveCount(0);
    await open(denys);
    await expect(denys.page.locator('.chat__t')).toHaveText(['Привіт <b>усім</b>', 'я дивлюсь', 'поки тебе не було']);
  } finally {
    for (const p of all) await p.ctx.close();
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('сокет, що мовчить на дію, і закритий за 4429 замінює новий; рестарт сервера не лишає числа на порожньому чаті', async ({ browser }) => {
  test.setTimeout(60_000);
  const w = await world();
  const a = await person(browser, w, 'Іван'), id = await makeRoom(w, a, 'codenames');
  let opened = 0, dead = 0, flood = () => {};
  await a.page.routeWebSocket(/\/ws\?room=/, (ws) => {
    const n = ++opened, server = ws.connectToServer();
    flood = () => void ws.close({ code: 4429 });
    ws.onMessage((m) => { if (n !== dead) server.send(m); });
    server.onMessage((m) => { if (n !== dead) ws.send(m); });
  });
  try {
    await enter(w, a, id);
    const say = async (text: string) => { await a.page.locator('.chat__in').fill(text); await a.page.keyboard.press('Enter'); };
    await btn(a).click();
    // напіввідкрите з’єднання: ні події, ні close. Дія без відповіді 5 с відкриває новий сокет, а не чекає 60 с watchdog
    dead = opened;
    await say('раз');
    await expect.poll(() => opened, { timeout: 9000 }).toBe(2);
    // «раз» сервер не отримав: лишилось у стрічці з повтором, а «два» вже пішло новим сокетом і стоїть над ним
    await say('два');
    await expect(a.page.locator('.chat__l:not(.is-wait) .chat__t')).toHaveText(['два', 'раз']);
    await expect(a.page.locator('.chat__l.is-fail .chat__t')).toHaveText(['раз']);
    // той самий текст ще раз полем: підтверджується новий рядок, а не давніший «не пішло»
    await say('раз');
    await expect(a.page.locator('.chat__l.is-wait')).toHaveCount(0);
    await expect(a.page.locator('.chat__l.is-fail .chat__t')).toHaveText(['раз']);
    await expect(a.page.locator('.chat__t')).toHaveText(['два', 'раз', 'раз']);
    await a.page.getByRole('button', { name: S.chatResend }).click();
    await expect(a.page.locator('.chat__l.is-fail, .chat__l.is-wait')).toHaveCount(0);
    await expect(a.page.locator('.chat__t')).toHaveText(['два', 'раз', 'раз']);
    // 4429 (тапи з завислої мережі прийшли разом): пауза й новий сокет, а не «Немає зв’язку» до перезавантаження
    flood();
    await expect(a.page.locator('.conn--off.is-on')).toBeVisible();
    await expect(a.page.locator('.conn--off.is-on')).toHaveCount(0, { timeout: 9000 });
    expect(opened).toBe(3);
    await a.page.keyboard.press('Escape');

    const b = await bot(w, 'Оля', id);
    for (const text of ['а', 'б']) expect((await b.send({ t: 'chat.say', text })).ok).toBe(true);
    await expect(btn(a)).toHaveAccessibleName(S.chatAria(2));
    const { port } = w.srv;
    await w.srv.close();
    w.srv = await start({ port, dataDir: w.dataDir });
    await expect(btn(a)).toHaveAccessibleName(S.chatAria(0), { timeout: 15_000 });
  } finally {
    await a.ctx.close();
    await w.srv.close();   // не w.close(): він тримає перший сервер
    rmSync(w.dataDir, { recursive: true, force: true });
  }
});

test('телефон боком і клавіатура на низькому: поле повідомлення ціле у видимому, порожня стрічка не схлопується', async ({ browser }) => {
  const w = await world();
  try {
    const p = await person(browser, w, 'Іван', true), id = await makeRoom(w, p, 'codenames');
    await p.page.addInitScript(() => {
      const vv = visualViewport!, h = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(vv), 'height')!;
      Object.defineProperty(vv, 'height', { get: () => h.get!.call(vv) - ((window as { __kb?: number }).__kb ?? 0) });
    });
    await enter(w, p, id);
    await open(p);
    for (const [width, height, kb] of [[734, 343, 0], [667, 331, 0], [667, 375, 0], [734, 343, 200], [844, 390, 0], [844, 390, 215], [375, 553, 0], [375, 553, 260], [390, 844, 320]]) {
      await p.page.setViewportSize({ width, height });
      await p.page.evaluate((k) => { (window as { __kb?: number }).__kb = k; visualViewport!.dispatchEvent(new Event('resize')); }, kb);
      const look = () => p.page.evaluate((vh) => {
        const y = (s: string) => document.querySelector(s)!.getBoundingClientRect(), f = y('.chat__in');
        return { field: f.bottom <= vh && f.top >= y('.chat__log').bottom, top: y('#chat').top >= 0, log: vh < 250 || y('.chat__log').height >= 90 };
      }, height - kb);
      await expect.poll(look, `${width}x${height}, клавіатура ${kb}`).toEqual({ field: true, top: true, log: true });
    }
  } finally { await w.close(); }
});

test('повідомлення видно одразу, не чекаючи сервера, і рівно раз; хто гортає вгору, того нове не смикає', async ({ browser }) => {
  const w = await world();
  try {
    const p = await person(browser, w, 'Іван'), id = await makeRoom(w, p, 'codenames');
    let held: (() => void)[] | null = null, push = (_: string) => {};
    await p.page.routeWebSocket(/\/ws\?room=/, (ws) => {
      const server = ws.connectToServer();
      push = (m) => ws.send(m);
      ws.onMessage((m) => server.send(m));
      server.onMessage((m) => { if (held) held.push(() => ws.send(m)); else ws.send(m); });
    });
    await enter(w, p, id);
    await open(p);
    const rows = p.page.locator('.chat__t'), field = p.page.locator('.chat__in');
    held = [];
    await field.fill('на  зв’язку');
    await field.press('Enter');
    await expect(rows).toHaveText(['на зв’язку']);   // відповідь сервера ще в дорозі
    await expect(field).toHaveValue('');
    await expect(p.page.locator('.chat__l.is-wait')).toHaveCount(1);
    await p.page.evaluate(() => { document.querySelector<HTMLElement>('.chat__l')!.dataset.same = '1'; });
    for (const f of held.splice(0)) f();
    held = null;
    await expect(p.page.locator('.chat__l.is-wait')).toHaveCount(0);
    await expect(rows).toHaveCount(1);
    await expect(p.page.locator('.chat__l[data-same]')).toHaveCount(1);   // той самий вузол: бульбашка не вскакує вдруге

    // злиття гостя з акаунтом шле історію з іншим автором тих самих рядків: стрічка бере його
    const [own] = w.srv.hub.live.get(id)!.chat;
    push(JSON.stringify({ t: 'chat.history', lines: [{ ...own, by: 'other' }] }));
    await expect(p.page.locator('.chat__l.is-me')).toHaveCount(0);
    push(JSON.stringify({ t: 'chat.history', lines: [own] }));
    await expect(p.page.locator('.chat__l.is-me')).toHaveCount(1);

    const b = await bot(w, 'Оля', id), c = await bot(w, 'Марко', id), d = await bot(w, 'Денис', id);
    for (let i = 0; i < 5; i++) for (const x of [b, c, d]) expect((await x.send({ t: 'chat.say', text: `рядок ${i}` })).ok).toBe(true);
    await expect(rows).toHaveCount(16);
    const log = p.page.locator('.chat__log'), gap = () => log.evaluate((l) => Math.round(l.scrollHeight - l.scrollTop - l.clientHeight));
    await expect.poll(gap).toBeLessThanOrEqual(1);
    await log.evaluate((l) => { l.scrollTop = 0; });
    await expect(p.page.locator('.chat__down')).toBeVisible();
    const e = await bot(w, 'Таня', id);
    expect((await e.send({ t: 'chat.say', text: 'нове' })).ok).toBe(true);
    await expect(p.page.getByRole('button', { name: S.chatDown(1) })).toBeVisible();
    expect(await log.evaluate((l) => l.scrollTop)).toBe(0);
    await p.page.locator('.chat__down').click();
    await expect.poll(gap).toBeLessThanOrEqual(1);
    await expect(p.page.locator('.chat__down')).toHaveCount(0);
  } finally { await w.close(); }
});

test('віконце тягнеться за шапку, лишається цілим у вікні й пам’ятає місце', async ({ browser }) => {
  const w = await world();
  try {
    const p = await person(browser, w, 'Іван'), id = await makeRoom(w, p, 'whoami');
    await enter(w, p, id);
    await open(p);
    const at = async () => { const r = await rect(p, '#chat'); return [Math.round(r.l), Math.round(r.t)]; };
    await p.page.waitForTimeout(400);
    const [x, y] = await at();
    const drag = async (dx: number, dy: number) => {
      const h = await rect(p, '.chat__h');
      await p.page.mouse.move(h.l + 5, h.t + 5);
      await p.page.mouse.down();
      await p.page.mouse.move(h.l + 5 + dx, h.t + 5 + dy, { steps: 4 });
      await p.page.mouse.up();
    };
    await drag(-300, 60);
    expect(await at()).toEqual([x - 300, y + 60]);
    await p.page.keyboard.press('Escape');
    await btn(p).click();
    await expect.poll(at).toEqual([x - 300, y + 60]);
    await drag(-3000, 3000);   // за край не йде
    const r = await rect(p, '#chat');
    expect([Math.round(r.l), Math.round(r.b)]).toEqual([8, 892]);
    await p.page.setViewportSize({ width: 1024, height: 700 });
    await expect.poll(async () => { const q = await rect(p, '#chat'); return q.l >= 8 && q.t >= 0 && q.r <= 1024 && q.b <= 700; }).toBe(true);
  } finally { await w.close(); }
});
