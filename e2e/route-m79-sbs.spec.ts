import type { Page } from '@playwright/test';
import { expect, isRecording, test } from './support/fixtures';
import { loadRecording, requestKey, serializeBody } from './support/recording';

test.use({ recording: 'route-m79-sbs' });

test('the M79-SBS route card and its service alert', async ({ page, checkpoint }) => {
  await page.goto('/?search=M79-SBS');
  await expect(page.getByRole('button', { name: 'Toggle M79-SBS to', exact: false }).first()).toBeVisible();
  await checkpoint('loaded');
  await page.getByRole('button', { name: 'Toggle Service Alert Open/Closed' }).focus();
  await checkpoint('alert-focused');
  const alertText = page.locator('.inner-card.service-alert .card-content');
  await expect(alertText).toHaveCSS('overflow-wrap', 'break-word');
  await expect(alertText).toHaveCSS('word-break', 'break-word');
});

async function startAlertWith(page: Page, line: string) {
  const { responses } = loadRecording('route-m79-sbs');
  await page.route('**/api/siri/vehicle-monitoring.json?*', (route) => {
    const request = route.request();
    const recorded = responses[requestKey(request.method(), new URL(request.url()))];
    if (!recorded) return route.fallback();
    const { status, contentType, body } = recorded[recorded.length - 1];
    const siri = JSON.parse(serializeBody(body));
    const alert = siri.Siri.ServiceDelivery.SituationExchangeDelivery[0].Situations.PtSituationElement[0];
    alert.Description = `${line}\n${alert.Description}`;
    return route.fulfill({
      status,
      contentType,
      body: JSON.stringify(siri),
      headers: { 'access-control-allow-origin': '*' },
    });
  });
}

test.describe(() => {
  test.skip(isRecording, 'adds a line to the recorded alert');

  test('an alert line reading "What happened" is bold', async ({ page }) => {
    await startAlertWith(page, 'What happened');
    await page.goto('/?search=M79-SBS');
    await page.getByRole('button', { name: 'Toggle Service Alert Open/Closed' }).click();
    const line = page.locator('.inner-card.service-alert .card-content p').filter({ hasText: /^What happened$/ });
    await expect(line).toBeVisible();
    await expect(line).toHaveClass('emphasis');
  });
});
