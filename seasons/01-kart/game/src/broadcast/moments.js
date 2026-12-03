import {sample} from '../track.mjs';
export const mod=(n,m)=>(n%m+m)%m;
export function inRange(s,from,to,length) {return mod(s-from,length)<=mod(to-from,length);}
const opposite=slot=>slot==='left'?'right':'left';
const turn=(a,b)=>Math.atan2(a.tx*b.ty-a.ty*b.tx,a.tx*b.tx+a.ty*b.ty);
export function courseFeatures(track,venue) {
  if(venue)return venue;
  const corners=[],length=track.length;
  let run=null;
  function close(end) {
    if(run && Math.abs(run.angle)>25*Math.PI/180) corners.push({from:run.from,to:end,name:(corners.length+1)+' 号弯'});
    run=null;
  }
  for(let s=0;s<length;s+=4) {
    const angle=turn(sample(track,s),sample(track,s+4)),sign=Math.sign(angle);
    if(Math.abs(angle)<.008){close(s);continue;}
    if(run && run.sign!==sign)close(s);
    run??={from:s,angle:0,sign};run.angle+=angle;
  }
  close(length);
  return {corners,battleZones:(track.overtake_zones_s_m??[]).map(([from,to])=>({from,to})),
    sectors:[[0,length/3],[length/3,2*length/3],[2*length/3,length]],speedTraps:[],cameras:[]};
}

export function detectMoments(tl,track=tl.track,venue,opts={}) {
  const features=courseFeatures(track,venue),length=track.length,moments=[],events=tl.events;
  const lapTimes={},finish=events.filter(e=>e.type==='finish'),lastLap=events.find(e=>e.type==='lap'&&e.payload.lap===2);
  let bestLap=Infinity,record=opts.record?.lapS??opts.records?.[track.id]?.lapS??Infinity;
  const car=(t,slot)=>tl.carAt(t,slot==='right'?1:0);
  const where=s=>features.corners?.find(c=>inRange(s,c.from,c.to,length));
  function add(type,tick,priority,slot=null,data={}) {
    const c=car(tick,slot),s=c.s;
    const m={id:type+'-'+tick+'-'+(slot??'pair'),type,tick,priority,slot,s,corner:where(s)?.name??'',...data};
    moments.push(m);return m;
  }
  add('start',0,5);
  const actionEvents=new Map();
  for(const e of events) {
    const p=e.payload,slot=e.slot,t=e.tick;
    if(e.type==='slipstream-phase' && ['charging','boost'].includes(p.to))
      add(p.to==='boost'?'slip-boost':'slip-charge',t,p.to==='boost'?3:2,slot);
    if(e.type==='mini-boost-phase' && p.to==='boost' && p.tier>=2)add('turbo',t,2,slot,{tier:p.tier});
    if(e.type==='mini-boost-tier' && p.tier===3)add('tier3',t,3,slot,{tier:3});
    if((e.type==='slipstream-phase'||e.type==='mini-boost-phase')&&p.to==='boost'){
      const key=slot+'-'+e.type;if(!actionEvents.has(key))actionEvents.set(key,[]);
      actionEvents.get(key).push(t);
    }
    if(e.type==='car-contact-begin' && tl.slots.length===2) {
      const [a,b]=tl.pose(t);
      const speed=Math.hypot(a.vx-b.vx,a.vy-b.vy);
      if(speed>=1)add('contact',t,4,null,{speed});
    }
    if(e.type==='impact' && p.role==='rammer' && p.rearEndStart)add('rear-end',t,4,slot,{victim:opposite(slot)});
    if(e.type==='wall-contact-begin') {
      const c=car(t,slot),q=sample(track,c.s),side=c.lateralM>0?1:-1;
      const normal=Math.max(0,side*(-q.ty*c.vx+q.tx*c.vy));
      const heavy=normal>=3 || events.some(f=>f.tick>=t && f.tick<=t+10 && f.slot===slot && f.type==='wall-impact') ||
        Array.from({length:18},(_,i)=>car(t+i+1,slot)).some(f=>c.speed-f.speed>=4);
      add(heavy?'wall-heavy':'wall-light',t,heavy?4:1,slot,{normal,side:side>0?'L':'R'});
    }
    if(e.type==='reset-request') {
      const land=events.find(f=>f.tick>=t && f.slot===slot && f.type==='reset-land');
      add('reset',t,4,slot,{endTick:land?.tick??tl.ticks,loss:((land?.tick??tl.ticks)-t)/60});
    }
    if(e===lastLap)add('last-lap',t,4,slot);
    if(e.type==='lap') {
      const lapTime=(p.timeQ-(lapTimes[slot]??0))/6e7;
      if(p.lap>=2 && lapTime<bestLap){bestLap=lapTime;add('fastest-lap',t,2,slot,{lapTime,lap:p.lap});}
      if(Number.isFinite(record) && p.lap>=2 && lapTime<record){record=lapTime;add('record',t,4,slot,{lapTime});}
      lapTimes[slot]=p.timeQ;
    }
    if(['finish','timeout','forfeit','fault'].includes(e.type))add(e.type,t,e.type==='fault'?3:5,slot,{...p});
  }
  if(finish.length===2) {
    const delta=Math.abs(finish[1].payload.timeQ-finish[0].payload.timeQ)/6e7;
    if(delta<=1)add('close-finish',finish[0].tick,5,finish[0].slot,{delta,endTick:finish[1].tick});
  }

  // One observation for both ranks at each event tick. The judge labels a crossing
  // with the step's input tick and publishes the new state on the next tick.
  if(tl.slots.length===2) {
    const ranks={left:1,right:1}, changes=[];
    const bothStart=Math.max(...tl.slots.map(k=>events.find(e=>e.slot===k && e.type==='gate')?.tick??Infinity));
    for(const e of events) if(e.type==='rank'){
      ranks[e.slot]=e.payload.rank;
      const lead=ranks.left===ranks.right?null:ranks.left<ranks.right?'left':'right';
      if(changes.at(-1)?.tick===e.tick) changes.at(-1).lead=lead;
      else changes.push({tick:e.tick,lead});
    }
    let confirmed=changes.filter(c=>c.tick<=bothStart).at(-1)?.lead,prevPass;
    for(let i=0;i<changes.length;i++) {
      const {tick,lead}=changes[i];
      if(tick<=bothStart || !lead || lead===confirmed)continue;
      if(!confirmed){confirmed=lead;continue;}
      if((changes[i+1]?.tick??tl.ticks)-tick<30)continue;
      const victim=opposite(lead),a=car(tick,lead),b=car(tick,victim);
      confirmed=lead;
      if(a.phase!=='racing'||b.phase!=='racing'||events.some(e=>e.slot===victim && Math.abs(e.tick-tick)<=60 &&
        ['reset-request','reset-land'].includes(e.type)))continue;
      const curv=turn(sample(track,a.s-10),sample(track,a.s+10));
      const boost=k=>(actionEvents.get(lead+'-'+k)??[]).some(t=>t<=tick && t>=tick-120);
      const method=boost('slipstream-phase')?'尾流':boost('mini-boost-phase')?'小喷出弯':
        features.battleZones?.some(z=>inRange(a.s,z.from,z.to,length))?'晚刹车':'';
      const line=Math.abs(curv)>.015?((a.lateralM-b.lateralM)*curv>0?'内线':'外线'):'';
      add('overtake',tick,5,lead,{victim,method,line});
      if(prevPass && tick-prevPass.tick<=360 && prevPass.slot===victim)add('re-pass',tick,5,lead,{victim,method,line});
      prevPass={tick,slot:lead};
    }
  }

  // Segment timers are updated only on forward crossings; rewinds/respawns cannot claim split times.
  const pending=new Map(),lastSector={},personal=new Map(),best=new Map(),lastGap=new Map();
  const first=venue?features.corners?.[1]:features.corners?.[0];
  const markers=[...(features.sectors??[]).map(([from,to],i)=>({type:'sector',s:to%length,index:i})),
    ...(features.speedTraps??[]).map(p=>({...p,type:'speed-trap'}))];
  let prev=[];
  function interval(key,type,ok,t,min,priority,slot,data={}) {
    if(ok){if(!pending.has(key))pending.set(key,{t,data});return;}
    const start=pending.get(key); if(!start)return;
    if(t-start.t>=min)add(type,start.t,priority,slot,{...start.data,endTick:t});
    pending.delete(key);
  }
  for(let t=0;t<=tl.ticks+3;t+=3) {
    const c=tl.pose(t),[a,b]=c,run=t<=tl.ticks && a.phase==='racing' && b?.phase==='racing';
    const gap=tl.gapAt(t);
    interval('battle','battle',run && gap!=null && gap<=.8,t,120,3,null,{gap,intensity:1-(gap??0)/.8});
    interval('side','side-by-side',run && Math.abs(a.progressMm-b.progressMm)<=2500 &&
      Math.abs(a.lateralM-b.lateralM)>=1.3,t,18,4,null);
    interval('first','first-corner',run && a.completedLaps===0 && b.completedLaps===0 && first &&
      c.every(v=>v.progressMm<=first.from*1000 && mod(first.from-v.s,length)<250) && Math.abs(a.progressMm-b.progressMm)<20000,t,3,4,null);
    for(const [i,v] of c.entries()){
      const tangent=sample(track,v.s), racing=t<=tl.ticks && v.phase==='racing';
      interval(v.slot+'-spin','spin',racing && v.speed>3 && Math.cos(v.heading)*tangent.tx+Math.sin(v.heading)*tangent.ty<Math.cos(70*Math.PI/180),
        t,3,4,v.slot);
      interval(v.slot+'-stall','stall',racing && v.stalled,t,3,3,v.slot);
      if(!prev[i]||t>tl.ticks)continue;
      const distance=mod(v.s-prev[i].s,length);
      if(!distance || distance>8 || prev[i].phase!=='racing')continue;
      for(const marker of markers) {
        const d=mod(marker.s-prev[i].s,length);
        if(d===0 || d>distance)continue;
        const crossing=Math.round(t-3+3*d/distance);
        if(marker.type==='speed-trap')add(marker.type,crossing,1,v.slot,{s:marker.s,name:marker.name,speed:v.speed*3.6});
        else {
          const index=marker.index;
          const start=lastSector[v.slot]??events.find(e=>e.type==='gate'&&e.slot===v.slot)?.tick??0;
          const seconds=(crossing-start)/60,key=v.slot+'-'+index;
          const status=seconds<(best.get(index)??Infinity)?'best':seconds<(personal.get(key)??Infinity)?'personal':'slower';
          personal.set(key,Math.min(personal.get(key)??Infinity,seconds));best.set(index,Math.min(best.get(index)??Infinity,seconds));
          lastSector[v.slot]=crossing;add('sector',crossing,1,v.slot,{index,seconds,status});
          if(index===2 && gap!=null && v.rank===1){
            const before=lastGap.get('lap');if(before!=null && Math.abs(gap-before)>=.5)add('gap-trend',crossing,2,v.slot,{change:gap-before,gap});
            lastGap.set('lap',gap);
          }
        }
      }
    }
    prev=c;
  }
  return moments.sort((a,b)=>a.tick-b.tick||b.priority-a.priority||a.id.localeCompare(b.id,'en'));
}

export function brakePoints(tl,moment,venue) {
  if(!moment || !venue?.battleZones?.length)return [];
  const z=venue.battleZones.find(z=>inRange(moment.s,z.from,z.to,tl.track.length));
  if(!z)return [];
  return tl.slots.flatMap((slot,i)=>{
    const lap=tl.carAt(moment.tick,i).completedLaps;
    for(let t=Math.max(0,moment.tick-600);t<=Math.min(tl.ticks,moment.tick+180);t++) {
      const c=tl.carAt(t,i);
      if(c.completedLaps===lap && inRange(c.s,z.from,z.to,tl.track.length) && tl.actionsAt(t)[i].brake>.3)
        return [{slot,s:c.s,tick:t}];
    }
    return [];
  });
}
