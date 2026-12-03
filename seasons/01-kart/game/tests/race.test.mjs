import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier2d-deterministic-compat';
import {getTrack,tracks,gridPose,gateCross,sample} from '../src/track.mjs';
import {createRace} from '../src/race.mjs';
import {digest,stateBytes,quantize,pack,compareResult,timeoutTicksFor,stationScore} from '../src/race-state.mjs';
import {verifyReplay,createPlayback} from '../src/replay.mjs';

const neutral={steer:0,throttle:0,brake:0},gas={...neutral,throttle:1};

test('seven baked maps, finite gates, negative-only approach and quantization',()=>{
  assert.deepEqual(tracks.map(t=>t.gate_list.length),[30,25,24,75,28,38,30]);
  assert.deepEqual(tracks.map(t=>t.ribbon.length),[1220,1015,977,3026,1138,1524,1205]);
  for(const t of tracks) {
    const gate=t.gate_list[0], [s,x,y,tx,ty,width]=t.ribbon[0];
    assert.equal(s,0);
    const point=(d,l=0)=>({x:x+d*tx-l*ty,y:y+d*ty+l*tx});
    assert.equal(gateCross(t,gate,point(0),point(1),false),null);
    assert.equal(gateCross(t,gate,point(1),point(-1),false),null);
    assert.equal(gateCross(t,gate,point(-1,width),point(1,width),true),null);
    assert.equal(gateCross(t,gate,point(-1),point(3),true),.25);
    assert.equal(gateCross(t,gate,point(0),point(1),true),0);
    for(const gate of t.gate_list) assert.equal(t.ribbon[gate.ribbon_index][0],gate.s_m);
    assert.ok(Math.abs(gridPose(t,'left').x-x+3)<2e-6);
  }
  assert.deepEqual(quantize({steer:-.0005,throttle:1,brake:.0005}),[-1,0,1,0]);
  assert.equal(quantize({steer:NaN,throttle:1,brake:0}),null);
});

test('hold for recovery, restore an archived mid-race checkpoint, and replay exogenous faults',async()=>{
  const race=await createRace();
  let playback;
  try {
    for(let i=0;i<700;i++){
      if(i===120) race.requestReset('left');
      if(i===698) race.requestReset('right');
      race.step([gas,gas]);
    }
    race.fault('left','fixture-stop',true);
    race.fault('right','fixture-stop',true);
    race.step();
    const heat=race.heat();
    const reset=heat.events.find(e=>e.type==='reset-land');
    assert.equal(reset.tick,180);
    const request=heat.events.find(e=>e.type==='reset-request');
    assert.ok(reset.payload.progressMm<=request.payload.progressMm);
    assert.equal(heat.result.reason,'double-forfeit');
    assert.deepEqual(await verifyReplay(heat),{ok:true,ticks:701});
    playback=await createPlayback(heat);await playback.seek(562);
    while(!playback.race.done) playback.step();
    assert.equal(playback.race.heat().checkpoints.at(-1).worldHash,heat.checkpoints.at(-1).worldHash);
    heat.result.winner='left';
    await assert.rejects(verifyReplay(heat),/赛果/);
    heat.checkpoints[0].worldHash='bad';
    await assert.rejects(createPlayback(heat),/检查点/);
  } finally {playback?.dispose();race.dispose();}
});

test('in-track stalls are advisory; both seats need a full held press for each manual recovery',async()=>{
  const loadout={schemaVersion:2,gear:'long',upgrades:[]};
  const race=await createRace({slots:{left:{teamId:'human',controller:'human',loadout},right:{teamId:'bot',controller:'bot',loadout}}});
  let playback;
  try {
    const requests=()=>race.events.filter(e=>e.type==='reset-request');
    const observations=new Map();
    const seats=['left','right'];
    const observed=()=>seats.map(slot=>race.observe(slot).self);
    // A 57-tick press is released; the new press straddles the tick-300 snapshot.
    for(let t=0;t<620;t++){
      const down=(t>=204 && t<261) || (t>=276 && t<543) || t>=546;
      const action={...neutral,reset:down};
      race.step([action,{...action,drift:down}]);
      if([180,181,261,264,300,335,336,396,540,546,606].includes(race.tick)) observations.set(race.tick,observed());
    }
    assert.deepEqual(observations.get(180).map(v=>v.stalled),[false,false]);
    for(const car of observations.get(181)) {assert.equal(car.stalled,true);assert.equal(car.phase,'grid');}
    for(const [tick,count] of [[261,57],[264,0],[300,24],[335,59],[540,60],[546,0]])
      assert.deepEqual(observations.get(tick).map(v=>v.resetHoldTicks),[count,count]);
    for(const car of observations.get(336)) {assert.equal(car.phase,'recovering');assert.equal(car.stalled,false);}
    for(const car of observations.get(396)) assert.equal(car.phase,'grid');
    assert.deepEqual(requests().map(e=>[e.tick,e.slot,e.payload.reason]),[
      [335,'left','manual'],[335,'right','manual'],[605,'left','manual'],[605,'right','manual']]);
    assert.deepEqual(race.events.filter(e=>e.type==='reset-land').map(e=>e.tick),[395,395]);
    race.fault('left','fixture',true);race.fault('right','fixture',true);race.step();
    const heat=race.heat();
    assert.deepEqual(heat.actions[300/3],[300,0,0,0,2,0,0,0,3]);
    assert.ok(heat.commands.every(c=>c.kind==='fault'));
    assert.deepEqual(await verifyReplay(heat),{ok:true,ticks:621});
    playback=await createPlayback(heat);
    for(const [tick,cars] of observations){
      await playback.seek(tick);
      assert.deepEqual(seats.map(slot=>playback.race.observe(slot).self),cars);
    }
    const cp=heat.checkpoints.find(c=>c.tick===300);
    delete cp.app.state[0].resetHoldTicks;cp.appHash=digest(stateBytes(cp.app));
    await assert.rejects(createPlayback(heat),/主动复位状态/);
  } finally {playback?.dispose();race.dispose();}
});

test('two consecutive out-of-bounds physics ticks still recover an idle kart',async()=>{
  const race=await createRace();
  let world;
  try {
    for(const seat of ['left','right'])race.fault(seat,'fixture',true);
    race.step();
    const heat=race.heat(),cp=heat.checkpoints[0];
    world=RAPIER.World.restoreSnapshot(race.diagnosticBytes().world);
    const bodies=[];
    world.forEachRigidBody(b=>{if(b.isDynamic())bodies.push(b);});
    for(const body of bodies)body.setEnabled(true);
    bodies[0].setTranslation({x:10000,y:10000},true);
    const bytes=world.takeSnapshot();
    cp.encoding='base64';cp.world=pack(bytes);cp.worldHash=digest(bytes);
    race.restore(cp,heat);
    race.step([neutral,neutral]);assert.equal(race.observe('left').self.phase,'grid');
    race.step();assert.equal(race.observe('left').self.phase,'recovering');
    assert.equal(race.events.find(e=>e.type==='reset-request').payload.reason,'outside');
    for(let t=0;t<60;t++)race.step([neutral,neutral]);
    assert.equal(race.observe('left').self.phase,'grid');
    assert.deepEqual(race.events.filter(e=>e.type==='reset-land').map(e=>e.tick),[61]);
  } finally {world?.free();race.dispose();}
});

// Set up the penultimate physical frame with legal progress and a short remaining
// distance to the finish. Production code still owns both the sweep and all verdicts.
async function finishFixture(distances,missingGate=false) {
  const race=await createRace();
  race.fault('left','fixture',true);race.fault('right','fixture',true);race.step();
  const {checkpoints:[cp]}=race.heat(), t=race.track, N=t.gate_list.length;
  const {world}=race.diagnosticBytes();
  const fixtureWorld=RAPIER.World.restoreSnapshot(world);
  const bodies=[];
  fixtureWorld.forEachRigidBody(b=>{if(b.isDynamic()) bodies.push(b);});
  for(const [i,distance] of distances.entries()){
    const p=gridPose(t,i?'right':'left');
    const start=sample(t,0);
    bodies[i].setEnabled(true);
    bodies[i].setTranslation({x:start.x-distance,y:p.y},true);
    bodies[i].setLinvel({x:12,y:0},true);
    const g=missingGate && i===0?3*N-2:3*N-1;
    Object.assign(cp.app.state[i],{phase:'racing',absoluteGate:g,gateStack:Array.from({length:g+1},(_,j)=>j*1000000),
      completedLaps:2,lastGateTimeQ:g*1000000,nextGate:(g+1)%N,negative:true,s:t.length-distance,
      index:sample(t,-distance).index,progressMm:Math.round((3*t.length-distance)*1000)});
  }
  cp.tick=cp.app.tick=race.timeoutTicks-1;
  const bytes=fixtureWorld.takeSnapshot();
  cp.encoding='base64';cp.world=pack(bytes);cp.worldHash=digest(bytes);cp.appHash=digest(stateBytes(cp.app));
  race.restore(cp,{actions:[],events:[],commands:[],checkpoints:[cp]});
  race.step();
  const output=race.result;
  race.dispose();fixtureWorld.free();return output;
}
test('fourth G00 on the final grand-circuit tick precedes timeout, fractional finish times and ties',async()=>{
  let v=await finishFixture([.04,.08]);
  assert.equal(v.left.completedLaps,3);assert.equal(v.right.status,'FINISHED');
  assert.equal(v.winner,'left');assert.ok(v.left.finishTimeQ<v.right.finishTimeQ);
  v=await finishFixture([.07,.07]);
  assert.equal(v.reason,'tie');assert.equal(v.left.finishTimeQ,v.right.finishTimeQ);
  v=await finishFixture([.07,.5]);
  assert.equal(v.left.status,'FINISHED');assert.equal(v.right.status,'TIMEOUT');assert.equal(v.reason,'status');
  v=await finishFixture([.04,.5],true);
  assert.equal(v.left.status,'TIMEOUT');assert.equal(v.left.completedLaps,2);assert.equal(v.right.status,'TIMEOUT');
});
test('last-gate time breaks a timeout tie; an untouched grid uses the deadline',()=>{
  const a={status:'TIMEOUT',progressMm:0,lastGateTimeQ:null};
  assert.equal(compareResult(a,{...a,lastGateTimeQ:17}).winner,'right');
  assert.equal(compareResult(a,{...a}).reason,'tie');
});
test('deadline and missing-gate sentinel follow the length of each track and heat',()=>{
  for(const track of tracks) assert.equal(timeoutTicksFor(track),60*Math.max(150,Math.ceil(.3*track.length)));
  const limit=timeoutTicksFor(getTrack('grand-circuit'));
  const empty={status:'TIMEOUT',progressMm:1,lastGateTimeQ:null,finishTimeQ:null};
  const late={...empty,lastGateTimeQ:10_000_000_000};
  assert.equal(compareResult(late,empty,limit).winner,'left');
  const tie={winner:null,reason:'tie',left:empty,right:empty};
  const result={winner:null,reason:'tie',left:late,right:empty};
  assert.deepEqual(stationScore([{timeoutTicks:limit,result},{timeoutTicks:limit,result:tie}]),[1,0]);
});
test('the third invalid decision before the grand-circuit deadline forfeits the driver; re-simulation agrees',async()=>{
  const r=await createRace();
  try{
    while(!r.done){
      if([0,3,r.timeoutTicks-3].includes(r.tick)) r.fault('left','invalid decision');
      r.step([neutral,neutral]);
    }
    const h=r.heat();assert.equal(h.ticks,26820);assert.equal(h.timeoutTicks,r.timeoutTicks);
    assert.equal(h.result.left.status,'FORFEIT');assert.equal(h.result.right.status,'TIMEOUT');
    assert.equal(h.events.find(e=>e.type==='forfeit').tick,r.timeoutTicks-3);
    assert.equal(h.result.left.faultCount,3);assert.equal(h.result.winner,'right');
    assert.ok((await verifyReplay(h)).ok);
  } finally {r.dispose();}
});

test('v6 records both drift buttons independently and rejects malformed and old tapes',async()=>{
  assert.deepEqual(quantize({...gas,drift:true}),[0,1000,0,1]);
  assert.deepEqual(quantize(gas),[0,1000,0,0]);
  assert.deepEqual(quantize({...gas,drift:undefined}),[0,1000,0,0]);
  for(const field of ['drift','reset']) for(const value of [0,1,null,'true',{}])
    assert.equal(quantize({...gas,[field]:value}),null);
  assert.deepEqual(quantize({...gas,reset:true}),[0,1000,0,2]);
  assert.deepEqual(quantize({...gas,drift:true,reset:true}),[0,1000,0,3]);
  await assert.rejects(createPlayback({schemaVersion:1}),/v1 回放/);
  const race=await createRace();
  try {
    assert.equal(race.info('right').schemaVersion,6);
    for(let tick=0;tick<6;tick++){
      const left=tick===0, right=tick===3;
      race.step([{...gas,drift:left},{...gas,drift:right}]);
    }
    race.fault('left','test',true);race.fault('right','test',true);race.step();
    const h=race.heat();
    assert.equal(h.schemaVersion,6);
    await assert.rejects(createPlayback({...h,schemaVersion:5}),/v5 回放请打开 V5/);
    await assert.rejects(createPlayback({...h,timeoutTicks:9000}),/赛道超时/);
    await assert.rejects(createPlayback({...h,schemaVersion:2}),/v2 回放请打开 V2/);
    await assert.rejects(createPlayback({...h,schemaVersion:4}),/v4 回放请打开 V4/);
    await assert.rejects(createPlayback({...h,schemaVersion:3}),/v3 回放请打开 V3/);
    assert.deepEqual(h.actions[0],[0,0,1000,0,1,0,1000,0,0]);
    assert.deepEqual(h.actions[1],[3,0,1000,0,0,0,1000,0,1]);
    assert.deepEqual(h.actions.at(-1),[6,0,0,0,0,0,0,0,0]);
    assert.ok((await verifyReplay(h)).ok);
    const incompatible=structuredClone(h);incompatible.actions[0].splice(4,1);incompatible.actions[0].pop();
    await assert.rejects(createPlayback(incompatible),/动作带格式/);
    for(const value of [-1,4,true]){
      h.actions[1][8]=value;await assert.rejects(createPlayback(h),/动作带无效/);
    }
  } finally {race.dispose();}
});
test('a checkpoint mid-drift resumes with matching forces, controls and reset events',async()=>{
  const race=await createRace({trackId:'braking-funnel'});
  let replay;
  try {
    const observations=[];
    for(let tick=0;tick<390;tick++){
      if(tick===309) race.requestReset('left');
      race.step([tick>=285 && tick<309?{...gas,steer:-.8,drift:true}:gas,gas]);
      const observed=race.observe('left').self;
      if(tick>=298 && tick<=310) observations.push(structuredClone(observed));
    }
    const left=race.observe('left').self;
    assert.equal(left.driftPhase,'grip');assert.equal(left.driftDirection,0);
    race.fault('left','test-end',true);race.fault('right','test-end',true);race.step();
    const h=race.heat(), cp=h.checkpoints.find(c=>c.tick===300);
    assert.equal(observations[1].driftPhase,'drift');
    assert.ok(observations[1].driftBlend>0);
    assert.equal(typeof observations[1].slipAngle,'number');
    const granted=h.events.find(e=>e.type==='reset-land' && e.slot==='left');
    assert.equal(granted.tick,369);
    assert.ok(h.events.some(e=>e.type==='drift-phase' && e.slot==='left' && e.payload.to==='drift'));
    assert.ok((await verifyReplay(h)).ok);
    replay=await createPlayback(h);await replay.seek(300);
    assert.deepEqual(replay.race.observe('left').self,observations[1]);
    for(let tick=300;tick<311;tick++){
      replay.step();assert.deepEqual(replay.race.observe('left').self,observations[tick-298]);
    }
    while(!replay.race.done) replay.step();
    const end=replay.race.heat().checkpoints.at(-1);
    assert.equal(end.worldHash,h.checkpoints.at(-1).worldHash);assert.equal(end.appHash,h.checkpoints.at(-1).appHash);
    delete cp.app.driftStates;cp.appHash=digest(stateBytes(cp.app));
    await assert.rejects(createPlayback(h),/漂移状态/);
  } finally {replay?.dispose();race.dispose();}
});

test('v6 restores the reverse shift delay and moving reverse gear on both seats using the original nine inputs',async()=>{
  const loadout={schemaVersion:1,gear:'long',upgrades:[]};
  const race=await createRace({slots:{left:{teamId:'human',controller:'human',loadout},right:{teamId:'bot',controller:'bot',loadout}}});
  const brake={...neutral,brake:1};
  const observed=new Map();
  let playback;
  try {
    for(let i=0;i<720;i++){
      if(i===650)race.requestReset('left');
      const action=i<285?neutral:i<630?brake:i<645?neutral:gas;
      race.step([action,action]);
      if([300,305,306,600,636,649,651,711].includes(race.tick)) {
        observed.set(race.tick,[race.observe('left').self,race.observe('right').self]);
      }
    }
    race.fault('left','done',true);race.fault('right','done',true);race.step();
    const heat=race.heat();
    for(const car of observed.get(300)) assert.equal(car.reverseHoldTicks,15);
    for(const car of observed.get(305)) assert.equal(car.driveGear,'forward');
    for(const car of observed.get(306)) assert.equal(car.driveGear,'reverse');
    for(const car of observed.get(600)) {
      assert.equal(car.driveGear,'reverse');
      assert.ok(car.signedSpeedMps < -2.99 && car.signedSpeedMps > -3.01);
      assert.equal(car.nextGate,0);
      assert.equal(car.wrongWay,true);
      assert.equal(car.slipstreamCharge,0);assert.equal(car.miniBoostCharge,0);
    }
    assert.equal(observed.get(649)[0].driveGear,'forward');
    assert.equal(observed.get(651)[0].phase,'recovering');
    assert.equal(observed.get(711)[0].reverseHoldTicks,0);
    assert.ok(heat.actions.every(row=>row.length===9));
    assert.deepEqual(heat.actions[300/3],[300,0,0,1000,0,0,0,1000,0]);
    assert.ok(heat.events.some(e=>e.type==='gear-change'&&e.payload.to==='reverse'));
    assert.deepEqual(await verifyReplay(heat),{ok:true,ticks:721});
    playback=await createPlayback(heat);
    for(const [tick,cars] of observed) {
      await playback.seek(tick);
      assert.deepEqual(playback.race.observe('left').self,cars[0]);
      assert.deepEqual(playback.race.observe('right').self,cars[1]);
    }
    const cp=heat.checkpoints[1];
    delete cp.app.driveStates;
    cp.appHash=digest(stateBytes(cp.app));
    await assert.rejects(createPlayback(heat),/挡位状态/);
  } finally {playback?.dispose();race.dispose();}
});

test('each heat freezes explicit mode flags; replay rejects swapped or incomplete flags',async()=>{
  const hashes=new Set();
  for(const slipstream of [false,true]) for(const miniTurbo of [false,true]){
    const rules={slipstream,miniTurbo},race=await createRace({rules});
    try{
      const stored={slipstream,miniTurbo};
      rules.slipstream=!slipstream;
      assert.deepEqual(race.rules,stored);
      assert.deepEqual(race.info('left').rules,stored);
      assert.ok(Object.isFrozen(race.rules));
      hashes.add(digest(race.diagnosticBytes().app));
      for(let i=0;i<6;i++)race.step([gas,gas]);
      race.fault('left','end',true);race.fault('right','end',true);race.step();
      const h=race.heat();
      assert.deepEqual(h.rules,stored);
      assert.ok(h.checkpoints.every(c=>c.app.rules.miniTurbo===miniTurbo&&c.app.rules.slipstream===slipstream));
      assert.ok((await verifyReplay(h)).ok);
      const view=race.observe('left').self;
      for(const skill of ['slipstream','miniBoost']) {
        assert.equal(view[skill+'Phase'],'idle');
        assert.equal(view[skill+'Charge'],0);
        assert.equal(view[skill+'Ticks'],0);
      }
      await assert.rejects(createPlayback({...h,rules:{...h.rules,slipstream:!slipstream}}),/规则不一致/);
      await assert.rejects(createPlayback({...h,rules:{}}),/完整比赛规则/);
      const playback=await createPlayback(h);
      try{await playback.seek(5);assert.deepEqual(playback.race.rules,stored);}finally{playback.dispose();}
      delete h.checkpoints[0].app.mechanicStates;
      await assert.rejects(createPlayback(h),/尾流或小喷状态/);
    }finally{race.dispose();}
  }
  assert.equal(hashes.size,4);
  const def=await createRace();
  try {assert.deepEqual(def.rules,{slipstream:true,miniTurbo:true});}finally{def.dispose();}
  const partial=await createRace({rules:{miniTurbo:false}});
  try {assert.deepEqual(partial.rules,{slipstream:true,miniTurbo:false});}finally{partial.dispose();}
  for(const rules of [null,42,[],{typo:true},{miniTurbo:1},{slipstream:'off'}]){
    await assert.rejects(createRace({rules}),/规则/);
  }
});

test('a saved full wake charge survives seek, gives the exit impulse, and resets cleanly',async()=>{
  const enabled=await createRace({trackId:'braking-funnel',rules:{miniTurbo:false}}),disabled=await createRace({trackId:'braking-funnel',rules:{miniTurbo:false,slipstream:false}});
  let playback;
  try {
    let ready,boost,reset;
    for(let i=0;i<450;i++){
      const car=enabled.observe('left').self, lane=i<135?1.5:i<301?-1.5:.7;
      const steer=Math.max(-.35,Math.min(.35,(lane-car.y)*.20-car.heading*2-car.vy*.16));
      const pair=[i<15?neutral:{...gas,steer},gas];
      if(i===376){enabled.requestReset('left');disabled.requestReset('left');}
      enabled.step(pair);disabled.step(pair);
      if(i===299)ready=enabled.observe('left').self;
      if(i===357){
        boost=enabled.observe('left').self;
        const off=disabled.observe('left').self;
        assert.ok(boost.vx>off.vx,'same held throttle accelerates under the boost');
        assert.equal(off.slipstreamPhase,'idle');
      }
      if(i===376)reset=enabled.observe('left').self;
    }
    assert.equal(ready.slipstreamPhase,'ready');assert.equal(ready.slipstreamCharge,1);
    assert.equal(boost.slipstreamPhase,'boost');assert.ok(boost.slipstreamTicks>0);
    assert.equal(reset.phase,'recovering');assert.equal(reset.slipstreamPhase,'idle');
    for(const race of [enabled,disabled]){race.fault('left','fixture',true);race.fault('right','fixture',true);race.step();}
    const on=enabled.heat(),off=disabled.heat();
    assert.deepEqual(on.actions,off.actions);
    assert.ok(on.events.some(e=>e.type==='slipstream-phase'&&e.payload.to==='boost'));
    assert.ok(!off.events.some(e=>e.type==='slipstream-phase'));
    assert.ok((await verifyReplay(on)).ok);assert.ok((await verifyReplay(off)).ok);
    playback=await createPlayback(on);
    for(const [target,expected] of [[300,ready],[358,boost],[377,reset]]){
      await playback.seek(target);
      assert.deepEqual(playback.race.observe('left').self,expected);
    }
    while(!playback.race.done) playback.step();
    assert.equal(playback.race.heat().checkpoints.at(-1).appHash,on.checkpoints.at(-1).appHash);
  } finally {playback?.dispose();enabled.dispose();disabled.dispose();}
});

test('a rear-end decision on tick 297 survives checkpoint restore, including roles and throttle cut',async()=>{
  const race=await createRace({trackId:'grand-circuit'});
  let player;
  try {
    const observed=new Map();
    for(let t=0;t<360;t++){
      const follower=race.observe('right').self;
      const steer=Math.max(-.45,Math.min(.45,(1.5-follower.y)*.20-follower.heading*2-follower.vy*.16));
      race.step([t<210?gas:{...neutral,brake:.65},t<30?neutral:{...gas,steer}]);
      if([300,312,334].includes(race.tick)) observed.set(race.tick,race.observe('right').self);
    }
    race.fault('left','fixture',true);race.fault('right','fixture',true);race.step();
    const heat=race.heat(),checkpoint=heat.checkpoints.find(c=>c.tick===300);
    assert.equal(checkpoint.app.contactState.rammer,1);
    assert.ok(checkpoint.app.contactState.cut[1]>0);
    const impact=heat.events.filter(e=>e.type==='impact' && e.tick===297);
    assert.deepEqual(impact.map(e=>[e.slot,e.payload.role]),[['left','victim'],['right','rammer']]);
    assert.deepEqual(await verifyReplay(heat),{ok:true,ticks:361});
    player=await createPlayback(heat);
    for(const [tick,state] of observed) {
      await player.seek(tick);assert.deepEqual(player.race.observe('right').self,state);
    }
    delete checkpoint.app.contactState;
    checkpoint.appHash=digest(stateBytes(checkpoint.app));
    await assert.rejects(createPlayback(heat),/追尾或断油/);
  } finally {race.dispose();player?.dispose();}
});

test('only the explicitly constructed bench control can suppress mini propulsion',async()=>{
  for(const bench of [false,true]){
    const race=await createRace({noBoost:true},{noBoost:bench});
    try{
      race.fault('left','fixture',true);race.fault('right','fixture',true);race.step();
      if(bench) assert.throws(()=>race.heat(),/零助推对照/);
      else assert.deepEqual(await verifyReplay({...race.heat(),noBoost:true}),{ok:true,ticks:1});
    }finally{race.dispose();}
  }
});
