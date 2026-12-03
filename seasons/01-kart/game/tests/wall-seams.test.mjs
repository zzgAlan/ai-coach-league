import assert from 'node:assert/strict'
import test from 'node:test'
import R from '@dimforge/rapier2d-deterministic-compat'
import {createPhysics,initPhysics} from '../src/physics.mjs'
import {getTrack,project,sample,tracks} from '../src/track.mjs'

await initPhysics()
const coast=[{steer:0,throttle:0,brake:0,drift:false}]
const loadout=[{schemaVersion:1,gear:'long',upgrades:['grip','brakes']}]
const rules={slipstream:false,miniTurbo:false}
const rad=Math.PI/180

function bodiesOf(world) {
  const walls=[]
  let car
  world.forEachCollider(c=>{
    if(c.parent().isDynamic()) car=c
    else walls.push(c)
  })
  return {walls,car}
}

// Use the actual production world. A seeded initial velocity reproduces a contact
// without having to run a different approach controller for each surface.
function start(track,station,side,angleDeg,speed,gap=.12,carLoadouts=loadout) {
  const p=sample(track,station),angle=angleDeg*rad*side
  const heading=Math.atan2(p.ty,p.tx)+angle
  const radius=.96*Math.abs(Math.sin(angle))+.57*Math.abs(Math.cos(angle))+.14
  const offset=side*(p.width*.5-radius-gap)
  const pose={x:p.x-p.ty*offset,y:p.y+p.tx*offset,heading}
  const sim=createPhysics(track,[pose],carLoadouts,rules),w=R.World.restoreSnapshot(sim.snapshot())
  bodiesOf(w).car.parent().setLinvel({x:speed*Math.cos(heading),y:speed*Math.sin(heading)},true)
  sim.restore(w.takeSnapshot(),[0]);w.free()
  return sim
}

test('all four wall faces retain the frozen geometry and face out from the 30 cm barrier',()=>{
  for(const track of tracks) {
    const sim=createPhysics(track,[sample(track,0)],loadout,rules)
    const w=R.World.restoreSnapshot(sim.snapshot()),{walls}=bodiesOf(w)
    try {
      assert.equal(walls.length,4)
      for(let id=0;id<4;id++){
        const vertices=walls[id].vertices(),indices=walls[id].indices(),n=track.ribbon.length
        assert.equal(vertices.length,n*2);assert.equal(indices.length,n*2)
        for(let i=0;i<n;i++) {
          const r=track.ribbon[i],k=id<2?6:8,offset=[0,.30,0,-.30][id]
          assert.equal(vertices[2*i],Math.fround(r[k]-offset*r[4]))
          assert.equal(vertices[2*i+1],Math.fround(r[k+1]+offset*r[3]))
          const forward=id===0 || id===3
          assert.equal(indices[2*i],forward?i:(i+1)%n)
          assert.equal(indices[2*i+1],forward?(i+1)%n:i)
        }
      }
    } finally {w.free();sim.free()}
  }
})

test('shallow contact at different offsets along either straight wall cannot spin the kart around',t=>{
  const track=getTrack('braking-funnel')
  let peak=0,minExit=Infinity,shallowPeak=0
  for(const side of [-1,1]) for(const angle of [3,6]) for(const s of [32,32.1,32.2,32.3,32.4]) {
    const sim=start(track,s,side,angle,20)
    let last=sim.read()[0].heading,relative=0,hit=false,exitSpeed=0
    try {
      for(let tick=0;tick<120;tick++) {
        const e=sim.step(coast),car=sim.read()[0]
        hit=hit || e.wallContact[0]
        if(e.wallContact[0]) exitSpeed=car.speed*3.6
        relative+=Math.atan2(Math.sin(car.heading-last),Math.cos(car.heading-last))
        last=car.heading
        peak=Math.max(peak,Math.abs(relative)/rad)
        if(angle===3) shallowPeak=Math.max(shallowPeak,Math.abs(relative)/rad)
        assert.ok(Math.abs(relative)<15*rad)
        assert.ok(car.vx>0 && car.vx*car.tx+car.vy*car.ty>0)
      }
      assert.ok(hit)
      if(angle===3) minExit=Math.min(minExit,exitSpeed)
    } finally {sim.free()}
  }
  assert.ok(shallowPeak<5 && minExit>55,JSON.stringify({shallowPeak,minExit}))
  t.diagnostic(JSON.stringify({shallowPeak,minExitKmh:minExit}))
  t.diagnostic('20 次实墙擦碰，2 秒内最大车头偏转 '+peak.toFixed(2)+'°')
})

test('a 72 km/h approach at 25 degrees averages 30.2 km/h on first wall contact',()=>{
  const track=getTrack('braking-funnel')
  const calibrationLoadout=[{schemaVersion:2,gear:'long',upgrades:['motor','grip']}]
  const firstSpeeds=[]
  for(const side of [-1,1]) for(const station of [32,32.1,32.2,32.3,32.4]) {
    const sim=start(track,station,side,25,20,.12,calibrationLoadout)
    try {
      for(let tick=0;tick<30;tick++) {
        const contact=sim.step(coast)
        if(!contact.wallContact[0]) continue
        assert.ok(contact.wallDiagnostics[0].extraTangentLossMps>0)
        firstSpeeds.push(sim.read()[0].speed*3.6)
        break
      }
    } finally {sim.free()}
  }
  assert.equal(firstSpeeds.length,10)
  const meanKmh=firstSpeeds.reduce((sum,speed)=>sum+speed,0)/firstSpeeds.length
  assert.ok(Math.abs(meanKmh-30.2)<.05,`first wall contact averaged ${meanKmh} km/h`)
})

// The corrected manifold should push along the adjacent facets' road-facing
// normals on both convex and concave sections. World snapshots expose Rapier's
// own signed impulse and geometric contact points, independent of UI events.
function normalError(sim,track,wallId) {
  const w=R.World.restoreSnapshot(sim.snapshot())
  let count=0,worst=0
  try {
    const {walls,car}=bodiesOf(w)
    w.contactPair(walls[wallId],car,(m,flipped)=>{
      const n=m.normal(),sign=(flipped?-1:1)*(wallId===0?1:-1),k=wallId===0?6:8
      for(let i=0;i<m.numContacts();i++) {
        if(m.contactImpulse(i)<.01) continue
        const p=flipped?m.localContactPoint2(i):m.localContactPoint1(i)
        let nearest=Infinity,normalAgreement=0
        for(let j=0;j<track.ribbon.length;j++){
          const a=track.ribbon[j],b=track.ribbon[(j+1)%track.ribbon.length]
          const dx=b[k]-a[k],dy=b[k+1]-a[k+1],length=Math.hypot(dx,dy)
          const u=Math.max(0,Math.min(1,((p.x-a[k])*dx+(p.y-a[k+1])*dy)/(length*length)))
          const d=(p.x-a[k]-u*dx)**2+(p.y-a[k+1]-u*dy)**2
          if(d<nearest){nearest=d;normalAgreement=sign*(n.x*dy-n.y*dx)/length}
        }
        count++
        worst=Math.max(worst,Math.acos(Math.max(-1,Math.min(1,normalAgreement)))/rad)
      }
    })
  } finally {w.free()}
  return {count,worst}
}

test('loaded contact normals follow the bent inner and outer wall on every circuit',t=>{
  let observed=0,maxError=0
  for(const [id,s] of [['long-loop',183],['switchbacks',28],['braking-funnel',126]]){
    const track=getTrack(id)
    for(const side of [-1,1]){
      const sim=start(track,s,side,18,16,.015)
      let hits=0
      try {
        for(let tick=0;tick<30;tick++){
          const event=sim.step(coast)
          if(!event.wallContact[0])continue
          const sample=normalError(sim,track,side===1?0:2)
          hits+=sample.count
          maxError=Math.max(maxError,sample.worst)
        }
        assert.ok(hits>0,id+' '+side+' needs a loaded contact')
        observed+=hits
      } finally {sim.free()}
    }
  }
  assert.ok(maxError<5,'接触法向偏离临近弯墙 '+maxError.toFixed(2)+'°')
  t.diagnostic(observed+' 个有冲量的接触点，距最近弯墙边法向最大 '+maxError.toFixed(2)+'°')
})

test('each roadside still stops a 32 m/s perpendicular impact',()=>{
  for(const track of tracks) for(const side of [-1,1]) {
    const sim=start(track,5,side,90,32,1)
    let hit=false
    try {
      for(let tick=0;tick<45;tick++){
        const e=sim.step(coast),c=sim.read()[0]
        hit=hit||e.wallContact[0]
        const p=project(track,c.x,c.y),road=sample(track,p.s)
        assert.ok(Math.abs(p.lateralM)<road.width/2)
      }
      assert.ok(hit);assert.ok(sim.read()[0].speed<3)
    } finally {sim.free()}
  }
})
