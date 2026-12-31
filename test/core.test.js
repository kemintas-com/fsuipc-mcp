import test from 'node:test';
import assert from 'node:assert/strict';
import { simulator, prepared, data } from './simulator.js';
import { service } from '../src/core.js';
import { readName, setName } from '../src/schema.js';
import { standardControls, additionalControls, sections } from '../src/options.js';
import { live, select, decode, instruction, member, periodic } from '../src/offsets.js';
import { fields as recordedFields } from '../src/selection.js';
import { metrics } from '../src/collect.js';

function args(v,controls={light_landing:true}) {
  const [[control,value]]=Object.entries(controls);
  return {observation:v.observation, aircraft:v.values.aircraft, explicitly_requested:true,control,value};
}

test('guards, scaling, serialization, independent readback and ambiguous results', async t=>{
  const f=await simulator(t);
  let time=0;
  const {call:run,valid}=service({open:f.open,enabled:true,now:()=>time,delay:async()=>{}});
  const read=()=>run(readName,{});
  const write=a=>run(setName,a);
  const v=await read(), a=args(v);
  assert.ok(Math.abs(v.values.altitude_ft-10000)<0.001);
  assert.equal(v.values.heading_deg,90);
  assert.equal(v.values.oat_c,-2);
  assert.equal(v.values.gear_down,1);
  assert.equal(v.values.engine_3_n1_pct,null);
  for (const controls of [{x:1},{light_beacon:'toggle'},{gear_down:1},{heading_deg:360},
    {ias_kt:-1},{altitude_ft:1.5},{vertical_fpm:6001},{battery:1},{constructor:true}])
    assert.equal(valid(setName,args(v,controls)),false);
  for (const bad of [{...a,controls:{battery:true}},{...a,url:'x'},{...a,explicitly_requested:false},null,[]])
    assert.equal((await write(bad)).error,'invalid_input');
  for (const [key,rule] of Object.entries(standardControls)) {
    if (Object.hasOwn(additionalControls,key)) continue; // exercised over WS below
    const target=rule.minimum??rule.enum?.[0]??true;
    assert.ok(valid(setName,args(v,{[key]:target})));
    const plan=instruction(key,target,v.values);
    assert.ok(live.some(k=>k.name===plan.name));
    if (rule.type==='integer') assert.ok(!valid(setName,args(v,{[key]:rule.maximum+1})));
  }
  assert.equal((await write({...a,aircraft:'OTHER'})).error,'stale_observation');
  const stale=args(await read()); time+=90001;
  assert.equal((await write(stale)).error,'stale_observation');
  for (const [key,value,controls] of [['flap_index',0,{flap_index:5}],['on_ground',1,{gear_down:false}],
    ['pause_mask',1],['camera',17],['aircraft','other'],['lights',null],['heading_deg',0,{heading_deg:50}]]) {
    const attempt=args(await read(),controls);
    f.values[key]=value;
    assert.ok((await write(attempt)).error);
    f.values=data();
  }
  assert.equal((await write(args(await read(),{heading_deg:90}))).state,'already_reported');
  assert.equal(f.writes.length,0);
  const first=args(await read());
  const [r,duplicate]=await Promise.all([write(first),write(first)]);
  assert.equal(r.state,'readback_matches',JSON.stringify(r));
  assert.equal(r.write_response,'accepted');
  assert.deepEqual([r.before,r.after],[0,1]);
  assert.deepEqual(f.commands.slice(-3),['offsets.write','about.read','offsets.read']);
  assert.equal(duplicate.error,'stale_observation');
  assert.equal(f.writes.length,1);
  assert.equal(f.values.lights[15],true);
  assert.equal((await write(args(await read(),{vertical_fpm:-1200}))).after,-1200);
  for (const [control,target,name,wire] of [
    ['altitude_ft',30000,'altitude_ft',599261184],['heading_deg',270,'heading_deg',49152],
    ['mach_milli',750,'mach_milli',49152],['parking_brake',true,'parking_brake',32767],
    ['flap_index',3,'flap_index',3],['spoiler','armed','spoiler_raw',4800],['gear_down',false,'gear_down',0],
  ]) {
    const result=await write(args(await read(),{[control]:target}));
    assert.equal(result.state,'readback_matches');
    assert.deepEqual(f.writes.at(-1),[{name,value:wire}]);
  }
  for (const [mode,error,response] of [
    ['reject','write_rejected','rejected'],
    ...['disconnect','ackTimeout','ackMissing','ackInvalid','ackArray','ackFalse','ackError','ackName','ackLegacy','ackOther','ackBinary']
      .map(mode=>[mode,'outcome_unknown','unknown']),
    ...['ackSwap','ackPaused','ackDuplicate','swap','simSwap','paused','missing','timeout','badTick','readError']
      .map(mode=>[mode,'outcome_unknown','accepted']),
    ['ackConflict','other_bits_changed','accepted'],['conflict','other_bits_changed','accepted'],
    ['ignored','readback_mismatch','accepted'],['reverted','readback_mismatch','accepted'],
  ]) {
    f.values=data(); f.mode=mode;
    const request=args(await read()),n=f.writes.length;
    const failed=await write(request);
    assert.equal(failed.error,error,mode);
    assert.equal(failed.write_response,response,mode);
    assert.equal(failed.do_not_retry,true);
    assert.equal(failed.state,undefined);
    if (response!=='accepted') assert.equal(f.commands.at(-1),'offsets.write');
    assert.equal((await write(request)).error,'stale_observation');
    assert.equal(f.writes.length,n+1);
  }
  for (const mode of ['wrong','malformed','mismatch','denied']) {
    f.mode=mode;
    assert.equal((await read()).error,'source_unavailable');
  }
  const project=over=>metrics(decode({...data(),...over},periodic));
  for (const patch of [{pause_mask:1},{menu:1},{camera:17},{camera:null},{slew:1},{slew:undefined}]) {
    const s=project(patch);
    assert.equal(s.valid,0); assert.equal(s.weight_lb,undefined);
  }
  assert.equal(project({camera:17}).replay_camera,1);
  assert.equal(project({weight_lb:null}).weight_lb,undefined);
  assert.equal(project({altitude_ft:0,heading_deg:0,vertical_fpm:0}).ap_master,undefined);
  assert.ok(Object.keys(project({})).every(k=>recordedFields.includes(k)));
});

test('all sections and every standard control over synthetic WebSocket', async t=>{
  const f=await simulator(t);
  const {call:run,valid}=service({open:f.open,enabled:true,delay:async()=>{}});
  assert.equal(sections.length,35);
  assert.equal(Object.keys(standardControls).length,132);
  assert.equal(live.length,1491);
  const read=section=>run(readName,{section});
  const write=(prior,key,value)=>run(setName,args(prior,{[key]:value}));
  const rules=standardControls;
  const reached=new Set();
  assert.equal(new Set(live.map(x=>x.name)).size,live.length);
  assert.equal(new Set(recordedFields).size,recordedFields.length);
  for (const input of [{section:'__proto__'},{section:['fuel']},{section:1},{offset:1},{expression:'x'}])
    assert.equal(valid(readName,input),false);
  for (const section of sections) {
    f.values=prepared();
    const v=await read(section);
    assert.equal(v.state,'observed',section);
    const bytes=Buffer.byteLength(JSON.stringify(v));
    assert.ok(bytes<32768);
    for (const {name} of select(section)) {
      assert.ok(['aircraft_change','lights'].includes(name)||Object.hasOwn(v.values,name),name);
      reached.add(name);
    }
  }
  assert.equal(reached.size,live.length);
  for (const field of periodic) assert.notEqual(field.type,'string');
  for (const k of recordedFields) assert.doesNotMatch(k,/aircraft|callsign|waypoint|station_|_ident|_name|_id$|xpdr|livery/);
  const allZero=decode(Object.fromEntries(periodic.map(f=>[f.name,0])),periodic);
  assert.equal(allZero.sim_rate,null);
  assert.equal(allZero.seatbelts,0);
  assert.equal(allZero.ap_signal,0);
  const sample=decode({...prepared(),actual_mach:15360,seatbelts:2,no_smoking:0,spoiler_left_pct:16383,
    cg_pct:0.27,sim_rate:512,engine_1_reverse_pct:0.5,nav1_cdi:-110,left_brake_pct:32767,
    nav1_flags:130,nav1_code:193,radio_ap_mask:768,xpdr_code:0x0070,nav1_khz:0x1350,radio_ft:65536,engine_count:1},live);
  for (const [k,v] of Object.entries({actual_mach:0.75,seatbelts:null,no_smoking:0,spoiler_left_pct:100,
    nav1_loc_tuned:1,nav1_is_localizer:1,nav1_station_active:1,ap_gs_acquired:1,cg_pct:27,sim_rate:2,engine_1_reverse_pct:50,nav1_cdi:-110,left_brake_pct:100,xpdr_code:70,
    nav1_khz:113500,engine_2_reverse_pct:null})) assert.equal(sample[k],v,k);
  assert.ok(Math.abs(sample.radio_ft-1/0.3048)<1e-6);
  f.mode='midSwap';assert.equal((await read('sim')).error,'source_unavailable');
  f.mode='partial';
  const partial=await read('weather');
  assert.equal(partial.quality.failed_groups,1);
  assert.ok(partial.quality.missing.length && partial.values.actual_mach===undefined);
  f.mode=''; f.values=prepared();
  delete f.values.cabin_ft; f.values.seatbelts=4;
  const gaps=await read('airframe');
  assert.ok(gaps.quality.invalid.includes('seatbelts') && gaps.quality.missing.includes('cabin_ft'));
  f.values=prepared();
  const parked=await read('controls');
  f.values.point_open_mask[7]=false;
  assert.equal((await write(parked,'point_open_0',true)).error,'missing_or_changed');
  const before=f.writes.length;
  for (const [key,target,patch] of [['engine_1_throttle_raw',2000,{engine_1_combustion:1}],['elevator_axis',500,{ap_master:1}],
      ['pushback_state',1,{gs_kt:65536}],['battery_2',true,{parking_brake:0}],['point_open_1',true,{cabin_delta_psf:120}],
      ['tank_selector_1',2,{engine_1_combustion:1}],['com1_hz',118005000,{com1_spacing:0}],
      ['pump_switch_2',true,{new_fuel_system:0}],['seatbelts',true,{aircraft_change:1}]]) {
    f.values=prepared();
    const v=await read('controls');
    Object.assign(f.values,patch);
    assert.ok((await write(v,key,target)).error,key);
  }
  assert.equal(f.writes.length,before);
  const seen=await read('controls');
  for (const [key,t] of [['xpdr_code',1789],['com1_hz',118020000],['nav1_khz',109010],['spoiler_raw',100],
      ['seatbelts',1],['point_goal_mask',255],['toggle',true],['offset',1]])
    assert.equal(valid(setName,args(seen,{[key]:t})),false);
  for (const [key,rule] of Object.entries(rules)) {
    f.values=prepared();
    if (key==='gear_down') f.values.gear_down=0;
    if (key==='rotor_clutch_switch_pos') f.values.engine_type=3;
    if (key==='water_rudder_pct') f.values.surface_type=2;
    if (/_prop_raw|_mixture_raw|_starter$/.test(key)) f.values.engine_type=0;
    const v=await read('controls');
    const [field,bit]=member(key);
    const current=structuredClone(f.values[field]);
    const target=rule.type==='boolean'?!v.values[key]:rule.enum?.at(-1)??
      ({com1_hz:118025000,com2_hz:118025000,com1_standby_hz:118025000,com2_standby_hz:118025000,
        flap_index:2,gear_down:true,target_heading_deg:90,vertical_fpm:500}[key]??rule.maximum);

    const n=f.writes.length;
    const r=await write(v,key,target);
    assert.equal(r.state,'readback_matches',key+' '+JSON.stringify(r));
    assert.equal(f.writes.length,n+1);
    assert.equal(f.writes.at(-1)[0].name,key==='pushback_state'?'pushback_command':field);
    if (bit!==undefined) {
      assert.deepEqual(f.writes.at(-1)[0].value,[{bit,value:target}]);
      current[bit]=target;
      assert.deepEqual(f.values[field],current);
    }
    assert.equal((await write(v,key,target)).error,'stale_observation');
  }
  f.values=prepared();
  const v=await read('controls'); f.mode='bitCollision';
  assert.equal((await write(v,'point_open_0',true)).error,'other_bits_changed');
  f.mode='';
});

test('only one live call at a time, refreshed observations and simulator limits', async t=>{
  const f=await simulator(t);
  const {call}=service({open:f.open,enabled:true});
  const read=()=>call(readName,{section:'controls'});
  const first=read();
  assert.equal((await read()).error,'busy');
  const old=await first;
  f.mode='partial';
  assert.equal((await read()).observation,undefined);
  assert.equal((await call(setName,args(old))).error,'stale_observation');
  f.mode='';
  f.sim='MSFS2020';
  assert.equal((await read()).error,'unsupported_simulator');
  const base=await call(readName,{});
  assert.equal((await call(setName,args(base,{seatbelts:true}))).error,'unsupported_simulator');
  f.sim='MSFS2024';
  const live=await read();
  const abort=new AbortController();
  abort.abort();
  assert.ok((await call(setName,args(live),abort.signal)).error);
  assert.equal(f.writes.length,0);
});

test('a change stays bound to the sampled aircraft, generation and other bits', async () => {
  const { planChange } = await import('../src/change.js');
  const control = 'light_landing';
  const offsets = select(undefined, control);
  const values = decode(data(), offsets);
  const prior = { simulator: 'MSFS2024', values };
  const args = { aircraft: values.aircraft, control, value: true };
  const plan = before => planChange(prior, before, prior.simulator, offsets, args);
  const checks = plan(structuredClone(values));
  assert.equal(checks.atTarget(values), false);
  assert.equal(checks.atTarget({ ...values, [control]: 1 }), true);
  assert.equal(checks.atTarget({ ...values, [control]: null }), false);
  for (const patch of [{ aircraft_change: 99 }, { aircraft: 'Other' }, { paused: 1 }]) {
    const next = { ...values, ...patch };
    assert.equal(checks.sameAircraft(next), false);
    assert.equal(plan(next).error, 'target_unavailable');
  }
  const changed = structuredClone(values);
  changed.lights[0] = !changed.lights[0];
  assert.equal(checks.otherChanged(changed), true);
  assert.equal(plan(changed).error, 'missing_or_changed');
});
