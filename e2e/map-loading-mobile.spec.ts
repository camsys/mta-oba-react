import { expect, test } from './support/fixtures';

test.use({ recording: 'map-loading-mobile', viewport: { width: 390, height: 844 } });

const blockedScriptAttempts = 4;

test('on a phone the Google map loads before Map is tapped and stays after Hide Map', async ({ page }) => {
  let mapsScriptRequests = 0;
  page.on('request', (request) => {
    if (/maps\/api\/js/.test(request.url())) mapsScriptRequests++;
  });
  const googleLayer = page.locator('.leaflet-google-mutant');
  const showMap = page.getByRole('button', { name: 'Toggle Map Visibility (currently hidden)' });
  const hideMap = page.getByRole('button', { name: 'Toggle Map Visibility (currently visible)' });

  await page.goto('/?search=B63');
  await expect(page.getByRole('heading', { level: 2, name: 'Routes:' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 3, name: /^B63 / })).toBeVisible();
  await expect(showMap).toBeVisible();
  await expect.poll(() => mapsScriptRequests).toBe(blockedScriptAttempts);
  await expect(googleLayer).toHaveCount(1);

  await showMap.click();
  await expect(hideMap).toBeVisible();
  await expect.poll(() => mapsScriptRequests).toBe(blockedScriptAttempts);
  await expect(googleLayer).toHaveCount(1);

  await hideMap.click();
  await expect(showMap).toBeVisible();
  await expect.poll(() => mapsScriptRequests).toBe(blockedScriptAttempts);
  await expect(googleLayer).toHaveCount(1);
});
