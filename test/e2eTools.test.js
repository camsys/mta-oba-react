const test = require('node:test');
const assert = require('node:assert');

// The e2e tooling scripts (scripts/e2e-*.mjs) are ES modules.
const convert = () => import('../scripts/e2e-convert-draft.mjs');
const refs = () => import('../scripts/lib/e2e-refs.mjs');
const summary = () => import('../scripts/lib/e2e-report-summary.mjs');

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
