// Fixed request vocabulary. No untrusted field names reach the WS declaration.
import { extension } from './catalog.js';

export const sections = ['controls', ...new Set(extension.map(row => row[0]))];
const list = (prefix, count, start = 1) => Array.from({ length: count }, (_, i) => prefix + (i + start));
const int = (minimum, maximum, description) => ({ type: 'integer', minimum, maximum, description });
const bool = { type: 'boolean' };
const group = (names, rule = bool) => Object.fromEntries(names.map(k => [k, rule]));
const numbered = (name, n, start = 1) => list(name, n, start).map((key, bit) => [key, bit]);
// Key suffixes can start at zero or one. The bit index always starts at zero.
export const bitControls = Object.fromEntries([
  ...numbered('hydraulic_switch_', 4).map(([k, b]) => [k, ['hydraulic_mask', b]]),
  ...numbered('engine_selected_', 4).map(([k, b]) => [k, ['engine_select', b]]),
  ...['audio_adf1', 'audio_dme', 'audio_marker', 'audio_nav2', 'audio_nav1', 'audio_both'].map(
    (k, b) => [k, ['audio_mask', b]]
  ),
  ...['goal', 'open'].flatMap(part =>
    numbered('point_' + part + '_', 8, 0).map(([k, b]) => [k, ['point_' + part + '_mask', b]])
  ),
]);
export const additionalControls = {
  ...group([
    'seatbelts',
    'no_smoking',
    'alternate_static',
    'auto_coordination',
    'battery_2',
    'gps_drives_nav1',
    'fd',
    ...list('pump_switch_', 16),
    ...Object.keys(bitControls),
  ]),
  ...group(['heading_slot', 'altitude_slot'], int(1, 3, 'AP slot. Slot zero can affect other slots.')),
  ...group(
    ['elevator_trim', 'rudder_trim', 'aileron_trim'],
    int(-16383, 16383, 'Absolute trim in signed FSUIPC units.')
  ),
  ...group(['com1_spacing', 'com2_spacing'], int(0, 1, '0 = 25 kHz, 1 = 8.33 kHz.')),
  ...group(
    ['com1_hz', 'com2_hz', 'com1_standby_hz', 'com2_standby_hz'],
    int(118000000, 136990000, 'Channel in Hz, must match current spacing.')
  ),
  ...group(
    ['nav1_khz', 'nav2_khz', 'nav1_standby_khz', 'nav2_standby_khz'],
    int(108000, 117950, '50 kHz channels.')
  ),
  ...group(
    ['tank_selector_1', 'tank_selector_2'],
    int(0, 20, 'FSUIPC tank selector code. Parked with engine stopped.')
  ),
  ...group(
    list('engine_', 4).map(k => k + '_ignition_mode'),
    int(0, 2, '0 off, 1 auto, 2 on. Turbines only.')
  ),
  ...group(
    ['elevator_axis', 'aileron_axis', 'rudder_axis'],
    int(-16383, 16383, 'Absolute input. Parked AP-off check only.')
  ),
  ...group(
    list('engine_', 4).map(k => k + '_throttle_raw'),
    int(-4096, 16384, 'Parked engine off. Respect the aircraft lower limit.')
  ),
  ...group(
    list('engine_', 4).map(k => k + '_prop_raw'),
    int(0, 16384, 'Parked propeller engine off.')
  ),
  ...group(
    list('engine_', 4).map(k => k + '_mixture_raw'),
    int(0, 16384, 'Parked piston engine off.')
  ),
  ...group(
    list('engine_', 4).map(k => k + '_starter'),
    int(0, 3, 'Stable positions only. Piston magnetos or jet off/generator.')
  ),
  water_rudder_pct: int(0, 100, 'Water rudder handle, whole percent.'),
  rotor_clutch_switch_pos: bool,
  pushback_state: int(0, 3, '0 straight, 1 tail left, 2 tail right, 3 stop. Ground only.'),
  baro2_hpa: int(800, 1100, 'Secondary pressure in hPa.'),
  selected_n1_pct: int(0, 100, 'AP selected N1, whole percent.'),
  slot3_altitude_ft: int(1, 32767, 'Target in whole feet within signed fixed-point readback.'),
  target_heading_deg: int(0, 359, 'Slot 3 heading in degrees.'),
  xpdr_mode: int(0, 5, 'Off, standby, test, on, altitude, ground.'),
  xpdr_code: int(0, 7777, 'Four octal digits as an integer. Leading zeros implied.'),
  transfer_mode: int(0, 3, 'Off, auto, forward, aft.'),
  autobrake: int(0, 5, 'RTO, off, levels 1–3, max.'),
  spoiler_raw: int(0, 16383, '0, 4800 or 5620–16383.'),
};

export function validTarget(key, value) {
  if (key === 'xpdr_code') return /^[0-7]{1,4}$/.test(String(value));
  if (key.endsWith('_khz')) return value % 50 === 0;
  if (key.endsWith('_hz'))
    return value % 5000 === 0 && ![20000, 45000, 70000, 95000].includes(value % 100000);
  if (key === 'spoiler_raw') return value === 0 || value === 4800 || value >= 5620;
  return true;
}

// Numeric, bounded series only.
export const analysisFields = [
  'on_ground',
  'radio_ft',
  'on_runway',
  'in_cloud',
  'seatbelts',
  'no_smoking',
  'actual_mach',
  'sim_rate',
  'spoiler_armed',
  'spoiler_left_pct',
  'spoiler_right_pct',
  'left_brake_pct',
  'right_brake_pct',
  'autobrake',
  'antiskid',
  'left_wheel_rpm',
  'right_wheel_rpm',
  'center_wheel_rpm',
  'surface_condition',
  'touchdown_normal_fps',
  'cg_pct',
  'cg_lateral_pct',
  'zero_fuel_lb',
  'structural_ice_pct',
  'pitot_ice_pct',
  'tat_c',
  'visibility_m',
  'wind_lateral_fps',
  'wind_vertical_fps',
  'wind_longitudinal_fps',
  'pressure_alt_m',
  'pressure_psf',
  'cabin_ft',
  'cabin_goal_ft',
  'cabin_rate_fps',
  'cabin_delta_psf',
  'cabin_dump',
  'apu_rpm_pct',
  'apu_generator_active',
  'flap_speed_exceeded',
  'gear_speed_exceeded',
  'stall_warning',
  'overspeed_warning',
  'fire_mask',
  'exit_mask',
  'point_open_mask',
  'apu_fire',
  'external_power_on',
  'electrical_battery_voltage',
  'electrical_main_bus_voltage',
  'incidence_alpha_rad',
  'incidence_beta_rad',
  'elevator_trim',
  'aileron_trim',
  'rudder_trim',
  'elevator_rad',
  'aileron_rad',
  'rudder_rad',
  'flap_handle_pct',
  'fd_pitch_deg',
  'fd_bank_deg',
  'gs_active',
  'gs_arm',
  'slot3_altitude_ft',
  'target_heading_deg',
  'gps_drives_nav1',
  'flight_level_change',
  ...[1, 2].flatMap(i =>
    ['cdi', 'gsi', 'gs_alive', 'flags', 'code', 'signal', 'tofrom'].map(k => 'nav' + i + '_' + k)
  ),
  ...[1, 2, 3, 4].flatMap(i =>
    [
      'reverse_pct',
      'throttle_raw',
      'thrust_lbf',
      'egt_rankine',
      'oil_c',
      'oil_psi',
      'hydraulic_psi',
      'combustion',
      'anti_ice',
      'used_lb',
      'rpm',
    ].map(k => 'engine_' + i + '_' + k)
  ),
  ...['center', 'left_main', 'right_main', 'left_aux', 'right_aux', 'center2', 'center3'].map(
    k => 'fuel_tank_' + k + '_level_pct'
  ),
];

export const lights = [
  'nav',
  'beacon',
  'landing',
  'taxi',
  'strobe',
  'panel',
  'recognition',
  'wing',
  'logo',
  'cabin',
].map(k => 'light_' + k);
export const engines = [1, 2, 3, 4].flatMap(i =>
  ['n1_pct', 'n2_pct', 'flow_lb_h'].map(k => 'engine_' + i + '_' + k)
);
export const apFlags = [
  'ap_master',
  'fd',
  'at_arm',
  'yaw_damper',
  'nav_lock',
  'heading_lock',
  'altitude_lock',
  'ias_hold',
  'mach_hold',
  'vertical_hold',
  'approach',
  'glideslope',
];
export const switches = [
  'parking_brake',
  'gear_down',
  'pitot_heat',
  'battery',
  'avionics',
  'alternator_1',
  'smoke',
];
const integer = (minimum, maximum) => ({ type: 'integer', minimum, maximum });
const angle = integer(0, 359);
const selections = {
  heading_deg: angle,
  altitude_ft: integer(0, 60000),
  ias_kt: integer(30, 600),
  mach_milli: integer(100, 990),
  vertical_fpm: integer(-6000, 6000),
};
export const standardControls = {
  ...Object.fromEntries([...lights, ...switches].map(k => [k, { type: 'boolean' }])),
  flap_index: integer(0, 32),
  spoiler: { type: 'string', enum: ['retracted', 'armed', 'extended'] },
  baro_hpa: integer(800, 1100),
  obs1_deg: angle,
  obs2_deg: angle,
  ...selections,
  ...additionalControls,
};
export const recorded = [
  'latitude_deg',
  'longitude_deg',
  'msl_ft',
  'true_deg',
  'pitch_up_deg',
  'bank_right_deg',
  'gs_kt',
  'air_ias_kt',
  'tas_kt',
  'climb_fpm',
  ...engines,
  'engine_count',
  'fuel_lb',
  'fuel_gal',
  'weight_lb',
  'wind_kt',
  'wind_true_deg',
  'oat_c',
  'gear_nose_pct',
  'gear_left_pct',
  'gear_right_pct',
  'flap_left_pct',
  'flap_right_pct',
  'flap_index',
  'spoiler_raw',
  'baro_hpa',
  ...lights,
  ...switches,
  ...apFlags,
  ...Object.keys(selections),
  ...analysisFields,
];
