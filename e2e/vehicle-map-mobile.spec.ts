import { expect, test } from './support/fixtures';
import { routeBus } from './support/steps';

test.use({ recording: 'vehicle-map-mobile', viewport: { width: 390, height: 844 } });

test('on a phone, opening the map from a bus card keeps its next stops', async ({ page }) => {
  let routeRequests = 0;
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname === '/api/siri/vehicle-monitoring.json' && !url.searchParams.has('VehicleRef')) routeRequests++;
  });
  const toManhattanBeach = page.getByRole('button', { name: 'Toggle B1 to MANHATTAN BEACH' });
  const nextStops = page
    .getByRole('heading', { name: 'Next Stops:' })
    .locator('xpath=following-sibling::*[1]')
    .getByRole('listitem');

  await page.goto('/?search=B1');
  await toManhattanBeach.click();
  await routeBus(toManhattanBeach, 0).click();
  await expect(page.getByRole('heading', { name: /^bus .*B1 / })).toBeVisible();
  await expect.poll(() => nextStops.count()).toBeGreaterThan(1);
  const stopsBefore = await nextStops.count();
  const requestsBefore = routeRequests;

  await page.getByRole('button', { name: 'Toggle Map Visibility (currently hidden)' }).click();
  await expect(page.locator('.leaflet-google-mutant')).toHaveCount(1);
  expect(routeRequests).toBe(requestsBefore);
  await expect(nextStops).toHaveCount(stopsBefore);

  await page.getByRole('button', { name: 'Toggle Map Visibility (currently visible)' }).click();
  await expect(page.getByRole('button', { name: 'Toggle Map Visibility (currently hidden)' })).toBeVisible();
  expect(routeRequests).toBe(requestsBefore);
  await expect(nextStops).toHaveCount(stopsBefore);
});
