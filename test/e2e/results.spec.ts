// Плакат підсумків (src/room/Results.tsx, results.css) на справжній партії «Хто я?»: від одного до шести переможців і без жодного, десятеро
// за столом з ніками на 12 широких літер, на кожному розмірі, з чатом і без. Нічого не обрізано, не накладається й не ховається за смугою.
import { expect, test, type Page } from '@playwright/test';
import { S } from '../../src/shared/strings/index.ts';
import { bot, clean, enter, hide, makeRoom, person, remote, synced, truth, world } from './journeys-kit.ts';
import { closeContexts } from './support.ts';

if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

const NAMES = ['Максиміліан', 'Наталія-Вікт', 'ЖОРА ЖОРЖОВИ', 'Жанна-Мирос', 'Ю', 'Христофор', 'Щедрий Мамо', 'Святослав', 'Оля'];
const SIZES = [[667, 375], [844, 390], [360, 640], [390, 844], [768, 1024], [1024, 768], [1366, 650], [1440, 900], [2000, 990]] as const;

/** Що не так у розкладці: вилізло з коробки, накладається, за краєм аркуша чи прокручується. */
const faults = (page: Page) => page.evaluate(() => {
  const res = document.querySelector<HTMLElement>('.res')!, R = res.getBoundingClientRect(), bad: string[] = [];
  const all = (s: string) => [...res.querySelectorAll<HTMLElement>(s)].filter((e) => e.getClientRects().length);
  const box = (e: Element) => e.getBoundingClientRect();
  for (const e of all('.res__n, .who__n, .res__word, .res__gt, .res__s, .btn, .hold__t, .res__pts')) {
    const b = box(e), what = `${e.className} «${e.textContent}»`;
    if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline') bad.push(`обрізано ${what}`);
    if (b.left < R.left - 1 || b.right > R.right + 1 || b.bottom > Math.min(R.bottom, innerHeight) + 1) bad.push(`за краєм ${what}`);
  }
  const blocks = all('.res__win li, .res__rest .who, .res__game, .res__cta > *, .res__top > .rail');
  blocks.forEach((a, i) => blocks.slice(i + 1).forEach((b) => {
    const [p, q] = [box(a), box(b)];
    if (p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1) bad.push(`накладається ${a.className} «${a.textContent}» і ${b.className} «${b.textContent}»`);
  }));
  for (const li of all('.res__win li')) {
    const n = li.querySelector('.res__n')!, fs = parseFloat(getComputedStyle(n).fontSize);
    if (li.clientHeight < 38) bad.push(`плита ${li.clientHeight} px «${n.textContent}»`);
    if (innerWidth < 500 && li.clientHeight > 70 && /[- ]/.test(n.textContent) && fs < 10) bad.push(`нік ${fs} px «${n.textContent}»`);
    const sg = li.querySelector('.sign')!, g = document.createRange();   // чорне на чорному не прочитати
    g.selectNodeContents(n);
    if (getComputedStyle(sg).opacity === '1' && [...g.getClientRects()].some((r) => r.right > box(sg).left + 3 && r.left < box(sg).right && r.bottom > box(sg).top + 3 && r.top < box(sg).bottom - 3)) bad.push(`нік на знаку «${n.textContent}»`);
    const parts = [...li.querySelectorAll('.res__n, .res__word, .res__x, .res__end')].filter((e) => e.getClientRects().length && getComputedStyle(e).clipPath === 'none').map(box);
    if (parts.some((b, i) => i > 0 && b.top < parts[i - 1].bottom - 3)) bad.push(`рядки плити «${li.textContent}»`);
  }
  // ручка на всю ширину не лежить на плитках ігор і наліпках: тап по них не згортає аркуш
  for (const e of all('.res__game, .res__cta .btn, .rail--c > .rail__e')) {
    const b = box(e), h = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 4);
    if (h?.closest('.res__handle')) bad.push(`під ручкою ${e.className} «${e.getAttribute('aria-label') ?? e.textContent}»`);
  }
  const body = res.querySelector('.res__body')!;
  if (getComputedStyle(body).display !== 'contents' && body.scrollHeight > body.clientHeight + 1) bad.push(`прокрутка ${body.scrollHeight - body.clientHeight}`);
  if (document.documentElement.scrollWidth > innerWidth) bad.push('сторінка вшир');
  return bad;
});

test('плакат: від нуля до шести переможців з десяти, кожен розмір', async ({ browser }) => {
  test.setTimeout(150_000);
  const w = await world();
  try {
    const host = await person(browser, w, 'Іван'), guest = await person(browser, w, 'Марко', true);
    const id = await makeRoom(w, host, 'whoami');
    for (const p of [host, guest]) { await enter(w, p, id); await remote(w, p, id); }
    const bots = [];
    for (const n of NAMES.slice(0, 8)) bots.push(await bot(w, n, id));
    const ids = [...bots.map((b) => b.id), host.id, guest.id];
    await host.remote!.until((x) => x.members.length === ids.length, 'усі');
    await host.remote!.must({ type: 'start' });
    for (const n of [0, 1, 2, 3, 4, 6]) {
      const s = truth<{ cards: Record<string, { status: string }> }>(w, id);
      for (const x of ids.slice(0, n)) s.cards[x].status = 'got';
      await host.remote!.must({ type: 'endGame' });
      await synced(w, id, [host, guest]);
      for (const p of [host, guest]) {
        await p.page.reload();
        await expect(p.page.locator('.res')).toBeVisible();
        await p.page.evaluate(() => document.fonts.ready);
        await expect(p.page.locator('.res__win .delta')).toHaveCount(n);
        await expect(p.page.locator('.res__win li, .res__rest .who')).toHaveCount(ids.length);   // ніхто не виграв: плитами стоять усі
        for (const [width, height] of SIZES) {
          await p.page.setViewportSize({ width, height });
          if (n === 1 && width === 1440) expect(await p.page.locator('.res__game .cov').evaluateAll((l) => l.filter((e) => e.getBoundingClientRect().width > 60 && getComputedStyle(e).backgroundImage.includes('cover-')).length)).toBe(4);
          expect.soft(await faults(p.page), `${n} з ${ids.length}, ${p.name}, ${width}x${height}`).toEqual([]);
        }
      }
      // чат колонкою: смуга вужча, а не під панеллю
      await host.page.locator('.chat-btn').click();
      for (const [width, height] of [[1440, 900], [1024, 768]] as const) {
        await host.page.setViewportSize({ width, height });
        expect.soft(await faults(host.page), `${n}, чат, ${width}`).toEqual([]);
        expect(await host.page.evaluate(() => document.querySelector('.res')!.getBoundingClientRect().right <= document.querySelector('.chat')!.getBoundingClientRect().left + 24), `${n}: смуга поруч з чатом`).toBe(true);
      }
      await host.page.locator('.chat-btn').click();
      await host.remote!.must({ type: 'rematch' });
    }
    await clean([host, guest]);
  } finally {
    await w.close();
  }
});

test('Змовник, скінчений до першого раунду: на столі обкладинка гри, а не порожнеча', async ({ browser }) => {
  const w = await world();
  try {
    const host = await person(browser, w, 'Іван');
    const id = await makeRoom(w, host, 'detective');
    await enter(w, host, id); await remote(w, host, id);
    for (const n of ['Оля', 'Марко', 'Катя']) await bot(w, n, id);
    await host.remote!.until((x) => x.members.length === 4, 'четверо');
    await host.remote!.must({ type: 'start' });
    await host.remote!.must({ type: 'endGame' });
    await expect(host.page.locator('.res')).toBeVisible();
    for (const [width, height] of [[360, 640], [390, 844], [1024, 768], [2000, 990]]) {
      await host.page.setViewportSize({ width, height });
      // видно над смугою: щонайменше половину малюнка
      await expect.poll(() => host.page.evaluate(() => {
        const c = document.querySelector('.dc-none .cov')!.getBoundingClientRect(), r = document.querySelector('.res')!.getBoundingClientRect();
        return c.width > 200 && (Math.min(c.bottom, r.top) - c.top) / c.height;
      }), `${width}`).toBeGreaterThan(0.5);
    }
    await clean([host]);
  } finally {
    await w.close();
  }
});

test('Бал масок без переможця: стіл доходить до смуги, порожнього доку немає', async ({ browser }) => {
  const w = await world();
  try {
    const host = await person(browser, w, 'Іван');
    const id = await makeRoom(w, host, 'masks');
    await enter(w, host, id); await remote(w, host, id);
    for (const n of ['Оля', 'Марко', 'Катя']) await bot(w, n, id);
    await host.remote!.until((x) => x.members.length === 4, 'четверо');
    await host.remote!.must({ type: 'start' });
    await host.remote!.must({ type: 'endGame' });
    await expect(host.page.locator('.res')).toBeVisible();
    for (const [width, height] of [[1024, 768], [1440, 900], [2000, 990]]) {
      await host.page.setViewportSize({ width, height });
      await expect.poll(() => host.page.evaluate(() => Math.round(document.querySelector('.res')!.getBoundingClientRect().top - document.querySelector('.mk-stage')!.getBoundingClientRect().bottom)), `${width}`).toBeLessThanOrEqual(32);
    }
    await clean([host]);
  } finally {
    await w.close();
  }
});

test('Бал масок, нічия двох і трьох: нік у два рядки не штовхає маску й гаманець на приріст', async ({ browser }) => {
  const w = await world();
  try {
    const host = await person(browser, w, 'Іван', true), id = await makeRoom(w, host, 'masks');
    await enter(w, host, id); await remote(w, host, id);
    const all = [];
    for (const n of ['Анна-Марія', 'Дід Панас', 'Марко', 'Катя']) all.push(await bot(w, n, id));
    await host.remote!.until((x) => x.members.length === 5, 'п’ятеро');
    type M = { phase: string; seats: string[]; coins: Record<string, number>; step: number; limit: number; turn: number };
    for (const n of [2, 3]) {
      await host.remote!.must({ type: n === 2 ? 'start' : 'rematch' });
      for (const r of [...all, host.remote!]) if (truth<M>(w, id).phase === 'show') await r.must({ type: 'ready' });
      const s = truth<M>(w, id);
      for (const x of s.seats) s.coins[x] = all.slice(0, n).some((b) => b.id === x) ? 9 : 6;
      s.step = s.limit - 1; s.phase = 'turn';   // північ
      await host.remote!.must({ type: 'skip', turn: s.turn });
      await synced(w, id, [host]);
      await host.page.reload();
      await expect(host.page.locator('.res__win .res__x')).toHaveCount(n);
      await host.page.evaluate(() => document.fonts.ready);
      for (const [width, height] of [[360, 640], [360, 740], [390, 844], [412, 915]]) {
        await host.page.setViewportSize({ width, height });
        // лише рядки плити: на 360x740 аркуш із маскою й двома переможцями гортається на 27 px, як і раніше
        expect.soft((await faults(host.page)).filter((x) => x.startsWith('рядки')), `${n}, ${width}x${height}`).toEqual([]);
      }
    }
    await clean([host]);
  } finally {
    await w.close();
  }
});

test('гість: «Хочу ще» світла, втиснута після голосу; у гнізді «Ще раз» його фішка', async ({ browser }) => {
  const w = await world();
  try {
    const host = await person(browser, w, 'Іван'), guest = await person(browser, w, 'Марко', true);
    const id = await makeRoom(w, host, 'whoami');
    for (const p of [host, guest]) { await enter(w, p, id); await remote(w, p, id); }
    const third = await bot(w, 'Оля', id);
    await host.remote!.until((x) => x.members.length === 3, 'троє');
    await host.remote!.must({ type: 'start' });
    await synced(w, id, [host]);
    await expect(host.page.locator('html'), 'у партії світ гри вночі').toHaveClass(/\bis-night\b/);
    await expect(host.page.locator('.rw .ly').first()).toBeAttached();
    await host.remote!.must({ type: 'endGame' });
    for (const p of [host, guest]) {
      await expect(p.page.locator('.rw .ly').first(), 'світ гри за підсумками').toBeAttached();
      await expect(p.page.locator('html'), 'з кінцем партії світло вмикається').not.toHaveClass(/\bis-night\b/);
      await expect(p.page.locator('.res__foot > .ct path').first(), 'коробка').toBeAttached();
    }
    const want = guest.page.getByRole('button', { name: S.resWant });
    await want.click();
    await expect(want).toHaveAttribute('aria-pressed', 'true');
    await expect(host.page.locator('.res__sock .av')).toHaveCount(1);
    await third.send({ t: 'room.want', on: true });
    await expect(host.page.locator('.res__again')).toHaveClass(/is-all/);
    await clean([host, guest]);
  } finally {
    await w.close();
  }
});

test('наліпка в переможця на плакаті: лягає на його плиту, знак плити лишається на місці', async ({ browser }) => {
  const w = await world();
  try {
    const host = await person(browser, w, 'Іван');
    const id = await makeRoom(w, host, 'whoami');
    await enter(w, host, id); await remote(w, host, id);
    const bots = [await bot(w, 'Оля', id), await bot(w, 'Марко', id)], to = bots[0].id;
    await host.remote!.until((x) => x.members.length === 3, 'троє');
    await host.remote!.must({ type: 'start' });
    truth<{ cards: Record<string, { status: string }> }>(w, id).cards[to].status = 'got';
    await host.remote!.must({ type: 'endGame' });
    await host.page.reload();
    for (const [width, height] of [[1440, 900], [390, 844]] as const) {
      await host.page.setViewportSize({ width, height });
      const sign = () => host.page.locator('.res__win .sign').evaluate((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top]; });
      const was = await sign();
      for (const e of [1, 2, 3]) await bots[1].send({ t: 'chat.react', e, to });
      const thr = host.page.locator(`.thr[data-to="${to}"]`);
      await expect(thr).toHaveCount(3);
      await host.page.waitForTimeout(560);   // удар і віддача
      const over = await thr.evaluateAll((l) => { const p = document.querySelector('.res__win li')!.getBoundingClientRect(); return l.filter((n) => { const r = n.firstElementChild!.getBoundingClientRect(); return r.left < p.left - 12 || r.right > p.right + 12 || r.top < p.top - 12 || r.bottom > p.bottom + 12; }).length; });
      expect(over, `${width}`).toBe(0);
      const now = await sign();
      expect(Math.max(Math.abs(now[0] - was[0]), Math.abs(now[1] - was[1])), `${width}: знак`).toBeLessThan(6);
      await expect(thr).toHaveCount(0, { timeout: 5000 });
      await host.page.waitForTimeout(1500);   // ліміт 5 за 3 с на людину
    }
    await clean([host]);
  } finally {
    await w.close();
  }
});

test('перемога: фішки зі столу сідають у свої плити; реванш посеред польоту, прихована вкладка й reduced motion лишають чистий кінець', async ({ browser }) => {
  test.setTimeout(90_000);
  const w = await world();
  try {
    const host = await person(browser, w, 'Іван'), guest = await person(browser, w, 'Марко', true), quiet = await person(browser, w, 'Катя');
    await quiet.page.emulateMedia({ reducedMotion: 'reduce' });
    const id = await makeRoom(w, host, 'whoami');
    for (const p of [host, guest, quiet]) { await enter(w, p, id); await remote(w, p, id); }
    await host.remote!.until((x) => x.members.length === 3, 'троє');
    await host.remote!.must({ type: 'start' });
    const end = async () => {
      await synced(w, id, [host, guest, quiet]);
      const s = truth<{ cards: Record<string, { status: string }> }>(w, id);
      for (const p of [host, guest]) s.cards[p.id].status = 'got';
      await host.remote!.must({ type: 'endGame' });
    };
    const slots = (page: Page) => page.locator('.res [data-slot]'), chips = (page: Page) => page.locator('.flights .res__chip');
    /** Кінцевий стан: жодного гнізда, чужого вузла в шарі чи анімації в аркуші. */
    const clear = (page: Page) => page.evaluate(() => ({
      left: document.querySelectorAll('.res [data-slot], .res[data-wait], .flights > *').length,
      moving: document.getAnimations().filter((a) => (a.effect as KeyframeEffect).target?.closest('.res, .wh-play') && (a.effect as KeyframeEffect).getKeyframes().length > 0 && a.playState === 'running').length,
      seen: [...document.querySelectorAll('.res__win .res__n')].filter((e) => getComputedStyle(e).visibility === 'visible').length,
    }));
    const done = { left: 0, moving: 0, seen: 2 };

    await end();
    await expect(quiet.page.locator('.res')).toBeVisible();
    expect(await slots(quiet.page).count(), 'reduced motion: одразу плити').toBe(0);
    await expect(slots(host.page)).toHaveCount(2);
    await expect(chips(host.page).first()).toBeAttached({ timeout: 5000 });
    for (const p of [host, guest]) await expect.poll(() => clear(p.page), { message: p.name, timeout: 8000 }).toEqual(done);
    await expect(host.page.locator('.res__cn').first()).toHaveText('1');

    // реванш, поки фішки летять: шар порожній, на новому столі нічого зайвого
    await host.remote!.must({ type: 'rematch' });
    await end();
    await expect(chips(host.page).first()).toBeAttached({ timeout: 5000 });
    await host.remote!.must({ type: 'rematch' });
    await synced(w, id, [host, guest, quiet]);
    await expect(host.page.locator('.res')).toHaveCount(0);
    await expect(chips(host.page)).toHaveCount(0);

    // вкладку сховали посеред виїзду: повернулись до готових підсумків
    await end();
    await expect(slots(host.page)).toHaveCount(2);
    await hide(host.page, true);
    await expect(slots(host.page)).toHaveCount(0);
    await hide(host.page, false);
    await expect.poll(() => clear(host.page), { timeout: 8000 }).toEqual(done);
    // перше завантаження з підсумками: без руху
    await host.page.reload();
    await expect(host.page.locator('.res')).toBeVisible();
    expect(await slots(host.page).count()).toBe(0);
    await clean([host, guest, quiet]);
  } finally {
    await w.close();
  }
});

test('кінець наживо без переможця: стіл стискається разом зі смугою, місця не вилазять за нього, сторінка не дістає прокрутки', async ({ browser }) => {
  test.setTimeout(60_000);
  const w = await world();
  try {
    for (const game of ['masks', 'whoami'] as const) {
      const host = await person(browser, w, 'Іван');
      const id = await makeRoom(w, host, game);
      await enter(w, host, id); await remote(w, host, id);
      for (const n of ['Оля', 'Марко', 'Катя', 'Денис']) await bot(w, n, id);
      await host.remote!.until((x) => x.members.length === 5, 'п’ятеро');
      await host.remote!.must({ type: 'start' });
      await host.page.waitForTimeout(3000);   // роздача лягла
      await host.page.evaluate(() => {
        const x = { page: 0, out: 0 }, look = () => {
          x.page = Math.max(x.page, document.documentElement.scrollHeight - innerHeight);
          const t = document.querySelector('.mk-stage')?.getBoundingClientRect();
          if (t) for (const s of document.querySelectorAll('.mk-spot__card')) x.out = Math.max(x.out, Math.round(s.getBoundingClientRect().bottom - t.bottom));
          requestAnimationFrame(() => setTimeout(look));   // після кадру: місця стають на нові точки з ResizeObserver, тобто вже після rAF
        };
        Object.assign(window, { __x: x });
        look();
      });
      await host.remote!.must({ type: 'endGame' });
      await expect(host.page.locator('.res')).toBeVisible();
      await expect(host.page.locator('.res[data-wait]')).toHaveCount(0);
      await host.page.waitForTimeout(700);
      expect(await host.page.evaluate(() => (window as unknown as { __x: unknown }).__x), game).toEqual({ page: 0, out: 0 });
      expect(await host.page.locator('.res').evaluate((e) => innerHeight - e.getBoundingClientRect().bottom), `${game}: смуга на місці`).toBeGreaterThanOrEqual(0);
      await clean([host]);
    }
  } finally {
    await w.close();
  }
});
