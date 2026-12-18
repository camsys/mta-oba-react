import { expect, test } from './support/fixtures';

test.use({ recording: 'route-m79-sbs' });

test('the M79-SBS route card and its service alert', async ({ page, checkpoint }) => {
  await page.goto('/?search=M79-SBS');
  await expect(page.getByRole('button', { name: 'Toggle M79-SBS to', exact: false }).first()).toBeVisible();
  await checkpoint('loaded');
  await page.getByRole('button', { name: 'Toggle Service Alert Open/Closed' }).focus();
  await checkpoint('alert-focused');
});
