// Прохід живим застосунком усіма ролями для звірки (review-live.md): новачок, той, хто керує, гість, той, хто підказує, той, хто відгадує,
// глядач, гравець офлайн. Шлях: кімната → запуск → хід → відкриття → фінал → розбір → «Ще раз». Кожен крок на 1440×900 і 390×844.
// Свій сервер на вільному порту з тимчасовою БД (dist має бути зібраний). Запуск: node agent/scripts/v6-walk.mjs [OUT]
import { chromium } from '@playwright/test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { start } from '../../src/server/main.ts';

const OUT = resolve(process.argv[2] ?? join(import.meta.dirname, '../previews/v6-walk'));
for (const d of ['d', 'm']) mkdirSync(join(OUT, d), { recursive: true });
const dataDir = mkdtempSync(join(tmpdir(), 'korobka-walk-'));
const srv = await start({ port: 0, dataDir });
const base = `http://127.0.0.1:${srv.port}`;
const browser = await chromium.launch();
const A = (c, s, p = 'solid') => ({ c, s, p });
const P = { ivan: ['Іван', A(5, 'leaf')], olya: ['Оля', A(2, 'ring', 'dots')], marko: ['Марко', A(1, 'tri')], denys: ['Денис', A(6, 'plus', 'split')], katia: ['Катя', A(4, 'rhomb', 'stripes')], taras: ['Тарас', A(7, 'arch')] };
const who = {};
const errors = [];
async function person(id, profile = true) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${id}: ${e.message}`));
  await page.goto(base + '/');
  if (profile) {
    const [name, avatar] = P[id];
    await page.evaluate(async (b) => { await fetch('/api/profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); }, { name, avatar });
  }
  return (who[id] = { id, ctx, page });
}
let n = 0;
/** Кадр кроку для кількох ролей одразу: <крок>-<роль> на обох ширинах. */
async function shot(step, ...ids) {
  n++;
  for (const id of ids) {
    const { page } = who[id];
    for (const [dir, width, height] of [['d', 1440, 900], ['m', 390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(700);
      await page.screenshot({ path: join(OUT, dir, `${String(n).padStart(2, '0')}-${step}-${id}.png`) });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(150);
  }
}
const state = (id) => who[id].page.evaluate(() => ({
  team: document.querySelector('main[data-my-team]')?.dataset.myTeam ?? null,
  composing: !!document.querySelector('.cmp__word'),
  guessing: !!document.querySelector('.cn-rev'),
  keys: [...document.querySelectorAll('.cn-board .tile')].map((t) => t.className.match(/\bk-([abnx])\b/)?.[1] ?? null),
}));
try {
  for (const id of ['ivan', 'olya', 'marko', 'denys', 'katia']) await person(id);
  await person('taras', false);
  const code = await who.ivan.page.evaluate(async () => (await (await fetch('/api/rooms', { method: 'POST' })).json()).code);
  await who.ivan.page.goto(`${base}/r/${code}`);
  await who.ivan.page.waitForSelector('main.launch');
  await shot('room-alone', 'ivan');
  for (const id of ['olya', 'marko', 'denys', 'katia']) { await who[id].page.goto(`${base}/r/${code}`); await who[id].page.waitForSelector('main.launch'); }
  // новачок без ніка: крок профілю за посиланням
  await who.taras.page.goto(`${base}/r/${code}`);
  await who.taras.page.waitForSelector('#nick');
  await shot('newcomer', 'taras');
  await who.taras.page.fill('#nick', 'Тарас');
  await who.taras.page.getByRole('button', { name: 'Увійти' }).click();
  await who.taras.page.waitForSelector('main.launch');
  await who.ivan.page.waitForFunction(() => document.querySelectorAll('.places [data-fly]:not(:has(.place--free))').length >= 6);
  await shot('room', 'ivan', 'olya');
  // меню гравця в того, хто керує
  await who.ivan.page.locator('button.place', { hasText: 'Денис' }).click();
  await shot('player-menu', 'ivan');
  await who.ivan.page.keyboard.press('Escape');
  // глядач і гравець офлайн
  await who.taras.page.getByRole('button', { name: 'Дивитися' }).click();
  await who.katia.ctx.setOffline(true);
  await who.ivan.page.waitForTimeout(13000);
  await shot('room-watch-offline', 'ivan', 'taras', 'katia');
  await who.katia.ctx.setOffline(false);
  await who.katia.page.waitForTimeout(2500);
  // таймер і старт
  await who.ivan.page.getByRole('radio', { name: '90 с' }).click();
  // кнопка запуску каже, чого бракує («Нікому відгадувати»): тоді той, хто керує, садить глядача назад меню гравця
  const start = who.ivan.page.locator('.lob-dock .btn--primary');
  if (await start.isDisabled()) {
    await who.ivan.page.locator('button.who', { hasText: 'Тарас' }).click();
    await who.ivan.page.getByRole('dialog').getByRole('button', { name: /^До / }).first().click();
    await who.ivan.page.waitForTimeout(800);
  }
  if (await start.isDisabled()) { await who.ivan.page.getByRole('button', { name: 'Перемішати' }).click(); await who.ivan.page.waitForTimeout(800); }
  await shot('room-ready', 'ivan', 'marko');
  await start.click();
  const seated = ['ivan', 'olya', 'marko', 'denys', 'katia', 'taras'];
  for (const id of seated) await who[id].page.waitForSelector('.cn-board .tile');
  const st = Object.fromEntries(await Promise.all(seated.map(async (id) => [id, await state(id)])));
  const cap = seated.find((id) => st[id].composing), team = st[cap].team;
  const rivalCap = seated.find((id) => st[id].keys.some(Boolean) && id !== cap);
  const guesser = seated.find((id) => st[id].team === team && id !== cap && !st[id].keys.some(Boolean));
  const rival = seated.find((id) => st[id].team && st[id].team !== team && id !== rivalCap);
  const watcher = seated.find((id) => !st[id].team);
  console.log(JSON.stringify({ cap, team, rivalCap, guesser, rival, watcher }));
  await shot('clue', cap, guesser, rival, ...(watcher ? [watcher] : []));
  // підказка: два свої слова
  const mine = st[cap].keys.flatMap((k, i) => (k === team ? [i] : [])).slice(0, 2);
  await who[cap].page.fill('.cmp__word', 'ріка');
  for (const i of mine) await who[cap].page.locator(`.tile[data-i="${i}"]`).click();
  await shot('clue-ready', cap);
  await who[cap].page.getByRole('button', { name: 'Надіслати' }).click();
  await who[guesser].page.waitForSelector('.clue__word');
  await shot('guess', guesser, cap, rival);
  await who[guesser].page.locator(`.tile[data-i="${mine[0]}"]`).click();
  await who[guesser].page.waitForSelector('.tile.is-mine');
  await shot('guess-marked', guesser, cap);
  await who[guesser].page.locator('.cn-rev').click();
  await who[guesser].page.waitForTimeout(1200);
  await shot('revealed', guesser, rival);
  // «← Кімната» посеред партії
  await who[guesser].page.locator('.capsule__back').click();
  await who[guesser].page.waitForSelector('main.launch');
  await shot('peek', guesser);
  await who[guesser].page.locator('.live').first().click();
  // промах: нейтральне слово, хід переходить
  const neutral = st[cap].keys.findIndex((k) => k === 'n');
  await who[guesser].page.locator(`.tile[data-i="${neutral}"]`).click();
  await who[guesser].page.locator('.cn-rev').click();
  await who[rivalCap].page.waitForSelector('.cmp__word');
  await shot('turn-passed', rivalCap, guesser);
  // фінал: чорна картка від суперників
  const rmine = st[rivalCap].keys.flatMap((k, i) => (k !== team && k !== 'n' && k !== 'x' && k ? [i] : [])).slice(0, 1);
  await who[rivalCap].page.fill('.cmp__word', 'ніч');
  await who[rivalCap].page.locator(`.tile[data-i="${rmine[0]}"]`).click();
  await who[rivalCap].page.getByRole('button', { name: 'Надіслати' }).click();
  await who[rival].page.waitForSelector('.cn-rev');
  const black = st[cap].keys.findIndex((k) => k === 'x');
  await who[rival].page.locator(`.tile[data-i="${black}"]`).click();
  await who[rival].page.locator('.cn-rev').click();
  for (const id of ['ivan', guesser]) await who[id].page.waitForSelector('dialog.res[open]');
  await who.ivan.page.waitForTimeout(3500);
  const guest = seated.find((id) => id !== 'ivan' && id !== watcher);
  await shot('final', 'ivan', guest, ...(watcher ? [watcher] : []));
  // розбір: згорнути аркуш і тапнути підказку в історії
  await who[guest].page.locator('.res__handle').click();
  await who[guest].page.waitForTimeout(600);
  await who[guest].page.locator('button.history__c').first().click();
  n++;
  for (const [dir, width, height] of [['d', 1440, 900]]) {
    await who[guest].page.setViewportSize({ width, height });
    await who[guest].page.waitForTimeout(300);
    await who[guest].page.screenshot({ path: join(OUT, dir, `${String(n).padStart(2, '0')}-review-${guest}.png`) });
  }
  await who[guest].page.setViewportSize({ width: 390, height: 844 });
  await who[guest].page.waitForTimeout(400);
  if (!(await who[guest].page.locator('.m-hist li.is-spot').count())) await who[guest].page.locator('.m-hist button').first().click();
  await who[guest].page.waitForSelector('.m-hist li.is-spot');   // розбір на телефоні: промах має бути гучним
  await who[guest].page.screenshot({ path: join(OUT, 'm', `${String(n).padStart(2, '0')}-review-${guest}.png`) });
  await who[guest].page.setViewportSize({ width: 1440, height: 900 });
  // «Ще раз»
  await who.ivan.page.getByRole('button', { name: 'Ще раз' }).click();
  await who.ivan.page.waitForSelector('.turn');
  await shot('rematch', 'ivan', guest);
} catch (e) {
  console.error('walk:', e.message.split('\n')[0]);
} finally {
  await browser.close();
  await srv.close?.();
  rmSync(dataDir, { recursive: true, force: true });
}
if (errors.length) console.error(errors.join('\n'));
console.log(`v6-walk: ${OUT}`);
process.exit(0);
