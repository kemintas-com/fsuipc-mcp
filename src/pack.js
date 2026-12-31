import { fields, decode, guards as names } from './offsets.js';
import { sections } from './options.js';

// A pack owns its namespace. Readable unsigned values are read-only unless an
// explicit write range and an independent runtime permission are both present.
export function register(packs) {
  const bySection = new Map(),
    byControl = new Map();
  const guards = names.map(k => fields.get(k).wire);
  for (const spec of packs) {
    const { id, matches, canRead, canWrite } = spec;
    if (
      !/^[a-z][a-z0-9_]{0,30}$/.test(id) ||
      typeof id !== 'string' ||
      sections.includes(id) ||
      bySection.has(id) ||
      typeof matches !== 'function' ||
      typeof canRead !== 'function' ||
      (canWrite !== undefined && typeof canWrite !== 'function')
    ) {
      throw Error('Invalid pack');
    }
    const wires = new Map(),
      controls = {};
    for (const [key, { address, size, write }] of Object.entries(spec.fields)) {
      if (
        !/^[a-z][a-z0-9_]{0,30}$/.test(key) ||
        ![1, 2, 4].includes(size) ||
        !Number.isInteger(address) ||
        address < 0 ||
        address + size > 65536
      )
        throw Error('Invalid field');
      const name = id + '.' + key;
      wires.set(name, { name, address, size, type: 'uint' });
      if (write !== undefined) {
        const { minimum, maximum } = write;
        if (
          !canWrite ||
          !Number.isInteger(minimum) ||
          !Number.isInteger(maximum) ||
          minimum < 0 ||
          minimum > maximum ||
          maximum >= 2 ** (size * 8)
        )
          throw Error('Invalid range');
        controls[name] = { type: 'integer', minimum, maximum };
      }
    }
    if (!wires.size) throw Error('Empty pack');
    const offsets = [...guards, ...wires.values()];
    // Mirror the first group in reader.js, including the clock and envelope.
    // The limit is on encoded bytes, including the field names.
    const tick = { name: 'tick', address: 0x3374, size: 4, type: 'uint' };
    const declaration = { command: 'offsets.declare', name: 'ownship0', offsets: [tick, ...offsets] };
    if (Object.keys(controls).length && Buffer.byteLength(JSON.stringify(declaration)) >= 1024)
      throw Error('Writable pack exceeds one declaration');
    const pack = {
      id,
      controls,
      // An aircraft match alone grants no access. Both predicates must opt in.
      accept: (simulator, aircraft) =>
        matches(simulator, aircraft) === true && canRead(simulator, aircraft) === true,
      allow: (values, name, target) => canWrite(Object.freeze({ ...values }), name, target) === true,
      offsets,
      decode(data, list, quality) {
        const values = decode(data, guards, quality);
        for (const [name, wire] of wires) {
          const value = data[name];
          const valid = Number.isInteger(value) && value >= 0 && value < 2 ** (wire.size * 8);
          values[name] = valid ? value : null;
          if (!valid && quality) quality[value == null ? 'missing' : 'invalid'].push(name);
        }
        return values;
      },
    };
    bySection.set(id, pack);
    for (const key of Object.keys(controls)) byControl.set(key, pack);
  }
  return { bySection, byControl };
}
