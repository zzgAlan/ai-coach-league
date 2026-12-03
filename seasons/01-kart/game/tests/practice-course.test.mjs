import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import RAPIER from '@dimforge/rapier2d-deterministic-compat';
import {createPhysics, initPhysics, vehicleSpec} from '../src/physics.mjs';
import {getTrack, sample} from '../src/track.mjs';
import {createRace} from '../src/race.mjs';
import {verifyReplay} from '../src/replay.mjs';
import {practiceCourse, practiceId, practiceHashes, exportLocalHeat, localPlaybackInput} from '../src/practice-course.mjs';
import release from '../src/data/version.json' with {type:'json'};

test('A practice matches the tested ribbon and physical wall clearance with the standard drift kit',async()=>{
  const official=getTrack('grand-circuit');
  const trial=practiceCourse();
  assert.equal(getTrack('grand-circuit'),official);
  assert.equal(getTrack(practiceId),trial);
  assert.equal(practiceCourse(),trial);
  // Independent digest of the complete V6.5 A-practice ribbon.
  assert.equal(createHash('sha256').update(JSON.stringify(trial.ribbon)).digest('hex'),
    '45158ae936e8da9fc11de11f9b4621754a628737f2bbf04b56c6c3bda2b8ceed');
  assert.equal(trial.gate_list,official.gate_list);
  assert.equal(trial.ribbon.filter((row,i)=>row!==official.ribbon[i]).length,154);
  assert.equal(vehicleSpec({schemaVersion:2,gear:'long',upgrades:['grip','driftkit']}).miniTiers[1].boost,65);
  await initPhysics();
  const sim=createPhysics(trial,[sample(trial,0)]);
  const world=RAPIER.World.restoreSnapshot(sim.snapshot());
  try{
    world.step();
    for(const [station,expectedWidth] of [[215,11.04],[241,9.686369],[250,9.42],[265.378171,8.4],[1185,7.8]]) {
      const p=sample(trial,station);
      for(const sign of [-1,1]) {
        const ray=new RAPIER.Ray({x:p.x,y:p.y},{x:-sign*p.ty,y:sign*p.tx});
        const hit=world.castRay(ray,10,true);
        assert.ok(hit && Math.abs(hit.timeOfImpact-expectedWidth/2)<.00005, 'A/C physical edge at '+station);
      }
    }
  }finally{world.free();sim.free();}
});

test('A practice recording pins the geometry for replay and rejects mismatched track identities',async()=>{
  practiceCourse();
  const race=await createRace({trackId:practiceId});
  try {
    race.fault('left','test finish',true);
    race.fault('right','test finish',true);
    race.step();
    const heat=exportLocalHeat(race.heat());
    assert.equal(heat.trackId,practiceId);
    assert.deepEqual(heat.hashes,practiceHashes);
    assert.equal((await verifyReplay(localPlaybackInput(heat))).ok,true);
    assert.throws(()=>localPlaybackInput({...heat,hashes:release}),/指纹/);
    await assert.rejects(verifyReplay(localPlaybackInput({...heat,trackId:'grand-circuit'})),/版本/);
    await assert.rejects(verifyReplay({...heat,trackId:'grand-circuit',hashes:release}),/检查点/);
  }finally{race.dispose();}
});

test('the standalone viewer accepts a current recording and rejects older judges', async () => {
  const {playLocalReplay} = await import('../src/local-replays.mjs');
  const race = await createRace({trackId: 'grand-circuit'});
  try {
    race.fault('left', 'test finish', true);
    race.fault('right', 'test finish', true);
    race.step();
    const heat = race.heat();
    const playback = await playLocalReplay(heat);
    try {
      playback.step();
      assert.deepEqual(playback.race.heat().result, heat.result);
    } finally {
      playback.dispose();
    }
    await assert.rejects(playLocalReplay({...heat, schemaVersion: 5}), /V6.7/);
    const hashes = {...heat.hashes, engineHash: '0'.repeat(64)};
    await assert.rejects(playLocalReplay({...heat, hashes}), /版本/);
  } finally {
    race.dispose();
  }
});
