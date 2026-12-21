import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures';

test.use({ recording: 'favorites' });

const surveyLink = (page: Page) => page.getByRole('link', { name: /Spring 2026 Customers Count survey/ });
const dismiss = (page: Page) => page.getByRole('button', { name: 'Dismiss announcement' });
const searchBox = (page: Page) => page.getByRole('textbox', { name: 'Route, intersection, or stop' });

async function openB44(page: Page) {
  await searchBox(page).fill('b44');
  await expect(page.getByRole('option', { name: 'B44', exact: true })).toBeVisible();
  await searchBox(page).press('ArrowDown');
  await searchBox(page).press('Enter');
  await expect(page.getByRole('button', { name: 'Toggle favorites status for' })).toBeVisible();
}

test('the survey banner', async ({ page, checkpoint }) => {
  await page.goto('/');
  await expect(surveyLink(page)).toHaveAttribute('href', 'https://nymta.qualtrics.com/jfe/form/SV_d4hYIpU9OS8pYI6?link=14');
  await checkpoint('home');

  await openB44(page);
  await checkpoint('b44');
  await expect(surveyLink(page)).toBeVisible();

  await page.clock.setSystemTime(new Date());
  await dismiss(page).click();
  await expect(surveyLink(page)).toHaveCount(0);
  const dismissed = (await page.context().cookies()).find((cookie) => cookie.name === 'surveyBannerDismissed');
  expect(dismissed?.value).toBe('true');
  const now = await page.evaluate(() => Date.now());
  expect(Math.round((dismissed!.expires * 1000 - now) / 86_400_000)).toBe(2);

  await page.getByRole('link', { name: 'MTA Bus Time Home' }).click();
  await expect(searchBox(page)).toBeVisible();
  await expect(surveyLink(page)).toHaveCount(0);

  await page.reload();
  await expect(searchBox(page)).toBeVisible();
  await expect(surveyLink(page)).toHaveCount(0);
  await expect(dismiss(page)).toHaveCount(0);
});
