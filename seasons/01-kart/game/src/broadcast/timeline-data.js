// One typed column per observed quantity. String dictionaries travel with the buffers.
import {playLocalReplay} from '../local-replays.mjs';
import {planFinishCoverage} from './finish-coverage.js';
// Tier changes and release can occur between 20 Hz decisions. The replay HUD
// and its event picker need the reward state from the completed physics tick.
const perTick = {x:Float32Array,y:Float32Array,heading:Float32Array,actualSteer:Float32Array,vx:Float32Array,vy:Float32Array,
  miniBoostCharge:Float32Array,miniBoostNextCharge:Float32Array,miniBoostTier:Uint8Array,miniBoostTicks:Uint16Array};
const integers = {progressMm:Int32Array, completedLaps:Uint8Array,rank:Uint8Array,nextGate:Uint16Array,
  slipstreamTicks:Uint16Array, throttleCutTicks:Uint16Array,
  resetHoldTicks:Uint16Array,reverseHoldTicks:Uint16Array,driftDirection:Int8Array};
const floats = ['s','lateralM','slipAngle','driftBlend','yawRate','signedSpeedMps','slipstreamCharge'];
const enums = ['phase','driveGear','driftPhase','slipstreamPhase'];
const flags = ['stalled','wrongWay'];
const timestamps = ['lastGateTimeQ','finishTimeQ'];
function carTape(ticks) {
  const size=Math.ceil(ticks/3)+1, cols={},dict={};
  for(const [k,Type] of Object.entries(perTick)) cols[k]=new Type(ticks+1);
  cols.miniBoostPhase=new Uint8Array(ticks+1);dict.miniBoostPhase=[];
  for(const k of floats) cols[k]=new Float32Array(size);
  for(const [k,Type] of Object.entries(integers)) cols[k]=new Type(size);
  for(const k of [...flags,...enums]) cols[k]=new Uint8Array(size);
  for(const k of timestamps) cols[k]=new Float64Array(size);
  for(const k of enums) dict[k]=[];
  return {cols,dict};
}
function enumIndex(dictionary,value) {
  const index=dictionary.indexOf(value);
  return index>=0?index:dictionary.push(value)-1;
}
function write(tape,tick,car,final) {
  const {cols,dict}=tape;
  for(const k in perTick) cols[k][tick]=car[k]??0;
  cols.miniBoostPhase[tick]=enumIndex(dict.miniBoostPhase,car.miniBoostPhase);
  if(tick%3 && !final) return;
  const i=Math.ceil(tick/3);
  for(const k of floats) cols[k][i]=car[k]??0;
  for(const k in integers) cols[k][i]=car[k]??0;
  for(const k of flags) cols[k][i]=Number(!!car[k]);
  for(const k of timestamps) cols[k][i]=car[k]??-1;
  for(const k of enums) cols[k][i]=enumIndex(dict[k],car[k]);
}
function verifyResult(actual,h) {
  // The judge authenticates checkpoints on load. Also compare the actual run to the
  // checkpoint hashes, events and standings before publishing a graphics timeline.
  if(actual.ticks!==h.ticks || actual.checkpoints.length!==h.checkpoints.length ||
     actual.checkpoints.some((c,i)=>['worldHash','appHash'].some(k=>c[k]!==h.checkpoints[i][k])))
    throw Error('导播重算检查点不一致');
  const canonical=v=>v&&typeof v==='object'?(Array.isArray(v)?v.map(canonical):
    Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]))):v;
  for(const k of ['events','result','commands','actions'])
    if(JSON.stringify(canonical(actual[k]))!==JSON.stringify(canonical(h[k]))) throw Error('导播重算记录不一致 '+k);
}
export async function collectTimeline(heat,{signal,onProgress}={}) {
  signal?.throwIfAborted();
  const playback=await playLocalReplay(heat);
  try {
    const slots=heat.slots.right?['left','right']:['left'], tapes=slots.map(()=>carTape(heat.ticks));
    const firstCrossing=heat.events.find(event=>event.type==='finish');
    let finishSequence=null;
    for(;;) {
      const race=playback.race,tick=race.tick, obs=race.observe('left');
      if(tick===firstCrossing?.tick)finishSequence=planFinishCoverage(race.track,heat.events,[obs.self,obs.other]);
      write(tapes[0],tick,obs.self,race.done);
      if(obs.other) write(tapes[1],tick,obs.other,race.done);
      if(race.done) break;
      if(tick%600===0){signal?.throwIfAborted();onProgress?.(tick/heat.ticks);}
      playback.step();
    }
    verifyResult(playback.race.heat(),heat);
    onProgress?.(1);
    return {tapes,track:playback.race.track,finishSequence};
  } finally { playback.dispose(); }
}
export function readCar(tape,slot,t,ticks) {
  const {cols,dict}=tape, i=t===ticks?Math.ceil(t/3):Math.floor(t/3),c={slot};
  for(const k in perTick) c[k]=cols[k][t];
  c.miniBoostPhase=dict.miniBoostPhase[cols.miniBoostPhase[t]];
  for(const k of floats) c[k]=cols[k][i];
  for(const k in integers) c[k]=cols[k][i];
  for(const k of flags) c[k]=!!cols[k][i];
  for(const k of enums) c[k]=dict[k][cols[k][i]];
  for(const k of timestamps) c[k]=cols[k][i]<0?null:cols[k][i];
  c.speed=Math.hypot(c.vx,c.vy);
  return c;
}
