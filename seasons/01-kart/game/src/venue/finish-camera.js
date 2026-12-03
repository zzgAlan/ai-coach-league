import {sample} from '../track.mjs';

const laneNames=['left','right'];
const clamp=(value,low,high)=>Math.max(low,Math.min(high,value));

function crossingTick(frame,car,i) {
  const observed=car.finishTimeQ==null?null:car.finishTimeQ/1e6;
  if(frame.finishTicks)return frame.finishTicks[i]??observed;
  if(observed!=null)return observed;
  const events=frame.events||frame.timeline?.events||frame.moments||[];
  const finish=events.find(e=>e.type==='finish'&&e.slot===laneNames[i]);
  return finish?(finish.payload?.timeQ??finish.tick*1e6)/1e6:null;
}

// The judge holds a finished kart still. For pictures only, start at the line
// in its own lane and carry its actual approach speed into a braking rollout.
export function finishCoastCars(cars,frame,track,fallback=cars) {
  const coverage=frame.finishCoverage;
  if(!coverage||frame.winnerCeremony)return fallback;
  const now=frame.tickFloat??frame.tick??0,line=sample(track,0);
  return cars.map((car,i)=>{
    const at=crossingTick(frame,car,i);
    const age=i===coverage.slot?coverage.elapsed:at==null?-1:(now-at)/60;
    if(!(age>=0))return fallback[i];
    // After the opening shot a distant finisher can return to its paddock.
    // Keep it off the racing line if the venue has no off-track parking.
    if(age>=4){
      const parked=fallback[i];
      return parked?.parkedAge!=null||parked?.fade===0?parked:{...car,fade:0,exit:1};
    }
    const start=(at!=null&&frame.timeline?.carAt?.(Math.floor(at),i))||frame.finishPoses?.[i]||car;
    const vx=start.vx??0,vy=start.vy??0;
    const speed=Math.max(0,vx*line.tx+vy*line.ty)||Math.max(0,start.speed??0);
    const dx=start.x-line.x,dy=start.y-line.y;
    // The live snapshot can be one tick early. Project its lateral velocity to
    // the exact crossing instead of interpolating wrapped stations across a lap.
    const timeToLine=speed>0?clamp(-(dx*line.tx+dy*line.ty)/speed,-.1,.1):0;
    const lane=Number.isFinite(dx+dy)?-line.ty*(dx+vx*timeToLine)+line.tx*(dy+vy*timeToLine):(start.lateralM??0);
    const decel=Math.max(4,speed*speed/128),t=Math.min(age,speed/decel);
    const s=speed*t-.5*decel*t*t,v=Math.max(0,speed-decel*t),p=sample(track,s);
    const tangent=Math.atan2(p.ty,p.tx),yaw=(start.heading??tangent)-Math.atan2(line.ty,line.tx);
    const heading=tangent+Math.atan2(Math.sin(yaw),Math.cos(yaw))*Math.exp(-4*age);
    return {...car,x:p.x-p.ty*lane,y:p.y+p.tx*lane,s:p.s,lateralM:lane,heading,
      vx:p.tx*v,vy:p.ty*v,speed:v,fade:1,exit:0,parkedAge:undefined,celebration:age};
  });
}

// A stationary camera looks back from the pit-lane side of the gantry.
// Keep the stripe in the composition as nearby racers pass it on either side.
export function finishLineCamera(track,cars,aspect,reduced=false) {
  const line=sample(track,0),portrait=clamp((1.12-aspect)/.66,0,1);
  let weighted=0,weight=0,rolling=0,youngest=Infinity;
  const subjects=[];
  let recentLeader=0,strongest=0,second=0;
  for(const c of cars){
    if(c.fade===0||c.parkedAge!=null)continue;
    const dx=c.x-line.x,dy=c.y-line.y,along=dx*line.tx+dy*line.ty,across=-dx*line.ty+dy*line.tx;
    if(Math.abs(across)>line.width/2+1.5)continue;
    const w=clamp((along+24)/12,0,1)*clamp((56-along)/16,0,1);
    weighted+=along*w;weight+=w;
    if(c.celebration>=0&&w>.8){rolling++;youngest=Math.min(youngest,c.celebration);}
    if(c.celebration>=0&&c.celebration<=1.55)recentLeader=Math.max(recentLeader,along);
    if(w>strongest){second=strongest;strongest=w;}else second=Math.max(second,w);
    if(w>0)subjects.push([c.x,.65,-c.y,w]);
  }
  const pan=(1-second)*clamp((recentLeader-16)/12,0,1);
  const finishPan=rolling>1?clamp(youngest/.65,0,1):0;
  const center=clamp(weighted/(weight+.8-.65*finishPan),-3,29);
  const follow=center+pan*(recentLeader*.92-center);
  function place(s,d,h){return [line.x+s*line.tx-d*line.ty,h,-(line.y+s*line.ty+d*line.tx)];}
  const position=place(25+portrait*15,line.width/2+8.9,8.9+portrait*4.4),target=place(follow,0,.55);
  if(reduced)return {position:place(46,line.width/2+8,14),target:place(15,0,.55),fov:58+portrait*17};
  // If a near-lane kart would leave the frame before the second crossing,
  // widen the lens just enough to keep the racers in shot.
  const [dx,dy,dz]=target.map((v,i)=>v-position[i]),depth=Math.hypot(dx,dy,dz),flat=Math.hypot(dx,dz);
  const fx=dx/depth,fy=dy/depth,fz=dz/depth,rx=-dz/flat,rz=dx/flat;
  let lens=Math.tan((50+portrait*14)*Math.PI/360);
  for(const [x,y,z,w] of subjects){
    const a=x-position[0],b=y-position[1],c=z-position[2],ahead=fx*a+fy*b+fz*c;
    if(ahead<=0)continue;
    const horizontal=Math.abs(rx*a+rz*c)/aspect,vertical=Math.abs(-rz*fy*a+(rz*fx-rx*fz)*b+rx*fy*c);
    lens=Math.max(lens,w*Math.max(horizontal,vertical)/(.82*ahead));
  }
  return {position,target,fov:Math.min(84+portrait*12,Math.atan(lens)*360/Math.PI)};
}
