import assert from 'node:assert/strict';
import test from 'node:test';
import {raceConditions} from '../src/race-conditions.mjs';
import {createRace} from '../src/race.mjs';
import {createPhysics} from '../src/physics.mjs';
import {createPlayback, verifyReplay} from '../src/replay.mjs';
import {gridPose} from '../src/track.mjs';

const idle = {steer:0, throttle:0, brake:0};
const left = {teamId:'left', controller:'bot', loadout:{schemaVersion:2, gear:'long', upgrades:['grip']}};

test('zero is a control and all uint32 seeds use the published cross-host mapping', () => {
  assert.deepEqual(raceConditions(0), {gripScale:1, gridOffsetM:0});
  assert.deepEqual(raceConditions(7), {gripScale:0.9820276022469625, gridOffsetM:1.1138969892635942});
  assert.deepEqual(raceConditions(0xffffffff), {gripScale:0.9953655500989407, gridOffsetM:1.4760126657783985});
  for (const invalid of [-1, 1.5, 2**32, NaN, '1', undefined]) assert.throws(() => raceConditions(invalid), /uint32/);
});

test('both drivers see their scaled grip, and reset before the first gate returns to the seeded grid', async t => {
  const race = await createRace({seed:7, slots:{left, right:{teamId:'right', controller:'bot'}}});
  t.after(() => race.dispose());
  const starting = {};
  for (const slot of ['left','right']) {
    const info = race.info(slot);
    assert.deepEqual(info.conditions, raceConditions(7));
    assert.equal(info.spec.gripAccel, (slot === 'left' ? 11 : 10) * info.conditions.gripScale);
    const car = race.observe(slot).self;
    const normal = gridPose(race.track, slot);
    assert.ok(Math.abs(normal.s - car.s - info.conditions.gridOffsetM) < 1e-8);
    const expected = gridPose(race.track, slot, 'main', info.conditions.gridOffsetM);
    assert.equal(car.x, Math.fround(expected.x));
    assert.equal(car.y, Math.fround(expected.y));
    starting[slot] = car;
    info.conditions.gripScale = 100;
    assert.deepEqual(race.info(slot).conditions, raceConditions(7));
    race.requestReset(slot);
  }
  for (let tick=0; tick<=60; tick++) race.step([idle,idle]);
  for (const slot of ['left','right']) {
    const land = race.events.find(e => e.type === 'reset-land' && e.slot === slot);
    assert.equal(land.tick, 60);
    assert.equal(Math.fround(land.payload.x), starting[slot].x);
    assert.equal(Math.fround(land.payload.y), starting[slot].y);
    assert.equal(land.payload.progressMm, starting[slot].progressMm);
  }
});

test('the tire solver actually applies the declared grip to the recorded trajectory', async t => {
  const race = await createRace({seed:7, slots:{left}, rules:{miniTurbo:false,slipstream:false}});
  t.after(() => race.dispose());
  const poses = [gridPose(race.track,'left','main',race.conditions.gridOffsetM)];
  const scaled = createPhysics(race.track, poses, [left.loadout], {...race.rules, gripScale:race.conditions.gripScale});
  const control = createPhysics(race.track, poses, [left.loadout], {...race.rules, gripScale:1});
  t.after(() => {scaled.free(); control.free();});
  for (let tick=0; tick<180; tick++) {
    const action = {steer:tick<126?0:0.4, throttle:1, brake:0, drift:false};
    race.step([action]);
    scaled.step([action]);
    control.step([action]);
  }
  const car = race.observe('left').self, reference = scaled.read()[0], baseline = control.read()[0];
  assert.deepEqual([car.x, car.y, car.vx, car.vy], [reference.x, reference.y, reference.vx, reference.vy]);
  assert.ok(Math.hypot(car.vx-baseline.vx, car.vy-baseline.vy) > 0.001);
});

test('seeded replay restores its own conditions and rejects conflicting recording or checkpoint metadata', async t => {
  const race = await createRace({seed:7,slots:{left}});
  t.after(() => race.dispose());
  for (let tick=0; tick<327; tick++) race.step([idle]);
  race.fault('left','end-fixture',true);
  race.step();
  const heat = race.heat();
  assert.deepEqual(heat.conditions, raceConditions(7));
  assert.deepEqual(await verifyReplay(heat), {ok:true,ticks:328});
  const playback = await createPlayback(heat);
  t.after(() => playback.dispose());
  await playback.seek(312);
  assert.deepEqual(playback.race.info('left').conditions, heat.conditions);
  for (const changed of [{...heat, seed:5}, {...heat, conditions:undefined},
                          {...heat, conditions:{...heat.conditions, gridOffsetM:0}}]) {
    await assert.rejects(createPlayback(changed), /路况/);
  }
  const target = await createRace({seed:5,slots:{left}});
  t.after(() => target.dispose());
  assert.throws(() => target.restore(heat.checkpoints[0],heat), /路况/);
  const edited = structuredClone(heat);
  edited.checkpoints[1].app.conditions.gripScale = 1;
  await assert.rejects(createPlayback(edited), /路况/);
});
