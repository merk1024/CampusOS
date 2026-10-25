import { test, expect } from '@playwright/test';

async function login(page, path = '/') {
  await page.goto(path);
  await page.locator('#campusos-login').fill('240141052');
  await page.locator('#campusos-password').fill('CampusOS-E2E-Only-2026!');
  await page.locator('button[type="submit"]').click();
  await expect(page.getByRole('button', { name: 'Open user menu' })).toBeVisible();
}

test('direct link survives login and refresh, and history follows navigation', async ({ page }) => {
  await login(page, '/schedule');
  await expect(page.locator('main h1')).toHaveText('Schedule');
  await expect(page).toHaveURL(/\/schedule$/);
  await page.reload();
  await expect(page.locator('main h1')).toHaveText('Schedule');
  const nav = page.getByRole('navigation', { name: 'Primary navigation' });
  await nav.getByRole('button', { name: 'Open Grades', exact: true }).click();
  await expect(page).toHaveURL(/\/grades$/);
  await nav.getByRole('button', { name: 'Open Assignments', exact: true }).click();
  await expect(page).toHaveURL(/\/assignments$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/grades$/);
  await expect(page.locator('main')).toContainText(/grade/i);
  await page.goForward();
  await expect(page).toHaveURL(/\/assignments$/);
  await expect(page.locator('main h1')).toHaveText('Assignments');
});

test('legacy links are canonicalized and forbidden or unknown routes fall back safely', async ({ page }) => {
  await login(page, '/?page=exams');
  await expect(page).toHaveURL(/\/exams$/);
  await expect(page.locator('main h1')).toHaveText('Exams');
  for (const path of ['/security', '/users', '/does-not-exist']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { name: 'Hello, Erbol' })).toBeVisible();
  }
});
