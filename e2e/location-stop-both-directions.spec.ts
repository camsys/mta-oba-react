import { expect, skipBackgroundRefresh, test } from './support/fixtures';
import { loadRecording } from './support/recording';

test.use({ recording: 'location' });

type Direction = { directionId: string; hasUpcomingScheduledService: boolean };
type Route = { id: string; directions: Direction[] };

const [, [recorded]] = Object.entries(loadRecording('location').responses).find(([key]) =>
  key.includes('/api/stop-for-id') && key.includes('stopId=MTA_402143'),
)!;

function sim10AlsoScheduledInDirection1() {
  const body = JSON.parse(recorded.body as string);
  const sim10 = body.stop.routesAvailable.find((route: Route) => route.id === 'MTA NYCT_SIM10');
  sim10.directions.push({ ...sim10.directions[0], directionId: '1', hasUpcomingScheduledService: true });
  return JSON.stringify(body);
}

test('a nearby stop card where SIM10 has no buses, scheduled in one direction and not the other', async ({ page, checkpoint }) => {
  const showStops = page.getByRole('button', { name: 'Show nearby stops (currently' });
  const stop402143 = page.getByRole('button', { name: 'Toggle 402143 E 23 ST/1 AV' });
  const card = page.locator('.stop-card').filter({ has: stop402143 });

  await skipBackgroundRefresh(page);
  await page.route('**/api/stop-for-id**', (route) =>
    route.request().url().includes('stopId=MTA_402143')
      ? route.fulfill({
          status: 200,
          contentType: recorded.contentType,
          body: sim10AlsoScheduledInDirection1(),
          headers: { 'access-control-allow-origin': '*' },
        })
      : route.fallback(),
  );
  await page.goto('/?search=40.738933,-73.979874');
  await showStops.click();
  await stop402143.click();
  await expect(card.getByRole('button', { name: 'view route SIM10', exact: true })).toBeVisible();
  await expect(card.getByRole('button', { name: 'view route SIM10 to ELTINGVILLE TRANS CTR via HYLAN via RICH', exact: true })).toBeVisible();
  await expect(card.getByRole('button', { name: /^view route SIM10/ })).toHaveCount(2);
  await card.getByRole('button', { name: 'view route SIM10', exact: true }).scrollIntoViewIfNeeded();
  await checkpoint('stop-402143-open');
});
