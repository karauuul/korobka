import { expect, test, type Browser, type Page, type WebSocketRoute } from '@playwright/test';
import WebSocket from 'ws';
import { closeContexts, entered } from './support.ts';

// Голий `node --test` за замовчуванням бере все з test/**; файл для Playwright, тож раннер Node його пропускає.
if (process.env.NODE_TEST_CONTEXT) process.exit(0);
test.afterEach(closeContexts);

// Вхід за посиланням (ідея 03): нік, Enter, і ти за столом. Справжній сервер і сокети.
/** Аудіо «твій хід» з цієї сторінки: скільки AudioContext створено і чи він грає (play() мовчить без running). */
const AUDIO = () => {
  const W = window as unknown as { acs: AudioContext[] };
  W.acs = [];
  const Base = window.AudioContext;
  window.AudioContext = class extends Base { constructor(o?: AudioContextOptions) { super(o); W.acs.push(this); } };
};
const audio = (p: Page) => p.evaluate(() => (window as unknown as { acs: AudioContext[] }).acs.map((c) => c.state));

async function room(browser: Browser) {
  const host = await (await browser.newContext()).newPage();
  await host.goto('/');
  await entered(host);
  await host.fill('#nick', 'Іван');
  await host.getByRole('button', { name: 'Створити кімнату' }).click();
  await host.waitForURL(/\/r\/[A-Za-z0-9]{10}$/);
  return host;
}

test('десктоп: каретка вже в «Нік», Enter саджає за стіл; на телефоні клавіатура сама не вискакує', async ({ browser }) => {
  const host = await room(browser);
  const url = host.url();

  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  await phone.goto(url);
  await expect(phone.locator('.door__party')).toContainText('Іван');
  await expect(phone.locator('#nick')).not.toBeFocused();
  // гра ще не почалась, але обрана видно: рядок під кодом і обведена плитка (обхід 06.12: двері малювали лише дошку Кодових імен)
  await expect(phone.locator('.door__live')).toHaveText('Кодові імена');
  await expect(phone.locator('.door__games .switch.is-on')).toContainText('Кодові імена');
  await expect(phone.locator('.door__games .switch.is-on')).toHaveCount(1);
  for (const b of await phone.locator('.door__games .switch__l b').all()) expect(await b.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);

  const guest = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await guest.addInitScript(AUDIO);
  await guest.addInitScript(() => {
    const flew: string[] = [], was = document.startViewTransition;
    Object.assign(window, { flew });
    document.startViewTransition = function (this: Document, f: ViewTransitionUpdateCallback) {
      const t = was.call(this, f);
      // пара є: група рухається зі старого місця на нове
      void t.ready.then(() => { for (const a of document.getAnimations()) { const n = /^::view-transition-group\((.+)\)$/.exec((a.effect as KeyframeEffect).pseudoElement ?? ''); if (n) flew.push(n[1]); } }, () => {});
      return t;
    } as typeof was;
  });
  await guest.goto(url);
  await expect(guest.locator('#nick')).toBeFocused();
  await expect(guest.locator('.door__live')).toHaveText('Кодові імена');   // гри ще немає: лише обрана, без крапки й хвилин
  await expect(guest.locator('.door__live .dot')).toHaveCount(0);
  // фішка піднята, поки летить POST профілю: тримаємо його, доки це не роздивились
  let land!: () => void;
  const landed = new Promise<void>((r) => { land = r; });
  await guest.route('**/api/profile', async (r) => {
    if (r.request().method() === 'POST') await landed;
    await r.continue();
  });
  await guest.keyboard.type('Оля');
  await guest.keyboard.press('Enter');
  await expect(guest.locator('.door.is-landing')).toBeVisible();
  land();
  await expect(guest.locator('main.launch')).toContainText('Іван');
  await expect(host.locator('main.launch')).toContainText('Оля');
  // двері стають лобі одним переходом: летить стіл і обидві фішки, моя теж, а не різкий кадр
  await expect.poll(() => guest.evaluate(() => (window as unknown as { flew: string[] }).flew.length)).toBe(3);
  expect(await guest.evaluate(() => (window as unknown as { flew: string[] }).flew)).toContain('art');
  // увійшла лише клавіатурою, без жодного pointer: стук «твій хід» однаково має чим звучати
  expect(await audio(guest)).toEqual(['running']);
});

/** Гравець без браузера: профіль через POST, сокет з його cookie, відповідає на hb. */
async function bot(baseURL: string, room: string, name: string) {
  const r = await fetch(`${baseURL}/api/profile`, {
    method: 'POST', headers: { origin: baseURL, 'content-type': 'application/json' }, body: JSON.stringify({ name, avatar: { c: 2, s: 'ring', p: 'dots' } }),
  });
  const ws = new WebSocket(`${baseURL.replace('http', 'ws')}/ws?room=${room}`, { headers: { cookie: r.headers.get('set-cookie')!.split(';')[0] }, origin: baseURL });
  ws.on('message', (d) => { if (JSON.parse(String(d)).t === 'hb') ws.send('{"t":"hb"}'); });
  return ws;
}

test('посеред партії: під кодом гра й хвилини', async ({ browser, baseURL }) => {
  const host = await room(browser);
  const id = host.url().split('/r/')[1];
  const socks: WebSocket[] = [];
  try {
    for (const name of ['Оля', 'Марко', 'Денис']) socks.push(await bot(baseURL!, id, name));
    await expect(host.locator('main.launch .place:not(.place--free)')).toHaveCount(4);
    await expect(host.locator('main.launch')).toBeVisible();
    await host.getByRole('button', { name: 'Почати' }).click();   // «гра йде» лише від старту партії: підготовка є в кімнаті завжди
    await expect(host.locator('.cn-board .tile')).toHaveCount(25);

    const guest = await (await browser.newContext()).newPage();
    await guest.clock.install();
    await guest.goto(host.url());
    await expect(guest.locator('.door__live')).toHaveText('Кодові імена · 1 хв');
    // друга хвилина починається рівно на межі від startedAt, а не через дві (рев’ю PR #4)
    await guest.clock.runFor(60_000);
    await expect(guest.locator('.door__live')).toHaveText('Кодові імена · 2 хв');
    await guest.fill('#nick', 'Катя');
    await guest.keyboard.press('Enter');
    await expect(guest.locator('.cn-board')).toBeVisible();   // партія вже йде: новенький одразу в грі
  } finally {
    socks.forEach((s) => s.close());
  }
});

// Рев’ю PR #4: POST пройшов, але сокет закрився 4001 до кінця посадки (cookie sid не збереглась). Крок профілю
// мусить прийняти наступний Enter і надіслати новий POST, а не застигнути з busy.
// Рев’ю PR #5: 4001 після живого знімка сесії (профіль загубився на перепідключенні). Крок профілю не тримає ні мітки
// «твій хід» схованої вкладки, ні Wake Lock, і на повернення у вкладку нового не просить.
test('4001 посеред посадки: повторний Enter шле новий POST і заводить у кімнату; 4001 посеред партії знімає увагу', async ({ browser, baseURL }) => {
  const host = await room(browser);
  const guest = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  // фальшивий navigator.wakeLock: скільки запитів і скільки з них звільнено
  await guest.addInitScript(() => {
    const W = window as unknown as { locks: { released: boolean }[] };
    W.locks = [];
    Object.defineProperty(Navigator.prototype, 'wakeLock', { configurable: true, get: () => ({
      request: async () => {
        const l = { released: false, release: async () => { l.released = true; } };
        W.locks.push(l);
        return l;
      },
    }) });
  });
  const locks = () => guest.evaluate(() => (window as unknown as { locks: { released: boolean }[] }).locks.map((l) => l.released));
  const hide = (h: boolean) => guest.evaluate((h) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
    document.dispatchEvent(new Event('visibilitychange'));
  }, h);
  let posts = 0, refuse = true;
  let page: WebSocketRoute | null = null, last = '';
  guest.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/profile')) posts++; });
  await guest.routeWebSocket(/\/ws\?room=/, (ws) => {
    if (refuse) return void ws.close({ code: 4001 });
    page = ws;
    const server = ws.connectToServer();
    ws.onMessage((m) => server.send(m));
    server.onMessage((m) => {
      if (JSON.parse(String(m)).t === 'room.state') last = String(m);
      ws.send(m);
    });
  });
  await guest.goto(host.url());
  await guest.locator('#nick').fill('Оля');
  await guest.locator('#nick').press('Enter');
  await expect.poll(() => posts).toBe(1);
  await expect(guest.locator('.door.is-landing')).toHaveCount(0);
  await expect(guest.locator('#nick')).toBeVisible();
  refuse = false;
  await guest.locator('#nick').press('Enter');
  await expect.poll(() => posts).toBe(2);
  await expect(guest.locator('main.launch')).toContainText('Іван');

  // ---------- 4001 посеред партії ----------
  const id = host.url().split('/r/')[1];
  const socks: WebSocket[] = [];
  try {
    for (const name of ['Марко', 'Денис']) socks.push(await bot(baseURL!, id, name));
    await expect(host.locator('main.launch .place:not(.place--free)')).toHaveCount(4);
    await expect(guest.locator('main.launch')).toBeVisible();
    expect(await locks()).toEqual([]);   // у підготовці екран гасне, як завжди: Wake Lock лише під час партії
    // знімок, де чекають на Олю: сторінка мусить почути перехід, тож шлемо його поверх справжнього
    await hide(true);
    const st = JSON.parse(last);
    const v = st.room.session.view;
    Object.assign(v, { phase: 'clue', turn: v.turn + 1, me: { team: v.team, role: 'captain' } });
    st.room.rev += 1;
    page!.send(JSON.stringify(st));
    await expect(guest).toHaveTitle('● Твій хід · коробка');

    page!.close({ code: 4001 });
    await expect(guest.locator('#nick')).toBeVisible();
    await expect(guest).toHaveTitle('коробка');
    expect(await guest.locator('link[rel="icon"][type="image/svg+xml"]').getAttribute('href')).toBe('/favicon.svg');
    expect(await locks()).toEqual([]);   // вкладка схована від підготовки: замка не було, знімати нічого
    await hide(false);
    await hide(true);
    await hide(false);
    await expect(guest).toHaveTitle('коробка');
    expect(await locks(), 'крок профілю нового Wake Lock не просить').toEqual([]);
  } finally {
    socks.forEach((s) => s.close());
  }
});
