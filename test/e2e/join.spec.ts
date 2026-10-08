import { expect, test, type Browser } from '@playwright/test';
import WebSocket from 'ws';

// Голий `node --test` за замовчуванням бере все з test/**; файл для Playwright, тож раннер Node його пропускає.
if (process.env.NODE_TEST_CONTEXT) process.exit(0);

// Вхід за посиланням (ідея 03): нік, Enter, і ти за столом. Справжній сервер і сокети.
async function room(browser: Browser) {
  const host = await (await browser.newContext()).newPage();
  await host.goto('/');
  await host.fill('#nick', 'Іван');
  await host.getByRole('button', { name: 'Створити' }).click();
  await host.waitForURL(/\/r\/\d{4}$/);
  return host;
}

test('десктоп: каретка вже в «Нік», Enter саджає за стіл; на телефоні клавіатура сама не вискакує', async ({ browser }) => {
  const host = await room(browser);
  const url = host.url();

  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  await phone.goto(url);
  await expect(phone.locator('.door__party')).toContainText('Іван');
  await expect(phone.locator('#nick')).not.toBeFocused();

  const guest = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await guest.goto(url);
  await expect(guest.locator('#nick')).toBeFocused();
  await expect(guest.locator('.door__live')).toHaveCount(0);   // гри ще немає
  await guest.keyboard.type('Оля');
  await guest.keyboard.press('Enter');
  // посадка: мій аватар на світлому місці, нік у ряду гравців, і лише потім кімната
  await expect(guest.locator('.door.is-landing')).toBeVisible();
  await expect(guest.locator('.door__party .player--me')).toContainText('Оля');
  await expect(guest.locator('.capsule')).toContainText('Іван');
  await expect(host.locator('.capsule')).toContainText('Оля');
});

test('посеред партії: під кодом гра й хвилини', async ({ browser, baseURL }) => {
  const host = await room(browser);
  const code = host.url().slice(-4);
  const socks: WebSocket[] = [];
  try {
    for (const name of ['Оля', 'Марко', 'Денис']) {
      const r = await fetch(`${baseURL}/api/profile`, {
        method: 'POST', headers: { origin: baseURL!, 'content-type': 'application/json' }, body: JSON.stringify({ name, avatar: { c: 2, s: 'ring', p: 'dots' } }),
      });
      const ws = new WebSocket(`${baseURL!.replace('http', 'ws')}/ws?room=${code}`, { headers: { cookie: r.headers.get('set-cookie')!.split(';')[0] }, origin: baseURL });
      ws.on('message', (d) => { if (JSON.parse(String(d)).t === 'hb') ws.send('{"t":"hb"}'); });
      socks.push(ws);
    }
    await expect(host.locator('.capsule .member')).toHaveCount(4);
    await host.getByRole('button', { name: 'Грати' }).click();
    await expect(host.locator('main.launch')).toBeVisible();

    const guest = await (await browser.newContext()).newPage();
    await guest.clock.install();
    await guest.goto(host.url());
    await expect(guest.locator('.door__live')).toHaveText('Кодові імена · 1 хв');
    // друга хвилина починається рівно на межі від startedAt, а не через дві (рев’ю PR #4)
    await guest.clock.runFor(60_000);
    await expect(guest.locator('.door__live')).toHaveText('Кодові імена · 2 хв');
    await guest.fill('#nick', 'Катя');
    await guest.keyboard.press('Enter');
    await expect(guest.locator('main.launch')).toBeVisible();
  } finally {
    socks.forEach((s) => s.close());
  }
});

// Рев’ю PR #4: POST пройшов, але сокет закрився 4001 до кінця посадки (cookie sid не збереглась). Крок профілю
// мусить прийняти наступний Enter і надіслати новий POST, а не застигнути з busy.
test('4001 посеред посадки: повторний Enter шле новий POST і заводить у кімнату', async ({ browser }) => {
  const host = await room(browser);
  const guest = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  let posts = 0, refuse = true;
  guest.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/profile')) posts++; });
  await guest.routeWebSocket(/\/ws\?room=/, (ws) => {
    if (refuse) return void ws.close({ code: 4001 });
    ws.connectToServer();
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
  await expect(guest.locator('.capsule')).toContainText('Іван');
});
