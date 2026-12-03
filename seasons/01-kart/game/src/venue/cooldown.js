import {sample} from '../track.mjs';
import {clamp} from './layout.js';

// Display-only. The car at the last moving tick supplies speed and lane offset.
export function cooldownCars(cars,frame,track,paddocks=[]){
  const tick=frame.tickFloat??frame.tick??0,events=frame.moments?.length?frame.moments:frame.events||frame.timeline?.events||[];
  const finishes=cars.map((_,i)=>events.find(e=>['finish','forfeit','timeout'].includes(e.type)&&e.slot===(i?'right':'left')));
  return cars.map((c,i)=>{
    const finish=finishes[i];if(!finish||tick<finish.tick)return c;
    const age=(tick-finish.tick)/60;
    if(finish.type!=='finish')return {...c,hazards:Math.floor(age*2)%2===0,exit:clamp((age-3)/3)};
    const start=frame.timeline?.carAt?.(Math.max(0,finish.tick-1),i)||frame.finishPoses?.[i]||c;
    const v=start.speed??Math.hypot(start.vx||0,start.vy||0);
    const close=finishes[1-i]?.type==='finish'&&Math.abs(finishes[1-i].tick-finish.tick)<=240;
    const stop=close?0:Math.min(Math.max(0,(v-10/3.6)/2.5),(v-Math.sqrt(Math.max(0,v*v-500)))/2.5);
    if(age<stop+.6){
      const t=Math.min(age,stop),s=start.s+v*t-1.25*t*t, p=sample(track,s),d=start.lateralM??0;
      return {...c,x:p.x-p.ty*d,y:p.y+p.tx*d,s:p.s,heading:Math.atan2(p.ty,p.tx),celebration:age,
        fade:clamp(1-(age-stop)/.6)};
    }
    const spot=paddocks[i];return {...c,...(spot||{}),fade:spot?1:0,parkedAge:age-stop-.6};
  });
}
export function driverActions(k,c,i){
  const t=c.celebration; k.seated.visible=true;k.arms[1].rotation.z=0;
  if(t>=0)k.arms[1].rotation.z=t<2?2.9*Math.min(1,t/.25,(2-t)/.25):t<4?2.2+.35*Math.sin(t*4*Math.PI):0;
  if(c.parkedAge>=0&&c.parkedAge<2.5){
    k.arms[0].rotation.z=k.arms[1].rotation.z=2.6;k.seated.position.y+=Math.abs(Math.sin(c.parkedAge/2.5*2*Math.PI))*.12;
  }
  if(c.exit>0){
    k.seated.position.z+=c.exit*3.97*(i?1:-1);k.seated.position.y+=.28*Math.sin(c.exit*Math.PI);k.seated.visible=c.exit<1;
  }
}
