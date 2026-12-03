import hashes from './data/version.json' with {type:'json'};
import {initPhysics,createPhysics,vehicleSpec,normalizeLoadout,driverRulesData} from './physics.mjs';
import {DEFAULT_TRACK_ID,getTrack,gridPose,offsetPose,project,insideRibbon,gateCross,gateSide,safePose} from './track.mjs';
import {raceConditions,checkConditions} from './race-conditions.mjs';
import {SLOTS,timeoutTicksFor,HEAT_VERSION,RESET_HOLD_TICKS,raceRules,checkAppState,digest,stateBytes,snapshotPayload,snapshotBytes,quantize,fromQ,compareResult} from './race-state.mjs';

const neutral=()=>[0,0,0,0];
const active=c=>c.phase==='grid'||c.phase==='racing';
const terminal=c=>['timeout','finished','forfeit'].includes(c.phase);
const defaultSlot=teamId=>({teamId,controller:'bot',loadout:{schemaVersion:2,gear:'long',upgrades:[]}});
function carState(p,track) {
  return {phase:'grid',absoluteGate:-1,gateStack:[],nextGate:0,completedLaps:0,finishTimeQ:null,lastGateTimeQ:null,
    progressMm:Math.round((p.s-track.length)*1000),s:p.s,index:p.index,lateralM:0,negative:true,
    outside:0,wrongTicks:0,requestTick:null,faultCount:0,history:[],speeds:[],stalled:false,resetHoldTicks:0,
    windowContact:{car:false,wall:false},touchWall:false,held:neutral(),rank:1};
}
function classify(c) {
  return {status:c.phase.toUpperCase(),finishTimeQ:c.finishTimeQ,progressMm:c.progressMm,
    lastGateTimeQ:c.lastGateTimeQ,completedLaps:c.completedLaps,faultCount:c.faultCount};
}
export async function createRace(options={}, {noBoost=false}={}) {
  const {trackId=DEFAULT_TRACK_ID,grid='main',seed=1,stage='practice',fixtureId='local',heatId='local-heat'}=options;
  const conditions=raceConditions(seed);
  const rules=raceRules(options.rules);
  const slots=structuredClone(options.slots??{left:defaultSlot('left'),right:defaultSlot('right')});
  if(!slots.left) throw new Error('缺少左侧车位');
  if(!slots.right) slots.right=null;
  const count=slots.right?2:1, track=getTrack(trackId), gates=track.gate_list, N=gates.length;
  const names=SLOTS.slice(0,count), poses=names.map(s=>gridPose(track,s,grid,conditions.gridOffsetM));
  const loads=names.map(s=>normalizeLoadout(slots[s].loadout??defaultSlot(s).loadout));
  names.forEach((s,i)=>{
    slots[s].loadout=loads[i];
    const kartHash=slots[s].kartHash;
    if(kartHash!=null && kartHash!==digest(new TextEncoder().encode(JSON.stringify(loads[i]))))
      throw new Error('车位 '+s+' 的装配与 kartHash 不符');
  });
  const timeoutTicks=timeoutTicksFor(track);
  await initPhysics();
  const sim=createPhysics(track,poses,loads,{...rules,noBoost,gripScale:conditions.gripScale});
  let state=poses.map(p=>carState(p,track)), motion=sim.read();
  state.forEach((c,i)=>{c.lateralM=project(track,poses[i].x,poses[i].y,c.index-3,7).lateralM;});
  const events=[], actions=[], commands=[], checkpoints=[];
  let baseSnapshot=null;
  let lastWallDiagnostics=null;
  let tick=0,result=null,carContact=false,pending=[],disposed=false;
  const emit=(type,i,payload={})=>events.push({tick,seq:events.length,type,slot:names[i]??null,payload});
  function applicationState() {
    return {schemaVersion:HEAT_VERSION,rules,conditions,timeoutTicks,tick,state,contactState:sim.contactState(),mechanicStates:sim.mechanicStates(),driveStates:sim.driveStates(),steers:motion.map(v=>v.steer),driftStates:sim.driftStates(),carContact,
      actionCursor:actions.length,eventCursor:events.length,commandCursor:commands.length,result};
  }
  function checkpoint() {
    const bytes=sim.snapshot();
    const app=structuredClone(applicationState());
    checkpoints.push({tick,worldHash:digest(bytes),appHash:digest(stateBytes(app)),...snapshotPayload(bytes,baseSnapshot),app});
    baseSnapshot??=bytes;
  }
  function assertLive() {if(disposed) throw new Error('比赛已关闭');}
  function indexOf(slot) {
    const i=names.indexOf(slot);
    if(i===-1) throw new Error('未知或空缺车位 '+slot);
    return i;
  }
  function view(i) {
    const c=state[i],m=motion[i];
    return {x:m.x,y:m.y,heading:m.heading,vx:m.vx,vy:m.vy,yawRate:m.angvel,actualSteer:m.steer,
      throttleCutTicks:m.throttleCutTicks,driveGear:m.driveGear,signedSpeedMps:m.signedSpeedMps,reverseHoldTicks:m.reverseHoldTicks,
      driftPhase:m.driftPhase,driftDirection:m.driftDirection,driftBlend:m.driftBlend,slipAngle:m.slipAngle,
      slipstreamPhase:m.slipstreamPhase,slipstreamCharge:m.slipstreamCharge,slipstreamTicks:m.slipstreamTicks,
      miniBoostTier:m.miniBoostTier,miniBoostNextCharge:m.miniBoostNextCharge,miniBoostPhase:m.miniBoostPhase,miniBoostCharge:m.miniBoostCharge,miniBoostTicks:m.miniBoostTicks,
      s:c.s,lateralM:c.lateralM,completedLaps:c.completedLaps,nextGate:c.nextGate,progressMm:c.progressMm,
      stalled:active(c)&&c.stalled,resetHoldTicks:c.resetHoldTicks,
      phase:c.phase,rank:c.rank,wrongWay:c.wrongTicks>60,finishTimeQ:c.finishTimeQ,lastGateTimeQ:c.lastGateTimeQ};
  }
  function recover(i,reason) {
    const c=state[i];
    if(!active(c)) return;
    c.phase='recovering';c.requestTick=tick;c.held=neutral();c.stalled=false;
    // A completed press stays latched while the driver is suspended and until release.
    if(c.resetHoldTicks<RESET_HOLD_TICKS) c.resetHoldTicks=0;
    sim.disable(i);
    emit('reset-request',i,{reason,x:motion[i].x,y:motion[i].y,progressMm:c.progressMm});
  }
  function restoreCar(i) {
    const c=state[i],other=state[1-i],occupied=other && active(other)?motion[1-i]:null;
    const candidates=new Set();
    for(let g=c.absoluteGate;g>=-1;g--) {
      const gate=g<0?null:gates[g%N];
      if(gate && (!gate.recovery_allowed || candidates.has(gate.i))) continue;
      const s=gate ? gate.s_m+1.2 : poses[i].s-track.length;
      const progress=Math.round((s+(gate?Math.floor(g/N)*track.length:0))*1000);
      if (gate && progress>c.progressMm) continue;
      if(gate) candidates.add(gate.i);
      for(const offset of gate?[0,.9,-.9]:[0]) {
        const p=gate?offsetPose(track,s,offset):poses[i];
        if(!safePose(track,p,occupied)) continue;
        sim.reset(i,p);motion=sim.read();
        c.phase=gate?'racing':'grid';c.absoluteGate=g;c.gateStack.length=g+1;
        c.nextGate=(g+1)%N;c.completedLaps=gate?Math.floor(g/N):0;
        c.lastGateTimeQ=c.gateStack.at(-1)??null;c.progressMm=progress;
        c.s=p.s;c.index=p.index;c.lateralM=project(track,p.x,p.y,p.index-3,7).lateralM;
        c.negative=gateSide(track,gates[c.nextGate],p)<0;
        c.outside=0;c.wrongTicks=0;c.requestTick=null;c.history=[];c.speeds=[];
        c.held=neutral();c.windowContact={car:false,wall:false};
        emit('reset-land',i,{absoluteGate:g,x:p.x,y:p.y,progressMm:progress});
        return;
      }
    }
  }
  function fault(i,reason,fatal) {
    const c=state[i];
    if(terminal(c)) return;
    c.faultCount++;emit('fault',i,{reason,fatal,count:c.faultCount});
    if(fatal || c.faultCount>=3) {c.phase='forfeit';c.held=neutral();sim.disable(i);emit('forfeit',i,{reason});}
  }
  function queue(slot,kind,reason='',fatal=false) {
    assertLive();
    const i=indexOf(slot);
    if(!result) pending.push({tick,slot:names[i],kind,reason,fatal});
  }
  function crossGates(c,i,from,to) {
    let prevU=-1;
    for(let j=0;j<N;j++){
      const gate=gates[c.nextGate],u=gateCross(track,gate,from,to,c.negative);
      if(u===null || u<=prevU) break;
      prevU=u;
      const timeQ=tick*1000000+Math.round(u*1000000);
      c.phase='racing';c.absoluteGate++;c.nextGate=(gate.i+1)%N;
      c.lastGateTimeQ=timeQ;c.gateStack.push(timeQ);
      emit('gate',i,{gate:gate.i,absoluteGate:c.absoluteGate,timeQ});
      if(gate.i===0 && c.absoluteGate>0) {
        c.completedLaps++;emit('lap',i,{lap:c.completedLaps,timeQ});
        if(c.completedLaps===3) {
          c.phase='finished';c.finishTimeQ=timeQ;c.progressMm=Math.round(track.length*3000);
          emit('finish',i,{timeQ});break;
        }
      }
      c.negative=gateSide(track,gates[c.nextGate],from)<-1e-4;
    }
    const side=gateSide(track,gates[c.nextGate],to);
    if(Math.abs(side)>1e-4) c.negative=side<0;
  }
  function judge(i,from,to) {
    const c=state[i],p=project(track,to.x,to.y,c.index-6,13);
    c.s=p.s;c.index=p.index;c.lateralM=p.lateralM;
    if(!insideRibbon(track,to.x,to.y,p.index)) {
      c.stalled=false;
      c.outside++;if(c.outside>=2) recover(i,'outside');
      return;
    }
    if(c.outside===0) crossGates(c,i,from,to);
    c.outside=0;
    if(c.phase==='finished') return;
    if(c.absoluteGate<0) {
      c.progressMm=Math.min(0,Math.round(gateSide(track,gates[0],to)*1000));
    } else {
      const gate=gates[c.absoluteGate%N],end=gates[c.nextGate].ribbon_index||track.ribbon.length;
      const legal=project(track,to.x,to.y,gate.ribbon_index,end-gate.ribbon_index);
      const s=legal.s===0 && c.nextGate===0?track.length:legal.s;
      c.progressMm=Math.round((c.completedLaps*track.length+s)*1000);
    }
    if(to.vx*p.tx+to.vy*p.ty<0) c.wrongTicks++;
    else c.wrongTicks=0;
    c.history.push(c.progressMm);c.speeds.push(to.speed);
    if(c.speeds.length>60) c.speeds.shift();
    if(c.history.length>180) {
      const start=c.history.shift();
      c.stalled=c.progressMm-start<500 && c.speeds.reduce((sum,v)=>sum+v,0)<60;
    }
  }
  function updateRank() {
    if(count<2) return;
    const [a,b]=state;
    let d;
    if(a.phase==='forfeit' || b.phase==='forfeit') d=Number(b.phase==='forfeit')-Number(a.phase==='forfeit');
    else if(a.finishTimeQ!==null || b.finishTimeQ!==null) d=(b.finishTimeQ??Infinity)-(a.finishTimeQ??Infinity);
    else d=a.progressMm-b.progressMm;
    for(let i=0;i<2;i++) {
      const rank=((i===0 && d<0)||(i===1 && d>0))?2:1;
      if(rank!==state[i].rank) {state[i].rank=rank;emit('rank',i,{rank});}
    }
  }
  function step(pair=[]) {
    assertLive();
    if(result) return;
    const bad=new Set();
    for(const command of pending) {
      commands.push(command);
      const i=indexOf(command.slot);
      if(command.kind==='reset') recover(i,'manual');
      else {bad.add(i);fault(i,command.reason,command.fatal);}
    }
    pending=[];
    if(tick%3===0) {
      for(let i=0;i<count;i++) {
        const c=state[i];
        c.windowContact={car:false,wall:false};
        if(!active(c)) {c.held=neutral();continue;}
        if(bad.has(i)) {c.held=neutral();c.resetHoldTicks=0;continue;}
        const input=pair[i];
        const q=quantize(input,slots[names[i]].controller==='human');
        c.held=q??neutral();
        if(!(c.held[3]&2)) c.resetHoldTicks=0;
        if(!q) {
          const reason='invalid-action';
          commands.push({tick,slot:names[i],kind:'fault',reason,fatal:false});
          fault(i,reason,false);
        }
      }
      actions.push([tick,...state[0].held,...(state[1]?.held??neutral())]);
    }
    const before=motion,contacts=sim.step(state.map(c=>fromQ(c.held)),state.map(c=>c.progressMm));
    lastWallDiagnostics=contacts.wallDiagnostics;
    motion=sim.read();
    if(carContact!==contacts.carContact) {carContact=contacts.carContact;emit(carContact?'car-contact-begin':'car-contact-end',-1);}
    for(let i=0;i<count;i++) {
      const c=state[i],wall=contacts.wallContact[i];
      if(c.touchWall!==wall){emit(wall?'wall-contact-begin':'wall-contact-end',i);c.touchWall=wall;}
      c.windowContact.car ||= contacts.carContact;c.windowContact.wall ||= wall;
      if(contacts.wallImpact?.[i]) emit('wall-impact',i,contacts.wallImpact[i]);
      const rear=contacts.rearEndStart;
      if(contacts.impact[i]?.deltaOmega || rear) {
        const role=rear ? (rear.rammer===i?'rammer':'victim') : contacts.impact[i].role??null;
        emit('impact',i,{...contacts.impact[i],role,rearEndStart:Boolean(rear)});
      }
      if(active(c)) judge(i,before[i],motion[i]);
      if(active(c) && (c.held[3]&2) && c.resetHoldTicks<RESET_HOLD_TICKS) {
        c.resetHoldTicks++;
        if(c.resetHoldTicks===RESET_HOLD_TICKS) recover(i,'manual');
      }
    }
    state.forEach((c,i)=>{if(c.phase==='finished' && motion[i].enabled) {sim.disable(i);c.held=neutral();}});
    const ready=state.map((c,i)=>i).filter(i=>state[i].phase==='recovering' && tick-state[i].requestTick>=60);
    ready.sort((a,b)=>state[b].progressMm-state[a].progressMm || a-b).forEach(restoreCar);
    if(tick+1>=timeoutTicks) state.forEach((c,i)=>{
      if(!terminal(c)){c.phase='timeout';c.held=neutral();sim.disable(i);emit('timeout',i);}
    });
    motion=sim.read();
    motion.forEach((m,i)=>{
      if(before[i].driveGear!==m.driveGear) emit('gear-change',i,{from:before[i].driveGear,to:m.driveGear});
      if(before[i].driftPhase!==m.driftPhase) emit('drift-phase',i,{from:before[i].driftPhase,to:m.driftPhase,
        direction:m.driftDirection,slipAngle:m.slipAngle});
      if(before[i].slipstreamPhase!==m.slipstreamPhase) emit('slipstream-phase',i,{from:before[i].slipstreamPhase,
        to:m.slipstreamPhase,charge:m.slipstreamCharge,ticks:m.slipstreamTicks});
      if(m.miniBoostTier>before[i].miniBoostTier)
        emit('mini-boost-tier',i,{from:before[i].miniBoostTier,tier:m.miniBoostTier});
      if(before[i].miniBoostPhase!==m.miniBoostPhase) emit('mini-boost-phase',i,{from:before[i].miniBoostPhase,
        to:m.miniBoostPhase,charge:m.miniBoostCharge,ticks:m.miniBoostTicks,tier:m.miniBoostTier,
        reason:contacts.miniInterrupt?.[i]??null});
    });
    updateRank();
    if(state.every(terminal)) {
      result=compareResult(classify(state[0]),state[1]?classify(state[1]):null,timeoutTicks);
      emit('end',-1,{winner:result.winner,reason:result.reason});
    }
    tick++;
    if(tick%300===0||result) checkpoint();
  }
  checkpoint();
  return {
    track,events,actions,step,timeoutTicks,conditions,
    get slots(){return structuredClone(slots);},
    get rules(){return rules;},
    wallDiagnostics(){return structuredClone(lastWallDiagnostics);},
    diagnosticBytes(){assertLive();return {world:sim.snapshot(),app:stateBytes(applicationState())};},
    get tick(){return tick;},get done(){return result!==null;},get result(){return result;},
    observe(slot) {const i=indexOf(slot);return {tick,self:view(i),other:count===2?view(1-i):null,contactSinceLast:{...state[i].windowContact}};},
    info(slot) {
      const i=indexOf(slot),spec=vehicleSpec(loads[i],conditions.gripScale);
      return structuredClone({schemaVersion:HEAT_VERSION,rules,rulesData:driverRulesData(spec,timeoutTicks),seed,conditions,trackId,timeoutTicks,trackLengthM:track.length,
        ribbon:track.ribbon,gateRowIndices:gates.map(g=>g.ribbon_index),laps:3,physicsHz:60,decisionHz:20,slot,
        self:loads[i],other:loads[1-i]??null,spec});
    },
    requestReset(slot){queue(slot,'reset');},
    fault(slot,reason,fatal=false){queue(slot,'fault',String(reason),Boolean(fatal));},
    heat() {
      if(noBoost) throw new Error('零助推对照运行不能导出正式回放');
      if(!result) throw new Error('比赛进行中');
      return structuredClone({schemaVersion:HEAT_VERSION,rules,heatId,fixtureId,stage,trackId,grid,seed,conditions,timeoutTicks,hashes,slots,
        ticks:tick,actions,commands,events,checkpoints,result});
    },
    // Restore a verified archive prefix. Physics handles are rebound by slot.
    restore(cp,heat) {
      const bytes=snapshotBytes(cp,baseSnapshot);
      if(digest(bytes)!==cp.worldHash||digest(stateBytes(cp.app))!==cp.appHash) throw new Error('检查点内容损坏 '+cp.tick);
      const a=structuredClone(cp.app);
      checkAppState(a,rules,count,timeoutTicks);
      checkConditions(a.conditions,conditions);
      sim.restore(bytes,a.steers,a.driftStates,a.mechanicStates,a.driveStates,a.contactState);
      lastWallDiagnostics=null;
      tick=a.tick;state=a.state;result=a.result;carContact=a.carContact;motion=sim.read();pending=[];
      actions.splice(0,actions.length,...heat.actions.slice(0,a.actionCursor));
      events.splice(0,events.length,...heat.events.slice(0,a.eventCursor));
      commands.splice(0,commands.length,...heat.commands.slice(0,a.commandCursor));
      checkpoints.splice(0,checkpoints.length,...heat.checkpoints.filter(c=>c.tick<=tick));
    },
    dispose(){if(!disposed){sim.free();disposed=true;}}
  };
}
