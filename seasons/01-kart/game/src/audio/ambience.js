import {sample} from '../track.mjs';
import {db} from './mixer.js';
import {toWorld} from './crowd-audio.js';
const park=[
 {id:'amb-park-wind',when:'bed'},
 {id:'amb-generator',when:'bed',anchor:'pit-building'},
 {id:'amb-flags',when:'bed',anchor:'main-grandstand'},
 {id:'amb-park-birds',when:'interval',min:4,max:12},
 {id:'balloon-burner',when:'interval',min:30,max:60,anchor:'balloons',visible:true}
];
function anchored(a,f){
  if(a.point)return toWorld({x:a.point[0],y:a.point[1],height:a.point[2]});
  const item=f.venue?.items?.find(i=>i.id===a.anchor||i.kind===a.anchor);
  if(item?.xy)return toWorld({x:item.xy[0],y:item.xy[1],height:item.kind==='hotAirBalloon'?35:2});
  if(!item?.at||!f.track?.ribbon)return null;
  if(Number.isFinite(item.at.x))return toWorld(item.at);
  if(!Number.isFinite(item.at.s))return null;
  const at=item.at,p=sample(f.track,at.s),d=(at.side==='L'?1:-1)*(p.width/2+(at.gap||0)+(item.size?.[1]||0)/2);
  return toWorld({x:p.x-p.ty*d,y:p.y+p.tx*d,height:item.size?.[2]/2||2});
}
function audibleInView(pos,listener,frame){
  if(!pos)return false;
  const target=frame.camera?.target||frame.shot?.camera?.target||frame.cameraTarget;
  const dx=pos.x-listener.x,dz=pos.z-listener.z;
  if(!target)return Math.hypot(dx,dz)<130;
  const tx=(target.x??target[0])-listener.x,tz=(target.z??target[2])-listener.z;
  return dx*tx+dz*tz>Math.hypot(dx,dz)*Math.hypot(tx,tz)*.55;
}
// One deterministic trigger per fixed block, jitter limited to keep intervals inside min..max.
function pulse(id,tick,prior,min,max){
  const base=Math.max(1,Math.round(30*(min+max))),spread=Math.round((max-min)*30);
  const seed=[...id].reduce((h,c)=>Math.imul(h^c.charCodeAt(0),16777619)>>>0,2166136261);
  const index=Math.floor(tick/base),offset=(Math.imul(seed^index,2246822519)>>>0)%(spread+1);
  const at=index*base+offset;return at>prior&&at<=tick&&at>0;
}
export function ambience(bank,f,listener,prior){
  const list=f.trackId==='grand-circuit'?park:[],keys=new Set();
  for(const [i,a] of list.entries()){
    const key='amb/'+i,position=anchored(a,f),tag=f.shot?.cam||f.shot?.rig||f.shot?.id;
    if(a.period&&f.tick%(a.period*60)>=(a.duty||1)*a.period*60)continue;
    const volume=db((a.gainDB||0)+(a.shotDB?.[tag]||0));
    if(a.visible&&!audibleInView(position,listener,f))continue;
    if(a.when==='bed'){
      keys.add(key);bank.layer(key,a.id,'ambience',volume,{position,offset:f.tick/60+i*1.3,priority:12});
    }
    if(a.when==='interval'&&pulse(a.id,f.tick,prior,a.min,a.max)){
      const list=a.variants,id=list?.[Math.floor(f.tick/Math.max(1,(a.min+a.max)*30))%list.length]||a.id;
      bank.play(id,'ambience',{volume,position,priority:13});
    }
  }
  bank.sweep(keys,'amb/');
}
