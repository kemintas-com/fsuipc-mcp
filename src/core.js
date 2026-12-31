import { randomBytes } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { standardControls, additionalControls } from './options.js';
import { instruction, member, preconditions, select, note, ready } from './offsets.js';
import { reader, WriteRejected, IncompatiblePack } from './reader.js';
import { register } from './pack.js';
import { schema, readName, setName, historyName, listName } from './schema.js';

const uncertain = { error: 'outcome_unknown', do_not_retry: true };
const writable = Object.keys(standardControls);
const retained = new Set([
  ...writable,
  ...writable.flatMap(preconditions),
  'paused',
  'in_flight_view',
  'replay_camera',
]);
// Tolerances use the decoded units of each control. All other keys require an exact match.
function matches(k, a, b) {
  return (
    Math.abs(a - b) <=
    ({
      heading_deg: 0.01,
      target_heading_deg: 0.01,
      altitude_ft: 1,
      mach_milli: 0.5,
      selected_n1_pct: 0.01,
    }[k] ?? 0)
  );
}

export function service({
  open,
  history,
  enabled = false,
  packs = [],
  now = () => performance.now(),
  delay = wait,
}) {
  const registry = register(packs);
  const { tools, valid, catalog } = schema(registry, enabled);
  let observation,
    expiry,
    busy = false;

  async function call(name, args, abort = new AbortController().signal) {
    if (!valid(name, args)) return { error: 'invalid_input' };
    if (name === listName) return catalog(args);
    if (name === historyName) return history(args);
    const chosen = name === setName ? args.control : null;
    const pack = chosen ? registry.byControl.get(chosen) : registry.bySection.get(args.section);
    const prior = observation;
    if (
      chosen &&
      (!prior ||
        prior.id !== args.observation ||
        prior.until <= now() ||
        prior.pack !== pack ||
        args.aircraft !== prior.values.aircraft)
    )
      return { error: 'stale_observation' };
    if (busy) return { error: 'busy' };
    // Only the latest live observation survives. Consume it before the first await,
    // including when a refresh or a write subsequently fails.
    clearTimeout(expiry);
    observation = undefined;
    busy = true;
    const signal = AbortSignal.any([abort, AbortSignal.timeout(8000)]);
    let ws, writeResponse;
    try {
      signal.throwIfAborted();
      ws = open();
      const offsets = pack?.offsets ?? select(args.section, chosen);
      const session = await reader(ws, offsets, signal, !!chosen, pack);
      const { simulator } = session;
      if (
        !pack &&
        simulator !== 'MSFS2024' &&
        (args.section || Object.hasOwn(additionalControls, chosen))
      )
        return { error: 'unsupported_simulator' };
      const quality = {
        support: 'unverified',
        missing: [],
        invalid: [],
        inapplicable: [],
        failed_groups: 0,
      };
      const before = await session.read(quality);
      const message = pack ? 'Pack signals only. Verify support in the simulator.' : note;
      if (name === readName) {
        if (!before.aircraft) return { error: 'no_aircraft' };
        const { lights: bits, aircraft_change: generation, ...values } = before;
        const result = { state: 'observed', simulator, values, quality, note: message };
        const eligible = pack
          ? Object.keys(pack.controls).length
          : args.section === 'controls' || !args.section;
        if (enabled && eligible && ready(before) && !quality.failed_groups) {
          const id = randomBytes(16).toString('hex');
          const saved = Object.fromEntries(
            Object.entries(before).filter(([k]) => pack || retained.has(k))
          );
          observation = { id, until: now() + 90000, pack, simulator, values: saved };
          result.observation = id;
          expiry = setTimeout(() => {
            observation = undefined;
          }, 90000).unref();
        }
        return result;
      }
      // A reload can reuse the title. Check the generation as well as the simulator,
      // aircraft title and flight conditions before building a write.
      if (
        prior.until <= now() ||
        prior.simulator !== simulator ||
        prior.values.aircraft_change !== before.aircraft_change ||
        prior.values.engine_count !== before.engine_count ||
        prior.values.on_ground !== before.on_ground ||
        args.aircraft !== before.aircraft ||
        !ready(before) ||
        !ready(prior.values)
      )
        return { error: 'target_unavailable' };
      const { control, value: target } = args;
      const plan = pack
        ? { key: control, name: control, value: target, expected: target }
        : instruction(control, target, before);
      if (!plan) return { error: 'invalid_for_aircraft' };
      const { key, name: field, value, expected } = plan;
      const bit = pack ? undefined : member(control)[1];
      // Speed and pressure can fluctuate. Require both samples to pass their
      // physical limits, while discrete settings must remain identical.
      if (
        before[key] == null ||
        prior.values[key] !== before[key] ||
        (bit !== undefined && before[field].some((b, i) => prior.values[field]?.[i] !== b)) ||
        offsets.some(
          ({ name: k }) =>
            !['aircraft', field, 'gs_kt', 'pushback_command', 'cabin_delta_psf'].includes(k) &&
            (prior.values[k] == null || prior.values[k] !== before[k])
        ) ||
        (pack
          ? !pack.allow(prior.values, control, target) || !pack.allow(before, control, target)
          : !instruction(control, target, prior.values))
      )
        return { error: 'missing_or_changed' };
      if (prior.until <= now()) return { error: 'stale_observation' };
      const comparison = { control, requested: target, before: before[key], note: message };
      if (matches(key, before[key], expected))
        return { ...comparison, state: 'already_reported', after: before[key] };
      // For packed switches, guard the rest of the word through the independent read.
      signal.throwIfAborted();
      const otherChanged = v =>
        bit !== undefined && before[field].some((b, i) => i !== bit && b !== v[field][i]);
      const sameAircraft = v =>
        v.aircraft === before.aircraft &&
        v.aircraft_change === before.aircraft_change &&
        v.engine_count === before.engine_count &&
        v.on_ground === before.on_ground &&
        ready(v);
      // From this point a disconnect may hide a successful write. Never retry it.
      writeResponse = 'unknown';
      const reply = await session.write(field, value);
      writeResponse = 'accepted';
      comparison.write_response = writeResponse;
      if (!sameAircraft(reply)) throw Error();
      const ackConflict = otherChanged(reply);
      // A valid write response is not independent evidence of the final setting.
      await delay(350, null, { signal });
      if ((await session.identify()) !== simulator) throw Error();
      const after = await session.read();
      signal.throwIfAborted();
      if (!sameAircraft(after) || after[key] == null) throw Error();
      const conflict = ackConflict || otherChanged(after);
      return {
        ...comparison,
        after: after[key],
        ...(conflict || !matches(key, after[key], expected)
          ? { error: conflict ? 'other_bits_changed' : 'readback_mismatch', do_not_retry: true }
          : { state: 'readback_matches' }),
      };
    } catch (error) {
      if (!writeResponse && error instanceof IncompatiblePack) return { error: 'incompatible_pack' };
      if (error instanceof WriteRejected)
        return { error: 'write_rejected', write_response: 'rejected', do_not_retry: true };
      return writeResponse
        ? { ...uncertain, write_response: writeResponse }
        : { error: 'source_unavailable' };
    } finally {
      busy = false;
      ws?.terminate();
    }
  }
  return { tools, valid, call };
}
