// Earn charge from the resolved motion on the road. Consume an already earned
// mini turbo before the tire step so the release input takes effect immediately.
import {insideRibbon, project} from './track.mjs'

const WAKE_CHARGE = 36
const tiers = rows=>Object.freeze(rows.map(([ticks,curve,travel,boost])=>Object.freeze({ticks,curve,travel,boost})))
export const standardTiers=tiers([[16,.12,.08,30],[40,.50,.40,54],[70,1.10,.90,84]])
export const driftkitTiers=tiers([[13,.096,.064,36],[32,.40,.32,65],[56,.88,.72,101]])
export const maxMiniBoostMultiplier=1.5
export const miniAccel=8, miniCapMps=4
export const miniReleaseTicks = 36
export const miniReleaseSlipRad = 0.17
const MINI_COOLDOWN = 90
const wrapGap = (lead, follow, length) => (lead-follow+length*1.5)%length-length*.5
const dot = (x,y,tx,ty) => x*tx+y*ty
const forward = car => dot(car.vx,car.vy,car.tx,car.ty)

function wakeState() {
  return {phase:'idle', chargeTicks:0, ticks:0, cooldown:0, grace:0}
}
function miniState() {
  return {phase:'idle', validTicks:0, curve:0, travel:0, released:0, dirty:false, tier:0, ticks:0, cooldown:0}
}
export function freshMechanics(track,pose) {
  const route=track.ribbon.length ? project(track,pose.x,pose.y) : null
  return {wake:wakeState(),mini:miniState(),route,overspeedCredit:0}
}
const emptyTier={ticks:0,curve:0,travel:0}
function tierProgress(mini,target,from=emptyTier) {
  return Math.max(0,Math.min(1,(mini.validTicks-from.ticks)/(target.ticks-from.ticks),
    (mini.curve-from.curve)/(target.curve-from.curve),(mini.travel-from.travel)/(target.travel-from.travel)))
}
function earnedTier(mini,table) {
  return table.reduce((tier,next)=>tier+Number(mini.validTicks>=next.ticks &&
    mini.curve>=next.curve && mini.travel>=next.travel),0)
}
export function publicMechanics({wake,mini},table=standardTiers) {
  const boosting=mini.phase==='boost',tier=boosting?mini.tier:earnedTier(mini,table)
  return {
    slipstreamPhase:wake.phase, slipstreamCharge:wake.phase==='boost'?0:wake.chargeTicks/WAKE_CHARGE,
    slipstreamTicks:wake.ticks, miniBoostPhase:mini.phase, miniBoostTier:tier,
    miniBoostCharge:boosting?0:tierProgress(mini,table[0]), miniBoostTicks:mini.ticks,
    miniBoostNextCharge:boosting?0:tier===table.length?1:tierProgress(mini,table[tier],table[tier-1]),
  }
}
export function driveBonus({wake,mini,route},car,action,table=standardTiers,noBoost=false) {
  if(mini.phase==='ready' && Math.abs(car.slipAngle) < miniReleaseSlipRad && !action.drift && action.brake===0 && action.throttle>=.35 &&
     route?.legal && route.forward && car.driveGear!=='reverse' && forward(car)>=5 &&
     (car.driftPhase==='drift' || (mini.released>0 && mini.released<miniReleaseTicks))) {
    mini.tier=earnedTier(mini,table)
    if(mini.tier>0) {
      mini.phase='boost'
      mini.ticks=table[mini.tier-1].boost
    }
  }
  const draft=wake.ticks>0, exit=mini.ticks>0 && !noBoost
  return {accel:exit?miniAccel:draft?2:0,cap:exit?miniCapMps:draft?3:0}
}
function spendTick(state,reset,cooldown) {
  if(state.ticks>0) {
    state.ticks--
    if(!state.ticks) Object.assign(state,reset(),{cooldown})
    return true
  }
  if(state.cooldown>0) {state.cooldown--;return true}
  return false
}

function updateWake(state,car,other,road,otherRoad,track,progressGap,action,touched,protectedContact) {
  if(touched || !other?.enabled || !road?.legal || !otherRoad?.legal || !road.forward ||
     car.driveGear==='reverse' || forward(car)<=0 || action.brake>0) {
    // Keep the post-boost lock even if the driver brakes or makes contact.
    Object.assign(state,wakeState(),{cooldown:state.ticks?90:Math.max(0,state.cooldown-1)})
    return
  }
  if(spendTick(state,wakeState,90)) return
  // The kart struck from behind cannot continue drafting the offender in this
  // geometry. Keep its already banked charge through the contact itself.
  if(protectedContact && state.chargeTicks>0) return
  const dx=other.x-car.x, dy=other.y-car.y
  const behind=dot(dx,dy,other.tx,other.ty)
  const lateral=Math.abs(-dx*other.ty+dy*other.tx)
  const separation=track.ribbon.length ? wrapGap(otherRoad.s,road.s,track.length) : behind
  const moving=forward(car)>=8 && forward(other)>=8 &&
    dot(car.tx,car.ty,other.tx,other.ty)>.94 &&
    dot(car.vx,car.vy,other.vx,other.vy)>.92*car.speed*other.speed &&
    road.forward && otherRoad.forward
  const behindOnRoad=separation>0 && separation<=14 &&
    (progressGap===null || (progressGap>0 && progressGap<=14000))
  if(!moving || !behindOnRoad || behind<.4 || behind>12 || lateral>3.7) {
    Object.assign(state,wakeState())
    return
  }
  const width=.86+.018*behind
  if(lateral<=width && behind>=2.35) {
    state.grace=0
    state.chargeTicks=Math.min(WAKE_CHARGE,state.chargeTicks+1)
    state.phase=state.chargeTicks===WAKE_CHARGE?'ready':'charging'
  } else if(state.phase==='ready' && lateral>width && action.throttle>=.35) {
    state.phase='boost';state.ticks=96
  } else if(state.phase!=='ready' || ++state.grace>24) {
    Object.assign(state,wakeState())
  }
}

function updateMini(state,prior,car,road,priorRoad,track,action,touched,angle,table) {
  if(touched || !road?.legal || !road.forward || car.driveGear==='reverse' || forward(car)<5 || action.brake>0) {
    const dirty=car.driftPhase==='drift'
    Object.assign(state,miniState(),{dirty,cooldown:state.phase==='boost'?MINI_COOLDOWN:Math.max(0,state.cooldown-1)})
    return
  }
  if(state.phase==='boost') {
    // Zero ticks remaining means the frame just completed was the last powered
    // frame. Keep the visible phase through that frame for a full 36-frame cue.
    if(state.ticks>0) state.ticks--
    else Object.assign(state,miniState(),{cooldown:MINI_COOLDOWN-1,dirty:car.driftPhase==='drift'})
    return
  }
  if(state.cooldown>0) {
    state.cooldown--
    state.dirty=car.driftPhase==='drift'
    return
  }
  if(car.driftPhase==='drift') {
    if(prior.driftPhase!=='drift') Object.assign(state,miniState())
    if(state.dirty || !priorRoad || !track.ribbon.length) return
    const sign=car.driftDirection
    const ds=wrapGap(road.s,priorRoad.s,track.length)
    const da=sign*angle(priorRoad.tx*road.ty-priorRoad.ty*road.tx,
      dot(priorRoad.tx,priorRoad.ty,road.tx,road.ty))
    const turn=sign*angle(prior.vx*car.vy-prior.vy*car.vx,dot(prior.vx,prior.vy,car.vx,car.vy))
    if(ds>0 && ds<1.5 && da>0.0002 && sign*car.slipAngle>.07 && sign*car.slipAngle<.70) {
      state.validTicks++
      state.curve=Math.fround(state.curve+da)
      state.travel=Math.fround(Math.max(0,state.travel+turn))
      state.phase=earnedTier(state,table)>0?'ready':'charging'
    }
    return
  }
  if(state.phase!=='ready' || action.drift || ++state.released>=miniReleaseTicks) {
    Object.assign(state,miniState());return
  }
}

export function updateMechanics(track,cars,before,after,actions,contacts,progress,rules,angle) {
  const priorRoads=cars.map(car=>car.mechanics.route)
  const roads=after.map((m,i)=>{
    if(!m.enabled) return null
    if(!track.ribbon.length) return {legal:true,forward:forward(m)>0,tx:m.tx,ty:m.ty}
    const p=priorRoads[i]
      ?project(track,m.x,m.y,priorRoads[i].index-6,13)
      :project(track,m.x,m.y)
    return {...p,legal:insideRibbon(track,m.x,m.y,p.index),forward:dot(m.vx,m.vy,p.tx,p.ty)>0}
  })
  for(let i=0;i<cars.length;i++) {
    const m=cars[i].mechanics
    if(!after[i].enabled) continue
    const protectedContact=contacts.carContact && contacts.victim===i
    const touched=contacts.wallContact[i] || (contacts.carContact && !protectedContact)
    if(rules.slipstream) {
      const gap=progress?.length===2 ? progress[1-i]-progress[i] : null
      updateWake(m.wake,after[i],after[1-i],roads[i],roads[1-i],track,gap,actions[i],touched,protectedContact)
    }
    if(rules.miniTurbo) {
      const prior=m.mini.phase,activeTicks=m.mini.ticks
      updateMini(m.mini,before[i],after[i],roads[i],priorRoads[i],track,actions[i],touched,angle,cars[i].spec.miniTiers)
      if(prior!=='idle' && m.mini.phase==='idle' && !(prior==='boost' && activeTicks===0)) {
        contacts.miniInterrupt[i]=contacts.wallContact[i]?'wall':
          touched?(contacts.rammer===i?'rammer':'car'):
          actions[i].brake>0?'brake':
          !roads[i]?.legal || !roads[i].forward || after[i].driveGear==='reverse' || forward(after[i])<5?'route':
          prior==='ready'?'expired':'release'
      }
    }
    m.route=roads[i]
  }
}
