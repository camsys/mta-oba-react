import { expect, test } from './support/fixtures';

test.use({ recording: 'support-menus' });

// The help, about and contact pages are static HTML from public/, with no #sidebar, so
// checkpoint() (an ARIA snapshot of #sidebar) can't run there: those steps check the URL and
// the page's heading instead. Checkpoints are on the app's own pages.
test('tour the help, about and contact pages from the footer and back home', async ({ page, checkpoint }) => {
  test.slow();
  const toc = page.locator('#toc');
  const heading = (name: string) => page.getByRole('heading', { level: 1, name });

  await page.goto('/');
  await checkpoint('home');

  await page.getByRole('link', { name: 'Mobile Text Messages' }).click();
  await expect(page).toHaveURL(/\/help\/text\/?$/);
  await expect(heading('Text It')).toBeVisible();

  await page.getByRole('link', { name: 'MTA Bus Time Help' }).click();
  await expect(page).toHaveURL(/\/help\/?$/);
  await expect(heading('Help: How to Use MTA Bus Time')).toBeVisible();

  await toc.getByRole('link', { name: 'Click It' }).click();
  await expect(page).toHaveURL(/\/help\/click\/?$/);
  await expect(heading('Click It')).toBeVisible();

  await toc.getByRole('link', { name: 'Troubleshooting' }).click();
  await expect(page).toHaveURL(/\/help\/troubleshooting\/?$/);
  await expect(heading('Troubleshooting')).toBeVisible();

  await toc.getByRole('link', { name: 'Searching', exact: true }).click();
  await expect(page).toHaveURL(/\/help\/search\/?$/);
  await expect(heading('Searching')).toBeVisible();

  await toc.getByRole('link', { name: 'Technology' }).click();
  await expect(page).toHaveURL(/\/help\/technology\/?$/);
  await expect(heading('Technology')).toBeVisible();

  await page.getByRole('link', { name: 'MTA Bus Time Home' }).click();
  await checkpoint('home-from-help');

  await page.getByRole('link', { name: 'About Bus Time' }).click();
  await expect(page).toHaveURL(/\/about\/?$/);
  await expect(heading('About MTA Bus Time')).toBeVisible();

  await page.getByRole('link', { name: 'Contact Us' }).click();
  await expect(page).toHaveURL(/\/contact\/?$/);
  await expect(heading('Contact')).toBeVisible();

  await page.getByRole('link', { name: 'MTA Bus Time Home' }).click();
  await checkpoint('home-from-contact');
});

// These leave the app, and the fixtures block requests outside it, so check where they point
// instead of following them. Expected values are the footer's, in
// src/components/pageStructure/Footer.js and the static pages in public/.
const externalLinks = {
  'MTA Website': '//mta.info',
  'Sign Up For Service Alerts':
    '//cloud.info.mta.org/create-mta-service-alerts?utm_source=MTA_Bus_Time&utm_medium=referral&utm_campaign=MTA_Service_Alerts',
  'Privacy Policy': '//www.mta.info/privacy-policy',
  'Terms & Conditions': '//www.mta.info/terms-and-conditions',
};

test('footer links that leave the app point to mta.info', async ({ page }) => {
  for (const path of ['/', '/contact/']) {
    await page.goto(path);
    for (const [name, href] of Object.entries(externalLinks)) {
      await expect(page.getByRole('link', { name, exact: true }), `${name} on ${path}`).toHaveAttribute('href', href);
    }
  }
});
