import { expect, test } from '@playwright/test';

// Голий `node --test` за замовчуванням бере все з test/**; файл для Playwright, тож раннер Node його пропускає.
if (process.env.NODE_TEST_CONTEXT) process.exit(0);

// Кімната (spec v2 етап 3): створити, другий контекст за посиланням, обидва бачать одне одного,
// зміна профілю наживо, той, хто керує, обирає гру, гість не запускає, передача керування. Справжній сервер і сокети.
test('кімната на двох: посилання, живий профіль, вибір гри', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  await host.goto('/');
  await host.fill('#nick', 'Іван');
  await host.getByRole('button', { name: 'Створити' }).click();
  await host.waitForURL(/\/r\/\d{4}$/);
  const url = host.url();
  await expect(host.locator('.capsule .member.is-me')).toContainText('Іван');

  // перший візит без профілю: крок профілю показує, хто всередині, «Увійти» чекає ніка
  const guest = await (await browser.newContext()).newPage();
  await guest.goto(url);
  await expect(guest.locator('.door__party')).toContainText('Іван');
  await expect(guest.locator('.door__cta .btn--primary')).toBeDisabled();
  await guest.fill('#nick', 'Оля');
  await guest.getByRole('button', { name: 'Увійти' }).click();
  await expect(guest.locator('.capsule')).toContainText('Іван');
  await expect(host.locator('.capsule')).toContainText('Оля');

  // профіль гостя: нік і колір летять на сервер і доходять до того, хто керує, без перезавантаження
  await guest.getByRole('button', { name: 'Профіль', exact: true }).click();
  await guest.fill('#pf-nick', 'Ольга');
  await guest.getByRole('button', { name: 'М’ята' }).click();
  const olga = host.locator('.capsule .member', { hasText: 'Ольга' });
  await expect(olga).toBeVisible();
  await expect(olga.locator('.av')).toHaveAttribute('data-c', '6');
  await guest.keyboard.press('Escape');
  await expect(guest.locator('dialog.pf')).toHaveCount(0);

  // той, хто керує, обирає гру; обидва бачать ту саму сцену
  await host.getByRole('button', { name: /Детектив клуб/ }).click();
  await expect(host.locator('.hero__title')).toContainText('Детектив');
  await expect(guest.locator('.hero__title')).toContainText('Детектив');

  // гість не обирає й не запускає: на місці «Грати» стан того, хто керує
  await expect(guest.locator('.hold')).toContainText('Обирає Іван');
  await expect(guest.getByRole('button', { name: 'Грати' })).toHaveCount(0);
  await expect(guest.locator('.switcher button')).toHaveCount(0);
  // а в того, хто керує, «Грати» запечатана, поки людей менше за мінімум
  await expect(host.locator('.hero__cta .btn--primary')).toBeDisabled();
  await expect(host.locator('.hero__cta .btn--primary')).toHaveText('Ще 2 гравці');

  // меню гравця: той, хто керує, передає керування; «Грати» переходить до гостя
  await host.locator('.capsule button.member', { hasText: 'Ольга' }).click();
  await host.getByRole('button', { name: 'Передати керування' }).click();
  await expect(host.locator('.hold')).toContainText('Обирає Ольга');
  await expect(guest.locator('.hero__cta .btn--primary')).toHaveText('Ще 2 гравці');

  // телефон на 320: та сама кімната без горизонтального скролу
  const narrow = await (await browser.newContext({ viewport: { width: 320, height: 640 }, storageState: await host.context().storageState() })).newPage();
  await narrow.goto(url);
  await expect(narrow.locator('.party .player')).toHaveCount(2);
  expect(await narrow.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
});
