import { test, expect } from '@playwright/test';

test.describe('Aalo Public Flows & Auth Guards', () => {
  test('landing page loads and navigates to registration', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /meaningful connections/i })).toBeVisible();
    await page.getByRole('link', { name: /create account/i }).click();
    await expect(page).toHaveURL(/\/register/);
  });

  test('unauthenticated access to /app/discover redirects to /login', async ({ page }) => {
    await page.goto('/app/discover');
    await expect(page).toHaveURL(/\/login/);
  });

  test('registration rejects underage date of birth on client validation', async ({ page }) => {
    await page.goto('/register');
    await page.fill('#displayName', 'Test User');
    await page.fill('#email', 'young@example.com');
    await page.fill('#password', 'StrongPassword1');
    await page.fill('#confirmPassword', 'StrongPassword1');
    const year = new Date().getUTCFullYear() - 16;
    await page.fill('#dateOfBirth', `${year}-01-01`);
    await page.check('input[type="checkbox"]');
    await page.click('button[type="submit"]');
    await expect(page.getByText(/at least 18 years old/i)).toBeVisible();
  });
});
