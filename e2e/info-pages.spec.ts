import { expect, test, waitForTogglesToSettle } from './support/fixtures';
import { useScreenshotStyles } from './support/screenshotStyles';

const pages = [
  { path: '/about/', name: 'about', heading: 'About MTA Bus Time' },
  { path: '/contact/', name: 'contact', heading: 'Contact' },
  { path: '/help/', name: 'help', heading: 'Help: How to Use MTA Bus Time' },
  { path: '/developers/', name: 'developers', heading: 'Developers' },
];

for (const { path, name, heading } of pages) {
  test(`the ${name} page`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    await expect(page.getByRole('navigation')).toHaveCount(2);
    await waitForTogglesToSettle(page);
    await expect(page.locator('body')).toMatchAriaSnapshot({ name: `${name}.aria.yml` });
    if (process.platform !== 'linux') return;
    await useScreenshotStyles(page);
    await page.mouse.move(0, 0);
    await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true });
  });
}
