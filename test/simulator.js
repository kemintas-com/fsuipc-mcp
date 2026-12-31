import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocketServer } from 'ws';
import { live } from '../src/offsets.js';
import { connect, endpoint } from '../src/config.js';

export function prepared() {
  const raw={...data(),engine_count:4,engine_type:1,selector_count:2,ap_available:1,new_fuel_system:1,
    station_count:61,pushback_command:0,altitude_slot:1,heading_slot:1,speed_slot:1,baro2_hpa:16000,slot3_altitude_ft:65536000,
    on_ground:1,parking_brake:32767,gs_kt:0,engine_1_combustion:0,engine_2_combustion:0};
  for (const f of live) {
    if (f.type==='bits') raw[f.name]=Object.fromEntries(Array.from({length:f.size*8},(_,i)=>[i,i===f.size*8-1]));
    if (f.type==='string') raw[f.name]='X'.repeat(f.size);
    if (/^com[12].*hz$/.test(f.name)) raw[f.name]=120000000;
    if (f.name.endsWith('_khz')) raw[f.name]=0x1350;
  }
  return raw;
}
export function data() {
  return {...Object.fromEntries(live.map(f=>[f.name,0])),camera:2,aircraft:'SYNTHETIC-TEST',
    lights:Object.fromEntries(Array.from({length:16},(_,i)=>[i,i===15 || i===1])),
    engine_count:2,engine_1_n1_pct:57.5,engine_2_n2_pct:64.8,engine_1_flow_lb_h:2500,
    flap_max_index:4,weight_lb:43567,altitude_ft:199753728,heading_deg:16384,vertical_fpm:-500,
    oat_c:-512,baro_hpa:16208,gs_kt:65536,gear_down:16383};
}
export async function simulator(t) {
  const server=new WebSocketServer({host:'localhost',port:0,path:'/fsuipc/'});
  await once(server,'listening');
  const port=String(server.address().port);
  const f={port,values:data(),writes:[],commands:[],mode:'',tick:0,maxDeclare:0,reads:0,bytes:0,
    connections:0,get active(){return server.clients.size;},
    open:()=>connect(endpoint({host:'localhost',port}))};
  t.after(()=>{
    for (const client of server.clients) client.terminate();
    return new Promise(resolve=>server.close(resolve));
  });
  server.on('connection',ws=>{
    assert.equal(ws.protocol,'fsuipc');
    f.connections++;
    f.socket=ws;
    const declared=new Map();
    const snapshot=name=>Object.fromEntries(declared.get(name).map(({name:k})=>
      [k,k==='tick'?++f.tick:f.values[k]]));
    let changed=false;
    ws.on('error',()=>{});
    ws.on('message',bytes=>{
      const {command,name,interval,changesOnly,offsets}=JSON.parse(bytes);
      f.commands.push(command); f.bytes+=bytes.length;
      const r={command,name,success:true};
      if (command==='about.read') r.data={isConnectionOpen:true,isConnectedToWideClient:false,
        flightSim:f.mode==='wrong'?'FSX':changed && f.mode==='simSwap'?'MSFS2020':f.sim??'MSFS2024'};
      else if (command==='offsets.declare') {
        assert.ok(bytes.length<1024);
        f.maxDeclare=Math.max(f.maxDeclare,bytes.length);
        declared.set(name,offsets);
        if (f.mode==='denied') r.success=false;
      } else if (command==='offsets.read') {
        assert.equal(interval,0);
        assert.equal(changesOnly,false);
        f.reads++;
        r.data=snapshot(name);
        if (f.mode==='midSwap' && name==='ownship1') r.data.aircraft_change++;
        if (f.mode==='partial' && name==='ownship1') { r.success=false; delete r.data; }
        if (f.mode==='bitCollision' && changed) r.data.point_open_mask[7]=false;
        if (f.mode==='swap' && changed) r.data.aircraft='OTHER';
        if (f.mode==='paused' && changed) r.data.pause_mask=1;
        if (f.mode==='reverted' && changed) r.data.lights[2]=false;
        if (f.mode==='conflict' && changed) r.data.lights[15]=false;
        if (f.mode==='missing' && changed) delete r.data.lights;
        if (f.mode==='badTick' && changed) r.data.tick=-1;
        if (f.mode==='readError' && changed) r.errorMessage='synthetic error';
        if (f.mode==='timeout' && changed) return;
        if (f.mode==='malformed') return ws.send('{');
        if (f.mode==='mismatch') r.name='other';
      } else {
        assert.equal(command,'offsets.write');
        assert.equal(changesOnly,false);
        assert.equal(offsets.length,1);
        const [{name:k,value}]=offsets;
        assert.ok(declared.get(name).some(v=>v.name===k));
        f.writes.push(offsets);
        changed=true;
        if (f.mode==='disconnect') return ws.terminate();
        if (f.mode==='ackTimeout') return;
        if (f.mode==='reject') return ws.send(JSON.stringify({...r,success:false,errorCode:'FSUIPCError'}));
        if (f.mode!=='ignored') {
          if (Array.isArray(value)) {
            assert.equal(value.length,1);
            const [{bit,value:next}]=value;
            assert.equal(typeof next,'boolean');
            f.values[k][bit]=next;
          } else f.values[k]=k==='slot3_altitude_ft'?value*65536:value;
        }
        if (k==='pushback_command') f.values.pushback_state=value;
        // The server answers a successful offsets.write with the group's current offsets.read.
        r.command='offsets.read';
        r.data=snapshot(name);
        if (f.mode==='ackConflict') r.data.lights={...r.data.lights,15:false};
        if (f.mode==='ackSwap') r.data.aircraft='OTHER';
        if (f.mode==='ackPaused') r.data.pause_mask=1;
        if (f.mode==='ackMissing') delete r.data.lights;
        if (f.mode==='ackInvalid') r.data.lights={2:true};
        if (f.mode==='ackArray') r.data=[];
        if (f.mode==='ackFalse') r.success=false;
        if (f.mode==='ackError') r.errorCode='FSUIPCError';
        if (f.mode==='ackName') r.name='other';
        if (f.mode==='ackLegacy') r.command='offsets.write';
        if (f.mode==='ackOther') r.command='about.read';
        if (f.mode==='ackBinary') return ws.send(Buffer.from(JSON.stringify(r)));
        if (f.mode==='ackDuplicate') ws.send(JSON.stringify(r));
      }
      const text=JSON.stringify(r);
      f.bytes+=Buffer.byteLength(text);
      if (f.delay) setTimeout(()=>ws.send(text),f.delay);
      else ws.send(text);
    });
  });
  return f;
}
