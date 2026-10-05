const test = require('node:test');
const assert = require('node:assert');

// The e2e tooling scripts (scripts/e2e-*.mjs) are ES modules.
const convert = () => import('../scripts/e2e-convert-draft.mjs');
const refs = () => import('../scripts/lib/e2e-refs.mjs');
const summary = () => import('../scripts/lib/e2e-report-summary.mjs');
const names = () => import('../scripts/lib/e2e-names.mjs');

const DRAFT = `import { test, expect } from '@playwright/test';

test('test', async ({ page }) => {
  await page.goto('http://localhost:8084/?search=40.738933,-73.979874&uuid=abc');
  await page.getByRole('heading', { name: 'Nearby:' }).click();
  await page.locator('div').filter({ hasText: 'FavoritesNearby' }).nth(2).press('Tab');
  await page.getByRole('button', { name: 'Show nearby stops (currently' }).press('Enter');
  await page.getByRole('button', { name: 'Show nearby stops (currently' }).press('Tab');
  await page.getByRole('button', { name: 'Toggle M15 to PIKE ST -via 2' }).press('Tab');
  await page.getByRole('link', { name: '5887' }).press('Tab');
  await page.getByRole('link', { name: '5329' }).press('Shift+Tab');
  await page.getByRole('link', { name: '5887' }).press('Shift+Tab');
  await page.locator('#map').click({
    button: 'right'
  });
});
`;

test('convertDraft writes the spec skeleton and focus-checked key presses', async () => {
  const { convertDraft } = await convert();
  const { spec } = convertDraft(DRAFT, { name: 'demo', recording: 'location' });
  assert.match(spec, /import \{ expect, test \} from '\.\/support\/fixtures';/);
  assert.match(spec, /import \{ bus, key \} from '\.\/support\/steps';/);
  assert.match(spec, /test\.use\(\{ recording: 'location' \}\);/);
  assert.match(spec, /test\.slow\(\);/);
  // Relative URL, uuid dropped, then the first checkpoint.
  assert.match(spec, /await page\.goto\('\/\?search=40\.738933,-73\.979874'\);\n {2}await checkpoint\('loaded'\);/);
  // A press on a container has no focus to check; a press on a button does.
  assert.match(spec, /await page\.keyboard\.press\('Tab'\);/);
  assert.match(spec, /await key\(showNearbyStops, 'Enter'\);\n {2}\/\/ TODO checkpoint\('show-nearby-stops-enter'\)/);
  // Record mode needs a wait before tabbing; it goes before the click that sets where Tab starts.
  assert.match(spec, /await expect\(showNearbyStops\)\.toBeVisible\(\);\n {2}await page\.getByRole\('heading', \{ name: 'Nearby:' \}\)\.click\(\);/);
  // Clicks stay as they were.
  assert.match(spec, /await page\.locator\('#map'\)\.click\(\{ button: 'right' \}\);/);
});

test('convertDraft names vehicles by position, not ID, and lists them for review', async () => {
  const { convertDraft } = await convert();
  const { spec, notes } = convertDraft(DRAFT, { name: 'demo' });
  assert.doesNotMatch(spec, /5887|5329/);
  assert.match(spec, /await key\(bus\(m15ToPike, 0\), 'Tab'\);/);
  assert.match(spec, /await key\(bus\(m15ToPike, 1\), 'Shift\+Tab'\);/);
  const text = notes.map((n) => n.text).join('\n');
  assert.match(text, /vehicle 5887 -> bus\(m15ToPike, 0\)/);
  assert.match(text, /map click at the map centre/);
  // Every note points at a line of the spec.
  const lines = spec.split('\n');
  for (const n of notes) assert.ok(lines[n.line - 1] !== undefined, `line ${n.line}`);
});

test('convertDraft picks the positional helper by the kind of toggle', async () => {
  const { convertDraft } = await convert();
  const draft = (search, toggle) => `test('test', async ({ page }) => {
  await page.goto('http://localhost:8084/?search=${search}');
  await page.getByRole('button', { name: '${toggle}' }).press('Tab');
  await page.getByRole('link', { name: '433' }).press('Tab');
});`;
  assert.match(convertDraft(draft('B63', 'Toggle MTA NYCT_B63 to BAY'), {}).spec, /routeBus\(b63ToBay, 0\)/);
  assert.match(convertDraft(draft('400723', 'Toggle M55 to 44 ST 6 AV'), {}).spec, /vehicle\(m55To44, 0\)/);
});

test('convertDraft quotes the draft for code it replaced, and puts const notes on the const', async () => {
  const { convertDraft } = await convert();
  const { spec, notes } = convertDraft(DRAFT, { name: 'demo' });
  const lines = spec.split('\n');
  const at = (re) => notes.filter((n) => re.test(n.text)).map((n) => lines[n.line - 1]);
  // The container div is gone from its line; the note says what the draft had.
  const press = notes.find((n) => /draft pressed on/.test(n.text));
  assert.match(lines[press.line - 1], /page\.keyboard\.press\('Tab'\)/);
  assert.match(press.text, /locator\('div'\)\.filter\(\{ hasText: 'FavoritesNearby' \}\)\.nth\(2\)/);
  assert.ok(!notes.some((n) => /container div|nth\(2\)/.test(n.text) && n !== press));
  // A note about a const's locator sits on its declaration.
  const draft = DRAFT.replace("name: 'Show nearby stops (currently' })", "name: 'Show nearby stops (currently' }).first()");
  const r = convertDraft(draft, { name: 'demo' });
  const first = r.notes.find((n) => /first\(\)/.test(n.text));
  assert.match(r.spec.split('\n')[first.line - 1], /^ {2}const showNearbyStops = .*\.first\(\);$/);
  assert.deepStrictEqual(at(/^live data: vehicle 5887/), ['  await key(bus(m15ToPike, 0), \'Tab\');']);
});

test('convertDraft suggests a checkpoint while a link has focus, once per link', async () => {
  const { convertDraft } = await convert();
  const { spec, notes } = convertDraft(DRAFT, { name: 'demo' });
  // Tab from the toggle lands on the first bus: the checkpoint goes between.
  assert.match(spec, /await key\(m15ToPike, 'Tab'\);\n {2}\/\/ TODO checkpoint\('m15-to-pike-bus-focused'\)\n {2}await key\(bus\(m15ToPike, 0\), 'Tab'\);/);
  assert.strictEqual(spec.match(/-focused'/g).length, 1);
  assert.ok(notes.some((n) => /a link has focus here/.test(n.text) && /-focused/.test(spec.split('\n')[n.line - 1])));
  // No link focused, no suggestion.
  assert.doesNotMatch(convertDraft(DRAFT.replace(/.*'link'.*\n/g, ''), { name: 'demo' }).spec, /-focused/);
});

const ROUTE_DRAFT = `test('test', async ({ page }) => {
  await page.goto('http://localhost:8084/?search=B63');
  await page.getByRole('button', { name: 'Toggle Service Alert Open/' }).press('Tab');
  await page.getByRole('button', { name: 'Toggle MTA NYCT_B63 to PIER 6' }).press('Enter');
  await page.getByRole('button', { name: 'Toggle MTA NYCT_B63 to PIER 6' }).press('Tab');
  await page.locator('[id="SHORE RD/3 AV_MTA_306619_undefined"]').getByRole('link', { name: 'SHORE RD/3 AV' }).press('Tab');
  await page.getByRole('link', { name: 'SHORE RD/83 ST' }).press('Tab');
  await page.getByRole('link', { name: '792' }).press('Tab');
  await page.getByRole('link', { name: 'AV/92 ST' }).nth(1).press('Tab');
  await page.getByRole('link', { name: 'AV/89 ST' }).press('Shift+Tab');
});`;
const ROUTE_RECORDING = {
  responses: {
    'GET /api/search-v2?newUI=true&q=B63': [
      {
        body: {
          searchResults: {
            matches: [
              {
                shortName: 'B63',
                directions: [
                  { destination: 'BAY RIDGE SHORE RD via 5 AV', stops: [{ name: '5 AV/92 ST' }] },
                  { destination: 'PIER 6 BKLYN BRIDGE PARK via 5 AV', stops: ['SHORE RD/3 AV', 'SHORE RD/83 ST', '5 AV/92 ST', '5 AV/89 ST'].map((name) => ({ name })) },
                ],
              },
            ],
          },
        },
      },
    ],
    'GET /api/siri/vehicle-monitoring.json?LineRef=MTA+NYCT_B63&newUI=true&OperatorRef=MTA+NYCT': [{ body: { PtSituationElement: [{}] } }],
  },
};

test('convertDraft looks stop links up in the direction focus order puts them in', async () => {
  const { convertDraft } = await convert();
  const { spec, notes } = convertDraft(ROUTE_DRAFT, { name: 'demo', recordingData: ROUTE_RECORDING });
  assert.match(spec, /import \{ key, routeBus, stop \} from '\.\/support\/steps';/);
  assert.doesNotMatch(spec, /_undefined|nth\(1\)/);
  // Full names from the generated id, or from the recording's list for that direction.
  assert.match(spec, /await key\(stop\(b63ToPier, 'SHORE RD\/3 AV'\), 'Tab'\);/);
  assert.match(spec, /await key\(stop\(b63ToPier, 'SHORE RD\/83 ST'\), 'Tab'\);/);
  // Partial names stay partial, and the note says what the recording has.
  assert.match(spec, /await key\(stop\(b63ToPier, 'AV\/92 ST', \{ exact: false \}\), 'Tab'\);/);
  assert.ok(notes.some((n) => /partial name: draft's 'AV\/92 ST' kept.*recording: '5 AV\/92 ST'/.test(n.text)));
  // Without a toggle before it in focus order, a link keeps the draft's locator.
  const lone = convertDraft(ROUTE_DRAFT.replace(/.*PIER 6' \}\)\.press\('Tab'\);\n/, ''), { name: 'demo' }).spec;
  assert.match(lone, /locator\('\[id="SHORE RD\/3 AV_MTA_306619_undefined"\]'\)/);
});

test('convertDraft ends with a focus check to fill in, or the one a spec of the same page has', async () => {
  const { convertDraft } = await convert();
  const { spec, notes } = convertDraft(ROUTE_DRAFT, { name: 'demo' });
  assert.match(spec, /\/\/ TODO await expect\(<where the last Shift\+Tab lands>\)\.toBeFocused\(\);\n\}\);/);
  assert.ok(notes.some((n) => /ends on Shift\+Tab/.test(n.text)));
  const enter = convertDraft(ROUTE_DRAFT.replace("'AV/89 ST' }).press('Shift+Tab')", "'AV/89 ST' }).press('Enter')"), { name: 'demo' });
  assert.doesNotMatch(enter.spec, /toBeFocused/);
});

test('convertDraft reuses names from another spec of the same page', async () => {
  const { convertDraft } = await convert();
  const other = `import { expect, test } from './support/fixtures';
import { key, stop } from './support/steps';

test.use({ recording: 'route-b63' });

test('x', async ({ page, checkpoint }) => {
  const toPier6 = page.getByRole('button', {
    name: 'Toggle MTA NYCT_B63 to PIER 6',
  });
  const atlantic = page.getByRole('link', { name: 'ATLANTIC' });
  await page.goto('/?search=B63');
  await checkpoint('route');
  await key(toPier6, 'Enter'); // a comment
  await checkpoint('pier-6-open');
  await key(stop(toPier6, 'SHORE RD/3 AV'), 'Tab');
  await expect(atlantic).toBeFocused();
});
`;
  const { spec, related } = convertDraft(ROUTE_DRAFT.replace(/.*'AV\/89 ST'.*\n/, ''), {
    name: 'demo',
    recording: 'other',
    otherSpecs: [{ file: 'route-b63.spec.ts', source: other }],
  });
  // Same URL: the same locator keeps its name, and the same step its checkpoint.
  assert.deepStrictEqual(related, [{ file: 'route-b63.spec.ts', consts: 1, checkpoints: 2 }]);
  assert.match(spec, /const toPier6 = page\.getByRole\('button', \{ name: 'Toggle MTA NYCT_B63 to PIER 6' \}\);/);
  assert.match(spec, /await checkpoint\('route'\);/);
  assert.match(spec, /await key\(toPier6, 'Enter'\);\n {2}\/\/ TODO checkpoint\('pier-6-open'\)/);
  // A spec of another page gives nothing.
  assert.deepStrictEqual(convertDraft(ROUTE_DRAFT, { name: 'demo', otherSpecs: [{ file: 'x.spec.ts', source: other.replace(/B63'/g, "B44'").replace('route-b63', 'b44') }] }).related, []);
  // The end check comes from the other spec when it ends on the same step.
  const ends = convertDraft(ROUTE_DRAFT.replace(/ {2}await page\.getByRole\('link', \{ name: 'SHORE RD\/83 ST'[\s\S]*?\n\}\);/, '});'), {
    name: 'demo',
    otherSpecs: [{ file: 'route-b63.spec.ts', source: other }],
  });
  assert.match(ends.spec, /await expect\(page\.getByRole\('link', \{ name: 'ATLANTIC' \}\)\)\.toBeFocused\(\);\n\}\);/);
});

test('convertDraft names the later responses the first page needs in the wait note', async () => {
  const { convertDraft } = await convert();
  const wait = (recordingData) => convertDraft(ROUTE_DRAFT, { name: 'demo', recordingData }).notes.find((n) => n.text.startsWith('wait:'));
  // The alert and the buses come from vehicle-monitoring, not the search the page renders from.
  assert.match(wait(ROUTE_RECORDING).text, /later responses: alert \(vehicle-monitoring B63\)$/);
  assert.match(wait(ROUTE_RECORDING).detail, /no timings/);
  assert.doesNotMatch(wait(undefined).text, /later responses/);
});

test('convertDraft replaces a Loading... click before the first Tab with the page heading', async () => {
  const { convertDraft } = await convert();
  const { spec, notes } = convertDraft(DRAFT.replace("'Nearby:'", "'Loading...'"), { name: 'demo' });
  assert.match(spec, /await page\.getByRole\('heading', \{ name: 'Nearby:' \}\)\.click\(\);/);
  assert.doesNotMatch(spec, /Loading/);
  assert.ok(notes.some((n) => /replaced: draft clicked getByRole\('heading', \{ name: 'Loading\.\.\.' \}\)/.test(n.text)));
});

test('convertDraft drops the routeFromHAR line codegen adds with --save-har', async () => {
  const { convertDraft } = await convert();
  const draft = DRAFT.replace(
    'async ({ page }) => {\n',
    "async ({ page }) => {\n  await page.routeFromHAR('e2e/drafts/demo.har', {\n    url: '**/api/**'\n  });\n",
  );
  assert.match(draft, /routeFromHAR/);
  const { spec } = convertDraft(draft, { name: 'demo', recording: 'location' });
  assert.doesNotMatch(spec, /routeFromHAR|demo\.har/);
  assert.strictEqual(spec, convertDraft(DRAFT, { name: 'demo', recording: 'location' }).spec);
});

test('splitChain keeps unbalanced brackets inside names', async () => {
  const { splitChain } = await convert();
  const parts = splitChain("page.getByRole('button', { name: 'Show nearby (currently' }).first().press('Tab')");
  assert.deepStrictEqual(parts.map((p) => p.name), ['page', 'getByRole', 'first', 'press']);
});

test('lineDiff lists removed then added lines without YAML dashes', async () => {
  const { lineDiff } = await refs();
  assert.deepStrictEqual(lineDiff('a\n  - b\nc', 'a\n  - b [expanded]\nc'), ['- b', '+ b [expanded]']);
  assert.deepStrictEqual(lineDiff('same', 'same'), []);
});

test('diffPng counts changed pixels as toHaveScreenshot does', async () => {
  const { diffPng } = await refs();
  const { PNG } = require('playwright-core/lib/utilsBundle');
  const image = (paint) => {
    const png = new PNG({ width: 50, height: 50 });
    png.data.fill(255);
    paint(png);
    return PNG.sync.write(png);
  };
  const white = image(() => {});
  assert.strictEqual(diffPng(white, white).count, 0);
  const dot = image((png) => {
    for (let y = 10; y < 14; y++)
      for (let x = 10; x < 15; x++) png.data.fill(0, (y * 50 + x) * 4, (y * 50 + x) * 4 + 3);
  });
  const { count, boxes } = diffPng(white, dot);
  assert.strictEqual(count, 20);
  assert.strictEqual(boxes.length, 1);
});

test('specInfo reads checkpoints in order and ignores ones in comments', async () => {
  const { specInfo } = await refs();
  const { tests } = specInfo('stop-400723');
  assert.strictEqual(tests.length, 1);
  assert.strictEqual(tests[0].checkpoints[0].name, 'loaded');
  assert.strictEqual(tests[0].checkpoints.at(-1).name, 'sim1c-double-clicked');
  assert.deepStrictEqual(tests[0].dynamic, []);
});

test('report summary names the failing checkpoint and keeps the focus diagnostic whole', async () => {
  const { summarize, firstError } = await summary();
  const result = (status, message) => ({ status, errors: message ? [{ message, location: { file: '/work/e2e/x.spec.ts', line: 7 } }] : [] });
  const report = {
    suites: [
      {
        file: 'x.spec.ts',
        specs: [
          {
            title: 'does things',
            file: 'x.spec.ts',
            tests: [
              { expectedStatus: 'passed', results: [result('passed')] },
              { expectedStatus: 'passed', results: [result('failed', 'Error: Focus check failed: expected getByRole(\'button\')\n  focused:  button "A" (div)\n  before:   (nothing)\n  after:    button "B" (div)\n\nCall log: ...')] },
              { expectedStatus: 'passed', results: [result('failed', 'expect(page).toHaveScreenshot(expected) failed\n\n  226 pixels (ratio 0.01 of all image pixels) are different.\n\n  Snapshot: m15-open.png')] },
            ],
          },
        ],
      },
    ],
  };
  const { results, failed, byCheckpoint } = summarize(report);
  assert.strictEqual(results.length, 3);
  assert.strictEqual(failed.length, 2);
  assert.deepStrictEqual([...byCheckpoint], [['focus check', 1], ['m15-open.png', 1]]);
  const lines = firstError(failed);
  assert.match(lines[0], /first failure: does things \(e2e\/x\.spec\.ts:7\)/);
  assert.ok(lines.some((l) => l.includes('after:    button "B"')));
  assert.ok(!lines.some((l) => l.includes('Call log')));
});

// Lines as they are in the route-b63 and location .aria.yml references.
const B63_BAY = '- button "Toggle MTA NYCT_B63 to BAY RIDGE SHORE RD via 5 AV Open / Closed":';
const B63_BAY_OPEN = '- button "Toggle MTA NYCT_B63 to BAY RIDGE SHORE RD via 5 AV Open / Closed" [expanded]:';
const M15_CARD_OPEN = '- button "Toggle M15 M15 East Harlem - South Ferry open/close" [expanded]:';
const M15_ALERT = '- button "Toggle Service Alert Open/Closed": Service Alert for M15';
const M15_ALERT_OPEN = '- button "Toggle Service Alert Open/Closed" [expanded]: Service Alert for M15';
const fav = (icon, text) => `    - button "Toggle favorites status for this Route":\n      - img "${icon}"\n      - text: ${text}`;
const FAV_OFF = fav('add icon', 'Add Route to Favorites');
const FAV_ON = fav('remove icon', 'Remove Route from Favorites');

test('toggleParts and subject shorten real accessible names', async () => {
  const { toggleParts, subject } = await names();
  const short = (line) => subject(toggleParts(line));
  assert.strictEqual(short('button "Toggle MTA NYCT_M15 to SOUTH FERRY via 2 AV Open / Closed"'), 'm15-south');
  assert.strictEqual(short('button /Toggle MTA NYCT_M15 to EAST HARLEM \\d+ ST via 1 AV Open \\/ Closed/'), 'm15-east');
  assert.strictEqual(short('button "Toggle Service Alert Open/Closed": Service Alert for M15'), 'm15');
  assert.strictEqual(short('button "Toggle M15 M15 East Harlem - South Ferry open/close"'), 'm15');
  assert.strictEqual(short('button "Toggle 401778 2 AV/E 25 ST open/close"'), 'stop-401778');
  // The snapshot hides numbers, so the stop code is gone.
  assert.strictEqual(short('button /Toggle \\d+ 2 AV\\/E \\d+ ST open\\/close/'), 'stop');
  assert.strictEqual(short('button /Toggle M55 to \\d+ ST 6 AV/'), 'm55');
  assert.strictEqual(short('button "Toggle SIM1C to MIDTOWN via CHURCH ST via 6 AV"'), 'sim1c-midtown');
});

test('stepChange reads open, closed, alert, favorite, focus and page changes', async () => {
  const { stepChange } = await names();
  const page = (...lines) => ['- heading "B63" [level=3]', ...lines, '- link "Stop"'].join('\n');
  assert.strictEqual(stepChange(page(B63_BAY), page(B63_BAY_OPEN)).state, 'open');
  assert.strictEqual(stepChange(page(B63_BAY_OPEN), page(B63_BAY)).state, 'closed');
  assert.strictEqual(stepChange(page(M15_ALERT), page(M15_ALERT_OPEN)).state, 'alert-open');
  const f = stepChange(page(FAV_OFF), page(FAV_ON));
  assert.strictEqual(f.state, 'favorited');
  assert.strictEqual(f.change, 'add icon -> remove icon');
  assert.strictEqual(stepChange(page(FAV_ON), page(FAV_OFF)).state, 'unfavorited');
  assert.strictEqual(stepChange(page(B63_BAY), page(B63_BAY)).state, 'focused');
  // A search changes the textbox: a page change, no name derived.
  const search = stepChange(page('- textbox "Route, intersection, or stop code": B1', B63_BAY), page('- textbox "Route, intersection, or stop code": B63', B63_BAY_OPEN));
  assert.strictEqual(search.state, null);
  assert.strictEqual(search.opened, true);
});

test('suggestNames renames action names and keeps names that already fit', async () => {
  const { stepChange, suggestNames } = await names();
  const page = (...lines) => lines.join('\n');
  // route-b63: clicked/enter names on the BAY RIDGE direction, then favorited, which fits.
  const texts = [
    page(B63_BAY, FAV_OFF),
    page(B63_BAY_OPEN, FAV_OFF),
    page(B63_BAY, FAV_OFF),
    page(B63_BAY_OPEN, FAV_OFF),
    page(B63_BAY_OPEN, FAV_OFF),
    page(B63_BAY, FAV_OFF),
    page(B63_BAY_OPEN, FAV_OFF),
    page(B63_BAY_OPEN, FAV_ON),
  ];
  const cps = ['loaded', 'bay-ridge-clicked', 'bay-ridge-clicked-again', 'bay-ridge-enter', 'focus-first-stop', 'bay-ridge-third-enter', 'b63-to-bay-enter', 'favorited'].map((name, i) => ({
    name,
    line: i + 1,
    change: i ? stepChange(texts[i - 1], texts[i]) : undefined,
  }));
  const got = Object.fromEntries(suggestNames(cps).map((s) => [s.name, s.suggestion]));
  assert.deepStrictEqual(got, {
    'bay-ridge-clicked': 'bay-ridge-open',
    'bay-ridge-clicked-again': 'bay-ridge-closed',
    'bay-ridge-enter': 'bay-ridge-open-again',
    'bay-ridge-third-enter': 'bay-ridge-closed-again',
    // The converter's const name doesn't fit the element; the derived subject replaces it.
    'b63-to-bay-enter': 'b63-bay-open',
  });
});

test('suggestNames: a no-change Enter that the next step closes was an open; the favorite takes its card', async () => {
  const { stepChange, suggestNames, mismatch } = await names();
  const M15_CARD = M15_CARD_OPEN.replace(' [expanded]', '');
  const texts = [
    [M15_CARD_OPEN, FAV_OFF],
    [M15_CARD_OPEN, FAV_OFF],
    [M15_CARD_OPEN, FAV_ON],
    [M15_CARD, FAV_ON],
  ].map((l) => l.join('\n'));
  const cps = ['loaded', 'm15-east-harlem-enter', 'favorite-enter', 'm15-east-harlem-enter-2'].map((name, i) => ({
    name,
    line: i + 1,
    change: i ? stepChange(texts[i - 1], texts[i]) : undefined,
  }));
  const got = suggestNames(cps).map((s) => s.suggestion);
  assert.deepStrictEqual(got, ['m15-open', 'm15-favorited', 'm15-closed']);
  // The card was [expanded] all along: the new name is flagged, as location.spec.ts's m15-open is.
  assert.match(mismatch('m15-open', cps[1].change, texts[0]), /no element gains \[expanded\]; button "Toggle M15 M15 East Harlem - South Ferry open\/close" already \[expanded\] before/);
  assert.strictEqual(mismatch('m15-closed', cps[3].change, texts[2]), undefined);
  assert.strictEqual(mismatch('m15-favorited', cps[2].change, texts[1]), undefined);
  assert.match(mismatch('m15-unfavorited', cps[2].change, texts[1]), /swaps the remove icon/);
});

test('suggestNames numbers repeats -again, -again-2, -last and avoids kept names', async () => {
  const { suggestNames } = await names();
  const open = { state: 'open', change: '+[expanded]', parts: { kind: 'route', route: 'sim10', words: [] } };
  const cps = ['loaded', 'a-enter', 'b-enter', 'c-enter', 'd-enter', 'sim10-open-again'].map((name, i) => ({ name, line: i + 1, change: i ? open : undefined }));
  // sim10-open-again fits and is kept; its base still counts in the numbering.
  assert.deepStrictEqual(suggestNames(cps).map((s) => s.suggestion), ['sim10-open', 'sim10-open-again-2', 'sim10-open-again-3', 'sim10-open-again-4']);
});

test('parseName reads states, actions and repeats', async () => {
  const { parseName } = await names();
  assert.deepStrictEqual(parseName('stop-401778-alert-open'), { prefix: ['stop', '401778'], state: 'alert-open', repeat: [] });
  assert.deepStrictEqual(parseName('stop-401778-closed-last'), { prefix: ['stop', '401778'], state: 'closed', repeat: ['last'] });
  assert.strictEqual(parseName('m55-alert-reopened').state, 'alert-open');
  assert.deepStrictEqual(parseName('bay-ridge-third-enter'), { prefix: ['bay', 'ridge'], action: 'enter', repeat: [] });
  assert.deepStrictEqual(parseName('pier-6-enter-again'), { prefix: ['pier', '6'], action: 'enter', repeat: ['again'] });
  assert.strictEqual(parseName('sim3c-double-clicked').noop, true);
});

test('renameCheckpoint renames the call and moves both references, and refuses a clash', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { renameCheckpoint, renameAll } = await names();
  const { ROOT } = await refs();
  const base = `rename-selftest-${process.pid}`;
  const spec = path.join(ROOT, 'e2e', `${base}.spec.ts`);
  const dir = path.join(ROOT, 'e2e', '__snapshots__', `${base}.spec.ts`, 'renames');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(spec, "test('renames', async ({ checkpoint }) => {\n  await checkpoint('a-enter');\n  await checkpoint(\"b\"); // b\n});\n");
  for (const n of ['a-enter', 'b']) for (const ext of ['.aria.yml', '.png']) fs.writeFileSync(path.join(dir, n + ext), `${n}${ext}`);
  try {
    assert.throws(() => renameCheckpoint(base, 'a-enter', 'b'), /already a checkpoint/);
    assert.throws(() => renameCheckpoint(base, 'nope', 'c'), /no checkpoint 'nope'/);
    assert.throws(() => renameCheckpoint(base, 'a-enter', '../x'), /not a usable/);
    const { moves } = renameCheckpoint(base, 'a-enter', 'a-open');
    assert.strictEqual(moves.length, 2);
    assert.match(fs.readFileSync(spec, 'utf8'), /checkpoint\('a-open'\);\n {2}await checkpoint\("b"\); \/\/ b/);
    assert.strictEqual(fs.readFileSync(path.join(dir, 'a-open.aria.yml'), 'utf8'), 'a-enter.aria.yml');
    assert.ok(!fs.existsSync(path.join(dir, 'a-enter.png')));
    // A swap goes through a temporary name.
    renameAll(base, [{ from: 'a-open', to: 'b' }, { from: 'b', to: 'a-open' }]);
    assert.strictEqual(fs.readFileSync(path.join(dir, 'b.png'), 'utf8'), 'a-enter.png');
    assert.strictEqual(fs.readFileSync(path.join(dir, 'a-open.png'), 'utf8'), 'b.png');
  } finally {
    fs.rmSync(spec, { force: true });
    fs.rmSync(path.dirname(dir), { recursive: true, force: true });
  }
});
