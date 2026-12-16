import { test, expect } from '@playwright/test';

async function signIn(page) {
  await page.goto('/');
  await page.locator('#campusos-login').fill('240141052');
  await page.locator('#campusos-password').fill('CampusOS-E2E-Only-2026!');
  await page.locator('button[type="submit"]').click();
  await expect(page.getByRole('heading', { name: 'Hello, Erbol' })).toBeVisible();
}

test('student home is compact on mobile and shortcuts open working pages', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Next classes' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Coming up' })).toBeVisible();
  await expect(page.locator('main')).not.toContainText('Authenticated successfully');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('navigation', { name: 'Your study day' }).getByRole('button', { name: 'Grades', exact: true }).click();
  await expect(page.locator('main')).not.toHaveText(/Hello, Erbol/);
  await expect(page.locator('main')).toContainText(/grade/i);
  expect(errors).toEqual([]);
});

test('failed schedule is not presented as an empty schedule and can be retried', async ({ page }) => {
  let fail = true;
  await page.route('**/api/schedule', route => fail
    ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"Unavailable"}' })
    : route.continue());
  await signIn(page);
  const classes = page.getByRole('region', { name: 'Next classes' });
  await expect(classes.getByRole('alert')).toBeVisible();
  await expect(classes).not.toContainText('No upcoming classes');
  fail = false;
  await classes.getByRole('button', { name: 'Try again' }).click();
  await expect(classes.getByRole('alert')).toHaveCount(0);
  await expect(classes.getByRole('status')).toHaveCount(0);
});
