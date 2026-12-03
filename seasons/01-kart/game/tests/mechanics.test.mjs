import test from 'node:test'
import assert from 'node:assert/strict'
import R from '@dimforge/rapier2d-deterministic-compat'
import {initPhysics,createPhysics} from '../src/physics.mjs'
import {getTrack,offsetPose,project,sample} from '../src/track.mjs'

await initPhysics()
const gas=(steer=0,throttle=1,drift=false,brake=0)=>({steer,throttle,drift,brake})
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v))
const empty={ribbon:[]}
const origin={x:0,y:0,heading:0}
const long=getTrack('long-loop'),funnel=getTrack('braking-funnel')
function start(track,poses,velocities,rules) {
  const sim=createPhysics(track,poses,undefined,rules)
  const world=R.World.restoreSnapshot(sim.snapshot())
  let slot=0
  world.forEachRigidBody(body=>{
    if(body.isDynamic())body.setLinvel(velocities[slot++],true)
  })
  sim.restore(world.takeSnapshot(),poses.map(()=>0));world.free()
  return sim
}
function straightRun(slipstream) {
  const sim=start(long,[offsetPose(long,-3,0),offsetPose(long,-6.8,0)],[{x:32,y:0},{x:32,y:0}],{slipstream,miniTurbo:false})
  let ready=0,boost=0,passed=0,peak=0,after=0,checkpoint
  const tape=[]
  for(let tick=0;tick<325;tick++) {
    const [lead,follow]=sim.read()
    const target=tick<42?0:2.42
    const aim=clamp(.045*(target-follow.y)-.018*follow.vy,-.1,.1)
    const steer=clamp(1.25*(aim-follow.heading)-.16*follow.angvel+.25*follow.slipAngle,-.13,.13)
    const inputs=[gas(),gas(steer)]
    const progress=[lead.x,follow.x].map(x=>Math.round(x*1000))
    if(checkpoint)tape.push([inputs,progress])
    const contacts=sim.step(inputs,progress)
    const [a,b]=sim.read()
    if(b.slipstreamPhase==='ready'&&!ready)ready=tick+1
    if(b.slipstreamTicks===96 && !boost)boost=tick+1
    if(b.x>a.x&&!passed)passed=tick+1
    if(b.slipstreamTicks===42 && !checkpoint)checkpoint={
      world:sim.snapshot(),steers:[a.steer,b.steer],drifts:sim.driftStates(),mechanics:sim.mechanicStates()
    }
    assert.equal(contacts.carContact,false,'追越时接触')
    peak=Math.max(peak,b.speed)
    if(tick===324)after=b.speed
  }
  if(checkpoint) {
    const expected=sim.snapshot(), app=sim.mechanicStates()
    sim.restore(checkpoint.world,checkpoint.steers,checkpoint.drifts,checkpoint.mechanics)
    for(const [inputs,progress] of tape)sim.step(inputs,progress)
    assert.deepEqual(sim.snapshot(),expected)
    assert.deepEqual(sim.mechanicStates(),app)
  }
  sim.free()
  return {ready,boost,passed,peak,after}
}

test('full-speed slipstream charges behind, launches on lane change and overtakes on a straight',t=>{
  const on=straightRun(true),off=straightRun(false)
  t.diagnostic(JSON.stringify({on,off}))
  assert.equal(on.ready,36)
  assert.ok(on.boost>on.ready && on.passed>on.boost)
  assert.ok(on.peak>34.5 && on.peak<35.3)
  assert.ok(on.after<32.1,'奖励超速应在助推结束后渐退')
  assert.equal(off.passed,0);assert.equal(off.boost,0);assert.ok(off.peak<32.3)
})

test('side-by-side, cross-lap, opposite-direction, distant, parked and interrupted pairs do not bank slipstream',()=>{
  const bad=[
    [{x:0,y:2,heading:0},16,16,0], [{x:-5,y:0,heading:0},16,16,500000],
    [{x:-5,y:0,heading:Math.PI},16,-16,5000], [{x:-13,y:0,heading:0},16,16,13000],
    [{x:-5,y:0,heading:0},0,0,5000], [{x:-5,y:0,heading:0},16,16,-5000],
  ]
  for(const [pose,v0,v1,gap] of bad) {
    const sim=start(empty,[origin,pose],[{x:v0,y:0},{x:v1,y:0}])
    for(let i=0;i<45;i++)sim.step([gas(0,0),gas(0,0)],[gap,0])
    assert.equal(sim.read()[1].slipstreamPhase,'idle')
    sim.free()
  }
  const sim=start(empty,[origin,{...origin,x:-5}],[{x:16,y:0},{x:16,y:0}])
  for(let i=0;i<30;i++)sim.step([gas(),gas()])
  assert.equal(sim.read()[1].slipstreamPhase,'charging')
  sim.disable(0);sim.step([gas(),gas()])
  assert.equal(sim.read()[1].slipstreamPhase,'idle')
  sim.free()
})

function cornerRun(rules,{exitGas=1,gasDelay=0,brakeDelay=-1,reholdDelay=-1,gate=134,stopAfter=Infinity,tape,drift=true,straight=false,wall=false}={}) {
  const track=straight?long:funnel
  const startS=straight?10:106, turnS=straight?19:115,releaseS=straight?36:gate
  const pose=offsetPose(track,startS,0)
  const sim=start(track,[pose],[{x:10,y:0}],rules)
  let charged=0,release=0,boost=0,count=0,walls=0,endSpeed=0,index=pose.index,dirtySnapshot
  const speeds=[],phases=[],releaseSlip=[],inputs=[]
  let tier=0
  for(let tick=0;tick<550;tick++) {
    const [c]=sim.read(),p=project(track,c.x,c.y,index-7,15)
    index=p.index
    if(p.s>=releaseS+21){endSpeed=c.speed;break}
    const turn=p.s>=turnS && p.s<releaseS
    const aim=sample(track,p.s+4.5)
    const lateral=c.tx*(aim.y-c.y)-c.ty*(aim.x-c.x)
    const follow=clamp(Math.atan(2.6*lateral/4.5**2)*2.05,-1,1)
    const steer=turn?(straight?.25:.30):follow
    if(!release && p.s>=releaseS) release=tick+1
    const sinceRelease=release ? tick+1-release : -1
    const throttle=sinceRelease<0?.2:sinceRelease<gasDelay?0:exitGas
    const action=tape?.[tick]??gas(steer,throttle,turn && drift || sinceRelease>=0 && sinceRelease===reholdDelay,
      sinceRelease>=0 && sinceRelease===brakeDelay?1:0)
    inputs.push(action)
    const contacts=sim.step([action])
    walls+=Number(contacts.wallContact[0])
    const [post]=sim.read()
    if(!charged && post.miniBoostPhase==='ready')charged=tick+1
    if(post.miniBoostPhase==='boost' && c.miniBoostPhase!=='boost') {boost=tick+1;count++;tier=post.miniBoostTier}
    if(release) {speeds.push(post.speed);phases.push(post.miniBoostPhase);releaseSlip.push(Math.abs(c.slipAngle))}
    if(speeds.length>=stopAfter) break
    if(wall && charged && !dirtySnapshot && turn) {
      // Put the same loaded kart against the left wall before it releases.
      // The genuine contact must clear the charge for the rest of this drift.
      const m=sim.mechanicStates(),d=sim.driftStates(),w=R.World.restoreSnapshot(sim.snapshot())
      const side=offsetPose(track,p.s,sample(track,p.s).width/2-.58)
      w.forEachRigidBody(b=>{if(b.isDynamic()) {
        b.setTranslation(side,true)
        b.setLinvel({x:c.vx-side.ty*3,y:c.vy+side.tx*3},true)
      }})
      sim.restore(w.takeSnapshot(),[post.steer],d,m);w.free();dirtySnapshot=true
    }
  }
  sim.free()
  return {charged,release,boost,count,walls,endSpeed,speeds,phases,releaseSlip,inputs,tier}
}

test('a driven corner powers the first aligned exit step; straight sliding and wall contact earn nothing',t=>{
  const on=cornerRun({slipstream:false,miniTurbo:true})
  const off=cornerRun({slipstream:false,miniTurbo:false})
  const aligned=on.boost-on.release
  t.diagnostic(JSON.stringify({charged:on.charged,release:on.release,boost:on.boost,
    firstSpeedGain:on.speeds[aligned]-off.speeds[aligned],walls:on.walls}))
  assert.ok(on.charged>0 && on.boost>on.charged);assert.equal(on.count,1)
  assert.ok(aligned>0 && aligned<36)
  assert.equal(aligned,on.releaseSlip.findIndex(angle=>angle<.17))
  assert.deepEqual(on.speeds.slice(0,aligned),off.speeds.slice(0,aligned))
  assert.ok(on.speeds[aligned]>off.speeds[aligned], 'the first powered step applied real tire force')
  assert.equal(on.tier,3)
  assert.ok(on.phases.slice(0,aligned).every(p=>p==='ready'))
  assert.ok(on.phases.slice(aligned).every(p=>p==='boost')) // the measured exit falls within its 84 ticks
  assert.equal(off.count,0);assert.equal(on.walls,0);assert.equal(off.walls,0)
  assert.ok(on.speeds[35]>off.speeds[35]+.5)
  assert.equal(cornerRun({}, {exitGas:.2}).count,0)
  assert.equal(cornerRun({}, {drift:false}).charged,0)
  assert.equal(cornerRun({}, {straight:true}).charged,0)
  const spoiled=cornerRun({}, {wall:true})
  assert.ok(spoiled.charged>0 && spoiled.walls>0)
  assert.equal(spoiled.count,0)
})

test('release waits for alignment and gas for up to 36 steps; braking or a fresh drift cancels the opportunity',()=>{
  const rules={slipstream:false,miniTurbo:true}
  const aligned=cornerRun(rules,{exitGas:.35}).boost
  for(const delay of [1,17,22,23,35,36]) {
    const run=cornerRun(rules,{gasDelay:delay,exitGas:.35})
    assert.equal(run.count,delay<36?1:0)
    assert.equal(run.boost,delay<36?Math.max(aligned,run.release+delay):0)
  }
  assert.equal(cornerRun(rules,{gasDelay:3,brakeDelay:0}).count,0)
  assert.equal(cornerRun(rules,{gasDelay:9,brakeDelay:6}).count,0)
  assert.equal(cornerRun(rules,{gasDelay:9,reholdDelay:6}).count,0)
  assert.equal(cornerRun(rules,{exitGas:.349}).count,0)
  const cut=cornerRun(rules,{brakeDelay:24})
  assert.equal(cut.count,1);assert.equal(cut.phases.filter(p=>p==='boost').length,2)
})

test('pending, active and cooling mini turbo survive checkpoints; actual car contact discards a ready charge',()=>{
  const poses=[offsetPose(long,20,0),offsetPose(long,21.9,0)]
  const velocity={x:10,y:0}
  const sim=start(long,poses,[velocity,velocity],{slipstream:false,miniTurbo:true})
  const solo=start(long,poses.slice(0,1),[velocity],{slipstream:false,miniTurbo:true})
  // Isolate the release sequence from earning charge, which cornerRun tests
  // above with the live road ribbon. Both cases still use actual tire physics.
  function readyAtRelease(s) {
    const motion=s.read(),mechanics=s.mechanicStates(),drifts=s.driftStates()
    Object.assign(mechanics[0].mini,{phase:'ready',validTicks:16,curve:.13,travel:.09})
    Object.assign(mechanics[0].route,{legal:true,forward:true})
    Object.assign(drifts[0],{phase:'drift',direction:1,blend:.75,turn:.4})
    s.restore(s.snapshot(),motion.map(c=>c.steer),drifts,mechanics,s.driveStates())
  }
  try {
    readyAtRelease(sim)
    const contact=sim.step([gas(.25,.2,true),gas(0,0)])
    assert.ok(contact.carContact)
    assert.equal(sim.read()[0].miniBoostPhase,'idle')
    sim.step([gas(),gas(0,0)])
    assert.equal(sim.read()[0].miniBoostPhase,'idle')
    readyAtRelease(solo)
    const checkpoint=()=>[solo.snapshot(),[solo.read()[0].steer],solo.driftStates(),solo.mechanicStates(),solo.driveStates()]
    const points=[]
    for(let tick=0;tick<142;tick++) {
      if([3,12,58].includes(tick)) points.push({tick,save:checkpoint(),mini:solo.mechanicStates()[0].mini})
      solo.step([gas(0,tick<6?0:1)])
    }
    assert.equal(points[0].mini.released,3);assert.equal(points[0].mini.phase,'ready')
    assert.ok(points[1].mini.ticks>0);assert.ok(points[2].mini.cooldown>0)
    const end=checkpoint()
    for(const point of points) {
      solo.restore(...point.save)
      for(let tick=point.tick;tick<142;tick++) solo.step([gas(0,tick<6?0:1)])
      assert.deepEqual(checkpoint(),end)
    }
  } finally {sim.free();solo.free()}
})

test('overlapping boosts use the stronger acceleration and unearned overspeed is preserved',()=>{
  // Seed a simultaneous activation to isolate the engine combination rule from
  // the two separate earned, on-track activation tests above.
  function oneStep(speed,rules) {
    const sim=start(empty,[origin],[{x:speed,y:0}],rules)
    const state=sim.mechanicStates()
    for(const source of [state[0].wake,state[0].mini]){source.phase='boost';source.ticks=24}
    sim.restore(sim.snapshot(),[0],sim.driftStates(),state)
    sim.step([gas()]);const v=sim.read()[0].vx;sim.free();return v
  }
  const both={slipstream:true,miniTurbo:true},none={slipstream:false,miniTurbo:false}
  const mini={slipstream:false,miniTurbo:true},wake={slipstream:true,miniTurbo:false}
  assert.equal(oneStep(10,both),oneStep(10,mini))
  assert.ok(Math.abs(oneStep(10,both)-10-13/60)<1e-5)
  assert.ok(Math.abs(oneStep(10,wake)-10-7/60)<1e-5)
  assert.ok(Math.abs(oneStep(10,none)-10-5/60)<1e-5)
  for(const rules of [both,none])assert.equal(oneStep(38,rules),38)
})

test('a first-tier 30-tick release at full or 35% gas accelerates on an identical action tape',t=>{
  for(const [exitGas,min,max] of [[1,10,15],[.35,4,6]]) {
    const opts={exitGas,gate:124,stopAfter:52}
    const on=cornerRun({miniTurbo:true},opts),off=cornerRun({miniTurbo:true,noBoost:true},{...opts,tape:on.inputs})
    assert.deepEqual(off.inputs,on.inputs)
    assert.equal(on.tier,1);assert.equal(on.phases.filter(p=>p==='boost').length,30)
    assert.equal(on.walls+off.walls,0)
    const lastPowered=on.phases.lastIndexOf('boost')
    assert.equal(on.phases[lastPowered+1],'idle')
    const gain=(on.speeds[lastPowered]-off.speeds[lastPowered])*3.6
    assert.ok(gain>min && gain<max)
    t.diagnostic(JSON.stringify({exitGas,gainKmh:gain}))
  }
})

test('school hairpin B earns each configured boost and spends its full duration',t=>{
  const school=getTrack('drift-school')
  const durations=[.55,1.2,2.1]
  const cases=[
    {kit:false,releaseTier:3,expectedTicks:84},
    {kit:true,releaseTier:3,expectedTicks:101},
    {kit:true,releaseTier:1,expectedTicks:33,durations},
    {kit:true,releaseTier:2,expectedTicks:72,durations},
    {kit:true,releaseTier:3,expectedTicks:126,durations},
  ]
  for(const {kit,releaseTier,expectedTicks,durations} of cases) {
    const pose=offsetPose(school,61,-1),speed=14
    const setup={schemaVersion:2,gear:'long',upgrades:kit?['grip','driftkit']:['grip']}
    if(durations) setup.miniBoostDurations=durations
    const sim=createPhysics(school,[pose],[setup])
    try {
      const w=R.World.restoreSnapshot(sim.snapshot())
      w.forEachRigidBody(b=>{if(b.isDynamic())b.setLinvel({x:speed*pose.tx,y:speed*pose.ty},true)})
      sim.restore(w.takeSnapshot(),[0]);w.free()
      let index=pose.index,powered=0,released=false,lastTier=0
      const milestones=[]
      for(let tick=0;tick<355;tick++) {
        const c=sim.read()[0],p=project(school,c.x,c.y,index-6,14);index=p.index
        const look=5.5,aim=sample(school,p.s+look),lateral=(aim.y-c.y)*c.tx-(aim.x-c.x)*c.ty
        const follow=clamp(Math.atan(2.6*lateral/(look*look))/.4887,-1,1)
        if(c.miniBoostTier===releaseTier)released=true
        const action=released?gas(follow,.35):gas(.4,.05,true)
        const e=sim.step([action]),after=sim.read()[0]
        assert.equal(e.wallContact[0],false)
        if(after.miniBoostTier>lastTier){lastTier=after.miniBoostTier;milestones.push([lastTier,tick+1])}
        if(after.miniBoostPhase==='boost')powered++
        if(powered && after.miniBoostPhase==='idle')break
      }
      assert.deepEqual(milestones.map(([n])=>n),[1,2,3].slice(0,releaseTier))
      assert.equal(powered,expectedTicks)
      t.diagnostic(JSON.stringify({kit,releaseTier,milestones,powered}))
    } finally {sim.free()}
  }
})

test('ten seconds of alternating drift inputs on a straight earn zero mini-turbo tiers',()=>{
  // Enlarge the existing long-loop geometry to isolate a straight that is
  // longer and wider than this weave. Tangents keep their original directions.
  const road={...long,length:long.length*100,ribbon:long.ribbon.map(row=>row.map((v,i)=>i===3||i===4?v:v*100))}
  const pose=offsetPose(road,5,0),sim=start(road,[pose],[{x:12,y:0}],{slipstream:false,miniTurbo:true})
  let driftFrames=0
  try {
    for(let tick=0;tick<600;tick++) {
      const cycle=tick%60,side=(Math.floor(tick/60)%2)?-1:1
      const e=sim.step([gas(side*.65,.3,cycle<34)]),car=sim.read()[0]
      driftFrames+=Number(car.driftPhase==='drift')
      assert.equal(e.wallContact[0],false)
      assert.equal(car.miniBoostTier,0)
      assert.equal(car.miniBoostPhase,'idle')
    }
    assert.ok(driftFrames>100)
  } finally {sim.free()}
})
