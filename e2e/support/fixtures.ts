import { type Page, test as base, expect } from '@playwright/test';
import {
  type RecordedResponse,
  type Recording,
  isApiRequest,
  loadRecording,
  parseBody,
  requestKey,
  saveRecording,
  serializeBody,
} from './recording';
import { useScreenshotStyles } from './screenshotStyles';

// `npm run test:e2e:record` sets this; everything else (including CI) replays.
export const isRecording = process.env.SIRI_MODE === 'record';

// SIRI_REQUEST_FREQ for production builds, which is what the tests run against.
export const POLL_INTERVAL_MS = 30_000;

// Page errors caused by blocking the Google Maps script (see `advance`).
const GOOGLE_MAPS_GAVE_UP = 'window.google not found after 10 seconds';
export const GOOGLE_MAPS_BLOCKED_ERRORS = [GOOGLE_MAPS_GAVE_UP, 'The Google Maps JavaScript API could not load'];

type Options = {
  // Recording this test replays from (or writes, in record mode): e2e/recordings/<name>.json.
  // Without one, any /api/ request fails the test.
  recording: string | undefined;
};

type Fixtures = {
  // Compares the page against its committed snapshots: an ARIA snapshot of the sidebar
  // (text, structure and order) and, on Linux only, a screenshot of the whole page. Regenerate
  // with `npm run test:e2e:docker -- --update-snapshots`.
  checkpoint: (name: string) => Promise<void>;
  // Moves time forward. Replay fast-forwards the fake clock, firing the SIRI poll
  // as if that time had passed; record mode really waits, so the poll hits the backend.
  advance: (ms: number) => Promise<void>;
};

// A collapsible toggle (public/js/bustime.js) finishes on timers: the `open` class changes
// 10ms after the click (data-collapse-state is set until then), and an opening section's
// max-height stays pinned in px until 500ms, when it becomes `none`. Snapshotting before then
// catches it half open or up to 1px short, depending on how fast the run is; pressing a key
// before then can leave different elements tabbable than the draft saw.
export async function waitForTogglesToSettle(page: Page) {
  await page.waitForFunction(
    () =>
      !document.querySelector('[data-collapse-state]') &&
      [...document.querySelectorAll<HTMLElement>('.collapse-content')].every((el) =>
        ['', 'none', '0px'].includes(el.style.maxHeight),
      ),
  );
}

export async function skipBackgroundRefresh(page: Page) {
  await page.addInitScript(() => {
    const setInterval = window.setInterval;
    window.setInterval = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) =>
      (timeout ?? 0) >= 30_000 ? 0 : setInterval(handler, timeout, ...args)) as typeof window.setInterval;
  });
}

// Set by scripts/e2e-mutate.sh; the spec is then expected to fail.
const MUTATION_CSS = process.env.E2E_MUTATION_CSS || undefined;
const MUTATION_STYLE_ID = 'e2e-mutation';

async function injectStyle(page: Page, id: string, content: string) {
  await page.evaluate(
    ({ id, content }) => {
      if (document.getElementById(id)) return;
      const style = document.createElement('style');
      style.id = id;
      style.textContent = content;
      document.head.appendChild(style);
    },
    { id, content },
  );
}

let screenshotsSkippedNoted = false;
// Printed by the first worker slot only, so a run shows it once (again only if that worker
// is replaced after a failure).
function noteScreenshotsSkipped() {
  if (screenshotsSkippedNoted || process.env.TEST_PARALLEL_INDEX !== '0') return;
  screenshotsSkippedNoted = true;
  console.log(
    `Screenshots skipped: references are made on Linux, this is ${process.platform}. ` +
      'ARIA snapshots were still checked. Run `npm run test:e2e:docker` to compare screenshots.',
  );
}

export const test = base.extend<Options & Fixtures>({
  recording: [undefined, { option: true }],

  page: async ({ page, recording, baseURL }, use, testInfo) => {
    const appOrigin = new URL(baseURL!).origin;
    const replay = !isRecording && recording ? loadRecording(recording) : undefined;
    const recorded: Recording | undefined =
      isRecording && recording ? { recordedAt: new Date().toISOString(), source: '', responses: {} } : undefined;
    const served = new Map<string, number>();
    const misses: string[] = [];

    if (replay) {
      // Time keeps flowing from here, so the app's own timers still run.
      await page.clock.install({ time: new Date(replay.recordedAt) });
    }

    await page.route('**/*', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === appOrigin) return route.continue();
      // Map tiles, Google tag, analytics: never part of a test.
      if (!isApiRequest(url)) return route.abort('blockedbyclient');

      const key = requestKey(request.method(), url);

      if (recorded) {
        // Reserve the slot when the request starts, so concurrent polls keep request order.
        const slots = (recorded.responses[key] ??= []);
        const slot = slots.push(undefined as unknown as RecordedResponse) - 1;
        recorded.source = url.host;
        const backend = process.env.E2E_BACKEND;
        const response = await route.fetch(backend ? { url: backend + url.pathname + url.search } : undefined);
        const contentType = response.headers()['content-type'] ?? '';
        slots[slot] = { status: response.status(), contentType, body: parseBody(contentType, await response.text()) };
        // The backend may not list localhost:8082 as an allowed origin; the browser would then drop the response.
        return route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': '*' } });
      }

      const responses = replay?.responses[key];
      if (!responses?.length) {
        misses.push(key);
        return route.abort('failed');
      }
      // The nth request for a key gets the nth response; once they run out, the last one repeats.
      const n = served.get(key) ?? 0;
      served.set(key, n + 1);
      const { status, contentType, body } = responses[Math.min(n, responses.length - 1)];
      return route.fulfill({
        status,
        contentType,
        body: serializeBody(body),
        headers: { 'access-control-allow-origin': '*' },
      });
    });

    await use(page);

    if (recorded && testInfo.status === testInfo.expectedStatus) {
      // Requests still in flight when the test ended never got a response.
      for (const [key, slots] of Object.entries(recorded.responses)) {
        const done = slots.filter(Boolean);
        if (done.length) recorded.responses[key] = done;
        else delete recorded.responses[key];
      }
      saveRecording(recording!, recorded);
    }
    expect(misses, 'API requests missing from the recording; re-record with `npm run test:e2e:record`').toEqual([]);
  },

  checkpoint: async ({ page }, use) => {
    await use(async (name) => {
      // Recording sees live data, which no snapshot would match; snapshots come from replay.
      if (isRecording) return;
      await waitForTogglesToSettle(page);
      // Mutation checks (scripts/e2e-mutate.sh): a deliberate visible change, made without
      // touching src/. Added on every checkpoint, since a full page load drops it.
      if (MUTATION_CSS) await injectStyle(page, MUTATION_STYLE_ID, MUTATION_CSS);
      // Waits (and retries) until the sidebar matches, so the screenshot below sees a settled page.
      await expect(page.locator('#sidebar')).toMatchAriaSnapshot({ name: `${name}.aria.yml` });
      // References are made on Linux; text renders differently on macOS, so a Mac screenshot
      // would never match (or, with --update-snapshots, would overwrite a Linux reference).
      if (process.platform !== 'linux') return noteScreenshotsSkipped();
      await useScreenshotStyles(page);
      // A clicked element left under the mouse gets captured hovered (seen in favorites
      // stop-card). (330, 30) is the plain header at every checkpoint, nothing interactive.
      await page.mouse.move(330, 30);
      await expect(page).toHaveScreenshot(`${name}.png`, {
        mask: [
          // Shows the browser's own clock, which keeps running during replay.
          page.locator('.updated-at'),
          // SearchBar.js's racy is-focused colour (onBlur clears it from a 100ms timeout, which
          // sometimes doesn't run). Remove this mask when NYCUI-602 fixes it.
          page.locator('#clear-search'),
        ],
      });
    });
  },

  advance: async ({ page }, use) => {
    await use(async (ms) => {
      if (isRecording) return page.waitForTimeout(ms);
      try {
        await page.clock.runFor(ms);
      } catch (error) {
        // runFor rethrows errors thrown inside the timers it fires. GoogleMutant (the
        // map's base layer) throws from its timer once it gives up waiting for the Google
        // Maps script, which tests always block. Anything else is a real failure.
        if (!String(error).includes(GOOGLE_MAPS_GAVE_UP)) throw error;
      }
    });
  },
});

export { expect };
