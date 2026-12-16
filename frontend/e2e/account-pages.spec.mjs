import { test, expect } from '@playwright/test';

async function login(page) {
  await page.goto('/');
  await page.locator('#campusos-login').fill('240141052');
  await page.locator('#campusos-password').fill('CampusOS-E2E-Only-2026!');
  await page.locator('button[type="submit"]').click();
  await expect(page.getByRole('button', { name: 'Open user menu' })).toBeVisible();
}

test('mobile profile exposes labelled fields and keeps account security accessible', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page);
  await page.goto('/profile');
  await expect(page.locator('.profile-page')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Account security', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Edit Profile', exact: true }).click();
  const name = page.getByRole('textbox', { name: 'Full name', exact: true });
  await expect(name).toBeVisible();
  const original = await name.inputValue();
  await name.fill('Unsaved demo edit');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.locator('.portal-summary-copy h2')).toHaveText(original);
  await expect(page.locator('input[name="currentPassword"]')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('settings save persists preferences without changing the active section', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page);
  await page.goto('/settings');
  await expect(page.locator('.settings-page')).toBeVisible();
  await expect(page.locator('.settings-page .management-summary-grid')).toHaveCount(0);
  const density = page.locator('select').filter({ has: page.locator('option[value="Compact"]') });
  await density.selectOption('Compact');
  await page.locator('.settings-page button[type="submit"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-density', 'compact');
  await expect(page).toHaveURL(/\/settings$/);
  await page.reload();
  await expect(density).toHaveValue('Compact');
  const mobile = page.locator('.mobile-pilot-card');
  await expect(mobile).not.toHaveAttribute('open');
  await mobile.locator('summary').click();
  await expect(mobile).toHaveAttribute('open', '');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
