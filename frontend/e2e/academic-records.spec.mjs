import { test, expect } from '@playwright/test';

async function login(page, account = '240141052') {
  await page.goto('/');
  await page.locator('#campusos-login').fill(account);
  await page.locator('#campusos-password').fill('CampusOS-E2E-Only-2026!');
  await page.locator('button[type="submit"]').click();
  await expect(page.getByRole('button', { name: 'Open user menu' })).toBeVisible();
}

test('mobile grades and attendance are readable and do not overflow the page', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page);
  await page.goto('/grades');
  await expect(page.locator('.grades-page')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Search the gradebook' })).toBeVisible();
  await expect(page.locator('.data-table tbody tr').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto('/attendance');
  const filter = page.getByRole('combobox', { name: 'Attendance status', exact: true });
  await expect(filter).toBeVisible();
  await filter.selectOption('absent');
  await expect(filter).toHaveValue('absent');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('course cards can be opened using the keyboard and search can be cleared', async ({ page }) => {
  await login(page);
  await page.goto('/courses');
  const search = page.getByRole('textbox', { name: 'Search courses', exact: true });
  await search.fill('no-such-course-unique');
  await expect(page.locator('.cv-card-name')).toHaveCount(0);
  await page.locator('.lms-controls').getByRole('button', { name: 'Clear search', exact: true }).click();
  await expect(search).toHaveValue('');
  await search.fill('Cybersecurity');
  const open = page.locator('.cv-card-name').first();
  await expect(open).toHaveRole('button');
  await open.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.cd-wrap')).toBeVisible();
});

test('teacher grade editor remains visible and attendance analytics is optional', async ({ page }) => {
  await login(page, 'teacher@alatoo.edu.kg');
  await page.goto('/grades');
  await expect(page.getByRole('button', { name: 'Save grade', exact: true })).toBeVisible();
  await page.goto('/attendance');
  const analytics = page.locator('.attendance-analytics-disclosure');
  await expect(analytics).not.toHaveAttribute('open');
  await analytics.locator('summary').click();
  await expect(analytics).toHaveAttribute('open', '');
  await expect(page.locator('#attendance-date')).toBeVisible();
});

test('teacher marks the rest present, changes one student and saves in a few taps', async ({ page }) => {
  await login(page, 'teacher@alatoo.edu.kg');
  await page.goto('/attendance');
  const roster = page.locator('.att-roster-minimal');
  await expect(roster).toBeVisible();

  await page.getByRole('button', { name: 'Mark the rest present' }).click();
  const firstRow = roster.locator('li').first();
  const absent = firstRow.getByRole('button', { name: 'Absent' });
  await absent.click();
  await expect(absent).toHaveAttribute('aria-pressed', 'true');
  await expect(firstRow.getByRole('button', { name: 'Present' })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.att-save-hint')).toHaveText(/unsaved changes/i);

  await page.getByRole('button', { name: 'Save attendance' }).click();
  await expect(page.locator('.att-save-hint')).toHaveText(/all changes saved/i);
  await page.reload();
  await expect(page.locator('.att-roster-minimal li').first().getByRole('button', { name: 'Absent' })).toHaveAttribute('aria-pressed', 'true');
});

test('teacher cancels one date and the student sees it in the timetable and the bell', async ({ browser }) => {
  const teacherPage = await (await browser.newContext()).newPage();
  await login(teacherPage, 'teacher@alatoo.edu.kg');
  await teacherPage.goto('/schedule');
  await teacherPage.getByRole('button', { name: /Cybersecurity Fundamentals, Monday 08:00/ }).first().click();
  const change = teacherPage.locator('.schedule-date-change');
  await expect(change).toBeVisible();
  await change.getByRole('button', { name: 'Cancel class' }).click();
  await change.getByLabel('Reason').fill('Teacher is ill');
  await change.getByRole('button', { name: 'Save change' }).click();
  await expect(change.locator('.schedule-date-change-item')).toContainText('Cancelled');

  const studentPage = await (await browser.newContext()).newPage();
  await login(studentPage, '240141052');
  await studentPage.goto('/schedule');
  const changes = studentPage.locator('.schedule-changes');
  await expect(changes).toContainText('Cancelled');
  await expect(changes).toContainText('Teacher is ill');
  await expect(studentPage.locator('.schedule-overview-item.is-cancelled').first()).toBeVisible();
  await expect(studentPage.locator('.icon-btn .badge')).toBeVisible();

  // Opening the bell shows the change and its card leads back to the timetable.
  await studentPage.locator('.icon-btn .badge').click();
  const card = studentPage.locator('.inbox-card', { hasText: 'Cancelled: Cybersecurity Fundamentals' }).first();
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Open' }).click();
  await expect(studentPage).toHaveURL(/\/schedule/);
  await expect(studentPage.locator('.icon-btn .badge')).toHaveCount(0);

  // Restore so the demo timetable is unchanged for other tests.
  await change.getByRole('button', { name: 'Restore' }).first().click();
  await teacherPage.getByRole('alertdialog').getByRole('button', { name: 'Restore' }).click();
  await expect(change.locator('.schedule-date-change-item')).toHaveCount(0);
});
