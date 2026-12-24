import type { Page } from '@playwright/test';
import { expect, test, waitForTogglesToSettle } from './support/fixtures';
import { useScreenshotStyles } from './support/screenshotStyles';

async function checkInfoPage(page: Page, path: string, name: string, heading: string) {
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  await waitForTogglesToSettle(page);
  await expect(page.locator('body')).toMatchAriaSnapshot({ name: `${name}.aria.yml` });
  if (process.platform !== 'linux') return;
  await useScreenshotStyles(page);
  await page.mouse.move(0, 0);
  await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true });
}

test('the help FAQ page', async ({ page }) => {
  await checkInfoPage(page, '/help/faq/', 'help-faq', 'Frequently Asked Questions');
});

test('the developers SIRI page', async ({ page }) => {
  await checkInfoPage(page, '/developers/siri/', 'developers-siri', 'Introduction to SIRI');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the about page', async ({ page }) => {
    await checkInfoPage(page, '/about/', 'about-phone', 'About MTA Bus Time');
  });
});
