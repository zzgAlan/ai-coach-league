import RAPIER from '@dimforge/rapier2d-deterministic-compat'
import {freshMechanics, publicMechanics, driveBonus, updateMechanics, standardTiers, driftkitTiers, maxMiniBoostMultiplier, miniAccel, miniCapMps, miniReleaseTicks, miniReleaseSlipRad} from './boost-mechanics.mjs'

let math
let initialization
const zero = {x: 0, y: 0}
const baseCar = {schemaVersion:2, gear:'long', upgrades:[]}
const legacyUpgrades = ['motor','grip','brakes','stability','rack']
const upgrades = ['motor','grip','brakes','bumper','driftkit']
export const PHYSICS_HZ = 60
export const reverseSettings = Object.freeze({
  shiftSpeedMps:0.35, holdTicks:21, driveLimitMps:3, powerAccel:2.4, coastDecel:1.6,
})
const driftSettings = Object.freeze({
  minEntrySpeedMps:8, minHoldSpeedMps:5, minEntrySteer:0.25, engageTicks:12, releaseTicks:33, entryScrubTicks:79,
})
const wallYawKnee = 0.7, wallYawRange = 0.8  // radians per second
const wallScrape=Object.freeze({rate:5,floorMps:7})
export const heavyWallHit = Object.freeze({normalSpeedThresholdMps:1.5, tangentLossScale:1.575, pushMemoryTicks:15})
const rearEnd=Object.freeze({minClosingMps:1.5,victimCapMps:1.5,rammerCutTicks:30})

async function loadVehicleMath() {
  const url = new URL('./vehicle_math.wasm', import.meta.url)
  let bytes
  if (url.protocol === 'file:') {
    const nodeFs = 'node:fs/promises'
    bytes = await (await import(/* @vite-ignore */ nodeFs)).readFile(url)
  } else {
    const response = await fetch(url)
    if (!response.ok) throw new Error('无法载入车辆数学模块')
    bytes = await response.arrayBuffer()
  }
  math = (await WebAssembly.instantiate(bytes)).instance.exports
}

export function initPhysics() {
  initialization ??= Promise.all([RAPIER.init(), loadVehicleMath()])
  return initialization
}

export function normalizeLoadout(loadout = baseCar) {
  if (![1,2].includes(loadout?.schemaVersion)) throw new Error('schemaVersion 须为 1 或 2')
  if (!['long','short'].includes(loadout.gear)) throw new Error('gear 须选 long 或 short')
  if (!Array.isArray(loadout.upgrades)) throw new Error('upgrades 须为数组')
  if (new Set(loadout.upgrades).size !== loadout.upgrades.length) throw new Error('upgrades 不能重复')
  if (loadout.upgrades.length>2) throw new Error('upgrades 超预算，最多两项')
  const allowed = loadout.schemaVersion===1 ? legacyUpgrades : upgrades
  const items=loadout.upgrades.map(id=>{
    const index=allowed.indexOf(id)
    if(index<0) throw new Error('upgrades 包含未知零件 '+id)
    return upgrades[index]
  })
  const normalized={schemaVersion:2,gear:loadout.gear,upgrades:items}
  if (Object.hasOwn(loadout,'miniBoostDurations')) {
    if (!items.includes('driftkit')) throw new Error('miniBoostDurations 需要装备漂移套件 driftkit')
    const durations=loadout.miniBoostDurations
    if (!Array.isArray(durations) || durations.length!==standardTiers.length)
      throw new Error('miniBoostDurations 须依次给出三档小喷时长（秒）')
    normalized.miniBoostDurations=standardTiers.map(({boost},index)=>{
      const seconds=durations[index], min=boost/PHYSICS_HZ, max=boost*maxMiniBoostMultiplier/PHYSICS_HZ
      if (!Number.isFinite(seconds) || seconds<min || seconds>max)
        throw new Error(`miniBoostDurations 第 ${index+1} 档须为 ${min} 至 ${max} 秒`)
      return Math.round(seconds*PHYSICS_HZ)/PHYSICS_HZ
    })
  }
  return normalized
}

export function vehicleSpec(loadout=baseCar,gripScale=1) {
  const normalized=normalizeLoadout(loadout), bought=new Set(normalized.upgrades)
  if(!Number.isFinite(gripScale) || gripScale<=0) throw new Error('gripScale 须为正数')
  const bumper=bought.has('bumper'),kit=bought.has('driftkit'),short=normalized.gear==='short'
  let miniTiers=kit?driftkitTiers:standardTiers
  if (normalized.miniBoostDurations) {
    miniTiers=driftkitTiers.map((tier,index)=>({...tier,boost:Math.round(normalized.miniBoostDurations[index]*PHYSICS_HZ)}))
  }
  return {
    massKg:bumper?210:150, lengthM:2.2, widthM:1.42, wheelbaseM:1.30,
    powerAccel:bought.has('motor')?7:5, gearFactor:short?1.30:1,
    driveLimitMps:short?27.5:32, brakeAccel:bought.has('brakes')?10.5:6.5,
    gripAccel:(bought.has('grip')?11:10)*gripScale, maxSteerRad:Math.fround(28*Math.PI/180),
    rackRate:4, impactYawScale:bumper?.60:1, driftLoss:kit?[.22,.32]:[.30,.42],
    miniTiers, drift:driftSettings, reverse:reverseSettings,
  }
}

export function driverRulesData(spec,timeoutTicks) {
  return {miniTiers:spec.miniTiers,miniAccel,miniCapMps,miniReleaseTicks,miniReleaseSlipRad,driftLoss:spec.driftLoss,
    wallScrape,heavyWallHit,rearEnd,rearGripBias:math.rear_grip_bias(),timeoutTicks}
}

function material(collider, friction, restitution) {
  return collider.setFriction(friction).setRestitution(restitution)
    .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
    .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min)
}

function createWalls(world, ribbon) {
  if (!ribbon.length) return []
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed())
  // Rapier uses the right-hand normal of each directed edge. The road
  // is on the right of the forward left wall and the reversed right wall.
  // The outer faces of the two 30 cm barriers face the opposite way.
  const forward = new Uint32Array(ribbon.length * 2)
  const reverse = new Uint32Array(forward.length)
  for (let i = 0; i < ribbon.length; i++) {
    const next = (i+1) % ribbon.length
    forward[2*i] = reverse[2*i+1] = i
    forward[2*i+1] = reverse[2*i] = next
  }
  return [0, 1, 2, 3].map(wallId => {
    const xyIndex = wallId < 2 ? 6 : 8
    const offset = [0, 0.30, 0, -0.30][wallId]
    const indices = wallId === 0 || wallId === 3 ? forward : reverse
    const vertices = new Float32Array(indices.length)
    ribbon.forEach((row, i) => {
      vertices[2*i] = row[xyIndex] - offset * row[4]
      vertices[2*i+1] = row[xyIndex+1] + offset * row[3]
    })
    const polyline = RAPIER.ColliderDesc.polyline(vertices, indices, RAPIER.PolylineFlags.ORIENTED)
    return world.createCollider(material(polyline, 0.22, 0.02), body)
  })
}

function heading(pose) {
  return pose.heading ?? math.atan2f(pose.ty, pose.tx)
}

// Entry scrub builds with the existing drift blend, then fades over the final 10 ticks.
const boundedUnit = value => Math.max(0,Math.min(1,value))
const neutralDrift = () => ({phase:'grip', direction:0, blend:0, turn:0, entryTicks:0, entryLoad:0, peakEntrySteer:0})
const forwardGear = () => ({gear:'forward',holdTicks:0})

function setDriveGear(state, before, brake, throttle) {
  if (state.gear === 'reverse') {
    // Keep reverse selected while coasting back, so reapplying the pedal is
    // predictable. A forward shove must be braked before reverse can engage.
    if (throttle > 0 || before.signedSpeedMps > reverseSettings.shiftSpeedMps ||
        (brake === 0 && before.speed < 0.03)) Object.assign(state,forwardGear())
    return
  }
  state.holdTicks = brake > 0 && before.speed <= reverseSettings.shiftSpeedMps ? state.holdTicks+1 : 0
  if (state.holdTicks === reverseSettings.holdTicks) state.gear = 'reverse'
}

function updateDrift(car, motion, action) {
  const state = car.drift
  const forward = Math.fround(motion.vx*motion.tx + motion.vy*motion.ty)
  const held = action.drift === true || action.drift === 1
  if (state.phase === 'grip' && held && forward >= driftSettings.minEntrySpeedMps && Math.abs(action.steer) >= driftSettings.minEntrySteer) {
    state.direction = Math.sign(action.steer)
    state.turn = action.steer
    state.phase = 'drift'
  }
  if (state.phase === 'drift') {
    state.turn = math.steer_next(state.turn,action.steer,1.8)
    if (held && forward >= driftSettings.minHoldSpeedMps) {
      const steerLoad = boundedUnit((state.direction * action.steer - 0.30) / 0.70)
      const addedSteer = Math.max(0,steerLoad - state.peakEntrySteer)
      const addedLoad = addedSteer * boundedUnit((motion.speed - 9) / 12)
      state.peakEntrySteer += addedSteer
      if (addedLoad > 0) {
        // Only the new share of loaded steering gets a fresh entry window.
        state.entryLoad += addedLoad
        state.entryTicks += (addedLoad / state.entryLoad) * (driftSettings.entryScrubTicks - state.entryTicks)
      }
      state.blend = Math.fround(Math.min(1, state.blend + 1/driftSettings.engageTicks))
      return
    }
    state.phase = 'recover'
  }
  if (state.phase === 'recover') {
    state.blend = Math.fround(Math.max(0, state.blend - 1/driftSettings.releaseTicks))
    if (state.blend < 1e-6) car.drift = neutralDrift()
  }
}

function createCar(world, pose, spec) {
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(pose.x, pose.y).setRotation(heading(pose))
    .setCcdEnabled(true).setCanSleep(false))
  const shape = RAPIER.ColliderDesc.roundCuboid(0.96, 0.57, 0.14).setMassProperties(spec.massKg, zero, 85*spec.massKg/150)
  const collider = world.createCollider(material(shape, 0.35, 0.05), body)
  const com = body.localCom()
  if (Math.abs(body.mass()-spec.massKg)>1e-4 || Math.abs(body.principalInertia()-85*spec.massKg/150)>1e-4 || com.x || com.y)
    throw new Error('车体质量属性不符合赛季规格')
  return {body, collider, steer: 0, spec, drift:neutralDrift(), drive:forwardGear(),cut:0}
}

function readCar({body, steer, drift, mechanics, drive, spec, cut}) {
  const {x,y} = body.translation()
  const {x:vx,y:vy} = body.linvel()
  const heading = body.rotation()
  const tx = math.cosf(heading), ty = math.sinf(heading)
  return {...publicMechanics(mechanics,spec.miniTiers), throttleCutTicks:cut, x, y, heading, tx, ty, slipAngle:math.body_slip(vx,vy,tx,ty),
    signedSpeedMps:Math.fround(vx*tx+vy*ty), driveGear:drive.gear, reverseHoldTicks:drive.holdTicks,
    driftPhase:drift.phase, driftDirection:drift.direction, driftBlend:drift.blend,
    vx, vy, angvel:body.angvel(), steer, speed:math.magnitude(vx,vy), enabled:body.isEnabled()}
}

// Steer the slide along the velocity vector and turn the body toward its slip target.
// Both impulses act on the collision body before the contact solver runs.
const bound = (value, min, max) => Math.max(min, Math.min(max, value))
function slideAssist(car, before, action, throttle, brake, power, limit, blend) {
  if (blend <= 0 || before.speed < 3) return
  const dt = 1 / PHYSICS_HZ
  const sign = car.drift.direction
  const steerIn = sign * action.steer
  const holding = car.drift.phase === 'drift'
  const speed = before.speed
  const pathX = before.vx / speed, pathY = before.vy / speed
  const targetSlip = holding ? sign * bound(0.39 + 0.12 * steerIn, 0.15, 0.52) : 0
  const bend = holding ? sign * bound(0.96 + 0.67 * steerIn, 0.08, 1.53) : (0.58 * sign + 0.85 * action.steer)
  const lateral = bend * car.spec.gripAccel
  const accel = Math.min(power*throttle, (limit - speed)/dt)
  const entryLoad = holding ? car.drift.entryLoad * Math.min(1, car.drift.entryTicks / 10) : 0
  car.drift.entryTicks = Math.max(0, car.drift.entryTicks - 1)
  const longitudinal = bound(accel,0,power) * (1-entryLoad)
    - brake * car.spec.brakeAccel - 0.55 - 8.5 * entryLoad
  const impulse = car.spec.massKg * dt * blend
  car.body.applyImpulse({x:impulse*(longitudinal*pathX-lateral*pathY), y:impulse*(longitudinal*pathY+lateral*pathX)},true)
  const yawTarget = lateral/speed + 7*(targetSlip-before.slipAngle)
  const yawAccel = bound(11*(yawTarget-before.angvel), -10, 10)
  car.body.applyTorqueImpulse(yawAccel*car.body.principalInertia()*dt*blend,true)
}

function tireStep(car, before, action, noBoost) {
  const spec = car.spec
  updateDrift(car,before,action)
  const {direction,blend} = car.drift
  const recovering = car.drift.phase === 'recover'
  const counter = Math.max(0, -direction*action.steer)
  // Countersteering is the driver's request to catch this slide. Use the
  // current request immediately; the physical steering rack still takes time.
  const command = car.drift.phase === 'drift' && !counter ? car.drift.turn : action.steer
  const steering = math.drift_steer(command,direction,blend,Number(recovering),before.slipAngle,before.angvel)
  car.steer = math.steer_next(car.steer, steering, spec.rackRate)
  const bonus=driveBonus(car.mechanics,before,action,spec.miniTiers,noBoost)
  let brake = action.brake
  let throttle = brake > 0 ? 0 : action.throttle
  let power = spec.powerAccel * spec.gearFactor
  let limit = spec.driveLimitMps + bonus.cap
  setDriveGear(car.drive,before,brake,throttle)
  if (car.drive.gear === 'reverse') {
    throttle = -brake
    brake = throttle < 0 ? 0 : reverseSettings.coastDecel/spec.brakeAccel
    power = reverseSettings.powerAccel
    limit = reverseSettings.driveLimitMps
  } else if (throttle > 0 && before.signedSpeedMps < -0.03) {
    brake = throttle
    throttle = 0
  }
  const ptr = math.axles(before.x, before.y, before.heading, before.vx, before.vy, before.angvel,
    car.steer, throttle, brake, power, limit, spec.brakeAccel, spec.gripAccel, blend,
    recovering ? Math.min(1,2*blend) : counter*blend, spec.driftLoss[0], spec.driftLoss[1])
  const result = new Float32Array(math.memory.buffer, ptr, 16)
  for (const i of [0,8]) {
    car.body.applyImpulseAtPoint({x:result[i]*spec.massKg/150*(1-blend), y:result[i+1]*spec.massKg/150*(1-blend)}, {x:result[i+2], y:result[i+3]}, true)
  }
  slideAssist(car,before,action,throttle,brake,power,limit,blend)
  // Retire only excess speed delivered by the bonus tires. A collision can
  // impart independent overspeed. It is never clipped to the gearbox limit.
  const forward=before.vx*before.tx+before.vy*before.ty
  let extra=0
  if(bonus.accel>0 && car.drive.gear==='forward' && throttle>0) {
    extra=Math.min(bonus.accel*throttle/PHYSICS_HZ, Math.max(0,limit-forward))
    car.body.applyImpulse({x:before.tx*extra*spec.massKg,y:before.ty*extra*spec.massKg},true)
  }
  const excess=Math.max(0,forward-spec.driveLimitMps)
  let credit=Math.min(car.mechanics.overspeedCredit,excess)
  if(bonus.cap>0 && action.throttle>0 && !action.brake) {
    const drive=((result[0]+result[8])*before.tx+(result[1]+result[9])*before.ty)/150 + extra
    credit+=Math.max(0,Math.max(0,forward+drive-spec.driveLimitMps)-excess)
  } else if(credit>0) {
    const decay=Math.min(credit,1.6/PHYSICS_HZ)
    car.body.applyImpulse({x:-before.tx*decay*spec.massKg,y:-before.ty*decay*spec.massKg},true)
    credit-=decay
  }
  car.mechanics.overspeedCredit=Math.fround(credit)
}

const freshContact=()=>({rammer:null,decided:false,gain:0,quiet:30})
function contactCorrection(world, cars, before, episode) {
  const push=cars.map(()=>({x:0,y:0})),localX=[null,null]
  let rearEndStart=null
  const angular = cars.map(() => 0)
  let carContact = false
  if (cars.length === 2 && before.every(s => s.enabled)) {
    world.contactPair(cars[0].collider, cars[1].collider, (m, flipped) => {
      const i1 = flipped ? 1 : 0
      const i2 = 1-i1
      const [a,b] = [before[i1], before[i2]]
      const n = m.normal()
      for (let i = 0; i < m.numContacts(); i++) {
        const jn = m.contactImpulse(i), jt = m.contactTangentImpulse(i)
        if (m.contactDist(i) <= 0 || jn || jt) carContact = true
        if (!jn && !jt) continue
        const p = m.localContactPoint1(i), q = m.localContactPoint2(i)
        const jx=jn*n.x-jt*n.y,jy=jn*n.y+jt*n.x
        push[i2].x+=jx;push[i2].y+=jy
        push[i1].x-=jx;push[i1].y-=jy
        localX[i1]??=p.x;localX[i2]??=q.x
        const args = [a.x,a.y,a.heading,b.x,b.y,b.heading,p.x,p.y,q.x,q.y,n.x,n.y,jn,jt]
        angular[i1] = Math.fround(angular[i1] + math.angular_impulse(...args,0))
        angular[i2] = Math.fround(angular[i2] + math.angular_impulse(...args,1))
      }
    })
  }
  if(carContact) {
    episode.quiet=0
    if(!episode.decided && localX[0]!==null) {
      episode.decided=true
      for(const i of [0,1]) {
        const a=before[i],b=before[1-i]
        const closing=(a.vx-b.vx)*a.tx+(a.vy-b.vy)*a.ty
        if(localX[i]>.6 && localX[1-i]<-.3 && closing>rearEnd.minClosingMps) {
          episode.rammer=i
          cars[i].cut=rearEnd.rammerCutTicks
          rearEndStart={rammer:i,victim:1-i}
          break
        }
      }
    }
  } else if(episode.quiet<30 && ++episode.quiet===30) Object.assign(episode,freshContact())
  const rammer=carContact?episode.rammer:null,victim=rammer===null?null:1-rammer
  if(victim!==null) {
    const car=cars[victim], impulse=push[victim],gain=math.magnitude(impulse.x/car.spec.massKg,impulse.y/car.spec.massKg)
    if(gain>0){
      const allowed=Math.min(gain,Math.max(0,rearEnd.victimCapMps-episode.gain))
      episode.gain+=allowed
      if(allowed<gain) {
        const remove=1-allowed/gain
        car.body.applyImpulse({x:-impulse.x*remove,y:-impulse.y*remove},true)
        // Account only for car-pair impulse retained after the rear-end cap.
        impulse.x*=1-remove
        impulse.y*=1-remove
      }
    }
  }
  const impact = cars.map(({body,spec}, slot) => {
    const inertia=85*spec.massKg/150
    const role=slot===rammer?'rammer':slot===victim?'victim':null
    const deltaOmega = Math.fround(angular[slot]/inertia)
    const torque = Math.fround((spec.impactYawScale*(role==='victim'?.20:1)-1)*angular[slot])
    if (torque) body.applyTorqueImpulse(torque,true)
    return {role,deltaOmega, compensation: Math.fround(torque/inertia), angvel:body.angvel()}
  })
  return {carContact, impact, rammer,victim,rearEndStart,push}
}

// Each actual external impulse can fund at most one wall impulse. The whole
// vector scales on spending, so skewed normals cannot spend its magnitude twice.
function spendPush(credits, nx, ny, wallNs) {
  let need=wallNs
  for (const credit of credits) {
    if (need<=0) break
    const toward=credit.x*nx+credit.y*ny
    if (toward<=0) continue
    const used=Math.min(need,toward), keep=1-used/toward
    credit.x*=keep
    credit.y*=keep
    need-=used
  }
  return wallNs-need
}
function resolveWallContact(world, walls, car, beforeRadS, solverRadS, impact, credits) {
  const budgetByManifold = []
  const diagnostic={normalImpulseNs:0,protectedImpulseNs:0,extraTangentLossMps:0}
  const coefficient=heavyWallHit.tangentLossScale
  let touching = false, normalImpulseNs = 0, drag=0
  if (!car.body.isEnabled()) return {touching, drag, diagnostic, adjustment:null}
  for (const wall of walls) {
    world.contactPair(wall, car.collider, (m, flipped) => {
      let manifoldJn=0;
      for (let i=0; i<m.numContacts(); i++) {
        const impulse = m.contactImpulse(i)
        if (m.contactDist(i) <= 0 || impulse > 0) touching = true
        manifoldJn += impulse;
        normalImpulseNs += impulse
      }
      if (coefficient>0 && manifoldJn>0) {
        const n=m.normal();
        // The queried pair is wall, car. Rapier's normal goes shape 1 -> shape 2.
        // Car toward wall is -n when the queried shapes are in manifold order.
        const sign=flipped?1:-1;
        const covered=spendPush(credits,sign*n.x,sign*n.y,manifoldJn);
        budgetByManifold.push({tx:-n.y,ty:n.x,jn:manifoldJn,covered});
      }
    })
  }
  // Scale the drag by normal velocity absorbed by the wall this step. A
  // zero-load resting manifold does not scrub the tangential velocity.
  if(normalImpulseNs>0) {
    const velocity=car.body.linvel(),speed=math.magnitude(velocity.x,velocity.y)
    if(speed>wallScrape.floorMps) {
      drag=Math.min(1,normalImpulseNs/(car.spec.massKg*.1))
      const scale=(speed-(speed-wallScrape.floorMps)*wallScrape.rate*drag/PHYSICS_HZ)/speed
      car.body.setLinvel({x:velocity.x*scale,y:velocity.y*scale},true)
    }
  }
  const covered=budgetByManifold.reduce((total,m)=>total+m.covered,0);
  const ownWallNs=Math.max(0,normalImpulseNs-covered)
  diagnostic.normalImpulseNs=normalImpulseNs
  diagnostic.protectedImpulseNs=covered
  const excessDeltaV = Math.max(0, ownWallNs/car.spec.massKg-heavyWallHit.normalSpeedThresholdMps);
  if (budgetByManifold.length && excessDeltaV>0) {
    const v=car.body.linvel();
    for (const {tx,ty,jn,covered} of budgetByManifold) {
      const speedT=v.x*tx+v.y*ty;
      const change=Math.sign(speedT)*Math.min(Math.abs(speedT),coefficient*excessDeltaV*((jn-covered)/ownWallNs));
      diagnostic.extraTangentLossMps+=Math.abs(change)
      v.x-=change*tx;
      v.y-=change*ty;
    }
    car.body.setLinvel(v,true);
  }
  if (normalImpulseNs <= 0) return {touching, drag, diagnostic, adjustment:null}
  // A wall can arrest an existing rotation or add spin. Preserve the former,
  // the tire torque already applied, and the signed kart-to-kart impulse.
  const sign = Math.sign(solverRadS)
  const inherited = sign*(beforeRadS+impact.deltaOmega)
  const excess = Math.max(0,Math.abs(solverRadS)-wallYawKnee)
  const softened = wallYawKnee+excess/(1+excess/wallYawRange)
  const excessSpin = Math.abs(solverRadS)-Math.max(softened,inherited)
  if (excessSpin <= .01) return {touching, drag, diagnostic, adjustment:null}
  car.body.setAngvel(car.body.angvel()-sign*excessSpin,true)
  impact.angvel = car.body.angvel()
  return {touching, drag, diagnostic, adjustment:{beforeRadS,solverRadS,afterRadS:impact.angvel,normalImpulseNs}}
}

export function createPhysics(track, poses, loadouts = poses.map(() => baseCar), options = {}) {
  if (!math) throw new Error('请先调用 initPhysics()')
  if (poses.length < 1 || poses.length > 2 || loadouts.length !== poses.length) throw new Error('车位和装配数量不匹配')
  const rules={slipstream:options.slipstream??true,miniTurbo:options.miniTurbo??true}
  if(!track.length && track.lap_length_m) track={...track,length:track.lap_length_m}
  const specs = loadouts.map(loadout=>vehicleSpec(loadout,options.gripScale??1))
  const episode=freshContact()
  const pushCredits=poses.map(()=>[])
  let world = new RAPIER.World(zero)
  world.timestep = 1/PHYSICS_HZ
  world.numSolverIterations = 4
  world.numInternalPgsIterations = 4
  world.maxCcdSubsteps = 1
  let walls = createWalls(world, track.ribbon)
  const cars = poses.map((pose,i) => createCar(world, pose, specs[i]))
  cars.forEach((car,i)=>{car.mechanics=freshMechanics(track,poses[i])})
  return {
    read: () => cars.map(readCar),
    step(actions,progress) {
      const before = cars.map(readCar)
      const effective=actions.map((action,i)=>{
        if(!cars[i].cut || !before[i].enabled) return action
        cars[i].cut--
        return {...action,throttle:0}
      })
      cars.forEach((car,slot) => {
        if (before[slot].enabled) tireStep(car,before[slot],effective[slot],options.noBoost===true)
      })
      const angularBeforeSolver = cars.map(car=>car.body.angvel())
      world.step()
      const angularAfterSolver = cars.map(car=>car.body.angvel())
      const result = contactCorrection(world,cars,before,episode)
      for (const [i,push] of result.push.entries()) {
        pushCredits[i]=pushCredits[i].filter(c=>--c.remaining>0 && (c.x!==0||c.y!==0))
        if (push.x!==0||push.y!==0) pushCredits[i].push({...push,remaining:heavyWallHit.pushMemoryTicks})
      }
      const wall = cars.map((car,i)=>resolveWallContact(world,walls,car,
        angularBeforeSolver[i],angularAfterSolver[i],result.impact[i],pushCredits[i]))
      const contacts={...result,miniInterrupt:cars.map(()=>null),wallDiagnostics:wall.map(w=>w.diagnostic),wallDrag:wall.map(w=>w.drag),wallContact:wall.map(w=>w.touching),wallImpact:wall.map(w=>w.adjustment)}
      if(rules.slipstream || rules.miniTurbo)
        updateMechanics(track,cars,before,cars.map(readCar),effective,contacts,progress,rules,math.atan2f)
      return contacts
    },
    disable(slot) {
      const car = cars[slot]
      car.body.setEnabled(false)
      Object.assign(episode,freshContact());car.cut=0;pushCredits[slot]=[]
      car.drift = neutralDrift()
      car.drive = forwardGear()
      car.mechanics = freshMechanics(track,car.body.translation())
    },
    reset(slot, pose) {
      const car = cars[slot]
      car.body.setTranslation({x:pose.x,y:pose.y},true)
      car.body.setRotation(heading(pose),true)
      car.body.setLinvel(zero,true)
      car.body.setAngvel(0,true)
      car.steer = 0
      Object.assign(episode,freshContact());car.cut=0;pushCredits[slot]=[]
      car.drift = neutralDrift()
      car.drive = forwardGear()
      car.mechanics = freshMechanics(track,pose)
      car.body.setEnabled(true)
    },
    snapshot: () => world.takeSnapshot(),
    driftStates: () => cars.map(car=>({...car.drift})),
    mechanicStates: () => structuredClone(cars.map(car=>car.mechanics)),
    contactState: () => ({...episode,cut:cars.map(car=>car.cut),...(pushCredits.some(c=>c.length)?{pushCredits:structuredClone(pushCredits)}:{})}),
    driveStates: () => cars.map(car=>({...car.drive})),
    restore(bytes, actualSteers, driftStates = cars.map(neutralDrift), mechanicStates, driveStates = cars.map(forwardGear), contactState={...freshContact(),cut:cars.map(()=>0)}) {
      if (driftStates.length !== cars.length) throw new Error('漂移快照车位数不一致')
      if (driveStates.length !== cars.length) throw new Error('挡位快照车位数不一致')
      if (actualSteers.length !== cars.length) throw new Error('快照车位数不一致')
      if(contactState.cut?.length!==cars.length) throw new Error('碰撞快照车位数不一致')
      const next = RAPIER.World.restoreSnapshot(bytes)
      for(let i=0;i<cars.length;i++) pushCredits[i]=structuredClone(contactState.pushCredits?.[i]??[])
      const {rammer,decided,gain,quiet,cut}=contactState
      Object.assign(episode,{rammer,decided,gain,quiet})
      walls = walls.map(c => next.getCollider(c.handle))
      cars.forEach((car,i) => {
        car.body = next.getRigidBody(car.body.handle)
        car.collider = next.getCollider(car.collider.handle)
        car.cut=cut[i]
        car.steer = actualSteers[i]
        car.drift = {...neutralDrift(), ...driftStates[i]}
        car.drive = {...driveStates[i]}
        const fresh=freshMechanics(track,car.body.translation())
        car.mechanics = mechanicStates ? structuredClone(mechanicStates[i]) : fresh
        if(!rules.slipstream) car.mechanics.wake=fresh.wake
        if(!rules.miniTurbo) car.mechanics.mini=fresh.mini
        if(!rules.slipstream && !rules.miniTurbo) car.mechanics.overspeedCredit=0
      })
      world.free()
      world = next
    },
    free: () => world.free(),
  }
}
