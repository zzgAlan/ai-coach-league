import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {newQuickJSWASMModuleFromVariant} from 'quickjs-emscripten-core';
import variant from '@jitl/quickjs-wasmfile-release-sync';
import {makeDriver} from '../src/bot-vm.js';
import {createRace} from '../src/race.mjs';
import {getTrack,offsetPose,tracks} from '../src/track.mjs';
import {practiceCourse} from '../src/practice-course.mjs';
import {loadSparring} from '../cli/sparring.mjs';

const engine = newQuickJSWASMModuleFromVariant(variant);
const raceRules = {slipstream:true,miniTurbo:true};
async function fixture(trackId,tier) {
  const {team,loadout,source} = loadSparring(tier,trackId);
  const race = await createRace({trackId,seed:0,rules:raceRules,slots:{
    left:{teamId:team.teamId,loadout}, right:{teamId:'other',loadout},
  }});
  let vm;
  try {
    vm = makeDriver(await engine,source,race.info('left'));
    const obs = race.observe('left');
    function car(state,s,lateralM,speed) {
      const pose = offsetPose(getTrack(trackId),s,lateralM);
      return {...state, s, lateralM, progressMm:Math.round(1000*s), x:pose.x, y:pose.y, phase:'racing',
        heading:Math.atan2(pose.ty,pose.tx), vx:speed*pose.tx,vy:speed*pose.ty,yawRate:0};
    }
    return {car,obs,decide:vm.decide,close() {vm.close();race.dispose();}};
  } catch (error) {vm?.close();race.dispose();throw error;}
}

test('three packaged drivers load for every published ribbon, including local practice',async () => {
  const weak = await readFile(new URL('../sparring/standard/driver.mjs',import.meta.url),'utf8');
  practiceCourse();
  for (const track of tracks) {
    assert.equal(loadSparring('weak',track.id).source,weak);
    for (const tier of ['weak','mid','strong']) {
      const {source,team} = loadSparring(tier,track.id);
      assert.equal(team.teamId,'sparring:'+tier);
      assert.ok(Buffer.byteLength(source) < 256*1024);
      const f = await fixture(track.id,tier);
      try { assert.ok(Number.isFinite(f.decide(f.obs).steer)); } finally {f.close();}
    }
  }
  assert.throws(() => loadSparring('strong','invalid'), /赛道/);
  assert.throws(() => loadSparring('toString','grand-circuit'), /陪练档位/);
});

test('strong tucks in, pulls out when ready, and holds the passing side through overlap',async t => {
  const f = await fixture('grand-circuit','strong');
  try {
    const self = f.car(f.obs.self,30,0,20);
    const ahead = f.car(f.obs.other,37,-0.8,20);
    const charging = f.decide({...f.obs,tick:3,self:{...self,slipstreamPhase:'charging'},other:ahead});
    const ready = f.decide({...f.obs,tick:6,self:{...self,slipstreamPhase:'ready'},other:ahead});
    const alongside = f.decide({...f.obs,tick:9,self:{...self,slipstreamPhase:'boost'},other:f.car(ahead,30.5,-0.8,20)});
    assert.ok(charging.steer < -0.05 && ready.steer > 0.05 && alongside.steer > 0.05);
    assert.ok(ready.throttle >= 0.35 && alongside.throttle >= 0.35);
    t.diagnostic(JSON.stringify({charging,ready,alongside}));
  } finally {f.close();}
});

test('strong yields on a single-file approach; mid makes the same decision with or without traffic',async t => {
  for (const tier of ['mid','strong']) {
    const f = await fixture('braking-funnel',tier);
    try {
      const self = f.car(f.obs.self,310,0,12);
      const ahead = f.car(f.obs.other,313.5,0,10);
      const free = f.decide({...f.obs,tick:3,self,other:null});
      const traffic = f.decide({...f.obs,tick:6,self,other:ahead});
      t.diagnostic(JSON.stringify({tier,free,traffic}));
      if (tier === 'mid') assert.deepEqual(traffic,free);
      else {
        assert.ok(free.brake < 0.3 && free.throttle > 0.35);
        assert.equal(traffic.brake,1);
        assert.equal(traffic.throttle,0);
      }
    } finally {f.close();}
  }
});

test('strong stays on the braking line when a charged wake leads into a corner',async () => {
  const f = await fixture('grand-circuit','strong');
  try {
    const self = {...f.car(f.obs.self,141,0,27),slipstreamPhase:'ready'};
    const ahead = f.car(f.obs.other,147,-1,25);
    const free = f.decide({...f.obs,tick:3,self,other:null});
    const traffic = f.decide({...f.obs,tick:6,self,other:ahead});
    assert.deepEqual(traffic,free);
    assert.ok(traffic.brake > 0);
  } finally {f.close();}
});

test('stalled strong driver tries reverse and sustains a manual reset request if still stuck',async () => {
  const f = await fixture('grand-circuit','strong');
  try {
    const self = {...f.car(f.obs.self,30,0,0),stalled:true};
    for (let tick = 0; tick <= 252; tick += 3) {
      const a = f.decide({...f.obs,tick,self,other:null});
      if (tick < 72) assert.deepEqual([a.brake,a.throttle,a.reset],[1,0,false]);
      else if (tick < 192) assert.equal(a.reset,false);
      else assert.equal(a.reset,true);
    }
  } finally {f.close();}
});
