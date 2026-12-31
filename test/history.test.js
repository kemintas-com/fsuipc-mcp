import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { history, writer } from '../src/history.js';
import { validHistory, fields } from '../src/selection.js';
import { metrics } from '../src/collect.js';
import { periodic, decode } from '../src/offsets.js';
import { prepared } from './simulator.js';

function profile(t) {
  const dir = mkdtempSync(join(tmpdir(), 'fsuipc-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const start = '2026-03-01T00:00:00Z';
const first = Date.parse(start) / 1000;
const request = { start, seconds: 301, fields: ['gs_kt', 'climb_fpm', 'msl_ft', 'paused'] };

test('strict history-only input, no live fallback or paths', async () => {
  for (const h of [null, [], {}, { start, path: 'anything' }, { start, sql: 'x' }, { start, enable: true },
    ...['2026-02-29T00:00:00Z', '2026-03-01', '2026-03-01T24:00:00Z', '2026-03-01T00:00:00',
      '2026-03-01T01:30:00-24:00', start + ' '].map(start => ({ start })),
    ...[0, 86401, 3.2, '1', null].map(seconds => ({ start, seconds })),
    ...[[], ['gs_kt', 'gs_kt'], ['*'], fields.slice(0, 7), null].map(fields => ({ start, fields }))]) {
    assert.equal(validHistory(h), false);
  }
});

test('read-only missing, corrupt and future history, bounded day and explicit offsets', t => {
  const dir = profile(t);
  const day = history(dir, { start: '2026-02-28T18:30:00-05:30' }, first);
  assert.equal(day.state, 'no_samples');
  assert.equal(day.start_utc, '2026-03-01T00:00:00.000Z');
  assert.equal(day.step_seconds, 288);
  assert.deepEqual(day.columns[0].values, Array(300).fill(null));
  assert.deepEqual(day.columns[0].counts, Array(300).fill(0));
  assert.equal(history(dir, request, first - 1).state, 'future_start');
  assert.deepEqual(readdirSync(dir), []);
  const file = join(dir, 'history.sqlite');
  writeFileSync(file, 'broken');
  assert.equal(history(dir, request, first).state, 'history_unavailable');
  assert.equal(readFileSync(file, 'utf8'), 'broken');
});

test('concurrent reads, disjoint intervals, last/count, duplicate, expiry on start and while running', t => {
  const dir = profile(t);
  const db = writer(dir, 1, first);
  db.add(first - 1, { gs_kt: -1 });
  db.add(first, { gs_kt: 3, climb_fpm: -30, msl_ft: 2, paused: 1 });
  db.add(first + 1, { gs_kt: 0, climb_fpm: -10, msl_ft: 1, paused: 0 });
  db.add(first + 1, { gs_kt: 99 });
  db.add(first + 300, { gs_kt: 23 });
  db.add(first + 301, { gs_kt: 99 });
  const read = () => history(dir, { ...request, start: '2026-03-01T09:00:00+09:00' }, first + 400);
  const h = read();
  assert.deepEqual([h.step_seconds, h.last_bucket_seconds], [2, 1]);
  assert.deepEqual(h.columns.map(c => c.values[0]), [0, -10, 1, 0]);
  assert.deepEqual(h.columns.map(c => c.counts[0]), [2, 2, 2, 2]);
  assert.equal(h.columns[0].values.length, 151);
  assert.deepEqual(h.columns[0].values.slice(-2), [null, 23]);
  assert.deepEqual(h.columns[0].counts.slice(-2), [0, 1]);
  db.close();
  assert.deepEqual(read(), h);
  const next = writer(dir, 1, first + 86401);
  assert.equal(read().columns[0].counts[0], 1);
  next.expire(first + 86701);
  next.close();
  assert.equal(read().state, 'no_samples');
});

test('point status retains bit order, a measured zero and missing samples in SQLite', t => {
  const dir = profile(t);
  const db = writer(dir, 1, first);
  const raw = prepared();
  const bits = Array(8).fill(false);
  const opened = bits.with(0, true).with(7, true);
  try {
    for (const [i, mask] of [bits, opened, undefined, [true]].entries()) {
      if (mask === undefined) delete raw.point_open_mask;
      else raw.point_open_mask = mask;
      const values = decode(raw, periodic);
      const row = metrics(values);
      assert.deepEqual(values.point_open_mask, i < 2 ? mask : null);
      assert.equal(row.point_open_mask, [0, 129, undefined, undefined][i]);
      db.add(first + i, row);
    }
  } finally {
    db.close();
  }
  const result = history(dir, { start, seconds: 4, fields: ['point_open_mask', 'missing_fields'] }, first + 4);
  const [mask, missing] = result.columns;
  assert.deepEqual(mask.values, [0, 129, null, null]);
  assert.deepEqual(mask.counts, [1, 1, 0, 0]);
  const baseline = missing.values[0];
  assert.deepEqual(missing.values, [baseline, baseline, baseline + 1, baseline + 1]);
});
