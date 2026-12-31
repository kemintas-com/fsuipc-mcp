// Standard FSUIPC7 mapping. The periodic plan deliberately omits identity strings.
import {
  engines,
  lights,
  apFlags,
  recorded,
  additionalControls,
  bitControls,
  validTarget,
} from './options.js';
import { extension } from './catalog.js';

export const fields = new Map();
// Keep wire size in bytes. Bounds apply after scaling into the units named by the key.
function field(key, address, size, type = 'uint', scale = 1, min = -Infinity, max = Infinity) {
  fields.set(key, { wire: { name: key, address, size, type }, scale, min, max });
}
field('aircraft', 0x3d00, 256, 'string');
field('latitude_deg', 0x6010, 8, 'float', 1, -90, 90);
field('longitude_deg', 0x6018, 8, 'float', 1, -180, 180);
field('msl_ft', 0x6020, 8, 'float', 1 / 0.3048, -3000, 200000);
// One full turn spans 2^32 units. Signed pitch and bank use the opposite
// sign from the pitch-up and bank-right convention exposed here.
field('true_deg', 0x0580, 4, 'uint', 360 / 2 ** 32);
field('pitch_up_deg', 0x0578, 4, 'int', -360 / 2 ** 32);
field('bank_right_deg', 0x057c, 4, 'int', -360 / 2 ** 32);
// Ground speed uses 65536 units per m/s. IAS and TAS use 128 per knot.
field('gs_kt', 0x02b4, 4, 'int', 3600 / 1852 / 65536);
field('air_ias_kt', 0x02bc, 4, 'int', 1 / 128);
field('tas_kt', 0x02b8, 4, 'int', 1 / 128);
// Climb uses 256 units per m/s. Radio altitude uses 65536 per metre.
field('climb_fpm', 0x02c8, 4, 'int', 60 / 0.3048 / 256);
field('radio_ft', 0x31e4, 4, 'int', 1 / 65536 / 0.3048);
field('on_ground', 0x0366, 2, 'uint', 1, 0, 1);
field('pause_mask', 0x0264, 2, 'uint', 1, 0, 31);
field('slew', 0x05dc, 2, 'uint', 1, 0, 1);
field('camera', 0x026d, 1);
field('menu', 0x062b, 1, 'uint', 1, 0, 1);
field('engine_count', 0x0aec, 2, 'uint', 1, 0, 16);
// Each engine block starts 0x100 bytes after the last. Keep the offsets and
// bounds in the same order as engines (N1, N2, then fuel flow in lb/h).
engines.forEach((k, i) =>
  field(
    k,
    0x2000 + 0x100 * Math.floor(i / 3) + [0, 8, 0x60][i % 3],
    8,
    'float',
    1,
    0,
    i % 3 === 2 ? 200000 : 200
  )
);
field('weight_lb', 0x30c0, 8, 'float', 1, 1, 3000000);
field('fuel_gal', 0x1264, 4, 'uint', 1, 0, 500000);
field('fuel_lb', 0x126c, 4, 'uint', 1, 0, 3000000);
field('wind_kt', 0x0e90, 2, 'uint', 1, 0, 500);
field('wind_true_deg', 0x0e92, 2, 'uint', 360 / 65536);
field('oat_c', 0x0e8c, 2, 'int', 1 / 256, -120, 100);
field('lights', 0x0d0c, 2, 'bits');
field('parking_brake', 0x0bc8, 2, 'uint', 1 / 32767, 0, 1);
field('gear_down', 0x0be8, 4, 'uint', 1 / 16383, 0, 1);
for (const [i, key] of ['gear_nose_pct', 'gear_right_pct', 'gear_left_pct'].entries())
  field(key, 0x0bec + 4 * i, 4, 'uint', 100 / 16383, 0, 100);
field('flap_left_pct', 0x0be0, 4, 'uint', 100 / 16383, 0, 100);
field('flap_right_pct', 0x0be4, 4, 'uint', 100 / 16383, 0, 100);
field('flap_index', 0x0bfc, 1, 'uint', 1, 0, 32);
field('flap_max_index', 0x3bf8, 2, 'uint', 1, 0, 32);
field('spoiler_raw', 0x0bd0, 4, 'uint', 1, 0, 16383);
field('pitot_heat', 0x029c, 1, 'uint', 1, 0, 1);
field('alternator_1', 0x3101, 1, 'uint', 1, 0, 1);
field('battery', 0x3102, 1, 'uint', 1, 0, 1);
field('avionics', 0x3103, 1, 'uint', 1, 0, 1);
field('smoke', 0x05d8, 2, 'uint', 1, 0, 1);
field('baro_hpa', 0x0330, 2, 'uint', 1 / 16, 500, 1200);
field('obs1_deg', 0x0c4e, 2, 'uint', 1, 0, 359);
field('obs2_deg', 0x0c5e, 2, 'uint', 1, 0, 359);
const flags = [
  0x07bc, 0x2ee0, 0x0810, 0x0808, 0x07c4, 0x07c8, 0x07d0, 0x07dc, 0x07e4, 0x07ec, 0x0800, 0x07fc,
];
apFlags.forEach((k, i) => field(k, flags[i], 4, 'uint', 1, 0, 1));
field('heading_deg', 0x07cc, 2, 'uint', 360 / 65536);
// These selections use different fixed-point units (metres at 0x07D4, feet at 0x0798).
field('altitude_ft', 0x07d4, 4, 'int', 1 / 65536 / 0.3048);
field('target_altitude_ft', 0x0798, 4, 'int', 1 / 65536);
field('ias_kt', 0x07e2, 2, 'uint', 1, 0, 2000);
field('mach_milli', 0x07e8, 4, 'uint', 1000 / 65536, 0, 5000);
field('vertical_fpm', 0x07f2, 2, 'int');

const status = ['pause_mask', 'slew', 'camera', 'menu'];
const original = new Set(fields.keys());
for (const [section, key, address, size, codec, scale] of extension) {
  if (fields.has(key)) throw Error('Duplicate FSUIPC field');
  const type = ['bool', 'nav', 'octal'].includes(codec) ? 'uint' : codec;
  const percent =
    key.endsWith('_level_pct') ||
    key.endsWith('_reverse_pct') ||
    [
      'structural_ice_pct',
      'pitot_ice_pct',
      'spoiler_left_pct',
      'spoiler_right_pct',
      'flap_handle_pct',
      'left_brake_pct',
      'right_brake_pct',
    ].includes(key);
  field(
    key,
    address,
    size,
    type,
    scale,
    codec === 'bool' || percent ? 0 : -Infinity,
    codec === 'bool' ? 1 : percent ? 100 : Infinity
  );
  Object.assign(fields.get(key), { codec, section });
}
export const live = [...fields.values()].map(f => f.wire);
const baseline = new Set([...original, 'aircraft_change', 'seatbelts', 'no_smoking']);
export const guards = ['aircraft', 'aircraft_change', ...status, 'on_ground', 'engine_count'];
const extraChecks = {
  flap_index: ['flap_max_index'],
  tank_selector_1: ['selector_count', 'engine_1_combustion'],
  tank_selector_2: ['selector_count', 'engine_2_combustion'],
  autobrake: ['gs_kt'],
  xpdr_mode: ['gs_kt'],
  pushback_state: ['parking_brake', 'gs_kt', 'pushback_command'],
  water_rudder_pct: ['surface_type'],
  rotor_clutch_switch_pos: ['engine_type', 'engine_1_combustion'],
};
const leverPattern = /^engine_([1-4])_(throttle_raw|prop_raw|mixture_raw|starter)$/;
const parked =
  /^(point_|pump_switch_|hydraulic_switch_|tank_selector_|transfer_mode|battery_2|rotor_clutch|engine_\d+_(ignition_mode|throttle_raw|mixture_raw|prop_raw|starter)|.*_axis$)/;
// These dependencies travel with the control so its guards can be checked
// against both the saved observation and the fresh pre-write sample.
function checks(key) {
  const names = [...(extraChecks[key] ?? [])];
  if (parked.test(key)) names.push('parking_brake', 'gs_kt');
  if (key.startsWith('point_')) names.push('cabin_delta_psf');
  if (key.endsWith('_axis')) names.push('ap_master');
  const lever = leverPattern.exec(key);
  if (lever) {
    names.push('engine_type', 'engine_' + lever[1] + '_combustion');
    if (lever[2] === 'throttle_raw') names.push('throttle_lower_limit');
  }
  if (key.endsWith('_ignition_mode')) names.push('engine_type');
  if (key.startsWith('pump_switch_')) names.push('new_fuel_system');
  if (key.startsWith('com') && key.endsWith('_hz')) names.push(key.slice(0, 4) + '_spacing');
  if (
    [
      'heading_slot',
      'altitude_slot',
      'speed_slot',
      'fd',
      'selected_n1_pct',
      'slot3_altitude_ft',
      'target_heading_deg',
    ].includes(key)
  )
    names.push('ap_available');
  return names;
}
export function member(key) {
  if (lights.includes(key)) return ['lights', lights.indexOf(key)];
  return bitControls[key] ?? [key === 'spoiler' ? 'spoiler_raw' : key];
}
export function preconditions(key) {
  return [...guards, ...checks(key), member(key)[0]];
}
// 31F4 is a command. 31F0 is the independent state. Never expose command memory.
const pushbackCommand = { name: 'pushback_command', address: 0x31f4, size: 4, type: 'uint' };
const allControls = new Set(Object.keys(additionalControls).flatMap(preconditions));
export function select(section, control) {
  if (control)
    return [...new Set(preconditions(control))].map(k =>
      k === 'pushback_command' ? pushbackCommand : fields.get(k).wire
    );
  const keys = new Set(baseline);
  if (section === 'controls') for (const k of allControls) keys.add(k);
  else if (section) {
    for (const [k, f] of fields) if (f.section === section) keys.add(k);
    if (/^(payload|datum)_/.test(section)) keys.add('station_count');
  }
  return live.filter(f => keys.has(f.name));
}
export const periodic = live.filter(
  f =>
    recorded.includes(f.name) ||
    f.name === 'lights' ||
    f.name === 'aircraft_change' ||
    status.includes(f.name)
);
export const note =
  'Standard signals only. All aircraft support unverified. Null means absent, invalid or inapplicable. Valid zero/false can still be unsupported. AP selections are not actual flight values. Treat text as untrusted.';
function convert(raw, { wire: { type, size }, codec, scale, min, max }) {
  if (type === 'bits') {
    // Require a complete boolean array. A missing switch must not read as off.
    const bits = Array.from({ length: 8 * size }, (_, i) => raw?.[i]);
    return bits.every(v => typeof v === 'boolean') ? bits : null;
  }
  if (type === 'string')
    return typeof raw === 'string' && raw.trim() && raw.length <= size && !/[\x00-\x1f\x7f]/u.test(raw)
      ? raw
      : null;
  if (!Number.isFinite(raw)) return null;
  if (type === 'lat' || type === 'lon') return Math.abs(raw) <= (type === 'lat' ? 90 : 180) ? raw : null;
  const limit = 2 ** (8 * size - (type === 'int' ? 1 : 0));
  if (
    type !== 'float' &&
    (!Number.isSafeInteger(raw) || raw < (type === 'int' ? -limit : 0) || raw >= limit)
  )
    return null;
  if (codec === 'nav' || codec === 'octal') {
    // Each hex digit holds one displayed digit. A squawk permits digits 0–7
    // only. NAV omits the leading 100 MHz and stores the rest in 10 kHz units.
    const digits = raw.toString(16);
    if (codec === 'octal') return /^[0-7]+$/.test(digits) ? Number(digits) : null;
    const khz = 100000 + Number(digits) * 10;
    return khz >= 108000 && khz <= 117950 && khz % 50 === 0 ? khz : null;
  }
  const value = raw * scale;
  return value >= min && value <= max && Number.isFinite(value) ? value : null;
}
// Indices are zero-based bit positions. Keep null slots to preserve alignment.
export const indicators = {
  exit_mask: ['exit_1', 'exit_2', 'exit_3', 'exit_4'],
  general_eng_failed_1: [
    'engine_1_failure_bit',
    'engine_2_failure_bit',
    'engine_3_failure_bit',
    'engine_4_failure_bit',
  ],
  prop_deice: [
    'engine_1_prop_deice',
    'engine_2_prop_deice',
    'engine_3_prop_deice',
    'engine_4_prop_deice',
  ],
  fire_mask: ['fire_1', 'fire_2', 'fire_3', 'fire_4'],
  pump_mask: ['pump_1', 'pump_2', 'pump_3'],
  audio_mask: [null, null, null, null, null, null, 'com2_transmit', 'com1_transmit'],
  radio_ap_mask: [
    null,
    'nav1_good',
    'nav2_good',
    'adf1_good',
    'nav1_has_dme',
    'nav2_has_dme',
    'nav1_is_ils',
    'ap_radial_acquired',
    'ap_loc_acquired',
    'ap_gs_acquired',
    'ap_loc_back_course',
    'adf2_good',
    'nav2_is_ils',
  ],
  gps_flags: [null, 'gps_plan_active', 'gps_wp_active', 'gps_arrived', null, 'gps_direct_to'],
};
for (const n of [1, 2]) {
  const prefix = 'nav' + n + '_';
  indicators[prefix + 'flags'] = [
    prefix + 'bc_available',
    prefix + 'loc_tuned',
    prefix + 'back_course',
    null,
    null,
    null,
    null,
    prefix + 'station_active',
  ];
  indicators[prefix + 'code'] = [
    prefix + 'dme_available',
    null,
    null,
    prefix + 'no_signal',
    null,
    prefix + 'no_back_course',
    prefix + 'gs_available',
    prefix + 'is_localizer',
  ];
}
const ranges = new Map([
  ['actual_mach', [0, 32]],
  ['sim_rate', [0.25, 128]],
  ['local_second', [0, 59]],
  ['speed_slot', [0, 3]],
  ['nav1_cdi', [-127, 127]],
  ['nav2_cdi', [-127, 127]],
  ['nav1_gsi', [-119, 119]],
  ['nav2_gsi', [-119, 119]],
  ['xpdr_mode', [0, 5]],
  ['com1_spacing', [0, 1]],
  ['com2_spacing', [0, 1]],
  ['pushback_state', [0, 3]],
  ['station_count', [0, 10000]],
  ['surface_condition', [0, 3]],
  ['autobrake', [0, 6]],
]);
export function decode(data, list, quality) {
  const values = {};
  for (const { name, type } of list) {
    if (name === 'pushback_command') {
      values[name] =
        Number.isInteger(data[name]) && data[name] >= 0 && data[name] <= 0xffffffff ? data[name] : null;
      continue;
    }
    let value = convert(data[name], fields.get(name));
    if (value !== null && ranges.has(name)) {
      const [lo, hi] = ranges.get(name);
      if (value < lo || value > hi) value = null;
    }
    values[name] = value;
    if (quality && value === null)
      quality[Object.hasOwn(data, name) && data[name] != null ? 'invalid' : 'missing'].push(name);
    if (type === 'bits') {
      const names =
        name === 'lights' ? lights : Object.keys(bitControls).filter(k => bitControls[k][0] === name);
      for (const key of names) values[key] = value ? Number(value[member(key)[1]]) : null;
    }
  }
  for (const key of Object.keys(values)) {
    const engine = /^engine_(\d+)_/.exec(key),
      station = /^station_(\d+)_/.exec(key);
    const airport = /^(airport_\d+_)(?:lat_deg|lon_deg|alt_ft|distance_nm)$/.exec(key);
    if (
      (airport && !values[airport[1] + 'icao'] && !values[airport[1] + 'ident']) ||
      (engine && !(values.engine_count >= Number(engine[1]))) ||
      (station && !(values.station_count >= Number(station[1])))
    ) {
      values[key] = null;
      if (quality) quality.inapplicable.push(key);
    }
  }
  // Some masks arrive as boolean arrays, others as integers. For integer masks,
  // shift the requested bit to the low end and discard all its neighbours.
  for (const [key, flags] of Object.entries(indicators)) {
    if (!Object.hasOwn(values, key)) continue;
    flags.forEach((label, bit) => {
      if (!label) return;
      if (label.startsWith('engine_') && !(values.engine_count > bit)) {
        values[label] = null;
        quality?.inapplicable.push(label);
      } else
        values[label] =
          values[key] === null
            ? null
            : Array.isArray(values[key])
              ? Number(values[key][bit])
              : (values[key] >>> bit) & 1;
    });
  }
  values.paused = values.pause_mask == null ? null : Number(values.pause_mask !== 0);
  values.replay_camera = values.camera == null ? null : Number(values.camera === 17);
  values.in_flight_view =
    values.camera == null || values.menu == null
      ? null
      : Number(values.menu === 0 && [2, 3, 4, 5, 6, 7, 8, 9, 10, 19, 24].includes(values.camera));
  const ap = [...apFlags, 'heading_deg', 'altitude_ft', 'ias_kt', 'mach_milli', 'vertical_fpm'];
  values.ap_signal = ap.every(k => values[k] == null) ? null : Number(ap.some(k => values[k]));
  if (quality) {
    const skipped = new Set(quality.inapplicable);
    for (const key of ['missing', 'invalid']) quality[key] = quality[key].filter(k => !skipped.has(k));
  }
  return values;
}

export function ready(v) {
  return v.in_flight_view === 1 && v.slew === 0 && v.paused === 0 && v.replay_camera === 0;
}
export function instruction(key, target, values) {
  const [name, bit] = member(key);
  if (
    values[key === 'spoiler' ? 'spoiler_raw' : key] == null ||
    checks(key).some(k => k !== 'pushback_command' && values[k] == null)
  )
    return null;
  // The parked check requires all three signals. Exactly 0.5 kt is outside the limit.
  if (
    parked.test(key) &&
    !(values.on_ground === 1 && values.parking_brake === 1 && values.gs_kt >= 0 && values.gs_kt < 0.5)
  )
    return null;
  if (key.endsWith('_axis') && values.ap_master !== 0) return null;
  if (
    key === 'rotor_clutch_switch_pos' &&
    !(values.engine_type === 3 && values.engine_1_combustion === 0)
  )
    return null;
  if (key === 'water_rudder_pct' && !(values.on_ground === 1 && values.surface_type === 2)) return null;
  if (key === 'pushback_state') {
    if (
      values.on_ground !== 1 ||
      ![0, 1, 2, 3].includes(values[key]) ||
      (target !== 3 && (values.parking_brake !== 0 || !(values.gs_kt >= 0 && values.gs_kt < 0.5)))
    )
      return null;
    return { key, name: 'pushback_command', value: target, expected: target };
  }
  const lever = leverPattern.exec(key);
  if (lever) {
    const type = values.engine_type;
    if (values['engine_' + lever[1] + '_combustion'] !== 0 || ![0, 1, 5].includes(type)) return null;
    if (
      lever[2] === 'throttle_raw' &&
      !(
        target >= values.throttle_lower_limit &&
        values.throttle_lower_limit >= -4096 &&
        values.throttle_lower_limit <= 0
      )
    )
      return null;
    if (lever[2] === 'prop_raw' && (type === 1 || target < 0)) return null;
    if (lever[2] === 'mixture_raw' && type !== 0) return null;
    if (lever[2] === 'starter' && type !== 0 && ![0, 2].includes(target)) return null;
  }
  // 14.4 lb/ft² equals 0.1 psi. Missing pressure must also block the command.
  if (key.startsWith('point_') && !(Math.abs(values.cabin_delta_psf ?? Infinity) < 14.4)) return null;
  if (key.startsWith('pump_switch_') && values.new_fuel_system !== 1) return null;
  if (key.startsWith('tank_selector_')) {
    const n = Number(key.at(-1));
    if (!(values.selector_count >= n && values['engine_' + n + '_combustion'] === 0)) return null;
  }
  if (key.endsWith('_ignition_mode') && ![1, 5].includes(values.engine_type)) return null;
  if (
    key.startsWith('engine_selected_') &&
    (!(values.engine_count > bit) ||
      (!target && !values.engine_select.some((x, i) => i !== bit && i < values.engine_count && x)))
  )
    return null;
  if (
    key === 'autobrake' &&
    (target === 0 || values.on_ground === 1) &&
    !(values.on_ground === 1 && values.gs_kt < 0.5)
  )
    return null;
  if (key === 'xpdr_mode' && [2, 5].includes(target) && !(values.on_ground === 1 && values.gs_kt < 0.5))
    return null;
  if (checks(key).includes('ap_available') && values.ap_available !== 1) return null;
  if (key.startsWith('com') && key.endsWith('_hz')) {
    const spacing = values[key.slice(0, 4) + '_spacing'];
    if (![0, 1].includes(spacing) || (!spacing && target % 25000 !== 0)) return null;
  }
  const rule = additionalControls[key];
  if (
    rule?.type === 'integer' &&
    key !== 'spoiler_raw' &&
    key !== 'slot3_altitude_ft' &&
    !(values[key] >= rule.minimum && values[key] <= rule.maximum && validTarget(key, values[key]))
  )
    return null;
  // Send only the requested bit. The readback check still covers the entire word.
  if (bit !== undefined) return { name, value: [{ bit, value: target }], expected: Number(target), key };
  if (key === 'xpdr_code' || key.endsWith('_khz'))
    return {
      name,
      key,
      expected: target,
      value: parseInt(String(key === 'xpdr_code' ? target : (target - 100000) / 10), 16),
    };
  if (key === 'slot3_altitude_ft') return { key, name, value: target, expected: target };
  if (key === 'spoiler') {
    const value = { retracted: 0, armed: 4800, extended: 16383 }[target];
    return { name: 'spoiler_raw', key: 'spoiler_raw', value, expected: value };
  }
  if (key === 'flap_index' && (!values.flap_max_index || target > values.flap_max_index)) return null;
  if (key === 'gear_down' && !target && values.on_ground !== 0) return null;
  if (typeof target === 'boolean' && ![0, 1].includes(values[key])) return null;
  const { scale } = fields.get(key);
  // Compare readback with the representable value after rounding to wire units.
  const value = Math.round(Number(target) / scale);
  return { key, name: key, value, expected: value * scale };
}
