import { expect, test } from './support/fixtures';
import { bus } from './support/steps';

test.use({ recording: 'click-through-2' });

test('search here, open route cards, then follow a stop card bus to map markers and a popup bus', async ({ page, checkpoint }) => {
  test.slow();
  const b67 = page.getByRole('button', { name: 'Toggle B67 B67 Brooklyn Navy' });
  const alert = page.getByRole('button', { name: 'Toggle Service Alert Open/' }).first();
  // The draft named buses by vehicle ID (420, 7795, 4850), which is live data; these name the
  // same buses by position in the recording instead.
  // B67 buses under the stop card's direction toggle, in the recorded stop-for-id order
  // (355, 420, ...): 420 is the second.
  const b67AtStop = page.getByRole('button', { name: 'Toggle B67 to KENSINGTON CORTELYOU RD via 7 AV' });
  // B45 markers to Crown Heights, in the recorded vehicle-monitoring order
  // (7799, 9522, 9516, 7795, 7118): 7795 is the fourth.
  const b45Marker = (n: number) =>
    page.getByRole('button', { name: 'Marker', description: /^Vehicle \d+, MTA NYCT_B45 to CROWN HEIGHTS RALPH AV$/ }).nth(n);
  // The nth bus link in the open stop popup on the map; at Court St the recorded order is
  // 9525, 4850, ...: 4850 is the second.
  const popupBus = (n: number) => page.locator('#map .stop-popup .approaching-buses').getByRole('link').nth(n);
  // Only a vehicle page has it; shows the vehicle's response has arrived.
  const nextStops = page.getByRole('heading', { name: 'Next Stops:' });

  await page.goto('/');
  await checkpoint('home');
  // Search Here sends the right-click's lat/lng to 6 places, and for up to ~1s after load the map
  // still shifts by a fraction of a pixel, which changes the recorded request (see
  // search-here.spec.ts). Wait 2s.
  await page.waitForTimeout(2_000);
  await page.locator('#map').click({ button: 'right' });
  await checkpoint('map-menu-open');
  await page.getByRole('button', { name: 'Search Here' }).click();
  await checkpoint('search-here-results');
  await b67.click();
  await checkpoint('b67-open');
  await page.getByRole('button', { name: 'Toggle Service Alert Open/' }).nth(1).click();
  await checkpoint('b67-alert-open');
  await b67.click();
  await checkpoint('b67-closed');
  await b67.click();
  await checkpoint('b67-reopened');
  await page.getByRole('button', { name: 'Toggle B37 B37 Downtown' }).click();
  await checkpoint('b37-open');
  await page.getByRole('button', { name: 'Toggle favorites status for' }).nth(1).click();
  await checkpoint('b37-favorited');
  await page.getByRole('button', { name: 'Toggle B63 B63 Bay Ridge -' }).click();
  await checkpoint('b63-open');
  await alert.click();
  await checkpoint('b63-alert-open');
  await alert.click();
  await checkpoint('b63-alert-closed');
  await page.getByRole('button', { name: 'Toggle favorites status for' }).first().click();
  await checkpoint('b63-favorited');
  await page.getByRole('button', { name: 'Show nearby stops (currently' }).click();
  await checkpoint('nearby-stops');
  await page.getByRole('button', { name: 'Toggle 305674 7 AV/GARFIELD' }).click();
  await checkpoint('stop-305674-open');
  await bus(b67AtStop, 1).click();
  await checkpoint('stop-bus-vehicle');
  // Let the vehicle page load before clicking a stop marker: a stop search started earlier is
  // overwritten when the vehicle's response arrives (clicking-between-views.spec.ts).
  await expect(nextStops).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Marker', description: 'LIVINGSTON ST/HOYT ST' }).first().click();
  await checkpoint('hoyt-st-stop');
  await b45Marker(3).click();
  await checkpoint('b45-marker-vehicle');
  await expect(nextStops).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Marker', description: 'LIVINGSTON ST/COURT ST' }).first().click();
  await checkpoint('court-st-stop');
  await popupBus(1).click();
  await checkpoint('court-st-popup-bus-vehicle');
});
