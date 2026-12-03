import * as T from 'three';
import {layout,offsetPoint,clamp,seed} from './layout.js';
import {standMoment,standPlan} from './crowd-calls.js';
import {blueFlagTarget,crewGesture} from './race-signals.js';

export function createActivity(ctx,venue,people,host){
  const {track,root,put}=ctx,start=offsetPoint(track,0,'L',-track.ribbon[0][5]/2);
  const q=(u,v)=>({x:start.x+Math.cos(start.heading)*u-Math.sin(start.heading)*v,y:start.y+Math.sin(start.heading)*u+Math.cos(start.heading)*v,heading:start.heading});
  const road=track.ribbon[0][5],plat=road/2+2.7;
  put('box',q(.4,0),4.58,.15,3.7,.12,'#536269');
  put('box',q(.1,plat),3.1,2,1.5,.21,'#86928d');
  const board=ctx.face(q(-.62,plat),5.45,1.65,.74,start.heading-Math.PI/2,'sign','最后一圈');
  board.userData.animatedBoard=true;board.visible=false;
  const lamps=[];
  const lampGeo=new T.CylinderGeometry(.16,.16,.055,12).rotateZ(Math.PI/2);
  function light(u,v,z,group){
    const m=new T.Mesh(lampGeo,new T.MeshBasicMaterial());const p=q(u,v);
    m.position.set(p.x,z,-p.y);m.rotation.y=p.heading;root.add(m);lamps.push([m,group]);
  }
  for(let i=-1;i<=1;i++){
    put('box',q(.4,i*1.2),4.28,.45,.90,.45,'#293637');
    for(const s of [-1,1])light(.155,i*1.2+s*.205,4.28,i+1);
  }
  for(const side of [-1,1])light(.18,side*(road/2+1.42),3.95,3);
  const staff=[], flags=[],flash=[],posts=venue.items.filter(it=>it.flagMarshal).map(it=>it.at.s);
  function person(p,z,color,role,details={}){
    const k=staff.length;staff.push({p,z,color,role,...details});
    if(role==='official'||role==='marshal')flags.push(k);
  }
  person(q(.1,plat),3.2,'#eee9db','official');
  for(const it of venue.items){
    const g=layout(track,it),p=g.point();
    if(it.flagMarshal)person(p,0,'#f77b3e','marshal',{station:it.at.s});
    if(it.kind==='photographer'){person(p,0,'#b79f78','photo');flash.push(staff.length-1);}
    if(it.kind==='teamTent')for(let k=0;k<4;k++){
      const team=it.team==='right'?1:0, teammate=k%2===0?1:-1;
      const place=g.point((Math.floor(k/2)-.5)*2.25-teammate*.46,1.5);
      person(place,0,ctx.teams[team]?.color||['#bd6e55','#60849b'][team],'crew',{team,teammate});
    }
    if(it.kind==='pitLane')person(p,.05,'#507584','walk',{a:g.point(-g.length*.42),b:g.point(g.length*.42)});
  }
  for(const {a,b,h} of ctx.walkways)for(let i=0;i<6;i++)person(a,h,['#8f947e','#bd896d','#51758d'][i%3],'walk',{a,b,phase:i*3});
  const box=new T.BoxGeometry(),mat=new T.MeshLambertMaterial(),temp=new T.Object3D(),col=new T.Color();
  const pieces=new T.InstancedMesh(box,mat,staff.length*8),flagsMesh=new T.InstancedMesh(box,mat,flags.length*12);
  pieces.frustumCulled=flagsMesh.frustumCulled=false;root.add(pieces,flagsMesh);
  const white=new T.MeshBasicMaterial({color:0xffffff});
  const flashes=flash.map(()=>{const o=new T.Mesh(new T.OctahedronGeometry(.26),white);root.add(o);return o;});
  const bubbles=[];
  if(host)for(let i=0;i<6;i++){const e=document.createElement('div');e.setAttribute('aria-hidden','true');e.hidden=true;
    Object.assign(e.style,{position:'absolute',top:'0',left:'0',color:'#20383c',background:'#fff9e8',border:'2px solid #8f9996',borderRadius:'9px 9px 9px 0',padding:'3px 7px',font:'bold 13px sans-serif',pointerEvents:'none',whiteSpace:'nowrap',maxWidth:'90%',overflow:'hidden',textOverflow:'ellipsis'});host.append(e);bubbles.push(e);}
  const rnd=seed(venue.trackId+'paper'),count=600, positions=new Float32Array(count*3),colors=new Float32Array(count*3),confetti=[];
  for(let i=0;i<count;i++){confetti.push([rnd()*5-2.5,rnd()*4-2,rnd()*7+5,rnd()]);col.set([ctx.teams[0]?.color||'#db8150',ctx.teams[1]?.color||'#6499bd','#fff5e9'][i%3]).toArray(colors,i*3);}
  const pg=new T.BufferGeometry();pg.setAttribute('position',new T.BufferAttribute(positions,3));pg.setAttribute('color',new T.BufferAttribute(colors,3));
  const paper=new T.Points(pg,new T.PointsMaterial({size:.17,vertexColors:true}));paper.frustumCulled=false;root.add(paper);
  const nearestPost=s=>posts.reduce((best,n)=>{const gap=Math.abs((s-n+track.length*1.5)%track.length-track.length/2);return gap<best[0]?[gap,n]:best;},[Infinity,0])[1];
  const instance=(mesh,i,x,y,z,l,d,h,yaw,roll,color)=>{
    temp.position.set(x,z,-y);temp.scale.set(l,h,d);temp.rotation.set(0,yaw,roll,'YXZ');temp.updateMatrix();mesh.setMatrixAt(i,temp.matrix);mesh.setColorAt(i,col.set(color));
  };
  return {update(f,camera,quality){
    const t=f.tickFloat/60, m=f.recentMoment, ms=f.moments||[],last=ms.find(e=>e.type==='last-lap'), end=ms.findLast(e=>e.type==='finish'&&e.tick<=f.tickFloat);
    const countdown=f.countdown??f.count??0,preRace=['opening','intro','grid','reveal'].includes(f.stage);
    for(const [mesh,k] of lamps)mesh.material.color.set(k===3?(!preRace&&countdown===0&&t>=0&&t<3?'#30ff6e':'#123a22'):(countdown>0&&k<4-countdown?'#ff291a':'#3a1714'));
    board.visible=!!last&&f.tickFloat>=last.tick-300&&f.tickFloat<=last.tick+90;
    const slowCar=blueFlagTarget(f.cars,track.length);
    const bluePost=slowCar&&nearestPost(slowCar.s);
    const gestures=[crewGesture(f,0),crewGesture(f,1)];
    const hazards=ms.filter(e=>e.tick<=f.tickFloat && (
      e.type==='reset'?f.tickFloat<=(e.endTick??e.tick)+180:
      e.type==='stall'?f.tickFloat<=(e.endTick??e.tick)+1:
      ['contact','rear-end','wall-heavy','spin'].includes(e.type)&&f.tickFloat<=e.tick+240));
    const stopped=f.cars.filter(c=>c.stalled||['recovering','timeout','forfeit'].includes(c.phase)).map(c=>nearestPost(c.s));
    let fi=0, photo=0;
    for(let i=0;i<staff.length;i++){
      const a=staff[i];let {x,y,heading}=a.p,z=a.z,armR=.1,armL=-.1,flagColor=null,checker=false,double=false,staticFlag=false,handInset=0,legSwing=0;
      if(a.role==='walk'){
        const length=Math.hypot(a.b.x-a.a.x,a.b.y-a.a.y),phase=(t*1.3+(a.phase||0))%(2*length),u=1-Math.abs(1-phase/length);
        x=a.a.x+(a.b.x-a.a.x)*u;y=a.a.y+(a.b.y-a.a.y)*u;heading=Math.atan2(a.b.y-a.a.y,a.b.x-a.a.x)+(phase>length?Math.PI:0);armR=.55*Math.sin(t*8+i);armL=-armR;legSwing=-armR*.8;
      }
      if(a.role==='official'){
        if(f.cars.some(c=>c.completedLaps>=2&&c.s>=track.length-120)||end){flagColor='#f7f5e8';checker=true;}
        else if(board.visible){armL=2.8;armR=f.tickFloat<last.tick?2.8:1.8+.5*Math.sin((f.tickFloat-last.tick)/24*Math.PI*2);}
        else if(!preRace&&t<3||countdown)flagColor='#3cc780';
      }
      if(a.role==='marshal'){
        const local=hazards.filter(e=>nearestPost(e.s)===a.station);
        double=stopped.includes(a.station)||local.some(e=>e.type==='reset'||e.type==='stall');
        if(double||local.length)flagColor='#ffc83d';
        else if(bluePost!=null&&a.station===bluePost){
          flagColor='#449de5';staticFlag=true;
          heading=Math.atan2(slowCar.y-y,slowCar.x-x);
        }
      }
      if(flagColor){armR=staticFlag?Math.PI/2:2.36+.78*Math.sin(t*3*Math.PI);if(double)armL=2.36-.78*Math.sin(t*3*Math.PI);}
      if(a.role==='crew'){
        if(gestures[a.team]==='high-five'){
          heading+=a.teammate<0?Math.PI:0;armR=2.4+.2*Math.sin(t*12);armL=.3;z+=.12*Math.abs(Math.sin(t*9));
        }else if(gestures[a.team]==='head-hold'){
          armR=armL=2.7;handInset=.15;
        }
      }
      if(a.role==='photo'){z-=.24;armR=armL=1.45;
        const blink=f.cars.some(c=>Math.hypot(x-c.x,y-c.y)<15&&(c.speed??Math.hypot(c.vx||0,c.vy||0))>15)&&Math.floor(t*60+i*23)%56<3;
        const o=flashes[photo++];o.visible=blink;o.position.set(x,z+1.35,-y);
      }
      const C=Math.cos(heading),S=Math.sin(heading);
      const piece=(k,u,v,h,l,d,height,color,roll=0)=>instance(pieces,i*8+k,x+C*u-S*v,y+S*u+C*v,z+h,l,d,height,heading,roll,color);
      piece(0,0,-.12,.36,.19,.15,.70,'#34494c',legSwing);piece(1,0,.12,.36,.19,.15,.70,'#34494c',-legSwing);
      piece(2,0,0,.94,.27,.41,.50,a.color);piece(3,0,0,1.38,.25,.25,.25,'#c7997b');
      piece(4,0,0,1.53,.28,.27,.075,'#495953');
      for(const [k,v,arm] of [[5,-.27+handInset,armL],[6,.27-handInset,armR]])piece(k,Math.sin(arm)*.26,v,1.15-Math.cos(arm)*.26,.13,.12,.53,a.color,arm);
      piece(7,.19,0,a.role==='photo'?1.28:.85,.23,.23,.15,a.role==='photo'?'#273b40':a.color);
      if(a.role==='official'||a.role==='marshal'){
        for(let hand=0;hand<2;hand++)for(let j=0;j<6;j++){
          const arm=hand?armL:armR, cloth=staticFlag?0:.08*Math.sin(t*9+j*.55+hand*Math.PI);
          const v=(hand?-1:1)*.28,dx=.52*Math.sin(arm)+.12+j%3*.20,jz=1.37-.52*Math.cos(arm)+Math.floor(j/3)*.22+cloth;
          const visible=flagColor&&(!hand||double);
          instance(flagsMesh,fi++,x+C*dx-S*v,y+S*dx+C*v,z+jz,.21,.036,visible?.235:0,heading,0,checker&&(j%2)?'#202b2e':flagColor||'#333333');
        }
      }
    }
    for(const mesh of [pieces,flagsMesh]){mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;}
    const age=end?(f.tickFloat-end.tick)/60:Infinity;paper.visible=age>=0&&age<3;
    if(paper.visible){pg.setDrawRange(0,{high:600,mid:400,low:200,mobile:120}[quality]||600);confetti.forEach(([vx,vy,vz,phase],i)=>{
      const a=q(i%2?7:-7,-road/2-2),s=age;positions.set([a.x+vx*s+.24*Math.sin(7*s+phase*10),Math.max(.1,1.6+vz*s-4.9*s*s),-a.y-vy*s],i*3);
    });pg.attributes.position.needsUpdate=true;}
    bubbles.forEach(e=>{e.hidden=true;});
    if(!host||f.hideBubbles||!camera)return;
    const plan=standPlan(f), call=plan.callAt(f.tickFloat);
    const calling=call&&f.tickFloat-call.start<132&&!preRace&&!f.settledResult;
    const event=!calling&&m&&f.tickFloat-m.tick<132?standMoment(ms,f.tickFloat):null;
    const message=!calling&&!event?f.message?.text:null;
    if(!calling&&!event&&!message)return;
    const start=calling?call.start:event?.tick??Math.floor(f.tickFloat/132)*132;
    const elapsed=(f.tickFloat-start)/60,ordinal=calling?call.slot:Math.floor(start/132);
    const limit=Math.min(f.bubbleLimit??6,quality==='mobile'?3:quality==='low'?4:6);
    const placed=[],lines=new Set();
    const eventLocation=event&&Number.isFinite(event.s)?offsetPoint(track,event.s,'L',-track.ribbon[0][5]/2):null;
    let primary=false;
    for(const zone of ctx.zones){
      if(eventLocation&&Math.hypot(zone.x-eventLocation.x,zone.y-eventLocation.y)>=120)continue;
      const entries=zone.members,pick=seed(plan.key+'-'+start+'-'+zone.id);
      for(let j=0;j<(event?3:1);j++){
        const k=entries[Math.floor(pick()*entries.length)];if(!k||placed.length>=limit)continue;
        const at=new T.Vector3(k.p.x,k.z+2.1,-k.p.y);
        if(at.distanceTo(camera.position)>45)continue;at.project(camera);
        if(at.z<-1||at.z>1||Math.abs(at.x)>.94||Math.abs(at.y)>.91)continue;
        let line;
        if(calling&&!primary&&(!call.name||k.team===call.team||k.team>=2)){line=call.text;primary=true;}
        else if(message&&!lines.size)line=message;
        else if(!event&&ctx.strings?.chatter?.length&&placed.length===1)line=ctx.strings.chatter[ordinal%ctx.strings.chatter.length];
        else line=plan.reaction(event,k.team,ordinal,placed.length);
        if(lines.has(line))continue;lines.add(line);
        const e=bubbles[placed.length];e.hidden=false;e.textContent=line;
        e.style.borderColor=k.team<2?(f.teams[k.team]?.color||['#bd6e55','#60849b'][k.team]):'#8f9996';
        const half=Math.min(host.clientWidth*.45,Math.ceil([...line].length*6.5)+10);
        const x=clamp((at.x*.5+.5)*host.clientWidth,half,host.clientWidth-half);
        let y=(.5-at.y*.5)*host.clientHeight;
        while(placed.some(p=>Math.abs(x-p.x)<half+p.half&&Math.abs(y-p.y)<23))y-=23;
        if(y<22){e.hidden=true;continue}
        placed.push({x,y,half});e.style.left=x+'px';e.style.top=y+'px';e.style.transform='translate(-50%,-100%) scale('+(.7+.3*clamp(elapsed/.12))+')';
        e.style.opacity=String(clamp((2.2-elapsed)/.25));
      }
    }
  },dispose(){bubbles.forEach(e=>e.remove());}};
}
