import { expect, test, waitForTogglesToSettle } from './support/fixtures';
import { stop } from './support/steps';

test.use({ recording: 'location' });

test('BM2 stop served in both directions', async ({ page, checkpoint }) => {
  const bm2 = page.getByRole('button', { name: /^Toggle BM2 BM2/ });
  const toCanarsie = page.getByRole('button', { name: 'Toggle BM2 to CANARSIE' });
  const toMidtown = page.getByRole('button', { name: 'Toggle BM2 to MIDTOWN' });
  const parkRow = (direction: typeof toMidtown) => stop(direction, 'PARK ROW/SPRUCE ST');
  const busesAt = (direction: typeof toMidtown) =>
    parkRow(direction).locator('xpath=..').locator('.approaching-buses').getByRole('link');

  await page.goto('/?search=40.738933,-73.979874');
  await bm2.click();
  await expect(busesAt(toCanarsie)).toHaveCount(2);
  await expect(busesAt(toMidtown)).toHaveCount(2);

  await toMidtown.click();
  await waitForTogglesToSettle(page);
  await parkRow(toMidtown).scrollIntoViewIfNeeded();
  await checkpoint('to-midtown-open');

  await toMidtown.click();
  await toCanarsie.click();
  await waitForTogglesToSettle(page);
  await parkRow(toCanarsie).scrollIntoViewIfNeeded();
  await checkpoint('to-canarsie-open');
});
