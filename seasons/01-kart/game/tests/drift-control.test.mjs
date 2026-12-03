import assert from 'node:assert/strict'
import test from 'node:test'
import R from '@dimforge/rapier2d-deterministic-compat'
import {createPhysics, initPhysics, vehicleSpec} from '../src/physics.mjs'
import {humanSteering} from '../src/ui-driving.js'
import {getTrack, offsetPose} from '../src/track.mjs'

await initPhysics()
const degrees = radians => radians*180/Math.PI
const track = getTrack('braking-funnel')
const loadout = [{schemaVersion:1,gear:'long',upgrades:['grip','brakes']}]
const options = {slipstream:false,miniTurbo:false}
const empty = {ribbon:[],length:1}

function movingCar(course, pose, speed) {
  const sim = createPhysics(course,[pose],loadout,options)
  const world = R.World.restoreSnapshot(sim.snapshot())
  world.forEachRigidBody(body=>{
    if (body.isDynamic()) body.setLinvel({x:speed*pose.tx,y:speed*pose.ty},true)
  })
  sim.restore(world.takeSnapshot(),[0])
  world.free()
  return sim
}

test('countersteer and straight release arrest a growing slide in either direction',()=>{
  for (const side of [1,-1]) for (const counter of [true,false]) {
    const sim = movingCar(empty,{x:0,y:0,tx:1,ty:0},31.5)
    try {
      const entry = {steer:side,throttle:.4,brake:0,drift:true}
      for (let tick=0;tick<30;tick++) sim.step([entry])
      const initial = sim.read()[0]
      assert.ok(degrees(initial.slipAngle)*side>25 && degrees(initial.slipAngle)*side<32)
      assert.ok(initial.angvel*side>1.1)
      const action = {...entry,steer:counter?-side:0,drift:counter}
      let previousSteer = initial.steer
      const angles = []
      for (let tick=0;tick<90;tick++) {
        const event = sim.step([action])
        const car = sim.read()[0]
        assert.equal(event.wallImpact[0],null)
        assert.ok(Math.abs(car.steer-previousSteer)<=4/60+1e-6)
        previousSteer = car.steer
        angles.push(degrees(car.slipAngle)*side)
      }
      // The full opposite command should catch the original slide without
      // building a comparable slide the other way. The steering rack still slews.
      assert.ok(Math.max(...angles)<37)
      assert.ok(Math.min(...angles)>-15)
      assert.ok(Math.abs(angles[29])<27)
      // Holding Shift maintains a smaller sideways angle even with opposite lock.
      // Releasing Shift returns the kart to grip.
      if (counter) assert.ok(angles[89]>10 && angles[89]<19)
      else assert.ok(Math.abs(angles[89])<7)
      assert.equal(sim.read()[0].driftPhase,counter?'drift':'grip')
    } finally {sim.free()}
  }
})

const approaches = [
  {station:108, offset:.9, speed:34, direction:1, release:12, throttle:1, phase:'recover', minLossKmh:100, maxExitKmh:10, minYaw:8, maxYaw:65},
  {station:222, offset:0, speed:18, direction:-1, release:12, throttle:.35, phase:'grip', minLossKmh:50, maxExitKmh:6, minYaw:4, maxYaw:55},
]
test('naturally driven corner impacts lose speed and preserve only a bounded new wall spin',t=>{
  for (const a of approaches) {
    const sim = movingCar(track,offsetPose(track,a.station,a.offset),a.speed)
    let hit = null, yaw = 0, peak = 0, limited = false
    try {
      for (let tick=0;tick<145;tick++) {
        const prior = sim.read()[0]
        const action = {steer:tick<a.release?a.direction:1,throttle:a.throttle,brake:0,drift:tick<a.release}
        const event = sim.step([action]),car = sim.read()[0],response = event.wallImpact[0]
        if (response) {
          limited=true
          assert.equal(event.wallContact[0],true)
          assert.ok(response.normalImpulseNs>0)
          assert.equal(response.afterRadS,car.angvel)
          const sign = Math.sign(response.solverRadS)
          assert.ok(sign*response.afterRadS>=sign*response.beforeRadS-1e-5)
          assert.ok(Math.abs(response.afterRadS)<Math.abs(response.solverRadS))
        }
        if (!hit && event.wallContact[0]) {
          assert.equal(prior.driftPhase,a.phase)
          assert.ok((prior.speed-car.speed)*3.6>a.minLossKmh)
          assert.ok(event.wallDiagnostics[0].extraTangentLossMps>0)
          assert.ok(car.speed*3.6<a.maxExitKmh)
          hit={tick,beforeKmh:prior.speed*3.6,afterKmh:car.speed*3.6}
        }
        if (hit) {
          yaw+=degrees(Math.atan2(Math.sin(car.heading-prior.heading),Math.cos(car.heading-prior.heading)))
          peak=Math.max(peak,Math.abs(yaw))
          assert.equal(car.driveGear,'forward')
          if (tick-hit.tick===29) break
        }
      }
      assert.ok(hit && limited)
      assert.ok(peak>a.minYaw && peak<a.maxYaw)
      t.diagnostic(JSON.stringify({station:a.station,...hit,yawPeakDegreesInHalfSecond:peak}))
    } finally {sim.free()}
  }
})

test('rear grip bias catches short steering pulses across the speed range',t=>{
  for(const speed of [14,22,31]) for(const ticks of [9,30]) {
    const sim=movingCar(empty,{x:0,y:0,tx:1,ty:0},speed)
    try {
      let peak=0
      for(let i=0;i<240;i++) {
        sim.step([{steer:Number(i<ticks),throttle:1,brake:0,drift:false}])
        const car=sim.read()[0]
        peak=Math.max(peak,Math.abs(degrees(car.heading)))
        assert.ok(car.signedSpeedMps>0)
      }
      assert.ok(peak<(ticks===9?50:70))
      assert.ok(Math.abs(degrees(sim.read()[0].slipAngle))<3)
      t.diagnostic(JSON.stringify({speed,steerTicks:ticks,headingPeakDeg:peak}))
    } finally {sim.free()}
  }
})

test('a full commanded slide at 20 m/s reaches and holds a controlled slide',t=>{
  const sim=movingCar(empty,{x:0,y:0,tx:1,ty:0},20)
  try {
    let peak=0
    for(let i=0;i<90;i++) {
      sim.step([{steer:1,throttle:.7,brake:0,drift:true}])
      const car=sim.read()[0];peak=Math.max(peak,degrees(car.slipAngle));assert.ok(car.signedSpeedMps>0)
    }
    assert.ok(peak>=26 && peak<=33,String(peak))
    assert.ok(degrees(sim.read()[0].slipAngle)>24)
    t.diagnostic('peakSlipDeg '+peak.toFixed(2))
  } finally {sim.free()}
})

// V5 capture 7eacc8b9…, red kart. Its telemetry stores six decimal places.
// Both windows started on clear road in forward grip with no active rewards
// and no opponent contacts. Each row holds N consecutive 20 Hz decisions.
const loggedApproaches=[
  {first:1692,last:1812,pose:[107.969894,-1.954135,-.078918],velocity:[31.953623,-1.846331,-.024439],
    inputs:[[3,1,1],[14,0,1],[4,-1,1],[15,0,1],[4,0,0]]},
  {first:3165,last:3438,pose:[89.453033,-2.578254,.001216],velocity:[30.835823,.026876,.000628],
    inputs:[[3,1,1],[7,0,1],[2,-1,1],[9,0,1],[3,-1,1],[10,0,1],[44,0,0],[2,-1,0],[11,-1,1]]},
]
test('V5 spin windows stay below 90° with original commands and V6 human steering',t=>{
  for(const item of loggedApproaches) for(const limited of [false,true]) {
    const [x,y,heading]=item.pose,[vx,vy,yaw]=item.velocity
    const sim=createPhysics(track,[{x,y,heading}],loadout,options)
    try {
      const w=R.World.restoreSnapshot(sim.snapshot())
      w.forEachRigidBody(b=>{if(b.isDynamic()){b.setLinvel({x:vx,y:vy},true);b.setAngvel(yaw,true)}})
      sim.restore(w.takeSnapshot(),[0]);w.free()
      const spec=vehicleSpec(loadout[0])
      let peak=0,steps=0
      for(const [count,raw,throttle] of item.inputs) for(let j=0;j<count;j++) {
        const command=limited?humanSteering(raw,sim.read()[0].speed,spec,false,false).steer:raw
        const steer=Math.sign(command)*Math.floor(Math.abs(command)*1000+.5)/1000
        for(let k=0;k<3;k++) {
          sim.step([{steer,throttle,brake:0,drift:false}]);steps++
          peak=Math.max(peak,Math.abs(degrees(sim.read()[0].heading-heading)))
        }
      }
      assert.equal(steps,item.last-item.first)
      assert.ok(peak<90)
      t.diagnostic(JSON.stringify({first:item.first,last:item.last,limited,peakDegrees:peak}))
    } finally {sim.free()}
  }
})
