import { type Page, devices } from '@playwright/test';
import { expect, test } from './support/fixtures';

test.use({ recording: 'smart-banner-mobile', viewport: { width: 390, height: 844 } });

const appBanner = (page: Page) => page.getByRole('region', { name: 'Get the MTA app' });

async function openHome(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('textbox', { name: 'Route, intersection, or stop' })).toBeVisible();
}

test.describe('on an iPhone', () => {
  test.use({ userAgent: devices['iPhone 13'].userAgent });

  test('the app banner on the home page', async ({ page, checkpoint }) => {
    await openHome(page);
    await checkpoint('home');
    await expect(appBanner(page)).toHaveCount(0);
  });
});

test.describe('on an Android phone', () => {
  test.use({ userAgent: devices['Pixel 7'].userAgent });

  test('the app banner on the home page', async ({ page }) => {
    await openHome(page);
    await expect(appBanner(page)).toHaveCount(0);
  });
});
