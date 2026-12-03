import {collectTimeline,readCar} from './timeline-data.js';

function fromWorker(heat,{signal,onProgress}) {
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./timeline-worker.js',import.meta.url),{type:'module'});
    function end(){worker.terminate();signal?.removeEventListener('abort',abort);}
    function abort(){end();reject(signal.reason??new DOMException('分析已取消','AbortError'));}
    if(signal?.aborted){abort();return;}
    signal?.addEventListener('abort',abort,{once:true});
    worker.onerror=e=>{end();reject(Error(e.message));};
    worker.onmessage=({data})=>{
      if('progress' in data) {onProgress?.(data.progress);return;}
      end();
      if(data.error) reject(Error(data.error)); else resolve(data);
    };
    try{worker.postMessage({heat});}catch(e){end();reject(e);}
  });
}
function gateGaps(events) {
  const previous=new Map(),gaps=[];
  for(const e of events) if(e.type==='gate') {
    const {absoluteGate,timeQ}=e.payload,other=previous.get(absoluteGate);
    if(other && other.slot!==e.slot) gaps.push({tick:e.tick,seconds:Math.abs(timeQ-other.timeQ)/6e7});
    previous.set(absoluteGate,{slot:e.slot,timeQ});
  }
  return gaps;
}
export function lastAt(list,t,value=x=>x.tick) {
  let lo=0,hi=list.length;
  while(lo<hi){const m=(lo+hi)>>1;if(value(list[m])<=t) lo=m+1;else hi=m;}
  return list[lo-1];
}
export async function buildTimeline(heat,options={}) {
  const {signal}=options;
  signal?.throwIfAborted();
  const {tapes,track,finishSequence}=typeof Worker!=='undefined'?await fromWorker(heat,options):await collectTimeline(heat,options);
  const {ticks,events}=heat,slots=tapes.map((_,i)=>i?'right':'left'),gaps=gateGaps(events);
  const clamp=t=>Math.min(ticks,Math.max(0,Number(t)||0));
  function carAt(t,i) {return readCar(tapes[i],slots[i],Math.floor(clamp(t)),ticks);}
  function pose(value) {
    const t=clamp(value),k=Math.floor(t),u=t-k;
    return tapes.map((tape,i)=>{
      const c=carAt(t,i);
      if(!u)return c;
      const cols=tape.cols,j=k+1;
      if(Math.hypot(cols.x[j]-c.x,cols.y[j]-c.y)>4)return c; // reset teleport
      for(const key of ['x','y','actualSteer']) c[key]+=u*(cols[key][j]-c[key]);
      const d=cols.heading[j]-c.heading;
      c.heading+=u*Math.atan2(Math.sin(d),Math.cos(d)); return c;
    });
  }
  const gapAt=t=>lastAt(gaps,t)?.seconds??null;
  function actionsAt(t){
    const row=heat.actions[Math.min(heat.actions.length-1,Math.floor(clamp(t)/3))];
    return slots.map((slot,i)=>{const j=1+i*4;return {slot,steer:row[j]/1000,throttle:row[j+1]/1000,brake:row[j+2]/1000,
      flags:row[j+3],drift:!!(row[j+3]&1),reset:!!(row[j+3]&2)};});
  }
  function at(t) {
    const tickFloat=clamp(t);
    return {tick:Math.floor(tickFloat),tickFloat,raceTime:tickFloat/60,cars:pose(tickFloat),actions:actionsAt(tickFloat),gap:gapAt(tickFloat)};
  }
  return {heat,track,ticks,events,slots,gaps,finishSequence,at,pose,carAt,gapAt,actionsAt};
}

// Existing replay controls can step and seek the cached tape without a second physics world.
export function timelinePlayer(tl) {
  const h=tl.heat;
  let tick=0, eventCount=0;
  const events=[],actions=[];
  function seek(t) {
    tick=Math.max(0,Math.min(tl.ticks,Math.round(t)));
    if(eventCount && events.at(-1)?.tick>=tick){events.length=0;eventCount=0;}
    while(eventCount<h.events.length && h.events[eventCount].tick<tick) events.push(h.events[eventCount++]);
    const count=Math.ceil(tick/3);
    if(actions.length>count) actions.length=count;
    while(actions.length<count)actions.push(h.actions[actions.length]);
  }
  return {race:{get tick(){return tick;}, get done(){return tick===tl.ticks;},get result(){return tick===tl.ticks?h.result:null;},
    events,actions,slots:h.slots,rules:h.rules,track:tl.track,timeoutTicks:h.timeoutTicks,conditions:h.conditions,
    observe(slot){const cars=tl.pose(tick),i=slot==='right'?1:0;return {tick,self:cars[i],other:cars[1-i]??null};}},
    seek,step(){seek(tick+1);},dispose(){}};
}
