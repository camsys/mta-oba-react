import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures';

test.use({ recording: 'favorites' });

const surveyLink = (page: Page) => page.getByRole('link', { name: /Spring 2026 Customers Count survey/ });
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
  await expect(surveyLink(page)).toHaveCount(0);
});
