import {clamp} from './mixer.js';
export const toWorld=p=>p?{x:p.x,y:p.height??1,z:-p.y}:null;
export function crowdMix(bank,frame,listener,mobile){
  const zones=frame.zones||[], nearest=zones.map((z,i)=>({z,i,d:Math.hypot(z.x-listener.x,-z.y-listener.z)}))
    .filter(v=>Number.isFinite(v.d)).sort((a,b)=>a.d-b.d);
  const keys=new Set(),limit=mobile?2:4;
  let far=0;
  nearest.forEach(({z,i,d},j)=>{
    const E=clamp(frame.signals?.[i*8]??.15);
    if(j>=limit){far+=E/Math.max(1,d/15);return}
    for(const [name,volume] of [['calm',.6-.3*E],['excited',E]]){
      const key='crowd/'+z.id+'/'+name;keys.add(key);bank.layer(key,'crowd-'+name+'-'+(i%2?'b':'a'),'crowd',volume,
        {position:toWorld(z),offset:(frame.tick||0)/60+i*2.31,priority:21});
    }
  });
  const remote='crowd/far';keys.add(remote);
  bank.layer(remote,'crowd-calm-b','crowd',nearest.length?Math.min(1,far):.22,{priority:20,offset:(frame.tick||0)/60+7});
  bank.sweep(keys,'crowd/');
}
export function crowdPosition(frame,event,fan){
  const zones=frame.zones||[],n=event.slot==='right'||event.slot===1?1:0,car=frame.cars?.[n];if(!zones.length||!car)return;
  let best=null,score=Infinity;for(const [i,z] of zones.entries()){
    const affiliation=z.team||z.side||z.support;
    if(fan&&((affiliation==='left'&&n===1)||(affiliation==='right'&&n===0)))continue;
    const dist=Math.hypot(z.x-car.x,z.y-car.y)/(1+(fan?(frame.signals?.[8*i+3+n]||0):0));
    if(dist<score){best=z;score=dist}
  }
  return toWorld(best);
}
