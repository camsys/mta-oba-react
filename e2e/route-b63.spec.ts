import type { Locator } from '@playwright/test';
import { expect, test } from './support/fixtures';
import { expectFocused, key } from './support/steps';

test.use({ recording: 'route-b63' });

test('keyboard through the header, directions and stops on B63', async ({ page, checkpoint }) => {
  test.slow();
  const favorites = page.getByRole('button', { name: 'Favorites', exact: true });
  const nearby = page.getByRole('button', { name: 'Nearby Buses' });
  const favorite = page.getByRole('button', { name: 'Toggle favorites status for' });
  const toBayRidge = page.getByRole('button', { name: 'Toggle B63 to BAY' });
  const toPier6 = page.getByRole('button', { name: 'Toggle B63 to PIER 6' });
  // Both directions have stops with the same names, so look only in one direction.
  const bayRidge = page.locator('.route-direction').filter({ has: toBayRidge });
  const pier6 = page.locator('.route-direction').filter({ has: toPier6 });
  const firstStop = bayRidge.getByRole('link', { name: 'BROOKLYN BRIDGE PARK/PIER' });
  const stop = (direction: Locator, name: string) => direction.getByRole('link', { name, exact: true });
  // A service alert for B63 comes and goes with live data and sits between the header and the
  // directions; its toggle and links are stepped over without checking them.
  const overAlerts = async (k: string) => {
    for (const focused = page.locator('.service-alert :focus'); await focused.count(); ) await page.keyboard.press(k);
  };
  // Which buses sit under which stop, and which of them Tab reaches, is live data (bustime.js
  // sets tabindex only on toggle), so between stops the steps take whatever buses Tab lands on.
  const busesAt = (direction: Locator, name: string) =>
    direction.getByRole('listitem').filter({ has: page.getByRole('link', { name, exact: true }) }).locator('.approaching-buses');
  const tabThrough = async (direction: Locator, names: string[]) => {
    const steps: Locator[] = [];
    for (const name of names) {
      steps.push(stop(direction, name));
      await key(stop(direction, name), 'Tab');
      for (let focused = busesAt(direction, name).locator('a:focus'); await focused.count(); ) {
        const label = (await focused.innerText()).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const bus = busesAt(direction, name).locator('a').filter({ hasText: new RegExp(`^\\s*${label}\\s*$`) });
        steps.push(bus);
        await key(bus, 'Tab');
      }
    }
    return steps;
  };

  await page.goto('/?search=B63');
  await checkpoint('loaded');

  // Mouse
  await toBayRidge.click();
  await checkpoint('bay-ridge-clicked');
  await toBayRidge.click();
  await checkpoint('bay-ridge-clicked-again');

  // Keyboard. The heading isn't focusable or a toggle: the click only sets where Tab starts.
  // Record mode skips checkpoints, so wait for the route card to be laid out before tabbing.
  await expect(favorites).toBeVisible();
  await page.getByRole('heading', { name: 'Routes:' }).click();
  await page.keyboard.press('Tab');
  await key(favorites, 'Tab');
  await key(nearby, 'Tab');
  await overAlerts('Tab');
  await key(toBayRidge, 'Enter');
  await checkpoint('bay-ridge-enter');
  await key(toBayRidge, 'Enter');
  await checkpoint('bay-ridge-enter-again');

  // Into the "to BAY RIDGE" stops, past the buses at the first two, and back
  await key(toBayRidge, 'Enter');
  await checkpoint('bay-ridge-third-enter');
  await key(toBayRidge, 'Tab');
  await expect(firstStop).toBeFocused();
  await checkpoint('focus-first-stop');
  const bayRidgeDown = await tabThrough(bayRidge, ['BROOKLYN BRIDGE PARK/PIER 6', 'ATLANTIC AV/HENRY ST']);
  await key(stop(bayRidge, 'ATLANTIC AV/CLINTON ST'), 'Shift+Tab');
  for (const on of [...bayRidgeDown].reverse()) await key(on, 'Shift+Tab');
  await key(toBayRidge, 'Enter');
  await checkpoint('bay-ridge-fourth-enter');

  // The favorite toggle
  await key(toBayRidge, 'Tab');
  await key(toPier6, 'Tab');
  await key(favorite, 'Enter');
  await checkpoint('favorited');
  await key(favorite, 'Enter');
  await checkpoint('unfavorited');

  // The "to PIER 6" stops, past its first bus, and back
  await key(favorite, 'Shift+Tab');
  await key(toPier6, 'Enter');
  await checkpoint('pier-6-enter');
  await key(toPier6, 'Tab');
  const pier6Down = await tabThrough(pier6, [
    'SHORE RD/3 AV',
    'SHORE RD/83 ST',
    '4 AV/100 ST',
    '4 AV/MARINE AV',
    '5 AV/95 ST',
    '5 AV/92 ST',
    '5 AV/89 ST',
    '5 AV/86 ST',
    '5 AV/83 ST',
  ]);
  await key(stop(pier6, '5 AV/80 ST'), 'Shift+Tab');
  await checkpoint('focus-pier-6-83-st');
  for (const on of [...pier6Down].reverse()) await key(on, 'Shift+Tab');
  await key(toPier6, 'Enter');
  await checkpoint('pier-6-enter-again');

  // Back up to the header
  await key(toPier6, 'Shift+Tab');
  await key(toBayRidge, 'Shift+Tab');
  await overAlerts('Shift+Tab');
  await expectFocused(nearby);
});
