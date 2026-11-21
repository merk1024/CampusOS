import { test, expect } from '@playwright/test';

async function login(page, account) {
  await page.goto('/');
  await page.locator('#campusos-login').fill(account);
  await page.locator('#campusos-password').fill('CampusOS-E2E-Only-2026!');
  await page.locator('button[type="submit"]').click();
  await expect(page.getByRole('button', { name: 'Open user menu' })).toBeVisible();
}

test('teacher home shows classes and opens attendance without requesting security audit', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const securityRequests = [];
  page.on('request', request => {
    if (request.url().includes('/api/ops/security-audit')) securityRequests.push(request.url());
  });
  await login(page, 'teacher@alatoo.edu.kg');
  const classes = page.getByRole('region', { name: 'Next classes', exact: true });
  await expect(classes.getByRole('listitem').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Enter grades', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Security overview', exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Mark attendance', exact: true }).click();
  await expect(page).toHaveURL(/\/attendance$/);
  await expect(page.locator('#attendance-date')).toBeVisible();
  expect(securityRequests).toEqual([]);
});

test('administrator home shows security status and keeps reports available on demand', async ({ page }) => {
  await login(page, 'admin@alatoo.edu.kg');
  const security = page.getByRole('region', { name: 'Security overview', exact: true });
  await expect(security.getByText(/warnings in the last/i)).toBeVisible();
  const reports = page.locator('.staff-reports');
  await expect(reports).not.toHaveAttribute('open');
  await reports.locator('summary').click();
  await expect(reports.getByRole('button', { name: 'Export faculty', exact: true })).toBeVisible();
  await security.getByRole('button', { name: 'Open security center', exact: true }).click();
  await expect(page).toHaveURL(/\/security$/);
  await expect(page.getByRole('heading', { name: 'Security Center', exact: true })).toBeVisible();
});
