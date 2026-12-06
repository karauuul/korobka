import { expect, test } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { start } from '../../src/server/main.ts';
import { openDb } from '../../src/server/db.ts';
import { closeContexts } from './support.ts';

// Голий `node --test` за замовчуванням бере все з test/**; файл для Playwright, тож раннер Node його пропускає.
if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

// Плівка вечора й цеглинки (прототип zrist-v2): партії вечора кладемо прямо в БД власного сервера, до першого входу в кімнату.
let srv: Awaited<ReturnType<typeof start>>, dataDir = '', base = '';
test.beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-film-'));
  srv = await start({ port: 0, dataDir, google: null });
  base = `http://127.0.0.1:${srv.port}`;
});
test.afterEach(async () => {
  await srv.close();
  rmSync(dataDir, { recursive: true, force: true });
});

async function person(name: string, c: number) {
  const r = await fetch(`${base}/api/profile`, { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ name, avatar: { c, s: 'leaf', p: 'solid' } }) });
  return { cookie: r.headers.get('set-cookie')!.split(';')[0], id: ((await r.json()) as { me: { id: string } }).me.id };
}
function sock(room: string, cookie: string) {
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws?room=${room}`, { headers: { cookie }, origin: base });
  ws.on('message', (d) => { if (JSON.parse(String(d)).t === 'hb') ws.send('{"t":"hb"}'); });
  return new Promise<WebSocket>((ok, no) => { ws.once('open', () => ok(ws)); ws.once('error', no); });
}

for (const w of [1440, 390] as const) {
  test(`${w}: плівка вечора під плитою Кодових імен, цеглинки на широкій плиті, кубок біля числа`, async ({ browser }) => {
    const ppl = [await person('Іван', 1), await person('Оля', 2), await person('Марко', 3), await person('Катя', 4)];
    const { id } = await (await fetch(`${base}/api/rooms`, { method: 'POST', headers: { origin: base, cookie: ppl[0].cookie } })).json() as { id: string };
    const db = openDb(dataDir), now = Date.now();
    [[0, 1], [2, 3], [0, 1]].forEach((win, k) => {
      const players = ppl.map((p) => p.id), winners = win.map((i) => ppl[i].id);
      db.addMatch(id, 'codenames', players.map((p) => ({ id: p, won: winners.includes(p) ? 1 : 0, place: winners.includes(p) ? 1 : 2 })), JSON.stringify({ players, winners, team: 'b' }), now - 60_000, now + k + 1);
    });
    db.close();
    const socks = await Promise.all(ppl.map((p) => sock(id, p.cookie)));
    try {
      const ctx = await browser.newContext({ baseURL: base, viewport: w === 1440 ? { width: 1440, height: 900 } : { width: 390, height: 844 }, isMobile: w === 390, hasTouch: w === 390 });
      await ctx.addCookies([{ name: 'sid', value: ppl[0].cookie.split('=')[1], url: base }]);
      await ctx.addInitScript(() => sessionStorage.setItem('kb-in', '1'));   // без каскаду входу: міряємо плити в спокої
      const p = await ctx.newPage();
      await p.goto('/');
      const cn = p.locator('.gs[data-g="codenames"]');
      await expect(cn).toHaveClass(/has-wins/);
      // рядок на партію, кольори переможців: дві фішки в кожному
      await expect(cn.locator('.wins > i')).toHaveCount(3);
      await expect(cn.locator('.wins > i').first().locator('b')).toHaveCount(2);
      await expect(p.locator('.gs[data-g="detective"] .wins > i')).toHaveCount(0);
      // плівка в формі плити лягає під лице, як грань: з-під лиця видно всі три рядки (8 px, телефон 6), прев’ю й «Грати» не налазять
      const face = (await cn.locator('.sl-f').boundingBox())!, film = (await cn.locator('.wins').boundingBox())!;
      expect(film.y + film.height - (face.y + face.height)).toBeGreaterThanOrEqual(3 * (w === 390 ? 6 : 8) - 0.5);
      expect(Math.abs(film.x - face.x) + Math.abs(film.width - face.width)).toBeLessThanOrEqual(1);
      // кубок між фішками чемпіонів і числом перемог
      await expect(cn.locator('.champ .i-cup')).toBeVisible();
      await expect(cn.locator('.champ b')).toHaveText('2');
      // правила гри з плити
      await expect(cn.locator('a.hrules')).toHaveAttribute('href', '/rules/codenames');
      await expect(p.locator('.gs[data-g="detective"] a.hrules')).toHaveAttribute('href', '/rules/detective');
      // цеглинки: на ПК по одній на перемогу вечора, на телефоні лише число
      const me = p.locator('.ps[data-k="me"]');
      await expect(me.locator('.ps-n')).toHaveText('2');
      await expect(me.locator('.br')).toHaveCount(w === 1440 ? 2 : 0);
      expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await ctx.close();
    } finally {
      socks.forEach((s) => s.close());
    }
  });
}

// Телефон боком (layout.ts land): ряд людей і ряд ігор кожен на екран заввишки; у плиті гри рядок місць і «Грати» лишаються на лиці
for (const [width, height] of [[844, 390], [740, 360], [667, 375]] as const) {
  test(`телефон боком ${width}x${height}: люди й ігри по екрану, «Грати» на плиті, без бічної прокрутки`, async ({ browser }) => {
    const ppl = [await person('Іван', 1), await person('Оля', 2), await person('Марко', 3), await person('Катя', 4)];
    const { id } = await (await fetch(`${base}/api/rooms`, { method: 'POST', headers: { origin: base, cookie: ppl[0].cookie } })).json() as { id: string };
    const socks = await Promise.all(ppl.map((p) => sock(id, p.cookie)));
    try {
      const ctx = await browser.newContext({ baseURL: base, viewport: { width, height }, isMobile: true, hasTouch: true });
      await ctx.addCookies([{ name: 'sid', value: ppl[0].cookie.split('=')[1], url: base }]);
      await ctx.addInitScript(() => sessionStorage.setItem('kb-in', '1'));
      const p = await ctx.newPage();
      await p.goto('/');
      await expect(p.locator('.ps')).toHaveCount(4);
      await expect(p.locator('body')).toHaveAttribute('data-m', 'tab');
      const people = (await p.locator('.people').boundingBox())!;
      expect(people.y + people.height, 'ряд людей на першому екрані').toBeLessThanOrEqual(height);
      // блок ігор показує одну вибрану гру: її плита на екран заввишки, друга схована до перемикання
      const slab = (await p.locator('.gs[data-g="codenames"]').boundingBox())!;
      expect(slab.height, 'плита на екран').toBeLessThanOrEqual(height);
      await expect(p.locator('.gs[data-g="detective"]')).toBeHidden();
      const face = (await p.locator('.gs[data-g="codenames"] .sl-f').boundingBox())!, go = (await p.locator('.gs[data-g="codenames"] .go').boundingBox())!;
      expect(go.y + go.height, '«Грати» на лиці плити').toBeLessThanOrEqual(face.y + face.height + 0.5);
      expect(go.height).toBeGreaterThanOrEqual(44);
      expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await ctx.close();
    } finally {
      socks.forEach((s) => s.close());
    }
  });
}
