// Повна партія «Хто я?» (docs/spec-whoami.md): 4 контексти через UI, справжній сервер і сокети.
// Кімната, вибір гри, набір, старт, своя картка сорочкою (слова немає в DOM), «Так» і «Ні» з порогом більшості, «Далі»,
// «Здаюсь» з підтвердженням, «Вгадано», підсумки зі словами, «До кімнати».
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from '../../src/server/main.ts';
import { enter, makeRoom, person, remote, truth, world } from './journeys-kit.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);

type P = { name: string; ctx: BrowserContext; page: Page; id: string };

async function player(browser: Browser, name: string, phone: boolean): Promise<P> {
  const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } });
  return { name, ctx, page: await ctx.newPage(), id: '' };
}
const myId = (p: P) => p.page.locator('.wh-seat.is-me').getAttribute('data-id');
const askerId = (p: P) => p.page.locator('.wh-seat.is-asker').getAttribute('data-id');
/** Слова на картках столу цієї сторінки: id → слово чи null (сорочка). */
const table = (p: P) => p.page.$$eval('.wh-table .wh-seat', (ls) => Object.fromEntries(ls.map((l) => [(l as HTMLElement).dataset.id!, l.querySelector('.wh-word')?.textContent ?? null])));
/** Чи є слово в тексті цілим словом, без регістру, після того як прибрано чужі картки: «Тор» не ловиться в «Термінатор», «Анна» в «Анна Ярославна». */
function leaks(text: string, word: string, others: string[]) {
  const esc = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const o of [...others].sort((x, y) => y.length - x.length)) text = text.replace(new RegExp(esc(o), 'giu'), ' ');
  return new RegExp(`(?<!\\p{L})${esc(word)}(?!\\p{L})`, 'iu').test(text);
}
const answer = (p: P, name: RegExp) => p.page.locator('.wh-ans').getByRole('button', { name });

test('«Хто я?»: повна партія на 4, своя картка схована, голоси, здача, вгадування, підсумки', async ({ browser }) => {
  test.setTimeout(120_000);
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-e2e-wh-'));
  const srv = await start({ port: 0, dataDir });
  const base = `http://localhost:${srv.port}`;
  const all: P[] = [];
  try {
    const host = await player(browser, 'Іван', false);
    all.push(host);
    await host.page.goto(base + '/');
    await host.page.fill('#nick', 'Іван');
    await host.page.getByRole('button', { name: 'Створити кімнату' }).click();
    await host.page.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
    const url = host.page.url();
    const room = url.split('/').at(-1)!;
    // гру обирає той, хто керує: той самий шлях, що «Грати» на головній
    expect(await host.page.evaluate(async (id) => (await fetch(`/api/rooms/${id}/pick`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ game: 'whoami' }) })).status, room)).toBe(204);
    await host.page.reload();
    await expect(host.page.locator('main.wh-lobby')).toBeVisible();
    await expect(host.page.locator('.wh-lobby .btn--more')).toHaveText('Запросити+2');   // сам: кличе друзів, а не вимкнена кнопка
    // правила в шторці поверх лобі, сокет живий
    await host.page.locator('.wh-lobby a[href="/rules/whoami"]').click();
    const sheet = host.page.locator('dialog.rs[open]');
    await expect(sheet.locator('.rs__title')).toHaveText('Хто я?');
    await host.page.keyboard.press('Escape');
    await expect(host.page.locator('dialog.rs')).toHaveCount(0);

    for (const [name, phone] of [['Оля', true], ['Марко', false], ['Денис', true]] as const) {
      const g = await player(browser, name, phone);
      all.push(g);
      await g.page.goto(url);
      await g.page.fill('#nick', name);
      await g.page.getByRole('button', { name: 'Увійти' }).click();
      await expect(g.page.locator('main.wh-lobby')).toBeVisible();
    }
    for (const p of all) await expect(p.page.locator('.wh-lobby .seat.pp')).toHaveCount(4);
    // шеврон біля назви лише в того, хто керує: інша гра і назад, підготовка міняється в усіх
    for (const p of all.slice(1)) await expect(p.page.locator('.gpick')).toHaveCount(0);
    await host.page.locator('.wh-lobby .gpick').click();
    await host.page.getByRole('dialog').getByRole('button', { name: /Кодові імена/ }).click();
    for (const p of all) await expect(p.page.locator('main.launch[data-game="codenames"]')).toBeVisible();
    await host.page.locator('.gpick').click();
    await host.page.getByRole('dialog').getByRole('button', { name: /Хто я\?/ }).click();
    for (const p of all) await expect(p.page.locator('main.wh-lobby .seat.pp')).toHaveCount(4);
    // набір обирає той, хто керує; інші бачать вибір і не мають «Почати»
    await host.page.getByRole('radio', { name: 'Тварини' }).click();
    // набір у того, хто керує, ямкою вибору; решта бачить обраний серед фактів (room/lobby.tsx)
    await expect(host.page.getByRole('radio', { name: 'Тварини' })).toHaveAttribute('aria-checked', 'true');
    for (const p of all.slice(1)) {
      await expect(p.page.locator('.wh-lobby .meta')).toContainText('Тварини');
      await expect(p.page.getByRole('radio')).toHaveCount(0);
    }
    await expect(all[2].page.getByRole('button', { name: 'Почати' })).toHaveCount(0);
    await host.page.getByRole('button', { name: 'Почати' }).click();
    for (const p of all) await expect(p.page.locator('main.wh-play[data-phase="play"]')).toBeVisible();
    for (const p of all) p.id = (await myId(p))!;
    const byId = (id: string) => all.find((p) => p.id === id)!;

    // своя картка сорочкою, чужі зі словом; свого слова немає ніде в DOM сторінки
    for (const p of all) await expect(p.page.locator('.wh-table .wh-seat:not(.is-me) .wh-word')).toHaveCount(3);   // роздача: чужі картки лягли й відкрились
    const seen = await Promise.all(all.map(table));
    for (const [i, p] of all.entries()) {
      expect(seen[i][p.id], `${p.name}: своя картка сорочкою`).toBeNull();
      const mine = seen[(i + 1) % all.length][p.id]!;
      expect(mine).toBeTruthy();
      expect(leaks(await p.page.content(), mine, Object.values(seen[i]).filter((w) => w !== null)), `${p.name}: своє слово не в DOM`).toBe(false);
      for (const o of all) if (o !== p) expect(seen[i][o.id], `${p.name} бачить слово ${o.name}`).toBeTruthy();
    }
    // на телефоні без горизонтального скролу
    for (const p of all.filter((x) => x.page.viewportSize()!.width < 768)) expect(await p.page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

    const voters = async () => {
      const a = (await askerId(host))!;
      return { asker: byId(a), voters: all.filter((p) => p.id !== a) };
    };
    /** Два голоси з трьох це більшість: питання закривається, третій голос не потрібен. */
    const vote = async (vs: P[], name: RegExp) => {
      for (const p of vs.slice(0, 2)) {
        await answer(p, name).click();
        if (p !== vs[1]) await expect(answer(p, name)).toHaveAttribute('aria-pressed', 'true');
      }
    };

    // «Так»: той самий питає далі, лічильник питань +1
    let { asker, voters: vs } = await voters();
    await expect(asker.page.locator('.wh-head')).toContainText('Твоє питання');
    await expect(asker.page.locator('.wh-ans button')).toHaveCount(0);
    await vote(vs, /^Так/);
    await expect(asker.page.locator('.wh-head__n')).toHaveText(/^1 з \d+$/);
    expect(await askerId(host)).toBe(asker.id);
    // відповідь лягла рядком нотаток лише на його картку; текст переживає перезавантаження й до інших не йде
    const noter = asker, note = noter.page.locator('.wh-seat.is-me .wh-notes input');
    await expect(note).toHaveCount(1);
    for (const p of vs) await expect(p.page.locator('.wh-notes')).toHaveCount(0);
    await note.fill('має хвіст');
    await noter.page.reload();
    await expect(note).toHaveValue('має хвіст');
    for (const p of vs) expect(await p.page.content()).not.toContain('має хвіст');
    // один «Ні» і «Далі» того, хто питає: хід іде далі
    await answer(vs[0], /^Ні/).click();
    await expect(answer(vs[0], /^Ні/)).toHaveAttribute('aria-pressed', 'true');
    await asker.page.getByRole('button', { name: 'Далі' }).click();
    await expect.poll(() => askerId(host)).not.toBe(asker.id);

    // «Здаюсь» з другого натиску: картка відкривається і власнику
    ({ asker, voters: vs } = await voters());
    const gaveWord = (await table(vs[0]))[asker.id]!;
    await asker.page.getByRole('button', { name: 'Здаюсь' }).click();
    await expect(asker.page.getByRole('button', { name: 'Так, здаюсь' })).toBeVisible();
    expect(await askerId(host)).toBe(asker.id);
    await asker.page.waitForTimeout(500);   // другий натиск одразу після першого кнопка ковтає (shared/sure.ts SETTLE)
    await asker.page.getByRole('button', { name: 'Так, здаюсь' }).click();
    await expect.poll(() => askerId(host)).not.toBe(asker.id);
    await expect(asker.page.locator(`.wh-seat[data-id="${asker.id}"] .wh-word`)).toHaveText(gaveWord.toLocaleUpperCase('uk'));

    // далі кожен вгадує з першого питання
    for (let i = 0; i < 6 && !(await host.page.locator('main.wh-play[data-phase="over"]').count()); i++) {
      ({ asker, voters: vs } = await voters());
      const was = asker.id;
      await vote(vs, /^Вгадано/);
      // між останнім «Вгадано» і підсумками буває кадр без того, хто питає: читаємо без очікування, інакше getAttribute чекає довше за poll
      await expect.poll(() => host.page.evaluate((was) => !!document.querySelector('main.wh-play[data-phase="over"]')
        || (document.querySelector('.wh-seat.is-asker')?.getAttribute('data-id') ?? was) !== was, was)).toBe(true);
    }
    for (const p of all) await expect(p.page.locator('main.wh-play[data-phase="over"]')).toBeVisible();
    await expect(noter.page.locator('.wh-notes')).toHaveCount(0);   // картка відкрита: на ній слово
    // на підсумках кожен бачить і своє слово; переможці в аркуші підсумків, слово кожного там же
    const fin = await Promise.all(all.map(table));
    for (const [i, p] of all.entries()) expect(fin[i][p.id], `${p.name}: своє слово відкрито`).toBe(seen[(i + 1) % all.length][p.id]);
    await expect(host.page.locator('dialog.res')).toContainText('Перемога');
    await expect(host.page.locator('.res__word')).toHaveCount(all.length);
    await expect(all[1].page.getByRole('button', { name: 'Ще раз' })).toHaveCount(0);
    await host.page.getByRole('button', { name: 'До кімнати' }).click();
    for (const p of all) await expect(p.page.locator('main.wh-lobby')).toBeVisible();
  } finally {
    for (const p of all) await p.ctx.close();
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('«Хто я?»: стіл догорює попередній хід, фішки голосів на сцені, нотатка не губить фокус, телефон без скролу', async ({ browser }) => {
  test.setTimeout(90_000);
  const w = await world();
  try {
    const all = [await person(browser, w, 'Іван'), await person(browser, w, 'Оля', true), await person(browser, w, 'Марко')];
    const id = await makeRoom(w, all[0], 'whoami');
    for (const p of all) await enter(w, p, id);
    for (const p of all) await remote(w, p, id);
    await all[1].page.setViewportSize({ width: 360, height: 640 });
    const st = () => truth(w, id) as { seats: string[]; asker: string; q: number; turn: number; votes: Record<string, string> };
    const stage = (p: (typeof all)[number]) => p.page.locator('.wh-seat.is-asker');
    await all[0].remote!.must({ type: 'start' });
    for (const p of all) await expect(p.page.locator('.wh-seat:not(.is-me) .wh-word')).toHaveCount(2);
    for (const p of all) await expect(p.page.locator('.flights > *')).toHaveCount(0);   // колода й копії карток прибрані

    const asker = all.find((p) => p.id === st().asker)!, [a, b] = all.filter((p) => p !== asker);
    const say = async (answer: string) => { const q = st().q; for (const p of [a, b]) await p.remote!.must({ type: 'vote', q, answer }); };
    // голос лягає фішкою на сцену в усіх, кожна відповідь зі своїм підписом
    await a.remote!.must({ type: 'vote', q: st().q, answer: 'yes' });
    for (const p of all) await expect(stage(p).locator(`[data-vote="${a.id}"]`)).toHaveAttribute('aria-label', `${a.name}: Так`);
    await b.remote!.must({ type: 'vote', q: st().q, answer: 'yes' });
    for (const p of all) await expect(p.page.locator('.wh-chip')).toHaveCount(0);

    // «Ні»: хід уже в іншого, а на столі ще попередній зі штампом; далі сцена того, хто питає тепер
    const note = asker.page.locator('.wh-seat.is-me .wh-notes input').first();
    await note.fill('має хвіст');
    await asker.page.evaluate(() => {
      const seen: string[] = ((window as unknown as { seen: string[] }).seen = []);
      const look = () => { const id = document.querySelector('.is-asker')?.getAttribute('data-id') ?? '', s = `${id}${document.querySelector('.wh-stamp.is-no') ? ' ні' : ''}`; if (seen.at(-1) !== s) seen.push(s); };
      look();
      new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true });
    });
    await say('no');
    const next = st().asker;
    expect(next).not.toBe(asker.id);
    const seen = () => asker.page.evaluate(() => (window as unknown as { seen: string[] }).seen);
    await expect.poll(async () => (await seen()).at(-1)).toBe(next);
    expect(await seen()).toContain(`${asker.id} ні`);
    // картка переїхала зі сцени в ряд, а поле те саме: фокус і текст на місці
    await expect(asker.page.locator('.wh-seat.is-me .wh-notes input:focus')).toHaveValue('має хвіст');

    // стіл ще стоїть на закритому питанні: тап по ньому не лягає голосом на питання наступного
    const { seats, asker: by } = st(), to = seats[(seats.indexOf(by) + 1) % 3], late = all.find((p) => p.id !== by && p.id !== to)!;
    await expect(late.page.locator('.wh-stamp')).toHaveCount(0);
    const tapped = late.page.evaluate(() => new Promise<void>((ok) => {
      const f = () => { if (!document.querySelector('.wh-stamp.is-no')) return void requestAnimationFrame(f); document.querySelector<HTMLElement>('button.wh-a.is-no')!.click(); ok(); };
      f();
    }));
    for (const p of all) if (p.id !== by) await p.remote!.must({ type: 'vote', q: st().q, answer: 'no' });
    const asked = st().q;
    await tapped;
    await expect(stage(late)).toHaveAttribute('data-id', to);
    expect([st().asker, st().q, st().votes]).toEqual([to, asked, {}]);

    // кілька пропусків посеред руху: сцена одна, у того, хто питає, і нічого не висить
    for (let i = 0; i < 4; i++) { await all[0].remote!.must({ type: 'skip', turn: st().turn }); await all[0].page.waitForTimeout(120); }
    for (const p of all) {
      await expect(stage(p)).toHaveAttribute('data-id', st().asker);
      await expect.poll(() => p.page.evaluate(() => document.querySelector('.wh-table')!.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length)).toBe(0);
    }
    const over = await all[1].page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight]);
    expect(Math.max(...over), '360 на 640 без скролу').toBeLessThanOrEqual(0);
  } finally {
    await w.close();
  }
});
