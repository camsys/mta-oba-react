import { expect, test } from './support/fixtures';
import { key, vehicle } from './support/steps';

test.use({ recording: 'clicking-between-views' });

// fixme: e2e/recordings/clicking-between-views.json was never recorded, so replay would throw.
// Record it (npm run test:e2e:record), make its snapshots in Docker, then change test.fixme back to test.
test.fixme('moves between route, vehicle and stop views by clicking map markers, popups and sidebar links', async ({ page, checkpoint }) => {
  test.slow();
  const searchBox = page.getByRole('textbox', { name: 'Route, intersection, or stop' });
  // The draft named buses by vehicle ID (5865, 1262, 6318), which is live data; these name the
  // same kind of bus by position instead.
  // A BX5 bus marker on the map, by its place among the markers for that destination.
  const bx5Marker = (n: number) =>
    page.getByRole('button', { name: 'Marker', description: /^Vehicle \d+, MTA NYCT_BX5 to WEST FARMS RD SOUTHRN BL via BRCKNR$/ }).nth(n);
  // The nth bus link in the open stop popup on the map ("Buses en-route").
  const popupBus = (n: number) => page.locator('#map .stop-popup .approaching-buses').getByRole('link').nth(n);
  // The BX5 toggle in the stop card in the sidebar (#app), for vehicle().
  const bx5AtStop = page.locator('#app').getByRole('button', { name: /^Toggle BX5 to / });
  // Only a vehicle page has it; shows the vehicle's response has arrived.
  const nextStops = page.getByRole('heading', { name: 'Next Stops:' });

  await page.goto('/');
  await checkpoint('home');
  await searchBox.click();
  await checkpoint('search-focused');
  await searchBox.fill('bx5');

  // Record mode skips checkpoints, so wait for the page to be laid out before tabbing.
  await expect(searchBox).toBeVisible();
  await key(searchBox, 'Enter');
  await checkpoint('bx5-route');
  // Another bus's marker can sit on top of this one, so a click may never reach it; Enter on
  // the focused marker runs the same selectVehicle as a click (MapVehcleElements.tsx).
  await bx5Marker(0).focus();
  await key(bx5Marker(0), 'Enter');
  await checkpoint('bus-marker-vehicle');
  // Record mode skips checkpoints, so let the vehicle page load before clicking a stop marker:
  // a stop search started earlier is overwritten when the vehicle's response arrives.
  await expect(nextStops).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Marker', description: 'LAFAYETTE AV/PUGSLEY AV' }).first().click();
  await checkpoint('lafayette-stop');
  await popupBus(0).click();
  await checkpoint('lafayette-popup-bus-vehicle');
  await expect(nextStops).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Marker', description: 'HUNTS POINT AV/SOUTHERN BLVD' }).click();
  await checkpoint('hunts-point-stop');
  await popupBus(0).click();
  await checkpoint('hunts-point-popup-bus-vehicle');
  await page.getByRole('link', { name: 'STORY AV/EVERGREEN AV' }).click();
  await checkpoint('story-av-stop');
  // The draft clicks the same bus it followed from Hunts Point (6318), here in the sidebar.
  await vehicle(bx5AtStop, 0).click();
  await checkpoint('story-av-bus-vehicle');
  await page.getByRole('button', { name: 'view full Full Route' }).click();
  await checkpoint('full-route');
});
