import {sample} from '../track.mjs';
import {clamp,seed} from './layout.js';

const response={
  start:[.7,3],overtake:[.6,2.5],'side-by-side':[.4,1.5],contact:[.5,1.5],'rear-end':[.5,1.5],
  'wall-heavy':[.4,2],spin:[.4,2],reset:[.2,2],tier3:[.3,1.5],'fastest-lap':[.2,2],finish:[.8,6]
};
export function createZoneSignals(track,zones,moments=[],timeline){
  const pulses=moments.filter(m=>response[m.type]).map(m=>({...m,...sample(track,m.s||0)}));
  const waveTables=zones.map(()=>[]),targets=new Float32Array(zones.length),cache=[];
  const lastCar=zones.map(()=>0),random=zones.map(z=>seed(track.id+z.id)),nextWave=random.map(r=>1200+Math.round(r()*2400));
  let cachedTick=-1;
  function frame(t,cars,out,integrate){
    const lastLap=cars.some(c=>c.completedLaps>=2);
    for(let i=0;i<zones.length;i++){
      const z=zones[i], j=i*8;
      let near=Infinity,follow,proximity=0;
      for(const c of cars){
        const d=Math.hypot(c.x-z.x,c.y-z.y);
        if(d<near){near=d;follow=c;}
        proximity=Math.max(proximity,Math.exp(-d/35)*clamp((c.speed??Math.hypot(c.vx||0,c.vy||0))/25,.3,1));
      }
      let excitation=.6*proximity+(lastLap?.2:0);
      for(const p of pulses){
        if(p.tick>t)break;
        const age=(t-p.tick)/60, [amp,tau]=response[p.type];
        if(age>tau*6)continue;
        const local=Math.hypot(p.x-z.x,p.y-z.y)<=120||['finish','start'].includes(p.type);
        const v=Math.exp(-age/tau)*(local?1:.3),slot=p.slot==='right'?1:0;
        excitation+=amp*v;
        if(p.type==='overtake'){out[j+1+slot]+=v;out[j+3+1-slot]+=v;}
        if(p.type==='finish'||p.type==='fastest-lap'||p.type==='tier3')out[j+1+slot]+=v*(p.type==='finish'?1:.5);
        if(['wall-heavy','reset','spin'].includes(p.type))out[j+3+slot]+=.8*v;
        if(['wall-heavy','contact','rear-end','spin'].includes(p.type))out[j+5]+=v;
      }
      const goal=clamp(excitation),prev=targets[i];
      out[j]=integrate&&t>0?prev+(goal-prev)*(1-Math.exp(-1/(60*(goal>prev?.25:1.2)))):goal;
      if(integrate){
        targets[i]=out[j];
        if(near<150){lastCar[i]=t;const w=waveTables[i].at(-1);if(w&&w.end>t)w.end=t;}
        if(z.wave&&t>=nextWave[i]&&t-lastCar[i]>480){
          waveTables[i].push({start:t,end:t+480});nextWave[i]=t+Math.round((45+random[i]()*45)*60);
        }
      }
      const w=waveTables[i].at(-1),pos=w&&(t-w.start)/240;
      out[j+6]=w&&t>=w.start&&t<w.end?(pos>1?2-pos:pos):-1;
      out[j+7]=follow?Math.atan2(follow.y-z.y,follow.x-z.x):0;
    }
  }
  const width=zones.length*8;
  return function zoneSignals(tick,cars=[]){
    const t=Math.max(0,Math.min(timeline?.ticks??Infinity,Math.floor(tick)));
    if(!timeline){const out=new Float32Array(width);frame(t,cars,out,false);return out;}
    for(let k=cachedTick+1;k<=t;k++){
      const block=Math.floor(k/512);
      if(!cache[block])cache[block]=new Float32Array(512*width);
      const start=(k%512)*width,out=cache[block].subarray(start,start+width);
      frame(k,timeline.pose(k),out,true);
      cachedTick=k;
    }
    return cache[Math.floor(t/512)].subarray((t%512)*width,(t%512+1)*width);
  };
}
