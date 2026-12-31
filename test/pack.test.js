import test from 'node:test';
import assert from 'node:assert/strict';
import { service } from '../src/core.js';
import { readName, setName, listName } from '../src/schema.js';
import { simulator } from './simulator.js';

const demo = {
  id: 'demo',
  matches: (sim, title) => sim === 'MSFS2024' && title === 'SYNTHETIC-TEST',
  canRead: () => true,
  canWrite: values => values['demo.guard'] === 1,
  fields: {
    guard: { address: 1, size: 1 },
    dial: { address: 2, size: 1, write: { minimum: 0, maximum: 3 } }
  }
};

test('pack namespace, identity before declarations, read and write gates', async t => {
  const sim = await simulator(t);
  Object.assign(sim.values, { 'demo.guard': 1, 'demo.dial': 0 });
  const build = (...packs) => service({ open: sim.open, enabled: true, packs });
  assert.throws(() => build(demo, demo));
  assert.throws(() => build({ ...demo, id: 'controls' }));
  assert.throws(() => build({ ...demo, canWrite: undefined }));
  const read = { section: 'demo' };
  assert.equal(build().valid(readName, read), false);
  const denied = build({ ...demo, canRead: () => false });
  assert.equal((await denied.call(readName, read)).error, 'incompatible_pack');
  assert.equal(sim.reads, 1);
  const { call } = build(demo);
  const input = async () => {
    const r = await call(readName, read);
    return { control: 'demo.dial', value: 2, explicitly_requested: true,
      observation: r.observation, aircraft: r.values.aircraft };
  };
  const first = await input();
  assert.equal((await call(listName, { control: first.control })).maximum, 3);
  assert.equal((await call(setName, { ...first, control: 'demo.guard' })).error, 'invalid_input');
  assert.equal((await call(setName, { ...first, control: 'heading_deg' })).error, 'stale_observation');
  sim.values.aircraft = 'OTHER';
  const count = sim.reads;
  assert.equal((await call(setName, first)).error, 'incompatible_pack');
  assert.equal(sim.reads, count + 1);
  assert.equal((await call(readName, read)).error, 'incompatible_pack');
  assert.equal((await call(readName, {})).values['demo.dial'], undefined);
  sim.values.aircraft = first.aircraft;
  sim.values['demo.guard'] = 0;
  assert.equal((await call(setName, await input())).error, 'missing_or_changed');
  assert.equal(sim.writes.length, 0);
  sim.values['demo.guard'] = 1;
  assert.equal((await call(setName, await input())).state, 'readback_matches');
  assert.deepEqual(sim.writes, [[{ name: 'demo.dial', value: 2 }]]);
});
