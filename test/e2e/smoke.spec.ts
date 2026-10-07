import { test, expect } from '@playwright/test';

test('нова кімната веде на квиток з кодом, мертвий код на головну', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-lid', 'closed');
  await page.getByRole('button', { name: 'Нова кімната: Кодові імена' }).click();
  await page.waitForURL(/\/r\/\d{4}$/);
  const code = page.url().slice(-4);
  await expect(page.locator('#code')).toHaveText(code);
  await expect(page.locator('#game')).toContainText('Кодові імена');

  await page.goto('/r/0000');
  await expect(page).toHaveURL('/');
  await expect(page.locator('#msg')).toHaveText('Цієї кімнати вже немає. Відкрий нову коробку.');
});
