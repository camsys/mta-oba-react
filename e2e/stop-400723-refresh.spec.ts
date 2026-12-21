import { expect, test } from './support/fixtures';

test.use({ recording: 'stop-400723' });

test('a closed route on stop 400723 through a data refresh', async ({ page, checkpoint, advance }) => {
  const m55 = page.getByRole('button', { name: 'Toggle M55 to 44 ST 6 AV' });

  await page.goto('/?search=400723');
  await expect(m55).toBeVisible();
  await m55.click();
  await checkpoint('m55-closed');
  await expect(m55).toHaveAttribute('aria-expanded', 'false');

  const refreshed = page.waitForResponse((response) => response.url().includes('/api/stop-for-id'));
  await advance(30_000);
  await refreshed;
  await page.waitForTimeout(1_000);
  await expect(m55).toHaveAttribute('aria-expanded', 'false');
  await checkpoint('after-refresh');
});
