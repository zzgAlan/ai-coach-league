import {sample} from '../track.mjs';
import {mod} from './moments.js';
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const mix=(a,b,t)=>a+(b-a)*t;
const mix3=(a,b,t)=>a.map((v,i)=>mix(v,b[i],t));
const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const angle=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
const anchors={
  'ONBOARD-T':[[-.45,0,1.35],[8,0,.6],70],
  'ONBOARD-NOSE':[[1.05,0,.45],[-.25,0,.85],55],
  'ONBOARD-SIDE':[[0,.8,.35],[6,.3,.3],75],
  'ONBOARD-REAR':[[-1.15,0,.55],[-8,0,.6],60]
};
function local(c,[x,y,z],yaw=c.heading) {
  const cos=Math.cos(yaw),sin=Math.sin(yaw);return [c.x+x*cos-y*sin,z,-c.y-x*sin-y*cos];
}
function eyeAt(track,at,height) {
  const q=sample(track,at.s),lat=(at.side==='L'?1:-1)*(q.width/2+(at.gap??0));
  return [q.x-q.ty*lat,height,-q.y-q.tx*lat];
}
function hash(text){let h=5381;for(const c of String(text))h=(h*33+c.charCodeAt(0))>>>0;return h;}
function spring(pos,velocity,target,omega,maxSpeed=Infinity){
  // Exact step for a critically damped oscillator with a constant target over one tick.
  const x=pos-target, j=velocity+omega*x, decay=Math.exp(-omega/60);
  const next=target+(x+j/60)*decay,v=(velocity-omega*j/60)*decay;
  return [clamp(next,pos-maxSpeed/60,pos+maxSpeed/60),clamp(v,-maxSpeed,maxSpeed)];
}
export function createRigs(venue,track,timeline,options={}) {
  const camMap=new Map((venue?.cameras??[]).map(c=>[c.id,c])),items=venue?.items??[];
  const footprints=items.filter(i=>i.size&&!i.ground&&!i.overhead&&!i.existing).flatMap(i=>{
    const p=i.at?eyeAt(track,{...i.at,gap:i.at.gap+i.size[1]/2},0):i.xy?[i.xy[0],0,-i.xy[1]]:null;
    if(!p)return [];
    const q=i.at?sample(track,i.at.s):{tx:1,ty:0};
    const a=Math.atan2(q.ty,q.tx)+(i.yaw??0)*Math.PI/180;
    return [{x:p[0],y:-p[2],cos:Math.cos(a),sin:Math.sin(a),l:i.size[0]/2,d:i.size[1]/2,h:i.size[2]}];
  });
  function obstructed(p){return footprints.some(f=>{
    if(f.h<p[1]-.3)return false;
    const x=p[0]-f.x,y=-p[2]-f.y;return Math.abs(x*f.cos+y*f.sin)<f.l+1&&Math.abs(y*f.cos-x*f.sin)<f.d+1;
  });}
  let cached;
  function evaluate(shot,value) {
    const limit=timeline.ticks??Infinity,tick=clamp(value,0,limit),k=Math.floor(tick),cam=shot.cam,spec=camMap.get(cam);
    const start=clamp(Math.floor(shot.race?.from??(Math.floor(k/600)*600)),0,k);
    const subject=shot.subject??{type:'pair'},framing=shot.framing??'medium',aspect=options.aspect||16/9;
    const key=[cam,start,subject.type,subject.slot,subject.id,framing,aspect,!!options.reducedMotion,shot.kind].join('|');
    if(cached?.key!==key)cached={key,frames:[],state:null};
    function calculate(t) {
      const cars=timeline.pose(t),slot=subject.slot==='right'&&cars.length>1?1:0,c=cars[slot],q=sample(track,c.s);
      const prev=cached.state,wide=framing==='wide';
      const isPair=subject.type==='pair' && cars.length===2;
      const pairSep=isPair?Math.hypot(cars[1].x-c.x,cars[1].y-c.y):0;
      const ahead=v=>[v.x+v.vx*.12,.6,-v.y-v.vy*.12];
      let target=isPair?mix3(ahead(cars[0]),ahead(cars[1]),pairSep>12?(cars[1].rank===1?.6:.4):.5):ahead(c);
      let eye,eyeV=[0,0,0],fov,range=spec?.fov??[12,58],omega=5.5,eyeOmega=0,railS,railV=0,yaw=c.heading,droneSide=prev?.droneSide??1;
      const onboard=anchors[cam],h=Array.isArray(spec?.h)?spec.h.at(-1):spec?.h??6;
      if(onboard){
        if(cam==='ONBOARD-T' && prev)yaw=prev.yaw+angle(c.heading,prev.yaw)*(1-Math.exp(-1/4.8));
        eye=local(c,onboard[0],yaw);target=local(c,onboard[1],yaw);fov=onboard[2];omega=0;
        if(!options.reducedMotion)eye[1]+=.004*Math.min(2,c.speed/30)*Math.sin(2*Math.PI*18*t/60);
      }else if(spec?.type==='aerial') {
        const {xy,r,alt}=spec.orbit,a=t/60*.02;eye=[xy[0]+r*Math.cos(a),alt,-xy[1]-r*Math.sin(a)];
        if(wide && (shot.kind==='pre'||shot.panorama)){target=[xy[0],0,-xy[1]];fov=55;}
      }else if(spec?.type==='rail'){
        const rail=spec.rail;
        const desired=clamp(mod(c.s-rail.from+track.length/2,track.length)-track.length/2+rail.from-4,rail.from,rail.to);
        [railS,railV]=prev?spring(prev.railS,prev.railV,desired,3,40):[desired,0];
        eye=eyeAt(track,{s:railS,side:rail.side,gap:rail.gap},h);
      }else if(spec?.at){
        eye=eyeAt(track,spec.at,h);
        if(spec.type==='gantry') {
          const a=sample(track,spec.at.s),lat=(a.width/2+3)*Math.sin(2*Math.PI*t/2400);
          eye=[a.x-a.ty*lat,h,-a.y-a.tx*lat];
        }
        if(spec.type==='crane' && shot.kind==='pre') {
          const u=clamp((t-start)/480,0,1),ease=u*u*(3-2*u);
          eye=eyeAt(track,{...spec.at,s:spec.at.s+ease*36},mix(h,Array.isArray(spec.h)?spec.h[0]:3,ease));
        }
      }else if(cam==='OVERHEAD') {
        eye=[target[0]+.001,clamp(pairSep*1.4+27,29,80),target[2]+.02];fov=53;
      }else if(['CROWD','COACH','TEAM'].includes(cam)) {
        const item=items.find(i=>cam==='CROWD'?i.crowd?.zone===subject.id:cam==='COACH'?i.kind==='pitWall':i.team===(subject.slot??'left'))??
          items.find(i=>i.crowd);
        const at=item?.at??(item?.span?{s:(item.span.from+item.span.to)/2,side:item.span.side,gap:item.span.gap+item.span.depth/2}:null);
        if(at){
          target=eyeAt(track,at,cam==='CROWD'?2.7:1.1);
          if(cam==='CROWD'){
            const candidates=[...camMap.values()].filter(c=>c.at&&c.type!=='bridge').map(c=>eyeAt(track,c.at,Array.isArray(c.h)?c.h.at(-1):c.h));
            eye=candidates.sort((a,b)=>dist(a,target)-dist(b,target))[0];fov=10;
          }else{eye=eyeAt(track,{...at,s:at.s+4,gap:at.gap-3},cam==='TEAM'?2:1.6);fov=42;}
        }
        eye??=local(c,[-6,4,3]);fov??=40;
      }else if(cam==='DRONE') {
        const future=sample(track,c.s+40),cross=q.tx*future.ty-q.ty*future.tx;
        if(!prev||Math.abs(cross)<.16)droneSide=Math.abs(cross)>.012?-Math.sign(cross):droneSide;
        const max=q.width/2+4-droneSide*c.lateralM,lat=droneSide*Math.max(2,Math.min(6.5,max));
        const center=isPair?{...c,x:(cars[0].x+cars[1].x)/2,y:(cars[0].y+cars[1].y)/2}:c;
        eye=local(center,[-3,lat,Math.max(3.2,pairSep*.32)]);
        if(obstructed(eye))eye[1]=Math.max(7,eye[1]);eyeOmega=2.2;omega=6;range=[38,80];
      }else{
        const reach=clamp(pairSep*.65+7,7,26);eye=local(c,[-reach,0,3.1+pairSep*.18]);target=local(c,[4,0,.75]);
        fov=64;
      }
      if(eyeOmega && prev){
        const result=eye.map((v,i)=>spring(prev.eye[i],prev.eyeV[i],v,eyeOmega));eye=result.map(p=>p[0]);eyeV=result.map(p=>p[1]);
      }
      if(fov==null) {
        const width=isPair?Math.max(pairSep+6,10):wide?28:framing==='tight'?5:11;
        const hFov=Math.min(Math.PI-.001,2*Math.atan(width/(2*Math.max(.2,dist(eye,target))))/.85);
        fov=clamp(2*Math.atan(Math.tan(hFov/2)/aspect)*180/Math.PI,...range);
      }
      let aimV=[0,0,0],fv=0;
      if(prev && omega) {
        const result=target.map((v,i)=>spring(prev.target[i],prev.aimV[i],v,omega));target=result.map(p=>p[0]);aimV=result.map(p=>p[1]);
        [fov,fv]=spring(prev.fov,prev.fv,fov,2.8);
      }
      cached.state={eye,eyeV,target,aimV,fov,fv,yaw,droneSide,railS,railV};
      let displayed=target;
      if(!options.reducedMotion && spec && fov<40) {
        const phase=hash(cam)%628/100,amplitude=.06*40/fov*Math.PI/180*dist(eye,target);
        displayed=target.slice();displayed[0]+=amplitude*Math.sin(2*Math.PI*.7*t/60+phase);
        displayed[1]+=.65*amplitude*Math.sin(2*Math.PI*1.9*t/60+phase);
      }
      return {position:eye,target:displayed,fov};
    }
    const end=Math.min(Math.ceil(tick),limit);
    for(let t=start+cached.frames.length;t<=end;t++)cached.frames.push(calculate(t));
    const a=cached.frames[k-start],b=cached.frames[end-start],u=tick-k;
    return u?{position:mix3(a.position,b.position,u),target:mix3(a.target,b.target,u),fov:mix(a.fov,b.fov,u)}:a;
  }
  return {evaluate};
}
