// Stateless checks for one absolute setting. The caller owns authorization,
// observation lifetime, transport and the decision to send a command.
import { standardControls } from './options.js';
import { instruction, member, preconditions, ready } from './offsets.js';

const writable = Object.keys(standardControls);
export const retained = new Set([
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

// Both samples must describe the same aircraft. Bind subsequent checks to
// this exact pre-write snapshot, including all neighbouring bits.
export function planChange(prior, before, simulator, offsets, { aircraft, control, value: target }, pack) {
  // A reload can reuse the title. Check the generation as well as the simulator,
  // aircraft title and flight conditions before building a write.
  if (
    prior.simulator !== simulator ||
    prior.values.aircraft_change !== before.aircraft_change ||
    prior.values.engine_count !== before.engine_count ||
    prior.values.on_ground !== before.on_ground ||
    aircraft !== before.aircraft ||
    !ready(before) ||
    !ready(prior.values)
  )
    return { error: 'target_unavailable' };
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
  const otherChanged = v =>
    bit !== undefined && before[field].some((b, i) => i !== bit && b !== v[field][i]);
  const sameAircraft = v =>
    v.aircraft === before.aircraft &&
    v.aircraft_change === before.aircraft_change &&
    v.engine_count === before.engine_count &&
    v.on_ground === before.on_ground &&
    ready(v);
  const atTarget = sample => sample[key] != null && matches(key, sample[key], expected);
  return { key, field, value, sameAircraft, otherChanged, atTarget };
}
