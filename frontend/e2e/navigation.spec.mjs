import { test, expect } from '@playwright/test';

async function login(page, account = '240141052') {
  await page.goto('/');
  await page.locator('#campusos-login').fill(account);
  await page.locator('#campusos-password').fill('CampusOS-E2E-Only-2026!');
  await page.locator('button[type="submit"]').click();
  await expect(page.getByRole('button', { name: 'Open user menu' })).toBeVisible();
}

test('desktop navigation groups learning and account pages without a nonfunctional search', async ({ page }) => {
  await login(page);
  const navigation = page.getByRole('navigation', { name: 'Primary navigation' });
  await expect(navigation.getByText('Learning', { exact: true })).toBeVisible();
  await expect(navigation.getByText('Account', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Search CampusOS content' })).toHaveCount(0);
  await navigation.getByRole('button', { name: 'Open Schedule', exact: true }).click();
  await expect(navigation.getByRole('button', { name: 'Open Schedule', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.header-page-title')).toHaveText('Schedule');
  await page.getByRole('button', { name: 'Open user menu' }).click();
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
  await expect(page.locator('main')).toContainText('Settings');
});

test('mobile navigation closes on Escape, restores focus and opens pages', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page);
  const toggle = page.getByRole('button', { name: 'Open navigation' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const dialog = page.getByRole('dialog', { name: 'Navigation' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Close navigation', exact: true })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'Open Profile', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Close navigation', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toBeFocused();
  await toggle.click();
  await dialog.getByRole('button', { name: 'Open Assignments', exact: true }).click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('main')).toContainText('Assignments');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('administrator keeps security and user management navigation', async ({ page }) => {
  await login(page, 'admin@alatoo.edu.kg');
  const navigation = page.getByRole('navigation', { name: 'Primary navigation' });
  await expect(navigation.getByText('Administration', { exact: true })).toBeVisible();
  await navigation.getByRole('button', { name: 'Open Security Center', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Security Center', exact: true })).toBeVisible();
  await expect(navigation.getByRole('button', { name: 'Open User Management', exact: true })).toBeVisible();
});
