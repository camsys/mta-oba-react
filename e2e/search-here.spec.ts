import { test } from './support/fixtures';

test.use({ recording: 'search-here' });

test('search here from the map menu, then toggle a stop alert and a route favorite', async ({ page, checkpoint }) => {
  test.slow();
  const stop305674 = page.getByRole('button', { name: 'Toggle 305674 7 AV/GARFIELD' });
  const b41 = page.getByRole('button', { name: 'Toggle B41 B41 Kings Plaza -' });
  // Scoped to their cards (div.card in StopCardWrapper/RouteCard): other nearby cards have alerts too.
  const alert = page.locator('.card.stop-card').filter({ has: stop305674 })
    .getByRole('button', { name: 'Toggle Service Alert Open/' }).first();
  const favorite = page.locator('.card.route-card').filter({ has: b41 })
    .getByRole('button', { name: 'Toggle favorites status for' });
  await page.goto('/');
  await checkpoint('home');
  // Search Here sends the right-click's lat/lng to 6 places, and for up to ~1s after load the map
  // still shifts by a fraction of a pixel (nothing in the DOM shows it), which changes the last
  // digit and so the recorded request. Settled from 1s in every run; wait 2s.
  await page.waitForTimeout(2_000);
  await page.locator('#map').click({ button: 'right' });
  await checkpoint('map-menu-open');
  await page.getByRole('button', { name: 'Search Here' }).click();
  await checkpoint('search-here-results');
  await page.getByRole('button', { name: 'Show nearby stops (currently' }).click();
  await checkpoint('nearby-stops');
  await stop305674.click();
  await checkpoint('stop-305674-open');
  await alert.click();
  await checkpoint('stop-305674-alert-open');
  await alert.click();
  await checkpoint('stop-305674-alert-closed');
  await stop305674.click();
  await checkpoint('stop-305674-closed');
  await page.getByRole('button', { name: 'Show nearby routes (currently' }).click();
  await checkpoint('nearby-routes');
  await b41.click();
  await checkpoint('b41-open');
  await favorite.click();
  await checkpoint('b41-favorited');
  await favorite.click();
  await checkpoint('b41-unfavorited');
});
