import { once } from 'node:events';
import { decode } from './offsets.js';

export class IncompatiblePack extends Error {}
export class WriteRejected extends Error {}

// Serial requests. Any unsolicited, late or mismatched frame invalidates this session.
export class ExchangeTimeout extends Error {}

// An adapter may identify an additional command whose explicit refusal is
// final. This does not change the expected response for an offsets write.
export async function transport(ws, signal, control, writeCommand) {
  let pending;
  const fail = reason => {
    pending?.reject(
      reason instanceof WriteRejected || reason instanceof ExchangeTimeout ? reason : Error()
    );
    pending = null;
    if (ws.readyState < 2) ws.terminate();
  };
  signal.addEventListener('abort', fail, { once: true });
  ws.on('error', fail).on('close', () => {
    signal.removeEventListener('abort', fail);
    fail();
  });
  ws.on('message', (bytes, binary) => {
    try {
      const r = JSON.parse(bytes);
      if (binary || !pending || r.name !== pending.name) return fail();
      // Successful writes return offsets.read. offsets.write is reserved for errors.
      const writing = pending.command === 'offsets.write';
      if (
        (writing || (control && pending.command === writeCommand)) &&
        r.command === pending.command &&
        r.success === false
      )
        return fail(new WriteRejected());
      if (r.command !== (writing ? 'offsets.read' : pending.command)) return fail();
      if (!control && pending.command === 'offsets.read' && r.success === false) {
        pending.resolve(null); // Explicit group failure, no retries or stale values.
      } else {
        if (r.success !== true || r.errorCode != null || r.errorMessage != null) return fail();
        pending.resolve(r.data);
      }
      pending = null;
    } catch {
      fail();
    }
  });
  await once(ws, 'open', { signal });
  async function exchange(command, params = {}, name = 'ownship') {
    if (pending || signal.aborted || ws.readyState !== 1) throw Error();
    const timer = setTimeout(fail, 1800, new ExchangeTimeout());
    try {
      return await new Promise((resolve, reject) => {
        pending = { command, name, resolve, reject };
        ws.send(JSON.stringify({ command, name, ...params }));
      });
    } finally {
      clearTimeout(timer);
    }
  }
  async function about() {
    const d = await exchange('about.read');
    if (
      d?.isConnectionOpen !== true ||
      d.isConnectedToWideClient !== false ||
      !['MSFS2024', 'MSFS2020', 'MSFS'].includes(d.flightSim)
    )
      throw Error();
    return d;
  }
  return { about, exchange, info: await about() };
}

export async function reader(ws, offsets, signal, control = false, pack) {
  const { about, exchange, info } = await transport(ws, signal, control);
  const identify = async () => (await about()).flightSim;
  const simulator = info.flightSim;
  const decodeValues = pack?.decode ?? decode;
  // Keep declarations below 1 KiB. Some servers suppress all-zero or unchanged
  // groups even on one-shot reads. Include the FSUIPC live clock, never export it.
  const tick = { name: 'tick', address: 0x3374, size: 4, type: 'uint' };
  const groups = [];
  const generation = offsets.find(f => f.name === 'aircraft_change');
  const title = offsets.find(f => f.name === 'aircraft');
  const fixed = [tick, generation, ...(title ? [title] : [])];
  if (!generation) throw Error();
  // Prove compatibility before declaring any pack field, then bind all groups
  // to the same title and aircraft generation, including write acknowledgements.
  const clockOK = batch => Number.isInteger(batch?.tick) && batch.tick >= 0 && batch.tick <= 0xffffffff;
  let identity;
  if (pack) {
    await exchange('offsets.declare', { offsets: fixed }, 'identity');
    identity = await exchange('offsets.read', { interval: 0, changesOnly: false }, 'identity');
    if (!clockOK(identity)) throw Error();
    const v = decode(identity, [generation, title]);
    if (!v.aircraft || v.aircraft_change == null || !pack.accept(simulator, v.aircraft))
      throw new IncompatiblePack();
  }
  // For packs, compare even the first data group with the separate identity read.
  const checkIdentity = batch => {
    if (
      identity &&
      (identity.aircraft !== batch.aircraft || identity.aircraft_change !== batch.aircraft_change)
    )
      throw new IncompatiblePack();
  };
  const declaration = items => ({
    command: 'offsets.declare',
    name: 'ownship' + groups.length,
    offsets: items,
  });
  let items = [...fixed];
  for (const offset of offsets) {
    if (fixed.includes(offset)) continue;
    if (Buffer.byteLength(JSON.stringify(declaration([...items, offset]))) >= 1024) {
      groups.push(declaration(items));
      items = [...fixed];
    }
    items.push(offset);
  }
  groups.push(declaration(items));
  // A write needs its target and all guard fields in a single response.
  if (control && groups.length !== 1) throw Error();
  for (const group of groups) {
    if (Buffer.byteLength(JSON.stringify(group)) >= 1024) throw Error();
    await exchange(group.command, { offsets: group.offsets }, group.name);
  }
  async function read(quality) {
    const data = Object.create(null);
    for (const { name, offsets: items } of groups) {
      const batch = await exchange('offsets.read', { interval: 0, changesOnly: false }, name);
      if (control) return controlSnapshot(batch, items);
      // The first group anchors the snapshot. Only later read-only groups can be missing.
      if (batch === null && name !== groups[0].name) {
        if (quality) quality.failed_groups++;
        continue;
      }
      if (
        !batch ||
        typeof batch !== 'object' ||
        Array.isArray(batch) ||
        !clockOK(batch) ||
        !Number.isInteger(batch.aircraft_change) ||
        batch.aircraft_change < 0 ||
        batch.aircraft_change > 65535 ||
        (title && typeof batch.aircraft !== 'string')
      )
        throw Error();
      checkIdentity(batch);
      if (
        data.aircraft_change !== undefined &&
        (batch.aircraft_change !== data.aircraft_change || (title && batch.aircraft !== data.aircraft))
      )
        throw Error();
      for (const item of items)
        if (item !== tick && Object.hasOwn(batch, item.name)) data[item.name] = batch[item.name];
    }
    return decodeValues(data, offsets, quality);
  }
  // Both the write response and the independent read must cover the single declared group.
  function controlSnapshot(data, items) {
    if (
      !data ||
      typeof data !== 'object' ||
      Array.isArray(data) ||
      Object.keys(data).length !== items.length ||
      !items.every(item => Object.hasOwn(data, item.name)) ||
      !clockOK(data)
    )
      throw Error();
    checkIdentity(data);
    const values = decodeValues(data, offsets);
    if (offsets.some(item => values[item.name] === null)) throw Error();
    return values;
  }
  let writeStarted = false;
  async function write(field, value) {
    if (!control || writeStarted || groups.length !== 1 || !offsets.some(item => item.name === field))
      throw Error();
    const { name, offsets: items } = groups[0];
    writeStarted = true;
    const data = await exchange(
      'offsets.write',
      { changesOnly: false, offsets: [{ name: field, value }] },
      name
    );
    return controlSnapshot(data, items);
  }
  return { simulator, identify, read, write };
}
