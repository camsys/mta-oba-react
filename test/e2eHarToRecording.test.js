const test = require('node:test');
const assert = require('node:assert');

// scripts/e2e-har-to-recording.mjs is an ES module; the keys come from the module replay uses.
const har = () => import('../scripts/e2e-har-to-recording.mjs');
const { requestKey, parseBody } = require('../e2e/support/recordingKeys.cjs');

const APP = 'http://localhost:8084';
const json = (body) => ({ size: -1, mimeType: 'application/json', text: JSON.stringify(body) });
function entry(startedDateTime, url, { status = 200, content = json({ url }), contentType = 'application/json;charset=UTF-8', method = 'GET' } = {}) {
  return {
    startedDateTime,
    request: { method, url, headers: [{ name: 'Referer', value: `${APP}/?search=B63` }] },
    response: { status, headers: contentType ? [{ name: 'Content-Type', value: contentType }] : [], content },
  };
}
const vm = (q) => `https://app.qa.obanyc.com/api/siri/vehicle-monitoring.json?${q}`;
const base64 = (body) => ({ size: -1, mimeType: 'application/json', encoding: 'base64', text: Buffer.from(JSON.stringify(body)).toString('base64') });

const HAR = {
  log: {
    version: '1.2',
    entries: [
      // Out of order on purpose: entries are sorted by start time.
      entry('2026-10-05T14:00:02.000Z', vm('LineRef=MTA+NYCT_B63&key=abc&newUI=true&sessionId=1'), { content: json({ poll: 1 }) }),
      entry('2026-10-05T14:00:01.000Z', 'https://app.qa.obanyc.com//api/search-v2?q=B63&newUI=true', { content: json({ search: 1 }) }),
      entry('2026-10-05T14:00:00.500Z', `${APP}/api/served-by-the-app`),
      entry('2026-10-05T14:00:00.700Z', 'https://tile.openstreetmap.org/1/2/3.png', { contentType: 'image/png' }),
      entry('2026-10-05T14:00:00.800Z', 'https://app.qa.obanyc.com/api/aborted', { status: 0, content: { size: 0, mimeType: 'x-unknown' } }),
      entry('2026-10-05T14:00:32.000Z', vm('newUI=true&LineRef=MTA+NYCT_B63&sessionId=2'), { content: json({ poll: 2 }) }),
      entry('2026-10-05T14:01:02.000Z', vm('LineRef=MTA+NYCT_B63&newUI=true&sessionId=3'), { content: base64({ poll: 3 }) }),
      entry('2026-10-05T14:01:03.000Z', 'https://app.qa.obanyc.com/api/autocomplete?term=b6', {
        content: { size: -1, mimeType: 'text/plain', text: 'not json' },
        contentType: 'text/plain',
      }),
    ],
  },
};
const VM_KEY = 'GET /api/siri/vehicle-monitoring.json?LineRef=MTA+NYCT_B63&newUI=true';

test('harToRecording keys requests as replay matches them and keeps the first response by default', async () => {
  const { harToRecording } = await har();
  const recording = harToRecording(HAR);
  assert.strictEqual(recording.recordedAt, '2026-10-05T14:00:01.000Z');
  assert.strictEqual(recording.source, 'app.qa.obanyc.com');
  // `//` collapsed, params sorted, sessionId and key dropped; same-origin, non-API and status 0 skipped.
  assert.deepStrictEqual(Object.keys(recording.responses), ['GET /api/search-v2?newUI=true&q=B63', VM_KEY, 'GET /api/autocomplete?term=b6']);
  assert.strictEqual(VM_KEY, requestKey('GET', new URL(vm('sessionId=9&newUI=true&key=k&LineRef=MTA+NYCT_B63'))));
  assert.deepStrictEqual(recording.responses[VM_KEY], [{ status: 200, contentType: 'application/json;charset=UTF-8', body: { poll: 1 } }]);
  // Not JSON: kept as text, as parseBody does when recording.
  assert.deepStrictEqual(recording.responses['GET /api/autocomplete?term=b6'][0].body, parseBody('text/plain', 'not json'));
});

test('harToRecording keeps all responses, or the first n, in start order, decoding base64', async () => {
  const { harToRecording } = await har();
  assert.deepStrictEqual(harToRecording(HAR, { keep: Infinity }).responses[VM_KEY].map((r) => r.body), [{ poll: 1 }, { poll: 2 }, { poll: 3 }]);
  assert.deepStrictEqual(harToRecording(HAR, { keep: 2 }).responses[VM_KEY].map((r) => r.body), [{ poll: 1 }, { poll: 2 }]);
});

test('harToRecording returns nothing for a HAR without API responses', async () => {
  const { harToRecording } = await har();
  const [, , app, tile, aborted] = HAR.log.entries;
  assert.strictEqual(harToRecording({ log: { entries: [app, tile, aborted] } }), undefined);
});

test('e2e-har-to-recording refuses to overwrite a recording without --force', () => {
  const { execFileSync } = require('node:child_process');
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const root = path.join(__dirname, '..');
  const name = `har-selftest-${process.pid}`;
  const target = path.join(root, 'e2e', 'recordings', `${name}.json`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'har-'));
  const harFile = path.join(dir, 'x.har');
  fs.writeFileSync(harFile, JSON.stringify(HAR));
  const run = (...extra) =>
    String(execFileSync(process.execPath, ['scripts/e2e-har-to-recording.mjs', harFile, name, ...extra], { cwd: root, stdio: 'pipe' }));
  try {
    assert.match(run(), /wrote e2e\/recordings\/har-selftest-\d+\.json: 3 requests/);
    assert.throws(() => run('--all'), (e) => /pass --force/.test(String(e.stderr)));
    run('--all', '--force');
    assert.strictEqual(JSON.parse(fs.readFileSync(target, 'utf8')).responses[VM_KEY].length, 3);
  } finally {
    fs.rmSync(target, { force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
