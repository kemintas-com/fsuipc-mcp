import { setTimeout as wait } from 'node:timers/promises';
import { recorded, apFlags } from './options.js';
import { periodic, ready } from './offsets.js';
import { reader } from './reader.js';

const ap = new Set([
  ...apFlags,
  'fd_pitch_deg',
  'fd_bank_deg',
  'gs_arm',
  'gs_active',
  'slot3_altitude_ft',
  'target_heading_deg',
  'flight_level_change',
  'heading_deg',
  'altitude_ft',
  'ias_kt',
  'mach_milli',
  'vertical_fpm',
]);
export function metrics(v) {
  const result = { connected: Number(!!v), valid: 0 };
  if (!v) return result;
  for (const key of ['paused', 'slew', 'replay_camera', 'in_flight_view'])
    if (v[key] !== null) result[key] = v[key];
  if (!ready(v)) return result;
  if (v.ap_signal !== null) result.ap_signal = v.ap_signal;
  let missing = 0,
    count = 0;
  for (const key of recorded) {
    if (
      v.engine_count !== null &&
      key.startsWith('engine_') &&
      Number(key.split('_')[1]) > v.engine_count
    )
      continue;
    // Keep the live switch array intact for bit guards. Only history stores
    // the decoded byte as a number, with switch zero in the least significant bit.
    const raw = v[key];
    const value =
      key === 'point_open_mask' && Array.isArray(raw)
        ? raw.reduce((mask, on, bit) => mask | (Number(on) << bit), 0)
        : raw;
    if (!Number.isFinite(value) || (ap.has(key) && !v.ap_signal)) missing++;
    else {
      result[key] = value;
      count++;
    }
  }
  result.missing_fields = missing;
  result.valid = Number(count > 0);
  return result;
}

// One read-only session per recorder. The store aborts the signal on failure.
// Disconnected periods are gaps, never a repeat of the last flight sample.
export async function collect(open, store, signal, report) {
  let nextExpiry = Date.now() + 3600000;
  report('waiting');
  while (!signal.aborted) {
    let ws;
    try {
      ws = open();
      const session = await reader(ws, periodic, signal);
      while (!signal.aborted) {
        const start = performance.now();
        if ((await session.identify()) !== session.simulator) throw Error();
        const row = metrics(await session.read());
        if (signal.aborted) break;
        // Discard reads spanning a full sampling period. Use elapsed time for
        // this check and wall time for the stored UTC second.
        if (performance.now() - start < 1000) {
          store.add(Math.floor(Date.now() / 1000), row);
          report(row.valid ? 'recording' : 'waiting');
        } else report('waiting');
        expire();
        await pause(Math.max(0, 1000 - (performance.now() - start)));
      }
    } catch {
      if (!signal.aborted) report('reconnecting');
    } finally {
      ws?.terminate();
    }
    expire();
    if (!signal.aborted) await pause(5000);
  }
  function expire() {
    if (Date.now() >= nextExpiry) {
      store.expire(Math.floor(Date.now() / 1000));
      nextExpiry = Date.now() + 3600000;
    }
  }
  function pause(ms) {
    return wait(ms, null, { signal }).catch(() => {});
  }
}
