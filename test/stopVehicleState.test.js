// Stop-monitoring refresh (NYCUI-608): a refreshed stop's old vehicles are cleared, so a route
// whose last bus has passed stops showing it and can be listed as having no service.
const test = require('node:test');
const assert = require('node:assert/strict');

const SUFFIX = '_stopSortedFutureVehicleDataIdentifier';
const S = 'MTA_200178';
const OTHER = 'MTA_200179';
const load = () => import('../src/js/updateState/stopVehicleState.ts');

test('drops a refreshed stop from every route map and keeps other stops', async () => {
  const {withoutRefreshedStops} = await load();
  const prev = {
    ['MTA NYCT_S86_0' + SUFFIX]: new Map([[S, ['bus1']], [OTHER, ['bus2']]]),
    ['MTA NYCT_S76_0' + SUFFIX]: new Map([[S, ['bus3']]]),
    [S + SUFFIX]: new Map([[S, ['bus1', 'bus3']]]),
    ['MTA NYCT_S86_0_updatedAt']: 't0',
  };
  const next = withoutRefreshedStops(prev, [S], SUFFIX);
  assert.equal(next['MTA NYCT_S86_0' + SUFFIX].has(S), false);
  assert.deepEqual(next['MTA NYCT_S86_0' + SUFFIX].get(OTHER), ['bus2']);
  assert.equal(next['MTA NYCT_S76_0' + SUFFIX].has(S), false);
  assert.equal(next[S + SUFFIX].size, 0);
  assert.equal(next['MTA NYCT_S86_0_updatedAt'], 't0');
});

test('leaves the previous state untouched', async () => {
  const {withoutRefreshedStops} = await load();
  const routeMap = new Map([[S, ['bus1']]]);
  const prev = {['MTA NYCT_S86_0' + SUFFIX]: routeMap};
  withoutRefreshedStops(prev, [S], SUFFIX);
  assert.deepEqual(routeMap.get(S), ['bus1']);
  assert.equal(prev['MTA NYCT_S86_0' + SUFFIX], routeMap);
});

test('keeps vehicles for stops whose call did not come back', async () => {
  const {withoutRefreshedStops} = await load();
  const routeMap = new Map([[OTHER, ['bus2']]]);
  const next = withoutRefreshedStops({['MTA NYCT_S86_0' + SUFFIX]: routeMap}, [S], SUFFIX);
  assert.deepEqual(next['MTA NYCT_S86_0' + SUFFIX], routeMap);
});
