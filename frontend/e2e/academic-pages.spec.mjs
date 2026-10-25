import { test, expect } from '@playwright/test';

async function login(page, account = '240141052') {
  await page.goto('/');
  await page.locator('#campusos-login').fill(account);
  await page.locator('#campusos-password').fill('CampusOS-E2E-Only-2026!');
  await page.locator('button[type="submit"]').click();
  await expect(page.getByRole('button', { name: 'Open user menu' })).toBeVisible();
}

async function navigate(page, name, mobile = false) {
  if (mobile) await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
  await page.getByRole('navigation', { name: 'Primary navigation' })
    .getByRole('button', { name: `Open ${name}`, exact: true }).click();
  await expect(page.locator('main h1')).toContainText(name);
}

test('mobile academic pages keep filters usable and hide timetable administration from students', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page);
  await navigate(page, 'Schedule', true);
  await expect(page.locator('.schedule-admin-bar')).toHaveCount(0);
  for (const section of ['Assignments', 'Exams']) {
    await navigate(page, section, true);
    await expect(page.locator('.academic-page')).toBeVisible();
    await expect(page.locator('.management-search input')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await expect(page.getByRole('combobox', { name: 'Group', exact: true })).toBeVisible();
});

test('teacher can reveal bulk schedule tools and open academic composers', async ({ page }) => {
  await login(page, 'teacher@alatoo.edu.kg');
  await navigate(page, 'Schedule');
  const tools = page.locator('.schedule-bulk-tools');
  await expect(tools).not.toHaveAttribute('open');
  await tools.locator('summary').click();
  await expect(tools.getByRole('button', { name: 'Batch select', exact: true })).toBeVisible();
  await navigate(page, 'Assignments');
  await page.getByRole('button', { name: 'New Assignment', exact: true }).click();
  await expect(page.locator('main form')).toBeVisible();
  await navigate(page, 'Exams');
  await page.getByRole('button', { name: 'Add Exam', exact: true }).click();
  await expect(page.locator('.exam-form-card')).toBeVisible();
});

test('assignment instructions remain readable and search can be reset', async ({ page }) => {
  await login(page);
  await navigate(page, 'Assignments');
  const card = page.locator('.assignment-card').first();
  const details = card.locator('details');
  await expect(details).not.toHaveAttribute('open');
  await details.locator('summary').click();
  await expect(details.locator('p')).toBeVisible();
  await page.getByRole('textbox', { name: 'Search assignments', exact: true }).fill('no-such-assignment-unique');
  await expect(page.locator('.assignment-card')).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await expect(page.locator('.assignment-card').first()).toBeVisible();
});
