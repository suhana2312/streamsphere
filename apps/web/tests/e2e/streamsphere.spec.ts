import { test, expect } from '@playwright/test';

test.describe('StreamSphere critical user journeys', () => {
  test('catalog discovery renders search and filters', async ({ page }) => {
    await page.goto('/catalog');
    await expect(page.getByRole('heading', { name: 'Browse Catalog' })).toBeVisible();
    await expect(page.getByPlaceholder('Search titles or keywords...')).toBeVisible();
  });

  test('login form validates invalid input client-side', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill('not-an-email');
    await page.getByLabel('Password').fill('123');
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page.getByText('Enter a valid email address')).toBeVisible();
  });

  test('admin console displays staff access guard for unauthenticated visitors', async ({ page }) => {
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Staff Access Required' })).toBeVisible();
  });
});
