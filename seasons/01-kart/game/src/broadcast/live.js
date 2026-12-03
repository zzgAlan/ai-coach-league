import {createRigs} from './rigs.js';
import {inRange} from './moments.js';

const priorities={finish:5,forfeit:5,timeout:5,'reset-request':4,'car-contact-begin':4,'wall-impact':4};
const names={'reset-request':'reset','car-contact-begin':'contact','wall-impact':'wall-heavy'};
// Consume only new judge events. Publish a new list when the venue needs to
// recalculate its signals, including the actual landing time of a reset.
export function createLiveMoments(){
  let moments=[],leader=null,pending=null,bestLap=Infinity;
  const laps=new Map();
  return function ingest(incoming,cars,tick){
    let next=moments;
    function add(type,t,priority,slot,extra={}){
      if(next===moments)next=moments.slice();
      const car=cars[slot==='right'?1:0];
      next.push({id:type+'-'+t+'-'+(slot??'pair'),type,tick:t,priority,slot,s:car?.s??0,...extra});
    }
    if(!moments.length)add('start',0,5,null);
    for(const e of incoming){
      const p=e.payload??{};
      if(priorities[e.type])add(names[e.type]??e.type,e.tick,priorities[e.type],e.slot,
        e.type==='reset-request'?{endTick:Infinity}:{});
      if(e.type==='reset-land'){
        const reset=next.findLast(m=>m.type==='reset'&&m.slot===e.slot&&m.endTick===Infinity);
        if(reset)next=next.map(m=>m===reset?{...m,endTick:e.tick}:m);
      }
      if(e.type==='impact'&&p.rearEndStart&&p.role==='rammer')
        add('rear-end',e.tick,4,e.slot,{victim:e.slot==='right'?'left':'right'});
      if(e.type==='slipstream-phase'&&p.to==='boost')add('slip-boost',e.tick,3,e.slot);
      if(e.type==='mini-boost-tier'&&p.tier===3)add('tier3',e.tick,3,e.slot);
      if(e.type==='lap'){
        const lapTime=(p.timeQ-(laps.get(e.slot)??0))/6e7;
        laps.set(e.slot,p.timeQ);
        if(p.lap>=2&&lapTime<bestLap){bestLap=lapTime;add('fastest-lap',e.tick,2,e.slot,{lapTime});}
        if(p.lap===2&&!next.some(m=>m.type==='last-lap'))add('last-lap',e.tick,4,e.slot);
      }
    }
    if(cars.length===2&&cars[0].rank!==cars[1].rank&&cars.every(c=>c.phase==='racing')){
      const slot=cars[0].rank===1?'left':'right';
      leader??=slot;
      if(slot===leader)pending=null;
      else if(pending?.slot!==slot)pending={tick:tick-1,slot,s:cars[slot==='right'?1:0].s};
      else if(tick-pending.tick>=30){
        add('overtake',pending.tick,5,slot,{s:pending.s,victim:slot==='left'?'right':'left'});
        leader=slot;pending=null;
      }
    }else pending=null;
    if(next!==moments)moments=next.sort((a,b)=>a.tick-b.tick||b.priority-a.priority);
    return moments;
  }
}
export function createLiveDirector(track,venue,options={}) {
  // No judge references are retained. The publisher can keep stepping immediately.
  const frames=new Map(),events=[],collectMoments=createLiveMoments(),gaps=[],gates=new Map(),shots=[];
  let last=-1,seq=-1,moments=[],lockSlot=options.lockSlot??null;
  const delay=180,keep=1600;
  function lookup(t){return frames.get(Math.floor(Math.max(0,Math.min(last,t))))??frames.values().next().value;}
  const timeline={track,get ticks(){return Math.max(0,last);},pose:t=>lookup(t)?.cars??[]};
  const rigs=createRigs(venue,track,timeline,options);
  function push(frame) {
    const t=frame.tick;
    if(!Number.isInteger(t)||t<=last||!frame.cars?.length)return;
    const cars=frame.cars.map((c,i)=>({...c,slot:c.slot??(i?'right':'left'),speed:Math.hypot(c.vx,c.vy)}));
    const raw=frame.actions??[];
    const actions=Array.isArray(raw)&&typeof raw[0]==='number'?
      cars.map((c,i)=>({slot:c.slot,steer:raw[1+4*i]/1000,throttle:raw[2+4*i]/1000,brake:raw[3+4*i]/1000,flags:raw[4+4*i]})):
      raw.map(a=>({...a}));
    frames.set(t,{tick:t,tickFloat:t,raceTime:t/60,cars,actions});
    last=t;
    if(frames.size>keep)frames.delete(frames.keys().next().value);
    // The existing race exposes a cumulative, append-only event list.
    const incoming=frame.events??[];
    let begin=incoming.length;
    while(begin && (incoming[begin-1].seq??incoming[begin-1].tick)>seq)begin--;
    for(let i=begin;i<incoming.length;i++) {
      const e=incoming[i],p=e.payload??{};
      seq=e.seq??e.tick;events.push(e);
      if(e.type==='gate'){
        const other=gates.get(p.absoluteGate);
        if(other&&other.slot!==e.slot)gaps.push({tick:e.tick,seconds:Math.abs(other.timeQ-p.timeQ)/6e7});
        gates.set(p.absoluteGate,{slot:e.slot,timeQ:p.timeQ});
      }
    }
    moments=collectMoments(incoming.slice(begin),cars,t);
    if(last>=delay)ensureShots(last-delay);
  }
  // Commit edits on the simulation clock, even when the display drops frames.
  // A viewer joining late sees the same cuts as a viewer present for the start.
  function ensureShots(until) {
    for(let t=shots.length?Math.round(shots.at(-1).end*60):0;t<=until;) {
      const cars=lookup(t)?.cars;
      if(!cars)return;
      const upcoming=moments.filter(m=>m.tick>t && m.tick<=Math.min(last,t+delay) && (!lockSlot || !m.slot || m.slot===lockSlot))
        .sort((a,b)=>b.priority-a.priority||a.tick-b.tick)[0];
      const subject=lockSlot?{type:'car',slot:lockSlot}:cars.length===2?{type:'pair'}:{type:'car',slot:'left'};
      const focus=lookup(upcoming?.priority>=4?upcoming.tick:t).cars[(lockSlot??upcoming?.slot)==='right'?1:0]??cars[0];
      const field=(venue?.cameras??[]).filter(c=>c.cover&&inRange(focus.s,...c.cover,track.length));
      const ids=['DRONE','CHASE','ONBOARD-T','OVERHEAD'];
      const id=field.find(c=>c.id!==shots.at(-1)?.cam)?.id??ids[shots.length%ids.length];
      const end=t+(upcoming?.priority>=4?Math.max(180,upcoming.tick-t+90):240);
      shots.push({start:t/60,end:end/60,race:{from:t,rate:1},cam:id,kind:'live',framing:'medium',subject,transition:'cut',reason:upcoming?.id});
      t=end;
    }
  }
  function setLock(slot) {
    if (slot === lockSlot) return;
    lockSlot=slot;
    const cut=Math.max(0,last-delay);
    while (shots.length && shots.at(-1).race.from>=cut) shots.pop();
    if (shots.length) shots.at(-1).end=cut/60;
    ensureShots(cut);
  }
  function pipsAt(t){
    let latest=null;
    for(const m of moments){
      if(m.tick+100>t)break;
      if(['overtake','contact','rear-end','wall-heavy'].includes(m.type) && (!latest||m.tick-latest.tick>=1800)) latest=m;
    }
    return latest;
  }
  function at(simTick=last) {
    if(last<0)return null;
    const t=Math.min(last,Math.max(0,Math.floor(simTick-delay))),frame=lookup(t);
    if(!frame)return null;
    const cars=frame.cars,visible=moments.filter(m=>m.tick<=t);
    ensureShots(t);
    const shot=shots.findLast(s=>s.race.from<=t),pip=pipsAt(t);
    const replay=pip && t>=pip.tick+100 && t<pip.tick+580?{event:pip,cars:lookup(Math.max(0,pip.tick-150)+(t-pip.tick-100)*.5).cars}:null;
    return {...frame,tick:t,tickFloat:t,events:events.filter(e=>e.tick<t),moments:visible,gap:gaps.findLast(g=>g.tick<=t)?.seconds??null,
      shot,shotCamera:rigs.evaluate(shot,t),liveTick:t,programTime:t/60,replay};
  }
  return {push,at,setLock,timeline,get moments(){return moments;},get lastTick(){return last;},dispose(){frames.clear();shots.length=0;events.length=0;moments.length=0;}};
}
