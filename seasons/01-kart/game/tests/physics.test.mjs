import assert from 'node:assert/strict'
import {test} from 'node:test'
import RAPIER from '@dimforge/rapier2d-deterministic-compat'
import {createPhysics,initPhysics,vehicleSpec,normalizeLoadout} from '../src/physics.mjs'
import {tracks,sample,project} from '../src/track.mjs'

await initPhysics()
const empty = {ribbon:[]}
const origin = {x:0,y:0,heading:0}
const load = (gear='long', upgrades=[]) => ({schemaVersion:1,gear,upgrades})
const input = (steer=0,throttle=0,brake=0) => ({steer,throttle,brake})
const coast = input(), full = input(0,1), brake = input(0,0,1)

function seedVelocities(sim, velocities) {
  const world = RAPIER.World.restoreSnapshot(sim.snapshot())
  let index = 0
  world.forEachRigidBody(body => {
    if (body.isDynamic()) body.setLinvel(velocities[index++],true)
  })
  sim.restore(world.takeSnapshot(),velocities.map(()=>0))
  world.free()
}
function advance(sim,count,actions) {
  for (let i=0; i<count; i++) sim.step(actions)
  return sim.read()[0]
}
function near(actual,expected,tolerance) {
  assert.ok(Math.abs(actual-expected)<=tolerance,actual+' expected '+expected+' ± '+tolerance)
}
test('32 purchase combinations and field-level rejection',()=>{
  const ids=['motor','grip','brakes','driftkit','bumper']
  let legal=0
  for (const gear of ['short','long']) {
    for (let mask=0;mask<32;mask++) {
      const upgrades=ids.filter((_,i)=>mask & 1<<i), kart={schemaVersion:2,gear,upgrades}
      if (upgrades.length>2) assert.throws(()=>vehicleSpec(kart),/upgrades/)
      else { assert.equal(vehicleSpec(kart).massKg,upgrades.includes('bumper')?210:150); legal++ }
    }
  }
  assert.equal(legal,32)
  assert.deepEqual(normalizeLoadout(load('short',['rack','stability'])),{schemaVersion:2,gear:'short',upgrades:['driftkit','bumper']})
  for(const id of ['rack','stability']) assert.throws(()=>vehicleSpec({schemaVersion:2,gear:'long',upgrades:[id]}))
  for (const v of [{},load('x'),load('long',['rack','rack']),load('long',['foo']),{schemaVersion:1,gear:'long'}])
    assert.throws(()=>vehicleSpec(v))
})
test('driftkit accepts three independent durations and quantizes them to physics ticks',()=>{
  const kit={schemaVersion:2,gear:'long',upgrades:['driftkit']}
  const ticks=loadout=>vehicleSpec(loadout).miniTiers.map(tier=>tier.boost)
  assert.deepEqual(ticks(kit),[36,65,101])
  assert.deepEqual(normalizeLoadout(kit),kit)
  for(const [seconds,expected] of [
    [[.5,.9,1.4],[30,54,84]],
    [[.75,1.35,2.1],[45,81,126]],
    [[.749,.912,2],[45,55,120]],
  ]) {
    const raw={...kit,miniBoostDurations:seconds}
    const normalized=normalizeLoadout(raw)
    assert.deepEqual(normalized.miniBoostDurations,expected.map(n=>n/60))
    assert.deepEqual(normalizeLoadout(normalized),normalized)
    assert.deepEqual(ticks(raw),expected)
  }
  for(const durations of [null,[],[.5,.9],[.5,.9,1.4,1.4],Array(3),
    [.499,.9,1.4],[.751,.9,1.4],[.5,.899,1.4],[.5,1.351,1.4],
    [.5,.9,1.399],[.5,.9,2.101],[.5,'1',1.4],[.5,NaN,1.4],[.5,.9,Infinity]]) {
    assert.throws(()=>normalizeLoadout({...kit,miniBoostDurations:durations}),/miniBoostDurations/)
  }
  assert.throws(()=>vehicleSpec({...kit,upgrades:[],miniBoostDurations:[.5,.9,1.4]}),/driftkit/)
})
test('two gears × two motors reach their limits, independent brakes stop at calibration distance',()=>{
  for (const gear of ['short','long']) for (const motor of [[],['motor']]) {
    const sim=createPhysics(empty,[origin],[load(gear,motor)])
    const state=advance(sim,1,[full]), spec=vehicleSpec(load(gear,motor))
    near(state.vx,spec.gearFactor*spec.powerAccel/60,1e-5)
    near(advance(sim,640,[full]).vx,spec.driveLimitMps,.05)
    sim.free()
  }
  for (const mods of [[],['brakes']]) {
    const sim=createPhysics(empty,[origin],[load('long',mods)])
    seedVelocities(sim,[{x:20,y:0}])
    const spec=vehicleSpec(load('long',mods))
    const decel=(Math.min(spec.gripAccel,spec.brakeAccel)+Math.min(spec.gripAccel*1.15,spec.brakeAccel))/2
    const stoppingTicks=Math.ceil(20/decel*60)
    const state=advance(sim,stoppingTicks,[brake])
    near(state.x,200/decel,.3)
    near(state.vx,0,1e-6)
    sim.free()
  }
})
test('rack rates, stationary steering, reverse brake and coast',()=>{
  for (const mods of [[],['rack']]) {
    const sim=createPhysics(empty,[origin],[load('long',mods)])
    const start=advance(sim,120,[input(-1)])
    assert.equal(start.x,0)
    assert.equal(start.heading,0)
    const duration=30
    assert.ok(advance(sim,duration-1,[input(1)]).steer<.99)
    near(advance(sim,1,[input(1)]).steer,1,1e-5)
    sim.free()
  }
  const sim=createPhysics(empty,[origin])
  seedVelocities(sim,[{x:-4,y:0}])
  const coastState=advance(sim,60,[coast])
  near(coastState.vx,-3.84,.001)
  assert.ok(advance(sim,36,[brake]).vx>=-1e-6)
  near(sim.read()[0].vx,0,1e-6)
  sim.free()
})
test('mirror steering and brake priority from identical restored snapshot',()=>{
  const sim=createPhysics(empty,[origin])
  seedVelocities(sim,[{x:15,y:0}])
  const start=sim.snapshot()
  const left=advance(sim,90,[input(.4,.3)])
  sim.restore(start,[0])
  const right=advance(sim,90,[input(-.4,.3)])
  near(right.y,-left.y,1e-4)
  near(right.heading,-left.heading,1e-5)
  assert.ok(left.y>1 && left.heading>0)
  sim.restore(start,[0]); advance(sim,45,[input(.25,1,.6)])
  const overlap=sim.snapshot()
  sim.restore(start,[0]); advance(sim,45,[input(.25,0,.6)])
  assert.deepEqual(sim.snapshot(),overlap)
  sim.free()
})
test('near-rest hold, reverse cap, pedal release, and forward braking are independent of loadout',()=>{
  for(const tune of [load('short',['motor','brakes']),load()]) {
    const sim=createPhysics(empty,[origin],[tune])
    try {
      seedVelocities(sim,[{x:8,y:0}])
      const moving=advance(sim,20,[brake])
      assert.equal(moving.reverseHoldTicks,0)
      assert.ok(moving.signedSpeedMps>0)
      while(sim.read()[0].signedSpeedMps>.35) sim.step([brake])
      let car=advance(sim,20,[brake])
      assert.equal(car.driveGear,'forward')
      assert.equal(car.reverseHoldTicks,20)
      assert.equal(advance(sim,1,[coast]).reverseHoldTicks,0)
      car=advance(sim,21,[brake])
      assert.equal(car.driveGear,'reverse')
      assert.ok(car.signedSpeedMps<0)
      car=advance(sim,240,[brake])
      near(car.signedSpeedMps,-3,1e-4)
      near(car.slipAngle,0,1e-5)
      car=advance(sim,10,[coast])
      assert.equal(car.driveGear,'reverse')
      assert.ok(car.signedSpeedMps>-3 && car.signedSpeedMps<-2)
      const oldSpeed=car.signedSpeedMps
      car=advance(sim,1,[full])
      assert.equal(car.driveGear,'forward')
      assert.ok(car.signedSpeedMps>oldSpeed && car.signedSpeedMps<0)
      assert.ok(advance(sim,70,[full]).signedSpeedMps>1)
    } finally {sim.free()}
  }
})
test('symmetric reverse steering swings the nose opposite to forward steering; reset clears the gear',()=>{
  const sim=createPhysics(empty,[origin])
  try {
    const turn=sign=>{
      sim.reset(0,origin)
      assert.equal(sim.read()[0].driveGear,'forward')
      assert.equal(sim.read()[0].reverseHoldTicks,0)
      advance(sim,125,[brake])
      return advance(sim,40,[{...brake,steer:sign*.5,drift:true}])
    }
    const left=turn(1),right=turn(-1)
    assert.ok(left.heading<-.1 && right.heading>.1)
    near(left.heading,-right.heading,2e-5)
    near(left.y,-right.y,2e-5)
    for(const car of [left,right]){
      assert.equal(car.driftPhase,'grip')
      assert.equal(car.slipstreamCharge,0)
      assert.equal(car.miniBoostCharge,0)
    }
    sim.disable(0)
    assert.equal(sim.read()[0].driveGear,'forward')
    assert.equal(sim.read()[0].reverseHoldTicks,0)
  } finally {sim.free()}
})
test('a driver can back away after holding the nose against a track wall',()=>{
  const track=tracks.find(t=>t.id==='braking-funnel'),p=sample(track,10)
  const sim=createPhysics(track,[{x:p.x,y:p.y,tx:-p.ty,ty:p.tx}])
  try {
    let touched=false
    for(let i=0;i<180;i++) {
      const hit=sim.step([full])
      touched ||= hit.wallContact[0]
    }
    assert.ok(touched)
    const pinned=sim.read()[0]
    assert.ok(pinned.speed<.35)
    for(let i=0;i<110;i++) sim.step([brake])
    const away=sim.read()[0]
    assert.equal(away.driveGear,'reverse')
    assert.ok(away.signedSpeedMps<-2.9)
    assert.ok((pinned.x-away.x)*pinned.tx+(pinned.y-away.y)*pinned.ty>2)
    assert.equal(sim.step([brake]).wallContact[0],false)
  } finally {sim.free()}
})
test('offset kart impact corrects only this step’s angular impulse',()=>{
  const poses=[{x:-1.3,y:.3,heading:0},{x:1.3,y:-.3,heading:0}]
  const sim=createPhysics(empty,poses), tuned=createPhysics(empty,poses,[load('long',['stability']),load()])
  const velocities=[{x:10,y:0},{x:0,y:0}]
  seedVelocities(sim,velocities)
  seedVelocities(tuned,velocities)
  let found=0
  for(const [world,scale] of [[sim,1],[tuned,.6]]) for(let i=0;i<15;i++) {
    const event=world.step([coast,coast]),impact=event.impact[0]
    if(Math.abs(impact.deltaOmega)<.01) continue
    assert.equal(impact.role,'rammer')
    near(impact.compensation,(scale-1)*impact.deltaOmega,.0001)
    near(world.read()[0].angvel,impact.deltaOmega+impact.compensation,.015)
    found++
    break
  }
  assert.equal(found,2)
  sim.free(); tuned.free()
})
test('all frozen road walls stop a fast lateral kart without stability correction',()=>{
  for (const track of tracks) {
    const pose=sample(track,10)
    const sim=createPhysics(track,[pose],[load('long',['stability'])])
    seedVelocities(sim,[{x:0,y:32}])
    let contact=false
    for (let n=0;n<120;n++) {
      const event=sim.step([coast]),state=sim.read()[0]
      contact ||= event.wallContact[0]
      const pos=project(track,state.x,state.y)
      assert.ok(Math.abs(pos.lateralM)<sample(track,pos.s).width/2)
      assert.equal(event.impact[0].deltaOmega,0)
    }
    assert.ok(contact,track.id)
    sim.free()
  }
})

test('fixed WASM exposes each axle force, signed lateral work and friction budget',async()=>{
  const {readFile} = await import('node:fs/promises')
  const bytes=await readFile(new URL('../src/vehicle_math.wasm',import.meta.url))
  const {instance:{exports:m}}=await WebAssembly.instantiate(bytes)
  const axleForces=(braking,grip)=>{
    const ptr=m.axles(0,0,0,16,4,.5,.25,0,braking,5,32,10.5,grip,0,0,.30,.42)
    return Array.from(new Float32Array(m.memory.buffer,ptr,16))
  }
  for(const grip of [10,11]) {
    const free=axleForces(0,grip),heavy=axleForces(1,grip)
    for(const i of [0,8]) {
      for(const data of [free,heavy]) {
        assert.ok(data[i+6]*data[i+7]<=0)
        assert.ok(Math.hypot(data[i+5],data[i+6])<=75*grip*(i===8?1.15:1)+.001)
        assert.ok(data[i+4]>=Math.hypot(data[i+5],data[i+6])-.001)
      }
      assert.ok(Math.abs(heavy[i+6])<Math.abs(free[i+6]))
    }
  }
})
test('symmetric nose contact and coasting abreast do not inject uncommanded motion',()=>{
  const poses=[{x:-1.4,y:0,heading:0},{x:1.4,y:0,heading:Math.PI}]
  const sim=createPhysics(empty,poses,[load('long',['stability']),load()])
  seedVelocities(sim,[{x:12,y:0},{x:-12,y:0}])
  let contact=false
  for(let tick=0; tick<180; tick++) {
    const event=sim.step([coast,coast]),[a,b]=sim.read()
    contact ||= event.carContact
    assert.ok(a.x<b.x)
    assert.ok(a.speed<=12.001 && b.speed<=12.001)
    near(a.y,0,.05); near(b.y,0,.05)
  }
  assert.ok(contact)
  sim.free()
  const parallel=createPhysics(empty,[origin,{...origin,y:1.42}],[load('long',['stability']),load()])
  seedVelocities(parallel,[{x:8,y:0},{x:8,y:0}])
  for(let i=0;i<180;i++){
    const event=parallel.step([coast,coast])
    for(const impact of event.impact) near(impact.compensation,0,1e-5)
  }
  for(const state of parallel.read()) near(state.vx,7.52,.005)
  parallel.free()
})

test('a kart pinned against a wall receives only the car-pair stability torque',()=>{
  const track=tracks[0], road=sample(track,10)
  const poses=[{x:road.x-.35,y:road.y,heading:0},{x:road.x,y:road.width*.5-.71,heading:0}]
  const tuned=createPhysics(track,poses,[load(),load('long',['stability'])])
  seedVelocities(tuned,[{x:1,y:18},{x:0,y:0}])
  let simultaneous=false
  for(let tick=0;tick<35;tick++) {
    const event=tuned.step([coast,coast]),impact=event.impact[1]
    if(!event.wallContact[1] || !event.carContact || Math.abs(impact.deltaOmega)<.001) continue
    assert.equal(impact.role,null)
    near(impact.compensation,-.4*impact.deltaOmega,.0001)
    simultaneous=true
    break
  }
  assert.ok(simultaneous)
  tuned.free()
})

const driftInput=(steer,throttle=.3,held=true)=>({...input(steer,throttle),drift:held})
const degrees=radians=>radians*180/Math.PI
test('drift requires forward speed and steering, recovers progressively, reset and disable clear it',()=>{
  const sim=createPhysics(empty,[origin])
  for(const [speed,steer] of [[0,1],[7.9,1],[-15,1],[15,.24]]) {
    seedVelocities(sim,[{x:speed,y:0}])
    sim.step([driftInput(steer)])
    assert.equal(sim.read()[0].driftPhase,'grip')
  }
  sim.reset(0,origin);seedVelocities(sim,[{x:12,y:0}])
  let car=advance(sim,12,[driftInput(-1)])
  assert.equal(car.driftPhase,'drift');assert.equal(car.driftDirection,-1)
  near(car.driftBlend,1,1e-5)
  car=advance(sim,1,[input()])
  assert.equal(car.driftPhase,'recover')
  assert.ok(car.driftBlend>0 && car.driftBlend<1)
  car=advance(sim,32,[input()])
  assert.equal(car.driftPhase,'grip')
  sim.step([driftInput(1)])
  sim.disable(0)
  assert.equal(sim.read()[0].driftPhase,'grip')
  sim.reset(0,origin); car=sim.read()[0]
  assert.equal(car.driftPhase,'grip'); assert.equal(car.slipAngle,0);assert.equal(car.steer,0)
  sim.free()
})
test('drift checkpoint resumes inside countersteer and preserves identical world bytes',()=>{
  const sim=createPhysics(empty,[origin])
  seedVelocities(sim,[{x:15,y:0}])
  advance(sim,77,[driftInput(1)])
  advance(sim,13,[driftInput(-1)])
  const initial=sim.snapshot(),car=sim.read()[0],controls=sim.driftStates()
  assert.ok(controls[0].turn>0 && controls[0].turn<1)
  const next=()=>{advance(sim,70,[driftInput(-1)]);advance(sim,21,[input()])}
  next()
  const expected=sim.snapshot(), driftState=sim.driftStates()
  sim.restore(initial,[car.steer],controls);next()
  assert.deepEqual(sim.snapshot(),expected); assert.deepEqual(sim.driftStates(),driftState)
  sim.free()
})
test('coasting through release adds no kinetic energy and countersteer reduces physical slip',()=>{
  const sim=createPhysics(empty,[origin])
  seedVelocities(sim,[{x:15,y:0}])
  let peak=0
  const energy=c=>75*c.speed*c.speed+42.5*c.angvel*c.angvel
  const startEnergy=energy(sim.read()[0])
  for(let i=0;i<180;i++) {
    sim.step([driftInput(i<80?1:-1,0,i<140)])
    const c=sim.read()[0]
    assert.ok(energy(c)<=startEnergy+.01)
    if(i<80) peak=Math.max(peak,degrees(c.slipAngle))
    if(i===139) assert.ok(Math.abs(degrees(c.slipAngle))<peak*.65)
  }
  assert.ok(peak>12)
  sim.free()
})
test('9–32 m/s entry sweep: held steering, countersteer and straight release stay controllable',t=>{
  let peak=0
  for(const speed of [9,13,15,20,25,32]) for(const amount of [.4,1]) for(const counter of [false,true]){
    const sim=createPhysics(empty,[origin]); seedVelocities(sim,[{x:speed,y:0}])
    for(let i=0;i<270;i++){
      const steer=i>=180?0:i>=120&&counter?-amount:amount
      sim.step([driftInput(steer,.3,i<180)])
      peak=Math.max(peak,Math.abs(degrees(sim.read()[0].slipAngle)))
    }
    const end=sim.read()[0]
    assert.equal(end.driftPhase,'grip')
    assert.ok(Math.abs(degrees(end.slipAngle))<8)
    sim.free()
  }
  assert.ok(peak<50)
  t.diagnostic('24 条轨迹中最大车身侧滑角 '+peak.toFixed(2)+'°')
})
test('first braking-funnel corner: same approach, compared with and without active drift',t=>{
  const track=tracks.find(t=>t.id==='braking-funnel'),spawn=sample(track,106)
  function driveCorner(held,amount) {
    const sim=createPhysics(track,[spawn])
    seedVelocities(sim,[{x:10,y:0}])
    try {
      let index=spawn.index,peak=0
      for(let tick=0;tick<480;tick++) {
        const c=sim.read()[0],p=project(track,c.x,c.y,index-10,21)
        index=p.index
        if(p.s>147) return {tick,speed:c.speed,peak}
        const turn=p.s>=115 && p.s<132
        const aim=sample(track,p.s+4.5)
        const lateral=c.tx*(aim.y-c.y)-c.ty*(aim.x-c.x)
        const follow=Math.max(-1,Math.min(1,Math.atan(2.6*lateral/4.5**2)*2.05))
        const event=sim.step([driftInput(turn?amount:follow,.2,turn && held)])
        assert.equal(event.wallContact[0],false)
        peak=Math.max(peak,Math.abs(degrees(c.slipAngle)))
      }
      assert.fail('未到达出弯测量点')
    } finally {sim.free()}
  }
  for (const steering of [.3,.4]) {
    const grip=driveCorner(false,steering),drift=driveCorner(true,steering)
    assert.ok(drift.tick<grip.tick && drift.speed>grip.speed)
    assert.ok(drift.peak>grip.peak)
    t.diagnostic(JSON.stringify({steering,grip,drift}))
  }
})

test('a rear-end episode caps the victim impulse and yaw and cuts exactly 30 future throttle steps',t=>{
  for(const [fast,slow,offset,maxAngle] of [[25,15,0,2],[25,15,.6,15],[25,15,1,15],[30,12,.6,20]]) {
    const tune=load('long',['grip'])
    const sim=createPhysics(empty,[{...origin,x:-150,y:offset},origin],[tune,tune],{slipstream:false,miniTurbo:false})
    let hit=-1,entry=0,maxSpeed=0,peak=0,point=null
    const tape=[]
    try {
      for(let i=0;i<2500;i++){
        const [a,b]=sim.read()
        const pair=[input(0,Number(hit>=0||a.speed<fast)),input(0,Number(hit<0&&b.speed<slow))]
        if(point)tape.push(pair)
        const event=sim.step(pair),[rammer,victim]=sim.read()
        if(event.rearEndStart) {
          assert.deepEqual(event.rearEndStart,{rammer:0,victim:1})
          assert.deepEqual(event.impact.map(v=>v.role),['rammer','victim'])
          assert.equal(hit,-1);hit=i;entry=b.speed;assert.equal(rammer.throttleCutTicks,30)
        }
        if(hit<0)continue
        if(i-hit<=30)assert.equal(rammer.throttleCutTicks,30-(i-hit))
        maxSpeed=Math.max(maxSpeed,victim.signedSpeedMps)
        peak=Math.max(peak,Math.abs(victim.heading)*180/Math.PI)
        if(i===hit+2) point=[sim.snapshot(),sim.read().map(c=>c.steer),sim.driftStates(),sim.mechanicStates(),sim.driveStates(),sim.contactState()]
        if(i===hit+90)break
      }
      assert.ok(point && (maxSpeed-entry)*3.6<=6 && peak<maxAngle)
      assert.ok(sim.read()[0].speed*3.6<65)
      const final=sim.snapshot(),episode=sim.contactState()
      sim.restore(...point)
      for(const pair of tape)sim.step(pair)
      assert.deepEqual(sim.snapshot(),final);assert.deepEqual(sim.contactState(),episode)
      t.diagnostic(JSON.stringify({fast,slow,offset,gainKmh:(maxSpeed-entry)*3.6,peakDegrees:peak,rearKmh:sim.read()[0].speed*3.6}))
    } finally {sim.free()}
  }
})

test('bumper mass changes a side shove without assigning rear-end responsibility',t=>{
  const shove=(attacker,defender)=>{
    const parts=withBumper=>({schemaVersion:2,gear:'long',upgrades:withBumper?['grip','bumper']:['grip']})
    const sim=createPhysics(empty,[{...origin,y:2},origin],[parts(attacker),parts(defender)])
    let start=-1,initialY=0,contacts=0
    try {
      for(let tick=0;tick<700;tick++) {
        const cars=sim.read(),pair=cars.map(c=>input(0,c.speed<20?1:.15))
        if(start<0 && cars.every(c=>c.speed>=19.95)){start=tick;initialY=cars[1].y}
        if(start>=0 && tick-start<36)pair[0].steer=-.12
        const event=sim.step(pair)
        if(event.carContact){contacts++;assert.deepEqual(event.impact.map(m=>m.role),[null,null])}
        assert.deepEqual(sim.contactState().cut,[0,0])
        if(start>=0 && tick-start>120)break
      }
      assert.ok(contacts);return Math.abs(sim.read()[1].y-initialY)
    } finally {sim.free()}
  }
  const regular=shove(false,false),attack=shove(true,false),defend=shove(false,true)
  assert.ok(attack/regular>=1.4 && attack/regular<=1.8)
  assert.ok(defend/regular>=.75 && defend/regular<=.95)
  t.diagnostic(JSON.stringify({regularM:regular,bumperAttacksM:attack,bumperDefendsM:defend}))
})

test('rear-end protection preserves banked rewards and re-arms only after 30 separated frames',()=>{
  const sim=createPhysics(empty,[{...origin,x:-2.205},origin])
  try {
    seedVelocities(sim,[{x:25,y:0},{x:15,y:0}])
    const saved=sim.mechanicStates()
    for(const m of saved) {
      Object.assign(m.wake,{phase:'ready',chargeTicks:36})
      Object.assign(m.mini,{phase:'boost',tier:1,ticks:25})
    }
    sim.restore(sim.snapshot(),[0,0],undefined,saved)
    const event=sim.step([coast,coast]),[a,b]=sim.read()
    assert.deepEqual(event.rearEndStart,{rammer:0,victim:1})
    assert.equal(a.miniBoostPhase,'idle');assert.equal(a.slipstreamPhase,'idle')
    assert.equal(b.miniBoostPhase,'boost');assert.equal(b.miniBoostTicks,24)
    assert.equal(b.slipstreamPhase,'ready');assert.equal(b.slipstreamCharge,1)
    const w=RAPIER.World.restoreSnapshot(sim.snapshot())
    const bodies=[];w.forEachRigidBody(body=>{if(body.isDynamic())bodies.push(body)})
    bodies[0].setTranslation({x:-100,y:0},true)
    sim.restore(w.takeSnapshot(),[0,0],sim.driftStates(),sim.mechanicStates(),sim.driveStates(),sim.contactState());w.free()
    for(let i=0;i<29;i++)sim.step([coast,coast])
    assert.equal(sim.contactState().quiet,29);assert.equal(sim.contactState().rammer,0)
    sim.step([coast,coast]);assert.deepEqual(sim.contactState(),{rammer:null,decided:false,gain:0,quiet:30,cut:[0,0]})
  } finally {sim.free()}
})
