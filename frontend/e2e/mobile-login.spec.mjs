import { test, expect, devices } from '@playwright/test';

// Regression: on short phone screens a decorative background layer of the login page
// covered the login field, so taps never reached it and nothing could be typed.
for (const name of ['iPhone SE', 'Galaxy S9+']) {
  test.describe(`login by touch on ${name}`, () => {
    const { defaultBrowserType: _browser, ...device } = devices[name];
    test.use(device);

    test('login and password fields take taps and typing', async ({ page }) => {
      await page.goto('/');
      const login = page.locator('#campusos-login');
      const password = page.locator('#campusos-password');

      await login.tap();
      await expect(login).toBeFocused();
      await page.keyboard.type('240141052');
      await password.tap();
      await expect(password).toBeFocused();
      await page.keyboard.type('CampusOS-E2E-Only-2026!');
      await page.locator('button[type="submit"]').tap();

      await expect(page.getByRole('button', { name: 'Open navigation' })).toBeVisible();
    });
  });
}
