import { type Page, devices } from '@playwright/test';
import { expect, test } from './support/fixtures';

test.use({ recording: 'smart-banner-mobile', viewport: { width: 390, height: 844 } });

const appBanner = (page: Page) => page.getByRole('region', { name: 'Get the MTA app' });
const download = (page: Page) => appBanner(page).getByRole('link', { name: 'Download' });
const searchBox = (page: Page) => page.getByRole('textbox', { name: 'Route, intersection, or stop' });
const sidebarContent = (page: Page) => page.locator('#sidebar .sidebar-content');

async function openHome(page: Page) {
  await page.goto('/');
  await expect(searchBox(page)).toBeVisible();
}

test.describe('on an iPhone', () => {
  test.use({ userAgent: devices['iPhone 13'].userAgent });

  test('the app banner on the home page', async ({ page, checkpoint }) => {
    await openHome(page);
    await checkpoint('home');
    await expect(download(page)).toHaveAttribute('href', 'https://apps.apple.com/us/app/the-official-mta-app/id1297605670');
    await expect(sidebarContent(page)).toHaveCSS('padding-bottom', '82px');

    await appBanner(page).getByRole('button', { name: 'Dismiss app download banner' }).click();
    await expect(appBanner(page)).toBeHidden();
    await expect(sidebarContent(page)).toHaveCSS('padding-bottom', '0px');
    const dismissed = (await page.context().cookies()).find((cookie) => cookie.name === 'bannerDismissed');
    expect(dismissed?.value).toBe('true');
    const now = await page.evaluate(() => Date.now());
    expect(Math.round((dismissed!.expires * 1000 - now) / 86_400_000)).toBe(30);

    await page.reload();
    await expect(searchBox(page)).toBeVisible();
    await expect(appBanner(page)).toBeHidden();
  });
});

test.describe('on an Android phone', () => {
  test.use({ userAgent: devices['Pixel 7'].userAgent });

  test('the app banner on the home page', async ({ page }) => {
    await openHome(page);
    await expect(download(page)).toHaveAttribute(
      'href',
      'https://play.google.com/store/apps/details?id=info.mta.mymta&hl=en_US',
    );

    await page.getByRole('button', { name: 'Favorites', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Favorites:' })).toBeVisible();
    await expect(appBanner(page)).toBeHidden();
  });
});
