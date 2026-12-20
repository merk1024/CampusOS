import { test, expect } from '@playwright/test';

const PASSWORD = 'CampusOS-E2E-Only-2026!';
const API = 'http://127.0.0.1:5117/api';

async function login(page, account) {
  await page.goto('/');
  await page.locator('#campusos-login').fill(account);
  await page.locator('#campusos-password').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await expect(page.getByRole('button', { name: 'Open user menu' })).toBeVisible();
}

test('a topic added by the course teacher is stored on the server and visible to an enrolled student', async ({ browser }) => {
  const studentContext = await browser.newContext();
  const student = await studentContext.newPage();
  await login(student, '240141052');
  const enrolled = (await (await student.request.get(`${API}/courses/enrolled`)).json()).courses.map(course => course.id);
  const catalog = (await (await student.request.get(`${API}/courses`)).json()).courses;
  const course = catalog.find(item => item.teacher_email === 'teacher@alatoo.edu.kg' && enrolled.includes(item.id));
  expect(course, 'seed must enroll the demo student in a course of the demo teacher').toBeTruthy();

  const title = `Server topic ${Date.now()}`;
  const teacherContext = await browser.newContext();
  const teacher = await teacherContext.newPage();
  await login(teacher, 'teacher@alatoo.edu.kg');
  await teacher.goto(`/courses?course=${course.id}`);
  await expect(teacher.locator('.cd-wrap')).toBeVisible();
  await teacher.getByRole('button', { name: 'Add topic' }).click();
  await teacher.getByRole('spinbutton', { name: 'Week' }).fill('2');
  await teacher.getByRole('textbox', { name: 'Title' }).fill(title);
  await teacher.getByRole('button', { name: 'Save topic' }).click();
  await expect(teacher.getByText(title)).toBeVisible();

  // Fresh browser storage for the student: the topic can only come from the API.
  await student.evaluate(() => localStorage.clear());
  await student.goto(`/courses?course=${course.id}`);
  await expect(student.locator('.cd-wrap')).toBeVisible();
  await expect(student.getByText(title)).toBeVisible();
  await expect(student.getByRole('button', { name: 'Add topic' })).toHaveCount(0);

  // Marking the topic as done is stored on the server, so it survives a cleared browser.
  const topicRow = student.getByRole('button', { name: new RegExp(title) });
  await expect(topicRow).toHaveAttribute('aria-pressed', 'false');
  await topicRow.focus();
  await student.keyboard.press('Enter');
  await expect(topicRow).toHaveAttribute('aria-pressed', 'true');
  await student.evaluate(() => localStorage.clear());
  await student.reload();
  await expect(student.getByRole('button', { name: new RegExp(title) })).toHaveAttribute('aria-pressed', 'true');

  await studentContext.close();
  await teacherContext.close();
});
