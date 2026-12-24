import { expect, test } from './support/fixtures';

test.use({ recording: 'stop-401890-mobile', viewport: { width: 390, height: 844 } });

test('the M79-SBS stop card at W 81 St/Central Park West on a phone', async ({ page, checkpoint }) => {
  await page.goto('/?search=401890');
  await expect(page.getByRole('heading', { name: 'Stops:' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Toggle M79-SBS/ }).first()).toBeVisible();
  await expect(page.locator('#sidebar')).toBeVisible();
  await checkpoint('loaded');
});
