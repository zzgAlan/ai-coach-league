import {deflateSync,inflateSync} from 'fflate';
import {sha256} from '@noble/hashes/sha256';
import {bytesToHex} from '@noble/hashes/utils';
import {reverseSettings,heavyWallHit} from './physics.mjs';

export const digest=bytes=>bytesToHex(sha256(bytes));
const encoder=new TextEncoder();
// v1 tagged canonical state. All lengths and signed integer values are little-endian
// 32-bit; nonintegers and larger timeQ values are IEEE-754 binary64.
export function stateBytes(value) {
  const parts=[], num=new DataView(new ArrayBuffer(8));
  function write(n,size,format) {
    num[format](0,n,true);
    for(let i=0;i<size;i++) parts.push(num.getUint8(i));
  }
  function visit(v) {
    if(v===null) {parts.push(0);return;}
    if(typeof v==='boolean') {parts.push(v?2:1);return;}
    if(typeof v==='number') {
      if(!Number.isFinite(v)) throw new Error('状态含非有限数值');
      if(Number.isInteger(v) && v>=-2147483648 && v<=2147483647) {parts.push(3);write(v,4,'setInt32');}
      else {parts.push(4);write(v,8,'setFloat64');}
      return;
    }
    if(typeof v==='string') {
      const s=encoder.encode(v);
      parts.push(5);write(s.length,4,'setUint32');for(const b of s) parts.push(b);
      return;
    }
    if(Array.isArray(v)) {parts.push(6);write(v.length,4,'setUint32');v.forEach(visit);return;}
    const keys=Object.keys(v).sort();
    parts.push(7);write(keys.length,4,'setUint32');
    for(const k of keys){visit(k);visit(v[k]);}
  }
  visit(value);
  return Uint8Array.from(parts);
}
export function pack(bytes) {
  let raw='';
  for(let i=0;i<bytes.length;i+=0x4000) raw+=String.fromCharCode(...bytes.subarray(i,i+0x4000));
  return btoa(raw);
}
export function unpack(str) {
  return Uint8Array.from(atob(str),c=>c.charCodeAt(0));
}
export const SLOTS=['left','right'];
export const HEAT_VERSION=6;
export const RESET_HOLD_TICKS=60;
export function timeoutTicksFor(track) {
  return 60*Math.max(150,Math.ceil(0.3*track.lap_length_m));
}
const defaults=Object.freeze({slipstream:true,miniTurbo:true});
export function raceRules(input={},requireBoth=false) {
  if(!input || typeof input!=='object' || Array.isArray(input)) throw new Error('比赛规则须为对象');
  for(const key of Object.keys(input)) {
    if(!Object.hasOwn(defaults,key) || typeof input[key]!=='boolean') throw new Error('无效的比赛规则 '+key);
  }
  if(requireBoth && (!Object.hasOwn(input,'miniTurbo') || !Object.hasOwn(input,'slipstream'))) throw new Error('回放缺少完整比赛规则');
  return Object.freeze({...defaults,...input});
}
export function checkAppState(app,rules,slotCount,timeoutTicks) {
  if(app?.schemaVersion!==HEAT_VERSION || !Array.isArray(app.driftStates) || app.driftStates.length!==slotCount)
    throw new Error('检查点缺少 v6 漂移状态');
  if(!Array.isArray(app.driveStates) || app.driveStates.length!==slotCount || app.driveStates.some(s=>
    !s || !['forward','reverse'].includes(s.gear) || !Number.isInteger(s.holdTicks) || s.holdTicks<0 ||
    s.holdTicks>reverseSettings.holdTicks || (s.gear==='reverse') !== (s.holdTicks===reverseSettings.holdTicks)))
    throw new Error('检查点缺少有效的 v6 挡位状态');
  if(!Array.isArray(app.state) || app.state.length!==slotCount || app.state.some(c=>
    !c || typeof c.stalled!=='boolean' || !Number.isInteger(c.resetHoldTicks) ||
    c.resetHoldTicks<0 || c.resetHoldTicks>RESET_HOLD_TICKS))
    throw new Error('检查点缺少有效的主动复位状态');
  if(app.timeoutTicks!==timeoutTicks || !Number.isInteger(app.tick) || app.tick<0 || app.tick>timeoutTicks)
    throw new Error('检查点与本场超时不一致');
  const contact=app.contactState;
  if(!contact || typeof contact.decided!=='boolean' || !Number.isFinite(contact.gain) || contact.gain<0 ||
    !(contact.rammer===null || (slotCount===2 && [0,1].includes(contact.rammer))) ||
    !Number.isInteger(contact.quiet) || contact.quiet<0 || contact.quiet>30 ||
    !Array.isArray(contact.cut) || contact.cut.length!==slotCount ||
    contact.cut.some(t=>!Number.isInteger(t) || t<0 || t>30))
    throw new Error('检查点缺少有效的追尾或断油状态');
  if(contact.pushCredits!==undefined) {
    const rows=contact.pushCredits;
    if(!Array.isArray(rows) || rows.length!==slotCount || rows.some(row=>
      !Array.isArray(row) || row.length>heavyWallHit.pushMemoryTicks ||
      row.some(c=>!c || !Number.isFinite(c.x) || !Number.isFinite(c.y) ||
        !Number.isInteger(c.remaining) || c.remaining<1 || c.remaining>heavyWallHit.pushMemoryTicks)))
      throw new Error('检查点推挤冲量无效');
  }
  const recorded=raceRules(app.rules,true);
  if(recorded.slipstream!==rules.slipstream || recorded.miniTurbo!==rules.miniTurbo)
    throw new Error('检查点与本场比赛规则不一致');
  if(!Array.isArray(app.mechanicStates) || app.mechanicStates.length!==slotCount || app.mechanicStates.some(s=>
    !s?.wake || !s.mini || !Number.isInteger(s.mini.tier) || s.mini.tier<0 || s.mini.tier>3))
    throw new Error('检查点缺少尾流或小喷状态');
}
export function quantize(action,human=false) {
  if(!action || typeof action!=='object') return null;
  const {drift=false,reset=false}=action;
  if(typeof drift!=='boolean' || typeof reset!=='boolean') return null;
  const values=[];
  for(const [key,min] of [['steer',-1],['throttle',0],['brake',0]]) {
    let v=action[key];
    if(!Number.isFinite(v)) return null;
    if(human) v=Math.min(1,Math.max(min,v));
    if(v<min || v>1) return null;
    values.push(Math.sign(v)*Math.floor(Math.abs(v)*1000+.5)||0);
  }
  if(values[2]) values[1]=0;
  values.push(Number(drift) | (Number(reset)<<1));
  return values;
}
// Keep the v6 nine-column tape: bit 0 is drift and bit 1 is a held reset button.
export function fromQ(q) {
  return {steer:q[0]/1000,throttle:q[1]/1000,brake:q[2]/1000,drift:Boolean(q[3]&1),reset:Boolean(q[3]&2)};
}
export function compareResult(left,right,timeoutTicks=Infinity) {
  let winner=null,reason;
  const set=(d,key)=>{winner=d>0?'left':d<0?'right':null;reason=key;};
  if(!right) {reason='solo';winner=left.status==='FINISHED'?'left':null;}
  else if(left.status!==right.status) {
    const score={FORFEIT:0,TIMEOUT:1,FINISHED:2};
    set(score[left.status]-score[right.status],'status');
  } else if(left.status==='FORFEIT') reason='double-forfeit';
  else if(left.status==='FINISHED') set(right.finishTimeQ-left.finishTimeQ,'finish-time');
  else if(left.progressMm!==right.progressMm) set(left.progressMm-right.progressMm,'progress');
  else set((right.lastGateTimeQ??timeoutTicks*1e6)-(left.lastGateTimeQ??timeoutTicks*1e6),'last-gate');
  if(right && !winner && reason!=='double-forfeit') reason='tie';
  return {left,right,winner,reason};
}


export function stationScore(heats) {
  const teams = [0,1].map(i => {
    const rows = heats.map((h,j)=>{const slot=['left','right'][(i+j)%2];return {...h.result[slot],deadlineQ:h.timeoutTicks*1e6,win:h.result.reason==='double-forfeit'?0:h.result.winner===null?0.5:Number(h.result.winner===slot)}});
    return {
      wins:rows.reduce((a,r)=>a+r.win,0), finishes:rows.filter(r=>r.status==='FINISHED').length,
      time:rows.reduce((a,r)=>a+(r.finishTimeQ??0),0),
      distance:rows.reduce((a,r)=>a+(r.status==='FORFEIT'?0:r.progressMm),0),
      gate:rows.reduce((a,r)=>a+(r.status==='FORFEIT'?r.deadlineQ:r.lastGateTimeQ??r.deadlineQ),0),
    }
  });
  if (heats.every(h=>h.result.reason==='double-forfeit')) return [0,0];
  const [a,b]=teams;
  const difference=a.wins-b.wins || a.finishes-b.finishes || (a.finishes===2 ? b.time-a.time : a.distance-b.distance || b.gate-a.gate);
  return difference>0?[1,0]:difference<0?[0,1]:[.5,.5];
}

// Rapier serializes the immutable wall mesh each time. Relocated, byte-identical
// blocks refer back to tick zero; keep the small literals in each checkpoint.
const indexes=new WeakMap();
function blockKey(view,offset) {
  return (Math.imul(view.getUint32(offset,true),31)^view.getUint32(offset+4,true)^
    Math.imul(view.getUint32(offset+8,true),131))>>>0;
}
function indexBase(base) {
  if(indexes.has(base)) return indexes.get(base);
  const view=new DataView(base.buffer,base.byteOffset,base.byteLength), index=new Map();
  for(let i=0;i+12<=base.length;i+=64) {
    const key=blockKey(view,i);
    if(!index.has(key)) index.set(key,i);
  }
  indexes.set(base,index);
  return index;
}
export function snapshotPayload(bytes,base) {
  if(!base) return {encoding:'deflate',byteLength:bytes.length,world:pack(deflateSync(bytes,{level:1}))};
  const ranges=[], index=indexBase(base), view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let pos=0,literal=0,encodedSize=0;
  function add(from,start,size) {
    if(!size) return;
    ranges.push({from,start,size});encodedSize+=8+(from<0?size:0);
  }
  while(pos+12<=bytes.length) {
    const from=index.get(blockKey(view,pos));
    let n=0;
    if(from!==undefined) while(pos+n<bytes.length && from+n<base.length && bytes[pos+n]===base[from+n]) n++;
    if(n<20){pos++;continue;}
    add(-1,literal,pos-literal);
    add(from,pos,n);pos+=n;literal=pos;
  }
  add(-1,literal,bytes.length-literal);
  const out=new Uint8Array(encodedSize),v=new DataView(out.buffer);
  let at=0;
  for(const {from,start,size} of ranges) {
    v.setInt32(at,from,true);v.setUint32(at+4,size,true);at+=8;
    if(from<0){out.set(bytes.subarray(start,start+size),at);at+=size;}
  }
  return {encoding:'base-copy-v1',byteLength:bytes.length,world:pack(out)};
}
export function snapshotBytes(cp,base) {
  const raw=unpack(cp.world);
  if(cp.encoding==='base64') return raw;
  const size=cp.byteLength;
  if(!Number.isInteger(size)||size<1||size>8*1024*1024) throw new Error('检查点长度无效');
  const bytes=new Uint8Array(size);
  if(cp.encoding==='deflate') return inflateSync(raw,{out:bytes});
  if(cp.encoding!=='base-copy-v1'||!base) throw new Error('检查点编码无效');
  const v=new DataView(raw.buffer);
  let offset=0,at=0;
  while(at<raw.length) {
    const src=v.getInt32(at,true),n=v.getUint32(at+4,true);at+=8;
    if(!n||offset+n>size||src< -1|| (src<0 ? at+n>raw.length : src+n>base.length)) throw new Error('检查点区段无效');
    if(src<0){bytes.set(raw.subarray(at,at+n),offset);at+=n;}
    else bytes.set(base.subarray(src,src+n),offset);
    offset+=n;
  }
  if(offset!==size) throw new Error('检查点区段长度不一致');
  return bytes;
}
