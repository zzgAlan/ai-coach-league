import currentHashes from './data/version.json' with {type:'json'};
import {getTrack} from './track.mjs';
import {raceConditions,checkConditions} from './race-conditions.mjs';
import {createRace} from './race.mjs';
import {digest,stateBytes,fromQ,snapshotBytes,timeoutTicksFor,HEAT_VERSION,raceRules,checkAppState} from './race-state.mjs';

const same=(a,b)=>digest(stateBytes(a))===digest(stateBytes(b));
function validate(heat) {
  if(heat?.schemaVersion!==HEAT_VERSION) throw new Error('当前试车版需要 v6 回放。v5 回放请打开 V5 试车场（v5/），v4 回放请打开 V4 试车场（v4/），v3 回放请打开 V3 试车场（v3/），v2 回放请打开 V2 漂移试车场（v2/），v1 回放请打开原版。');
  const rules=raceRules(heat.rules,true);
  if(!same(currentHashes,heat.hashes??{})) throw new Error('回放所需的规则、赛道或引擎版本与本机不符');
  const conditions=raceConditions(heat.seed);
  checkConditions(heat.conditions,conditions);
  const timeoutTicks=timeoutTicksFor(getTrack(heat.trackId));
  if(heat.timeoutTicks!==timeoutTicks) throw new Error('回放与赛道超时不一致');
  if(!Number.isInteger(heat.ticks)||heat.ticks<1||heat.ticks>timeoutTicks) throw new Error('回放总步数无效');
  if(heat.actions?.length!==Math.ceil(heat.ticks/3)) throw new Error('动作带长度无效');
  heat.actions.forEach((row,k)=>{
    if(!Array.isArray(row)||row.length!==9||row[0]!==3*k) throw new Error('v6 动作带格式无效 tick='+3*k);
    for(const first of [1,5]) {
      const [steer,throttle,brake,buttons]=row.slice(first,first+4);
      if(![steer,throttle,brake,buttons].every(Number.isInteger)||Math.abs(steer)>1000||
        throttle<0||throttle>1000||brake<0||brake>1000||(throttle&&brake)||buttons<0||buttons>3)
        throw new Error('动作带无效 tick='+3*k);
    }
  });
  let previous=-1;
  for(const c of heat.commands) {
    if(!Number.isInteger(c.tick)||c.tick<previous||c.tick>=heat.ticks||!heat.slots[c.slot]||
      !['left','right'].includes(c.slot)||!['reset','fault'].includes(c.kind)||
      typeof c.fatal!=='boolean'||typeof c.reason!=='string') throw new Error('外生指令无效');
    previous=c.tick;
  }
  const expected=[];
  for(let t=0;t<heat.ticks;t+=300) expected.push(t);
  expected.push(heat.ticks);
  if(!same(heat.checkpoints.map(c=>c.tick),expected)) throw new Error('缺少回放检查点');
  let base=null;
  for(const cp of heat.checkpoints) {
    const bytes=snapshotBytes(cp,base);
    checkAppState(cp.app,rules,heat.slots?.right?2:1,timeoutTicks);
    checkConditions(cp.app.conditions,conditions);
    if(cp.tick!==cp.app.tick || cp.worldHash!==digest(bytes)||cp.appHash!==digest(stateBytes(cp.app)))
      throw new Error('回放检查点校验失败 tick='+cp.tick);
    base??=bytes;
  }
}
export async function createPlayback(heat) {
  validate(heat);
  const race=await createRace(heat);
  let commandIndex=0;
  function step() {
    if(race.done) return;
    if(race.tick>=heat.ticks) throw new Error('回放未在记录时刻结束');
    while(commandIndex<heat.commands.length && heat.commands[commandIndex].tick===race.tick) {
      const c=heat.commands[commandIndex++];
      if(c.kind==='reset') race.requestReset(c.slot);
      else race.fault(c.slot,c.reason,c.fatal);
    }
    if(race.tick%3===0) {
      const row=heat.actions[race.tick/3];
      race.step([fromQ(row.slice(1,5)),fromQ(row.slice(5,9))]);
    } else race.step();
  }
  return {race,step,async seek(tick) {
    if(!Number.isInteger(tick)||tick<0||tick>heat.ticks) throw new Error('回放位置无效');
    const cp=heat.checkpoints.findLast(c=>c.tick<=tick);
    race.restore(cp,heat);
    commandIndex=cp.app.commandCursor;
    while(race.tick<tick && !race.done) step();
    if(race.tick!==tick) throw new Error('回放提前终止');
  },dispose:()=>race.dispose()};
}
export async function verifyReplay(heat) {
  const p=await createPlayback(heat);
  try{
    while(!p.race.done) p.step();
    const out=p.race.heat();
    if(out.ticks!==heat.ticks) throw new Error('终局时间不一致 tick='+out.ticks);
    for(let i=0;i<out.checkpoints.length;i++) {
      const a=out.checkpoints[i], b=heat.checkpoints[i];
      for(const key of ['worldHash','appHash']) if(a[key]!==b[key]) throw new Error('重算检查点不一致 tick='+a.tick+' '+key);
    }
    for(const key of ['events','actions','commands']) {
      if(out[key].length!==heat[key].length) throw new Error('回放条数不一致 '+key);
      for(let i=0;i<out[key].length;i++) if(!same(out[key][i],heat[key][i]))
        throw new Error('重算记录不一致 '+key+' tick='+(out[key][i].tick??out[key][i][0]));
    }
    if(!same(out.result,heat.result)) throw new Error('重算赛果不一致');
    return {ok:true,ticks:out.ticks};
  } finally {p.dispose();}
}
