import { expect, test, type Page } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { start } from '../../src/server/main.ts';

// Голий `node --test` за замовчуванням бере все з test/**; файл для Playwright, тож раннер Node його пропускає.
if (process.env.NODE_TEST_CONTEXT) process.exit(0);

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
  // перестановка їде 380 мс (transform): міряємо, коли блоки стали на місце
  await p.evaluate(() => Promise.all([...document.querySelectorAll('#stage > [data-b]')].flatMap((e) => e.getAnimations().map((a) => a.finished.catch(() => null)))));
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
      // блок ігор лишається грою (одна вибрана плита з «Грати» чи «Скоро»), смуга коду лишається смугою з кодом рядком
      await expect(p.locator('.gs:visible'), note).toHaveCount(1);
      const ys = await p.locator('#slot .hkey').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
      expect(new Set(ys).size, `${note}: код рядком`).toBe(1);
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
  await p.getByRole('button', { name: 'Усі ігри' }).click();
  await expect(p.locator('.gs:visible')).toHaveCount(2);
  await p.locator('.gs[data-g="codenames"] .gs-open').click();
  await expect(p.locator('.gs:visible')).toHaveCount(1);

  // з клавішею: значок унизу, пігулка з назвою блока їде за курсором, ціль вдавлена
  await p.keyboard.down('Control');
  await expect(p.locator('.kbd-b')).toBeVisible();
  await p.mouse.move(...mid(b0.people));
  await p.mouse.down();
  await p.mouse.move(...mid(b0.games), { steps: 8 });
  await expect(p.locator('.drag-p')).toBeVisible();
  await expect(p.locator('.drag-p')).toHaveText('Друзі');
  await expect(p.locator('#games')).toHaveClass(/is-target/);
  await p.mouse.up();
  await p.keyboard.up('Control');
  await expect(p.locator('.kbd-b')).toBeHidden();
  await expect(p.locator('.drag-p')).toBeHidden();
  await expect.poll(async () => { const b = await blocks(p); return b.games.l < b.people.l; }).toBe(true);
  expect(await p.evaluate(() => localStorage.getItem('kb-lay'))).toBe('{"side":"l","top":false}');
  await sound(p, 'після перетягування');

  // кинули картки на смугу коду: міняються між собою; перезавантаження лишає все як є
  const b1 = await blocks(p);
  await p.keyboard.down('Control');
  // смугу беремо за її поле над кодом: саме поле вводу коду лишається полем вводу й блок не тягне
  await p.mouse.move(b1.invite.l + 70, b1.invite.t + 9);
  await p.mouse.down();
  await p.mouse.move(...mid(b1.people), { steps: 8 });
  await p.mouse.up();
  await p.keyboard.up('Control');
  await expect.poll(async () => { const b = await blocks(p); return b.invite.t < b.people.t; }).toBe(true);
  await p.reload();
  await expect(p.locator('.ps')).toHaveCount(1);
  const b2 = await sound(p, 'після перезавантаження');
  expect(b2.games.l < b2.people.l && b2.invite.t < b2.people.t).toBe(true);

  // Escape під час перетягування скасовує
  await p.keyboard.down('Control');
  await p.mouse.move(...mid(b2.games));
  await p.mouse.down();
  await p.mouse.move(...mid(b2.people), { steps: 8 });
  await p.keyboard.press('Escape');
  await p.mouse.up();
  await p.keyboard.up('Control');
  expect(await blocks(p)).toEqual(b2);
  await ctx.close();
});

test('телефон: довге натискання тягне блок, короткий дотик лишається звичайним', async ({ browser }) => {
  const ctx = await browser.newContext({ baseURL: base, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p = await ctx.newPage();
  await p.goto('/');
  await expect(p.locator('.ps')).toHaveCount(1);
  const b0 = await blocks(p);
  expect(b0.people.t < b0.invite.t).toBe(true);
  const cdp = await ctx.newCDPSession(p);
  const touch = (type: string, x: number, y: number) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const px = (b0.people.l + b0.people.r) / 2 + 90, py = (b0.people.t + b0.people.b) / 2, iy = b0.invite.t + 18;
  await touch('touchStart', px, py);
  await p.waitForTimeout(600);
  for (let i = 1; i <= 6; i++) await touch('touchMove', px, py + ((iy - py) * i) / 6);
  await expect(p.locator('.drag-p')).toBeVisible();
  await touch('touchEnd', px, iy);
  await expect.poll(async () => { const b = await blocks(p); return b.invite.t < b.people.t; }).toBe(true);
  await sound(p, 'телефон після перетягування');
  // короткий дотик по кнопці «Усі ігри» працює як завжди
  await p.getByRole('button', { name: 'Усі ігри' }).tap();
  await expect(p.locator('.gs:visible')).toHaveCount(2);
  await ctx.close();
});
