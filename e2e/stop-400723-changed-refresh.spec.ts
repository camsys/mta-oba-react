import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures';
import { loadRecording } from './support/recording';

test.use({ recording: 'stop-400723' });

type Visit = { MonitoredVehicleJourney: { LineRef: string } };
type Route = { id: string; directions: { hasUpcomingScheduledService: boolean }[] };

const [, [recorded]] = Object.entries(loadRecording('stop-400723').responses).find(([key]) =>
  key.includes('/api/stop-for-id'),
)!;

function m55GoneAndSim7Scheduled() {
  const body = JSON.parse(recorded.body as string);
  const delivery = body.siri.Siri.ServiceDelivery.StopMonitoringDelivery[0];
  delivery.MonitoredStopVisit = delivery.MonitoredStopVisit.filter(
    (visit: Visit) => visit.MonitoredVehicleJourney.LineRef !== 'MTA NYCT_M55',
  );
  body.stop.routesAvailable.find((route: Route) => route.id === 'MTA NYCT_SIM7').directions[0].hasUpcomingScheduledService = true;
  return JSON.stringify(body);
}

async function laterRefreshesReturn(page: Page, status: number, body: string) {
  let calls = 0;
  await page.route('**/api/stop-for-id**', (route) =>
    ++calls === 1
      ? route.fallback()
      : route.fulfill({ status, contentType: recorded.contentType, body, headers: { 'access-control-allow-origin': '*' } }),
  );
}

const m55Buses = (page: Page) =>
  page
    .getByRole('button', { name: 'Toggle M55 to 44 ST 6 AV' })
    .locator('xpath=following-sibling::div[1]')
    .getByRole('list')
    .first()
    .getByRole('link');

async function loadThenRefresh(page: Page, checkpoint: (name: string) => Promise<void>, advance: (ms: number) => Promise<void>) {
  await page.goto('/?search=400723');
  await expect(page.getByRole('button', { name: 'Toggle M55 to 44 ST 6 AV' })).toBeVisible();
  await checkpoint('loaded');
  const refreshed = page.waitForResponse((response) => response.url().includes('/api/stop-for-id'));
  await advance(30_000);
  await refreshed;
  await page.waitForTimeout(1_000);
}

test('stop 400723 after a refresh where M55 has no buses and SIM7 is scheduled', async ({ page, checkpoint, advance }) => {
  await laterRefreshesReturn(page, 200, m55GoneAndSim7Scheduled());
  await loadThenRefresh(page, checkpoint, advance);
  await expect(page.getByRole('button', { name: 'Toggle M55 to 44 ST 6 AV' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'No buses en-route to this stop for:' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'view route M55 to 44 ST 6 AV', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'view route SIM7 to GREENWICH VILLAGE via WEST ST via 6 AV', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'view route SIM9', exact: true })).toBeVisible();
  await checkpoint('after-refresh');
});

test('stop 400723 after a refresh that returns an error', async ({ page, checkpoint, advance }) => {
  await laterRefreshesReturn(page, 500, JSON.stringify({ code: 500, text: 'Internal Server Error' }));
  await loadThenRefresh(page, checkpoint, advance);
  await expect(m55Buses(page)).toHaveCount(3);
  await expect(page.getByRole('heading', { name: 'No scheduled service at this time for:' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'view route SIM7', exact: true })).toBeVisible();
  await checkpoint('after-failed-refresh');
});
