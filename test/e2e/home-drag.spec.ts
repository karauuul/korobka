import { expect, test, type Page } from '@playwright/test';
import { GAME_IDS } from '../../src/games/meta.ts';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { start } from '../../src/server/main.ts';
import { closeContexts, entered } from './support.ts';

// Голий `node --test` за замовчуванням бере все з test/**; файл для Playwright, тож раннер Node його пропускає.
if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

// Перетягування блоків головної (blocks.ts): картки людей, смуга коду, ігри. Розкладка глядача живе в localStorage (kb-lay).
let srv: Awaited<ReturnType<typeof start>>, dataDir = '', base = '';
test.beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-drag-'));
  srv = await start({ port: 0, dataDir, google: null });
  base = `http://127.0.0.1:${srv.port}`;
});
test.afterEach(async () => {
  await srv.close();
  rmSync(dataDir, { recursive: true, force: true });
});

async function person(name: string, c: number) {
  const r = await fetch(`${base}/api/profile`, { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ name, avatar: { c, s: 'leaf', p: 'solid' } }) });
  return { cookie: r.headers.get('set-cookie')!.split(';')[0] };
}
function sock(room: string, cookie: string) {
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws?room=${room}`, { headers: { cookie }, origin: base });
  ws.on('message', (d) => { if (JSON.parse(String(d)).t === 'hb') ws.send('{"t":"hb"}'); });
  return new Promise<WebSocket>((ok, no) => { ws.once('open', () => ok(ws)); ws.once('error', no); });
}

type Box = { l: number; t: number; r: number; b: number };
const blocks = (p: Page) => p.evaluate(() => Object.fromEntries([...document.querySelectorAll<HTMLElement>('#stage > [data-b]')].map((e) => {
  const r = e.getBoundingClientRect();
  return [e.dataset.b!, { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) }];
}))) as Promise<Record<'people' | 'invite' | 'games', Box>>;
/** Блоки не перетинаються, не виходять за екран, а кнопки смуги коду лежать цілком у ній. */
async function sound(p: Page, note: string) {
  // блоки й картки їдуть до 280 мс: міряємо, коли все стало на місце
  await p.evaluate(() => Promise.all(document.getAnimations().filter((a) => Number.isFinite(Number(a.effect?.getComputedTiming().endTime))).map((a) => a.finished.catch(() => null))));
  const b = await blocks(p), ids = ['people', 'invite', 'games'] as const;
  for (const x of ids) for (const y of ids) if (x < y) {
    const hit = b[x].l < b[y].r && b[y].l < b[x].r && b[x].t < b[y].b && b[y].t < b[x].b;
    expect(hit, `${note}: ${x} і ${y} перетинаються`).toBe(false);
  }
  expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${note}: бічна прокрутка`).toBe(true);
  const out = await p.evaluate(() => {
    const s = document.querySelector('#slot')!.getBoundingClientRect();
    return [...document.querySelectorAll<HTMLElement>('#slot button, #slot .hkey')].filter((e) => e.offsetWidth > 0).filter((e) => {
      const r = e.getBoundingClientRect();
      return r.left < s.left - 0.5 || r.right > s.right + 0.5 || r.top < s.top - 0.5 || r.bottom > s.bottom + 0.5;
    }).map((e) => e.className);
  });
  expect(out, `${note}: за межами смуги коду`).toEqual([]);
  return b;
}

const LAYS = [{ side: 'r', top: false }, { side: 'l', top: false }, { side: 'r', top: true }, { side: 'l', top: true }] as const;
const SIZES = [[1440, 900], [1024, 768], [390, 844]] as const;

test('кожна розкладка з localStorage: сам на сам і з трьома друзями, на 1440, 1024 і 390 кожен блок у своїй формі', async ({ browser }) => {
  test.setTimeout(120_000);
  const ppl = [await person('Іван', 1), await person('Оля', 2), await person('Марко', 3), await person('Катя', 4)];
  const { id } = await (await fetch(`${base}/api/rooms`, { method: 'POST', headers: { origin: base, cookie: ppl[0].cookie } })).json() as { id: string };
  const socks = await Promise.all(ppl.map((x) => sock(id, x.cookie)));
  try {
    for (const friends of [false, true]) for (const [width, height] of SIZES) for (const lay of LAYS) {
      const note = `${width} ${friends ? 'з друзями' : 'сам'} ${JSON.stringify(lay)}`;
      const ctx = await browser.newContext({ baseURL: base, viewport: { width, height }, isMobile: width < 500, hasTouch: width < 500 });
      if (friends) await ctx.addCookies([{ name: 'sid', value: ppl[0].cookie.split('=')[1], url: base }]);
      await ctx.addInitScript((s) => { sessionStorage.setItem('kb-in', '1'); localStorage.setItem('kb-lay', s); }, JSON.stringify(lay));
      const p = await ctx.newPage();
      await p.goto('/');
      await expect(p.locator('.ps'), note).toHaveCount(friends ? 4 : 1);
      const b = await sound(p, note);
      const side = await p.evaluate(() => document.body.classList.contains('is-side'));
      if (side) {
        // ігри на весь зріст з обраного боку; картки й смуга коду одна над одною, однієї ширини
        expect(b.games.l < b.people.l, note).toBe(lay.side === 'l');
        expect(b.games.t, note).toBe(Math.min(b.people.t, b.invite.t));
        expect(b.games.b, note).toBe(Math.max(b.people.b, b.invite.b));
        expect([b.people.l, b.people.r], note).toEqual([b.invite.l, b.invite.r]);
      } else {
        expect(b.games.t < b.people.t, note).toBe(lay.side === 'l');
      }
      expect(b.invite.t < b.people.t, note).toBe(lay.top);
      // блок ігор: сам на сам усі плитками, у кімнаті спільна гра однією плитою; смуга коду лишається смугою з кодом рядком
      await expect(p.locator('.gs:visible'), note).toHaveCount(friends ? 1 : GAME_IDS.length);
      const ys = await p.locator('#slot .hkey').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
      expect(new Set(ys).size, `${note}: код рядком`).toBe(1);
      // поза телефоном смуга в один ряд: кнопка запрошення стоїть поруч з кодом, а не під ним
      if (width >= 500) {
        const [k, c] = await p.evaluate(() => ['#slot .hkey', '#slot .call'].map((s) => Math.round(document.querySelector(s)!.getBoundingClientRect().bottom)));
        expect(c, `${note}: кнопка в ряду з кодом`).toBe(k);
      }
      await ctx.close();
    }
  } finally {
    socks.forEach((s) => s.close());
  }
});

test('зіпсована збережена розкладка дає типову: картки над смугою коду, ігри праворуч', async ({ browser }) => {
  for (const raw of ['сміття{', '{"side":"x","top":1}', '["games","people","invite"]', '']) {
    const ctx = await browser.newContext({ baseURL: base, viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript((s) => localStorage.setItem('kb-lay', s), raw);
    const p = await ctx.newPage();
    await p.goto('/');
    await expect(p.locator('.ps')).toHaveCount(1);
    const b = await sound(p, raw);
    expect(b.people.l < b.games.l, raw).toBe(true);
    expect(b.people.t < b.invite.t, raw).toBe(true);
    await ctx.close();
  }
});

test('Ctrl і тягти мишкою: значок клавіші, пігулка з назвою, вдавлена ціль; блоки міняються, розкладка переживає перезавантаження; клік без клавіші нічого не тягне', async ({ browser }) => {
  const ctx = await browser.newContext({ baseURL: base, viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  await p.goto('/');
  await expect(p.locator('.ps')).toHaveCount(1);
  const mid = (b: Box) => [(b.l + b.r) / 2, (b.t + b.b) / 2] as const;
  const b0 = await blocks(p);
  expect(b0.people.l < b0.games.l).toBe(true);

  // без клавіші: рух з натиснутою кнопкою нічого не переставляє, клік по кнопці працює як завжди
  await p.mouse.move(...mid(b0.people));
  await p.mouse.down();
  await p.mouse.move(...mid(b0.games), { steps: 6 });
  await p.mouse.up();
  expect(await blocks(p)).toEqual(b0);
  await p.locator('.gs[data-g="codenames"] .gs-open').click();
  await expect(p.locator('.gs:visible')).toHaveCount(1);
  await p.getByRole('button', { name: 'Усі ігри' }).click();
  await expect(p.locator('.gs:visible')).toHaveCount(GAME_IDS.length);

  // з клавішею: значок унизу, пігулка з назвою блока їде за курсором, ціль вдавлена. На Mac клавіша ⌘, як у застосунку (blocks.ts)
  const key = (await p.evaluate(() => /Mac|iPhone|iPad/.test(navigator.platform))) ? 'Meta' : 'Control';
  await p.keyboard.down(key);
  await expect(p.locator('.kbd-b')).toBeVisible();
  await p.mouse.move(...mid(b0.people));
  await p.mouse.down();
  await p.mouse.move(...mid(b0.games), { steps: 8 });
  await expect(p.locator('.drag-p')).toBeVisible();
  await expect(p.locator('.drag-p')).toHaveText('Друзі');
  await expect(p.locator('#games')).toHaveClass(/is-target/);
  await p.mouse.up();
  await p.keyboard.up(key);
  await expect(p.locator('.kbd-b')).toBeHidden();
  await expect(p.locator('.drag-p')).toBeHidden();
  await expect.poll(async () => { const b = await blocks(p); return b.games.l < b.people.l; }).toBe(true);
  expect(await p.evaluate(() => localStorage.getItem('kb-lay'))).toBe('{"side":"l","top":false}');
  await sound(p, 'після перетягування');

  // кинули картки на смугу коду: міняються між собою; перезавантаження лишає все як є
  const b1 = await blocks(p);
  await p.keyboard.down(key);
  // смугу беремо за її поле над кодом: саме поле вводу коду лишається полем вводу й блок не тягне
  await p.mouse.move(b1.invite.l + 70, b1.invite.t + 9);
  await p.mouse.down();
  await p.mouse.move(...mid(b1.people), { steps: 8 });
  await p.mouse.up();
  await p.keyboard.up(key);
  await expect.poll(async () => { const b = await blocks(p); return b.invite.t < b.people.t; }).toBe(true);
  await p.reload();
  await expect(p.locator('.ps')).toHaveCount(1);
  const b2 = await sound(p, 'після перезавантаження');
  expect(b2.games.l < b2.people.l && b2.invite.t < b2.people.t).toBe(true);

  // Escape під час перетягування скасовує
  await p.keyboard.down(key);
  await p.mouse.move(...mid(b2.games));
  await p.mouse.down();
  await p.mouse.move(...mid(b2.people), { steps: 8 });
  await p.keyboard.press('Escape');
  await p.mouse.up();
  await p.keyboard.up(key);
  expect(await blocks(p)).toEqual(b2);
  await ctx.close();
});

test('телефон: довге натискання тягне блок, короткий дотик лишається звичайним', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'дотик з утриманням лише через CDP (Chromium)');
  const ctx = await browser.newContext({ baseURL: base, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p = await ctx.newPage();
  await p.goto('/');
  await expect(p.locator('.ps')).toHaveCount(1);
  await entered(p);   // точку дотику міряємо по блоках, що вже на місці
  const b0 = await blocks(p);
  expect(b0.people.t < b0.invite.t).toBe(true);
  const cdp = await ctx.newCDPSession(p);
  const touch = (type: string, x: number, y: number) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const px = (b0.people.l + b0.people.r) / 2 + 90, py = (b0.people.t + b0.people.b) / 2, iy = b0.invite.t + 18;
  await touch('touchStart', px, py);
  // блок узято (HOLD у blocks.ts): пігулка з назвою з’явилась. Рух раніше за це прокрутка, яка знімає утримання
  await expect(p.locator('.drag-p')).toBeVisible();
  for (let i = 1; i <= 6; i++) await touch('touchMove', px, py + ((iy - py) * i) / 6);
  await expect(p.locator('body')).toHaveClass(/\bis-drag\b/);
  await touch('touchEnd', px, iy);
  await expect.poll(async () => { const b = await blocks(p); return b.invite.t < b.people.t; }).toBe(true);
  await sound(p, 'телефон після перетягування');
  // короткий дотик по плиті гри й по «Усі ігри» працює як завжди
  await p.locator('.gs[data-g="codenames"] .gs-open').tap();
  await expect(p.locator('.gs:visible')).toHaveCount(1);
  await p.getByRole('button', { name: 'Усі ігри' }).tap();
  await expect(p.locator('.gs:visible')).toHaveCount(GAME_IDS.length);
  await ctx.close();
});

test('компанія росте й меншає наживо з увімкненим рухом: картка виростає, колонки їдуть, а після руху екран той самий, що й з холодного завантаження', async ({ browser, browserName }) => {
  // WebKit на холодному завантаженні міряє схований «Скопійовано» (.cp-b) вужчим (82.6 проти 93.1 px, як у Chromium), і кнопка копіювання
  // на 13 px вужча, ніж після живої зміни. Причину не знайдено (рев’ю WebKit), тож у WebKit тест позначено до виправлення
  test.fixme(browserName === 'webkit', 'холодна вкладка WebKit міряє текст схованого .cp-b вужчим');
  test.setTimeout(120_000);
  const ppl = [await person('Іван', 1), await person('Оля', 2), await person('Марко', 3), await person('Катя', 4)];
  const { id } = await (await fetch(`${base}/api/rooms`, { method: 'POST', headers: { origin: base, cookie: ppl[0].cookie } })).json() as { id: string };
  const socks = [await sock(id, ppl[0].cookie)];
  const ctx = await browser.newContext({ baseURL: base, viewport: { width: 1440, height: 900 } });
  await ctx.addCookies([{ name: 'sid', value: ppl[0].cookie.split('=')[1], url: base }]);
  await ctx.addInitScript(() => sessionStorage.setItem('kb-in', '1'));
  const geo = (q: Page) => q.evaluate(() => {
    const box = (e: Element) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round).join(' '); };
    return {
      blocks: [...document.querySelectorAll('#stage > [data-b]')].map(box),
      cards: [...document.querySelectorAll('#people > .sl')].map(box),
      glyphs: [...document.querySelectorAll('#people .ps-g svg')].map(box),
      slot: [...document.querySelectorAll<HTMLElement>('#slot .hkey, #slot button')].filter((e) => e.offsetWidth > 0).map(box),
      seats: document.querySelectorAll('.gs:not([hidden]) .seats > *').length,
      // поза кімнатою всі ігри плитками: тоді однієї плити з віконцем немає
      fan: document.querySelector<HTMLElement>('.gbody.is-one .gs:not([hidden]) .hfan')?.style.scale ?? null,
      well: ((w) => w && box(w))(document.querySelector('.gbody.is-one .gs:not([hidden]) .well')),
      all: document.querySelector('.gbody')!.classList.contains('is-all'),
    };
  });
  /** Той самий стан з холодного завантаження в сусідній вкладці. */
  const cold = async (n: number) => {
    const q = await ctx.newPage();
    await q.goto('/');
    await expect(q.locator('.ps')).toHaveCount(n);
    await q.evaluate(() => document.fonts.ready);
    const g = await geo(q);
    await q.close();
    return g;
  };
  const p = await ctx.newPage();
  await p.goto('/');
  await expect(p.locator('.ps')).toHaveCount(1);
  await p.evaluate(() => document.fonts.ready);
  try {
    /** Головна сама питає сервер раз на 10 с і коли вкладка повертається: будимо її одразу й ловимо рух посеред дороги. */
    const live = async (n: number, note: string, layout = true) => {
      // рух справді йде: колонки сцени їдуть (не стрибок), а картка, що заходить чи йде, міняє ширину. Рух триває 280 мс: під
      // навантаженням він кінчався раніше, ніж наступний виклик тесту встигав на нього глянути, тож дивиться сторінка з кадру пробудження
      await p.evaluate((watch) => {
        const w = window as { moved?: boolean }, stage = document.querySelector('#stage')!;
        w.moved = false;
        const look = () => { if (stage.getAnimations().length > 0) w.moved = true; else requestAnimationFrame(look); };
        if (watch) requestAnimationFrame(look);
        document.dispatchEvent(new Event('visibilitychange'));
      }, layout);
      if (layout) await expect.poll(() => p.evaluate(() => (window as { moved?: boolean }).moved), `${note}: колонки їдуть`).toBe(true);
      await expect(p.locator('.ps:not(.is-gone)'), note).toHaveCount(n);
      await sound(p, note);
      await expect(p.locator('.is-gone'), `${note}: ті, що пішли, прибрані`).toHaveCount(0);
      expect(await geo(p), `${note}: як з холодного завантаження`).toEqual(await cold(n));
    };
    // сам у кімнаті: смуга в один ряд, колонка 560
    const b0 = await sound(p, 'сам');
    expect(b0.people.r - b0.people.l, 'сам: колонка завширшки зі смугу коду').toBe(560);
    socks.push(await sock(id, ppl[1].cookie));
    await live(2, 'зайшов один друг');
    socks.push(await sock(id, ppl[2].cookie), await sock(id, ppl[3].cookie));
    await live(4, 'зайшли ще двоє разом');
    // один пішов з кімнати зовсім: його картка згортається, колонки їдуть назад
    socks[1].close();
    expect((await fetch(`${base}/api/rooms/${id}/leave`, { method: 'POST', headers: { origin: base, cookie: ppl[1].cookie } })).status).toBe(204);
    await live(3, 'один друг пішов', false);
    // я виходжу з кімнати: друзі зникають, екран той самий, що й без кімнати
    await p.locator('#slot .leave').click();
    await p.locator('#slot .leave').click();
    await expect(p.locator('.ps:not(.is-gone)')).toHaveCount(1);
    await sound(p, 'вийшов з кімнати');
    await expect(p.locator('.is-gone')).toHaveCount(0);
    await expect(p.locator('#slot')).not.toHaveClass(/is-room/);
    expect(await geo(p), 'вийшов з кімнати: як з холодного завантаження').toEqual(await cold(1));
  } finally {
    socks.forEach((s) => s.close());
    await ctx.close();
  }
});

test('довгі ніки на картках і в «Запускає» цілі (дрібніший кегль чи два рядки, без трьох крапок), а знаки всіх карток ряду на одній лінії', async ({ browser }) => {
  const names = ['Максим Найдовший', 'Олександра-Марія', 'Нікбезпробілів16', 'Maximilian_Great', 'Ян'];
  const ppl = [];
  for (const [i, n] of names.entries()) ppl.push(await person(n, i + 1));
  const { id } = await (await fetch(`${base}/api/rooms`, { method: 'POST', headers: { origin: base, cookie: ppl[0].cookie } })).json() as { id: string };
  const socks = await Promise.all(ppl.map((x) => sock(id, x.cookie)));
  try {
    for (const [width, height] of [[1440, 900], [1024, 768], [390, 844]] as const) {
      const ctx = await browser.newContext({ baseURL: base, viewport: { width, height }, isMobile: width < 500, hasTouch: width < 500 });
      await ctx.addCookies([{ name: 'sid', value: ppl[0].cookie.split('=')[1], url: base }]);
      await ctx.addInitScript(() => sessionStorage.setItem('kb-in', '1'));
      const p = await ctx.newPage();
      await p.goto('/');
      await expect(p.locator('.ps')).toHaveCount(5);
      await p.evaluate(() => document.fonts.ready);
      await sound(p, `${width} довгі ніки`);
      const cards = await p.evaluate(() => [...document.querySelectorAll<HTMLElement>('#people > .ps')].map((c) => {
        const n = c.querySelector<HTMLElement>('.ps-name')!, cr = c.getBoundingClientRect(), g = c.querySelector('.ps-g svg')!.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(n);
        const t = range.getBoundingClientRect();
        return { name: n.textContent, cut: n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1, out: t.left < cr.left - 0.5 || t.right > cr.right + 0.5, over: t.bottom > g.top, glyph: Math.round(g.top + g.height / 2), top: Math.round(cr.top) };
      }));
      expect(cards.map((c) => c.name), `${width}: ніки повні`).toEqual(names);
      for (const c of cards) {
        expect(c.cut, `${width}: «${c.name}» обрізано`).toBe(false);
        expect(c.out, `${width}: «${c.name}» виходить за картку`).toBe(false);
        expect(c.over, `${width}: «${c.name}» наїжджає на знак`).toBe(false);
      }
      // знаки одного ряду карток на одній лінії, хоч у когось нік у два рядки, а в мене ще й корона
      for (const row of new Set(cards.map((c) => c.top))) expect(new Set(cards.filter((c) => c.top === row).map((c) => c.glyph)).size, `${width}: знаки ряду на одній лінії`).toBe(1);
      await ctx.close();
      // гість бачить «Запускає <нік>»: пігулка в межах плити гри, нік того, хто керує, цілий
      const gctx = await browser.newContext({ baseURL: base, viewport: { width, height }, isMobile: width < 500, hasTouch: width < 500 });
      await gctx.addCookies([{ name: 'sid', value: ppl[2].cookie.split('=')[1], url: base }]);
      await gctx.addInitScript(() => sessionStorage.setItem('kb-in', '1'));
      const g = await gctx.newPage();
      await g.goto('/');
      await expect(g.locator('.gs:not([hidden]) .by')).toBeVisible();
      await g.evaluate(() => document.fonts.ready);
      await sound(g, `${width} «Запускає»`);
      const by = await g.evaluate(() => {
        const b = document.querySelector<HTMLElement>('.gs:not([hidden]) .by')!, n = b.querySelector<HTMLElement>('.by-n span')!;
        const s = b.closest('.gs')!.getBoundingClientRect(), r = b.getBoundingClientRect();
        return { name: n.textContent, cut: n.scrollWidth > n.clientWidth + 1, out: r.left < s.left || r.right > s.right };
      });
      expect(by, `${width}: «Запускає» з довгим ніком`).toEqual({ name: names[0], cut: false, out: false });
      await gctx.close();
    }
  } finally {
    socks.forEach((s) => s.close());
  }
});

test('«Запускає» з 16 найширших літер: у два рядки, нік цілий і в межах плити на 320, 390 і 1024', async ({ browser }) => {
  const host = await person('ЩЩЩЩЩЩЩЩЩЩЩЩЩЩЩЩ', 1), guest = await person('Ян', 2);
  const { id } = await (await fetch(`${base}/api/rooms`, { method: 'POST', headers: { origin: base, cookie: host.cookie } })).json() as { id: string };
  const socks = [await sock(id, host.cookie), await sock(id, guest.cookie)];
  try {
    for (const [width, height] of [[320, 640], [390, 844], [1024, 768]] as const) {
      const ctx = await browser.newContext({ baseURL: base, viewport: { width, height }, isMobile: width < 500, hasTouch: width < 500 });
      await ctx.addCookies([{ name: 'sid', value: guest.cookie.split('=')[1], url: base }]);
      await ctx.addInitScript(() => sessionStorage.setItem('kb-in', '1'));
      const g = await ctx.newPage();
      await g.goto('/');
      await expect(g.locator('.gs:not([hidden]) .by')).toBeVisible();
      await g.evaluate(() => document.fonts.ready);
      await sound(g, `${width} «Запускає» Щ×16`);
      const by = await g.evaluate(() => {
        const b = document.querySelector<HTMLElement>('.gs:not([hidden]) .by')!, n = b.querySelector<HTMLElement>('.by-n span')!;
        const s = b.closest('.gs')!.getBoundingClientRect(), r = b.getBoundingClientRect();
        return { two: b.classList.contains('is-2'), cut: n.scrollWidth > n.clientWidth + 1, out: r.left < s.left || r.right > s.right };
      });
      expect(by, `${width}: «Запускає» Щ×16`).toEqual({ two: true, cut: false, out: false });
      await ctx.close();
    }
  } finally {
    socks.forEach((s) => s.close());
  }
});
