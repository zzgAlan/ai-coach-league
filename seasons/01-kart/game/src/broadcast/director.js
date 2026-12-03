import {inRange,mod} from './moments.js';
import {sample} from '../track.mjs';
import {lastAt} from './timeline.js';

export function cameraType(id,venue) {
  if(id.startsWith('ONBOARD'))return 'onboard';
  if(['CROWD','COACH','TEAM'].includes(id))return 'reaction';
  if(id==='CHASE')return 'chase';
  if(id==='DRONE')return 'drone';
  if(id==='OVERHEAD'||venue?.cameras?.find(c=>c.id===id)?.type==='aerial')return 'aerial';
  return 'field';
}
export function bounds(type){return ({field:[120,480],onboard:[180,420],aerial:[240,600],reaction:[108,150]})[type]??[120,480];}
function side(cam,venue) {
  const c=venue?.cameras?.find(c=>c.id===cam);
  if(!c||['bridge','gantry','aerial'].includes(c.type)||c.h<1.5)return null;
  return c.at?.side??c.rail?.side??null;
}
function covers(c,s,length) {
  if(c.cover)return inRange(s,...c.cover,length);
  if(c.rail)return inRange(s,c.rail.from,c.rail.to,length);
  if(c.type==='gantry')return mod(s-c.at.s+45,length)<=95;
  if(c.type==='bridge')return mod(c.at.s-s,length)<=80;
  if(c.type==='crane')return mod(s-c.at.s+45,length)<=95;
  return c.type==='aerial';
}
function noise(seed,s){let h=2166136261;for(const ch of seed+'|'+s){h^=ch.charCodeAt(0);h=Math.imul(h,16777619);}return (h>>>0)/4294967296;}
const majorReplay=new Set(['overtake','re-pass','contact','rear-end','wall-heavy','spin','reset','close-finish']);
const overlap=(m,a,b)=>m.tick<=b&&(m.endTick??m.tick)>=a;
function anchorWindows(moments,total){
  const windows=[];
  for(const m of moments){
    if(m.priority!==5 && !['last-lap','first-corner'].includes(m.type))continue;
    let from=Math.max(0,m.tick-(m.type==='finish'||m.type==='close-finish'?150:m.type==='last-lap'?180:84));
    let to=Math.min(total,m.tick+96);
    if(m.type==='start'){from=0;to=Math.min(total,222);}
    if(m.type==='first-corner') {from=Math.max(240,(m.endTick??m.tick)-114);to=Math.min(total,Math.max(from+120,(m.endTick??m.tick)+75));}
    windows.push({from,to,events:[m]});
  }
  const merged=[];
  for(const w of windows.sort((a,b)=>a.from-b.from)){
    const {from,to,events:[m]}=w,prev=merged.at(-1);
    if(prev && from<prev.to && to-prev.from<=480){prev.to=Math.max(prev.to,to);prev.events.push(m);}
    else merged.push(w);
  }
  return merged;
}
function chooseSubject(tl,t,moments,lock,lookahead=240) {
  if(lock||tl.slots.length===1)return {type:'car',slot:lock??'left'};
  const cars=tl.pose(t), live=cars.filter(c=>['grid','racing','recovering'].includes(c.phase));
  if(live.length===1)return {type:'car',slot:live[0].slot};
  const gap=tl.gapAt(t);
  if((gap!=null && gap<=1)||t<=240)return {type:'pair'};
  const near=moments.filter(m=>m.slot && m.tick>=t && m.tick<=t+lookahead).sort((a,b)=>b.priority-a.priority)[0];
  const leader=cars[0].rank<=cars[1].rank?0:1;
  return {type:'car',slot:near?.priority>=3?near.slot:cars[Math.floor(t/600)%5<3?leader:1-leader].slot};
}
export function planShots(tl,moments,venue,{mode='review',seed=tl.heat?.heatId??'',lockSlot=null,strings={}}={}) {
  if(!tl.slots.includes(lockSlot))lockSlot=null;
  const track=tl.track,n=tl.ticks,stage=[],windows=anchorWindows(moments,n);
  const cams=venue?.cameras??[],fallback=!cams.length;
  const cameraIds=[...cams.map(c=>c.id),'DRONE','CHASE','ONBOARD-T','ONBOARD-NOSE','ONBOARD-SIDE','ONBOARD-REAR','OVERHEAD'];
  if(!fallback&&!lockSlot)cameraIds.push('CROWD','COACH','TEAM');
  const used={},counts={},reactionsPerLap={};
  const weights=fallback?{drone:.35,chase:.35,onboard:.2,aerial:.1}:{field:.55,onboard:.15,chase:.1,drone:.1,aerial:.07,reaction:.03};
  const series=new Map();
  function carsAt(t){if(!series.has(t))series.set(t,tl.pose(t));return series.get(t);}
  // Dynamic programming reserves enough time for the next mandatory shot. Quantizing
  // candidate edit points to tenths of a second keeps exact race crossings intact.
  const unsafe=t=>windows.some(w=>t>w.from && t<w.to)||moments.some(m=>m.priority>=4&&m.tick>=t&&m.tick<t+36);
  const possible=new Map([[n,true]]);
  for(let t=Math.floor((n-1)/6)*6;t>=0;t-=6){
    if(t && unsafe(t))continue;
    for(let d=108;d<=600;d+=6) {
      const end=t+d>=n?n:t+d;
      if(end-t>=108 && possible.get(end)){possible.set(t,true);break;}
    }
  }
  let t=0;
  while(t<n){
    const left=n-t,prev=stage.at(-1),prevSide=side(prev?.cam,venue);
    const lap=carsAt(t)[0].completedLaps,near=moments.filter(m=>overlap(m,t,t+180)).sort((a,b)=>b.priority-a.priority)[0];
    const pace=near?.priority>=3?225:lap>=2?260:358;
    const subject=chooseSubject(tl,t,moments,lockSlot,mode==='live'?180:240);
    const slotIndex=subject.slot==='right'?1:0,history=Math.max(600,t);
    const quiet=!moments.some(m=>(m.priority>=3||m.type==='turbo') && overlap(m,t-120,t+480));
    const nextHard=windows.find(w=>w.to>t);
    let best=null;
    const sampleDates=[t,t+60,t+120,t+180,t+240,t+300,t+360,t+420,t+480,t+540,t+600];
    const stations=sampleDates.map(time=>carsAt(Math.min(n,time))[slotIndex]);
    for(const id of cameraIds) {
      const spec=cams.find(c=>c.id===id),type=cameraType(id,venue),limits=bounds(type);
      if(type==='reaction'&&(!quiet||(reactionsPerLap[lap]??0)>=2))continue;
      if(prevSide && side(id,venue) && side(id,venue)!==prevSide)continue;
      if(type==='onboard' && cameraType(prev?.cam??'',venue)==='onboard')continue;
      for(let j=limits[0];j<=limits[1]+5;j+=6) {
        const d=Math.min(j,left),end=t+d;
        if(d<limits[0]||d>limits[1]||!possible.get(end))continue;
        if(nextHard && t<nextHard.from && end>nextHard.from && end<nextHard.to)continue;
        const anchor=nextHard && t<=nextHard.from && end>=nextHard.to?nextHard.events[0]:null;
        let score=30*(weights[type]-(counts[type]??0)/history) - Math.abs(d-pace)/10;
        if(type==='field')score+=13;
        if(prev?.cam===id)score-=60;
        if(t-(used[id]??-Infinity)<1500)score-=37;
        if(prev && cameraType(prev.cam,venue)===type && type!=='field')score-=12;
        if(type==='reaction')score+=t>450 && (counts.reaction??0)/history<weights.reaction?48:0;
        if(spec && type==='field') {
          const slots=[stations[0],...stations.slice(1,1+Math.floor(d/60)),carsAt(end)[slotIndex]];
          const eventCar=anchor?carsAt(anchor.type==='first-corner'?anchor.endTick:anchor.tick)[anchor.slot==='right'?1:0]:null;
          const protectedView=!lockSlot && eventCar && covers(spec,eventCar.s,track.length);
          if(slots.some(v=>!covers(spec,v.s,track.length)) && !protectedView)continue;
          if(spec.at){const p=sample(track,spec.at.s),v=slots[Math.floor(slots.length/2)];
            const dist=Math.hypot(v.x-p.x,v.y-p.y,spec.at.gap);
            if(dist>120)continue;if(dist>15 && dist<70)score+=14;}
        }

        if(anchor){
          if(type==='reaction'||type==='onboard')score-=130;
          if(type==='field')score+=70;
          if(type==='drone')score+=45;
          if(anchor.type==='start'&&spec?.type==='rail')score+=100;
          if((anchor.type==='finish'||anchor.type==='close-finish')&&spec?.h<1.5)score+=110;
          if(nextHard.from>0)score-=Math.abs(t-nextHard.from)/3;
        }else if(nextHard && end<=nextHard.from && nextHard.from-end<108) {
          const boundary=Math.floor(nextHard.from/6)*6;
          score+=Math.abs(end-boundary)<.001?120:-100;
        }
        if(t<300 && end<=300 && end>=228)score+=35;
        if(near?.type==='side-by-side'&&type==='drone')score+=30;
        if(['tier3','turbo'].includes(near?.type)&&(type==='drone'||spec?.type==='gantry'||type==='field'))score+=26;
        if(near?.type?.startsWith('slip-')&&(spec?.type==='rail'||id==='ONBOARD-REAR'))score+=25;
        if(nextHard && end<=nextHard.from && end+240>=nextHard.from && side(id,venue)) {
          const event=nextHard.events[0],station=carsAt(event.tick)[event.slot==='right'?1:0].s;
          const options=cams.filter(c=>c.type==='trackside'||c.type==='tower').filter(c=>covers(c,station,track.length));
          if(options.length && options.every(c=>side(c.id,venue)!==side(id,venue)))score-=110;
        }
        for(const bonus of strings.directorBonuses??[]){
          const context=anchor??near;
          if(context?.type===bonus.type && bonus.cams?.includes(id) &&
             inRange(context.endTick?stations[0].s:context.s,bonus.from,bonus.to,track.length))score+=Number(bonus.value)||0;
        }
        score+=noise(seed,t+'|'+id)*3;
        if(!best||score>best.score)best={score,id,d,type,anchor};
        if(end===n)break;
      }
    }
    if(!best){
      // Extremely short races or dense consecutive terminal events can make a
      // duration rule physically impossible. Never leave a tick unrepresented.
      const end=[...possible.keys()].filter(k=>k>=t+120&&k<=t+480).sort((a,b)=>a-b)[0]??Math.min(n,t+360);
      best={id:'DRONE',type:'drone',d:end-t};
    }
    let focus=subject;
    if(best.type==='onboard')focus={type:'car',slot:lockSlot??(tl.slots.length===1?'left':carsAt(t).slice().sort((a,b)=>b.rank-a.rank)[0].slot)};
    if(best.anchor && !lockSlot && tl.slots.length===2 && ['start','close-finish','overtake','re-pass'].includes(best.anchor.type))focus={type:'pair'};
    if(best.type==='reaction'){
      reactionsPerLap[lap]=(reactionsPerLap[lap]??0)+1;
      if(best.id==='CROWD')focus={type:'zone',id:venue.items?.find(i=>i.crowd)?.crowd.zone};
      else focus={type:best.id.toLowerCase(),slot:subject.slot??'left'};
    }
    stage.push({start:t/60,end:(t+best.d)/60,race:{from:t,rate:1},cam:best.id,subject:focus,
      framing:best.type==='aerial'?'wide':best.type==='reaction'||lap>=2&&focus.type==='car'?'tight':'medium',
      kind:best.type==='reaction'?'reaction':'live',transition:'cut',reason:best.anchor?.id??near?.id});
    counts[best.type]=(counts[best.type]??0)+best.d;used[best.id]=t;t+=best.d;
  }
  const replayCandidates=moments.filter(m=>majorReplay.has(m.type)),shots=[],programMap=[];
  let program=0,lastInsert=-Infinity,total=0;
  function append(shot,duration,liveFrom,liveRate) {
    const s={...shot,start:program,end:program+duration};shots.push(s);
    programMap.push({start:s.start,end:s.end,liveFrom,liveRate,raceFrom:s.race.from,rate:s.race.rate});
    program=s.end;
  }
  function replay(m,freeze,post=false){
    const firstCam=['contact','rear-end'].includes(m.type)?'OVERHEAD':'DRONE';
    const inRace=stage.find(s=>s.start*60<=m.tick&&s.end*60>m.tick);
    const cam=firstCam===inRace?.cam?(fallback?'CHASE':'OVERHEAD'):firstCam;
    const start=Math.max(0,m.tick-150),end=Math.min(tl.ticks,m.tick+90),mid=(start+end)/2;
    const subject=m.victim?{type:'car',slot:m.victim}:{type:m.slot?'car':'pair',...(m.slot?{slot:m.slot}:{})};
    const angles=post?[[start,end,cam]]:[[start,mid,cam],[mid,end,['contact','rear-end'].includes(m.type)?'ONBOARD-REAR':'ONBOARD-T']];
    for(const [from,to,id] of angles){
      append({race:{from,rate:.5},cam:id,subject:id.startsWith('ONBOARD')?subject:{type:tl.slots.length===1?'car':'pair',slot:m.slot??'left'},
        framing:'medium',kind:'replay',transition:'wipe',reason:m.id,eventTick:m.tick},(to-from)/30,freeze,0);
    }
  }
  const shown=new Set();
  const photo=mode==='program'?moments.find(m=>m.type==='close-finish'&&m.delta<.3):null;
  for(const s of stage){
    const from=s.race.from;
    if(mode==='program' && total<6 && from-lastInsert>=1800 && !moments.some(m=>m.priority>=3 && overlap(m,from,from+360))) {
      const m=replayCandidates.filter(m=>m.tick+90<=from && from<=m.tick+720 && tl.carAt(m.tick,0).completedLaps<2 && !shown.has(m.id))
        .sort((a,b)=>b.priority-a.priority)[0];
      if(m){replay(m,from);lastInsert=from;shown.add(m.id);total++;}
    }
    const live={...s,transition:shots.at(-1)?.kind==='replay'?'wipe':'cut'};
    if(photo && from<=photo.tick && s.end*60>photo.tick) {
      const before=(photo.tick-from)/60,after=s.end-s.start-before;
      if(before>0)append(live,before,from,1);
      append({...s,kind:'replay',photo:true,transition:'cut',race:{from:photo.tick,rate:0},reason:photo.id},.3,photo.tick,0);
      if(after>0)append({...s,race:{from:photo.tick,rate:1}},after,photo.tick,1);
    }else append(live,s.end-s.start,from,1);
  }
  if(photo){
    const from=Math.max(0,photo.tick-45),to=Math.min(n,photo.tick+30);
    const camera=cams.find(c=>c.h<1.5 && c.cover && covers(c,photo.s,track.length));
    append({race:{from,rate:.25},cam:camera?.id??'OVERHEAD',subject:{type:'pair'},framing:'tight',
      kind:'replay',transition:'wipe',reason:photo.id,eventTick:photo.tick},(to-from)/15,n,0);
    shown.add(photo.id);
  }
  const postReplays=replayCandidates.filter(m=>!shown.has(m.id)).sort((a,b)=>b.priority-a.priority||a.tick-b.tick)
    .filter((m,i,a)=>a.findIndex(p=>Math.abs(p.tick-m.tick)<120)===i).slice(0,2);
  function at(seconds) {
    const time=Math.max(0,Math.min(program,Number(seconds)||0)),entry=lastAt(programMap,time,m=>m.start);
    const shot=lastAt(shots,time,s=>s.start),dt=(time-entry.start)*60;
    return {shot,tickFloat:Math.min(n,entry.raceFrom+dt*entry.rate),liveTick:Math.min(n,entry.liveFrom+dt*entry.liveRate)};
  }
  return {shots,programMap,duration:program,at,postReplays};
}
