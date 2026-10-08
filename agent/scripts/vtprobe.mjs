// Перехід сторінок: чи він іде, і колір пікселя кришки до / під час (x0.1) / після. Кришка не має спалахувати папером (spec 2.7).
// node agent/scripts/vtprobe.mjs [PORT] [OUT]
import { chromium } from '@playwright/test';
import { mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const PORT = process.argv[2] ?? '3303';
const BASE = `http://localhost:${PORT}`;
const OUT = resolve(process.argv[3] ?? 'agent/previews/vtprobe');
const DESK = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };
const PHONE = { viewport: { width: 375, height: 667 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true };
const cases = [
  ['desk-codenames', DESK, [100, 100], '/', (p) => p.locator('[data-new=codenames]').click({ noWaitAfter: true })],
  ['desk-code', DESK, [100, 100], '/', async (p) => { const r = await fetch(`${BASE}/api/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: BASE }, body: '{"game":"detective"}' }); await p.keyboard.type((await r.json()).code); }],
  ['desk-room-home', DESK, [100, 100], 'room', (p) => p.locator('a.lid').click({ noWaitAfter: true })],
  ['phone-detective', PHONE, [60, 20], '/', (p) => p.locator('[data-new=detective]').tap({ noWaitAfter: true })],
];

rmSync(OUT, { recursive: true, force: true });
const b = await chromium.launch();
const res = {};
for (const [name, opts, [x, y], from, act] of cases) {
  const ctx = await b.newContext(opts);
  await ctx.addCookies([{ name: 'kb_dealt', value: '1', url: BASE }]);
  await ctx.addInitScript(() => addEventListener('pagereveal', (e) => {
    const vt = e.viewTransition; window.__vt = { has: !!vt };
    vt?.ready.then(() => { window.__vt.ready = true; }, (er) => { window.__vt.err = String(er); });
  }));
  const p = await ctx.newPage();
  let path = '/';
  if (from === 'room') { const r = await fetch(`${BASE}/api/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: BASE }, body: '{"game":"codenames"}' }); path = `/r/${(await r.json()).code}`; }
  await p.goto(BASE + path); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(2300);
  const dir = join(OUT, name); mkdirSync(dir, { recursive: true });
  const shots = [];
  const snap = async (label) => { const buf = await p.screenshot({ path: join(dir, `${label}.png`) }).catch(() => null); if (buf) shots.push([label, buf]); };
  await snap('before');
  const cdp = await ctx.newCDPSession(p); await cdp.send('Animation.enable'); await cdp.send('Animation.setPlaybackRate', { playbackRate: 0.1 });
  await act(p);
  const t0 = Date.now();
  for (let i = 0; i < 14; i++) { await snap(String(i * 400).padStart(4, '0')); while (Date.now() < t0 + (i + 1) * 400) await p.waitForTimeout(20); }
  await p.waitForTimeout(800);
  await snap('after');
  const vt = await p.evaluate(() => window.__vt ?? null).catch(() => null);
  // Колір пікселя кришки в кожному кадрі (декодує сам браузер)
  const dec = await b.newPage();
  const px = {};
  for (const [label, buf] of shots) {
    px[label] = await dec.evaluate(async ([src, x, y]) => { const i = new Image(); i.src = src; await i.decode(); const c = new OffscreenCanvas(i.width, i.height); const g = c.getContext('2d'); g.drawImage(i, 0, 0); return Array.from(g.getImageData(x, y, 1, 1).data).slice(0, 3).join(','); }, ['data:image/png;base64,' + buf.toString('base64'), x, y]);
  }
  await dec.close();
  res[name] = { url: p.url().replace(BASE, ''), vt, lid: px };
  await ctx.close();
}
await b.close();
console.log(JSON.stringify(res, null, 1));
