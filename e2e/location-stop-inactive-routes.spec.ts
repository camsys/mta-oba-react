import { expect, skipBackgroundRefresh, test } from './support/fixtures';
import { expectFocused, key } from './support/steps';

test.use({ recording: 'location' });

test('Shift+Tab from View Stop on a nearby stop card with routes that have no buses', async ({ page, checkpoint }) => {
  const showStops = page.getByRole('button', { name: 'Show nearby stops (currently' });
  const stop402143 = page.getByRole('button', { name: 'Toggle 402143 E 23 ST/1 AV' });
  const card = page.locator('.stop-card').filter({ has: stop402143 });
  const m23ViewFullRoute = card.getByRole('button', { name: 'view full Full Route' }).last();
  const viewStop = card.getByRole('button', { name: 'view full Stop' });

  await skipBackgroundRefresh(page);
  await page.goto('/?search=40.738933,-73.979874');
  await showStops.click();
  await stop402143.click();
  await checkpoint('stop-402143-open');
  await viewStop.focus();
  await key(viewStop, 'Shift+Tab');
  await expectFocused(m23ViewFullRoute);
  await expect(card.locator('.inactive-routes button[tabindex="0"]')).toHaveCount(0);
  await checkpoint('before-view-stop');
});
