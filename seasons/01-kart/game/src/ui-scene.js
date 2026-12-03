import * as T from 'three';
import { teams, noseNumber, runningGear, wheel, driver, dartShell, blockShell } from './ui-model.js';
import { sample } from './track.mjs';
import { traceTicks } from './ui-skids.js';
import { grandCorners,grandKerb,addGrandLandmarks } from './ui-grand.js';
import {isChampionCourse} from './practice-course.mjs';

import {loadVenue} from './venue/venue-loader.js';
import {buildVenue} from './venue/venue-build.js';
import {cheerFormations,createCheerSquads} from './venue/cheer-squads.js';
import {offsetPoint} from './venue/layout.js';
import {cooldownCars,driverActions} from './venue/cooldown.js';
import {finishCoastCars,finishLineCamera} from './venue/finish-camera.js';
import {wheelCover} from './venue/team-wheels.js';
import {createTeamArtBinding} from './venue/team-art.js';
import {createSalute,portraitCamera,winnerCaption,flatSalute} from './broadcast/salute.js';

export const views = ['双车斜俯', '正俯', '后方追车', '弯外固定', '自由环绕','导播','车载'];
const clamp = T.MathUtils.clamp;
const cube = new T.BoxGeometry();
const paint = new T.MeshStandardMaterial({roughness:.88, metalness:.04});
const temp = new T.Object3D();
const ink = new T.Color();
const mapLayouts = new WeakMap();
const vec = (x, y, z) => new T.Vector3(x, z, -y);
const numberOf = i => i === 0 ? '07' : '21';
const colorOf = i => i === 0 ? '#e64f31' : '#2367c1';

function batch(boxes) {
  const mesh = new T.InstancedMesh(cube, paint, boxes.length);
  boxes.forEach(([x, y, z, length, width, height, color, yaw=0], i) => {
    temp.position.copy(vec(x,y,z));
    temp.scale.set(length,height,width);
    temp.rotation.set(0,yaw,0);
    temp.updateMatrix();
    mesh.setMatrixAt(i,temp.matrix);
    mesh.setColorAt(i,ink.set(color));
  });
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

// Rearward blue side ribbons and a short warm centre jet have distinct silhouettes.
const effects={
  draft:{phase:'slipstreamPhase',ticks:'slipstreamTicks',stripes:[
    {y:-.52,width:.10,length:1.68,color:'#6be2ed'},
    {y:.52,width:.10,length:1.68,color:'#6be2ed'}
  ]},
  turbo:{phase:'miniBoostPhase',ticks:'miniBoostTicks',stripes:[
    {y:0,width:.28,length:1.23,color:'#ffad48'},
    {y:0,width:.11,length:.76,color:'#fff2a4'}
  ]}
};
const turboColors=['#56baff','#ffa14c','#cb83ff'];
function plumeColor(spec,stripe,car){
  return spec===effects.turbo&&stripe===spec.stripes[0]?turboColors[Math.max(0,(car.miniBoostTier||1)-1)]:stripe.color;
}
function effectLength(spec,car,tick){
  if(car[spec.phase]!=='boost'||!(car[spec.ticks]>0))return 0;
  return (.88+.12*Math.cos(tick*.55))*Math.min(1,car[spec.ticks]/5);
}
function rearEffects(root){
  return Object.values(effects).map(spec=>{
    const effect=new T.Group();effect.position.copy(vec(-1.035,0,.22));
    for(const stripe of spec.stripes){
      const geometry=new T.BufferGeometry();
      const nearY=stripe.y,w=stripe.width/2,tip=stripe.length,rise=stripe.width>.2?0:.025;
      const points=[vec(0,nearY-w,rise),vec(0,nearY+w,rise),vec(-tip,nearY,.035+rise)];
      geometry.setFromPoints(points);
      const material=new T.MeshBasicMaterial({color:stripe.color,side:T.DoubleSide});
      effect.add(new T.Mesh(geometry,material));
    }
    root.add(effect);return {spec,effect};
  });
}
export function buildKart(id) {
  const root = new T.Group(), seated = new T.Group(), steering = new T.Group();
  const skin = [], body = [], gear = [], tires = [], sleeves = [[],[]], wheelColor = teams[id];
  const collect = arr => (...box) => arr.push(box);
  const base=[];runningGear(collect(base),wheelColor,0,0);
  (id ? blockShell : dartShell)(collect(skin),wheelColor);
  base.push([-.235,0,.259,.49,.443,.104,'#39443f'],[-.459,0,.383,.098,.443,.201,'#434f49'],[.190,0,.337,.072,.063,.241,'#46504f']);
  driver(collect(body),wheelColor,0,collect(gear),(side,...box)=>sleeves[side<0?0:1].push(box));
  const arms=sleeves.map((pieces,i)=>{
    const shoulder=new T.Group(),arm=batch(pieces);shoulder.position.copy(vec(-.275,(i?1:-1)*.21,.54));
    arm.position.copy(shoulder.position).multiplyScalar(-1);shoulder.add(arm);seated.add(shoulder);return shoulder;
  });
  const brakeLight=new T.Mesh(new T.BoxGeometry(.018,.052,.182),new T.MeshBasicMaterial({color:'#ff5937'}));
  brakeLight.position.copy(vec(-1.085,0,.212));root.add(brakeLight);
  const hazardLights=new T.Group(),lampShape=new T.BoxGeometry(.06,.08,.13);
  const amber=new T.MeshBasicMaterial({color:'#ffb32c'});
  for(const lateral of [-.36,.36]){
    const lamp=new T.Mesh(lampShape,amber);
    lamp.position.copy(vec(-1.05,lateral,.25));hazardLights.add(lamp);
  }
  hazardLights.visible=false;root.add(hazardLights);
  const shellMesh=batch(skin),defaultDriver=new T.Group();
  defaultDriver.add(...[...seated.children],batch(body));seated.add(defaultDriver);
  root.add(batch(base),shellMesh,seated);
  const hub = vec(.168,0,.463);
  const hands = batch(gear); hands.position.copy(hub).multiplyScalar(-1);
  steering.add(hands); steering.position.copy(hub); root.add(steering);
  for(const axle of [-1,1]) for(const side of [-1,1]) {
    const x = axle < 0 ? -.666 : .632, y = side * .537, z = axle < 0 ? .234 : .221;
    const pieces = [];
    wheel(collect(pieces),x,y,axle<0,0);
    const spin = new T.Group(), turn = new T.Group();
    const wheelMesh = batch(pieces);
    turn.position.copy(vec(x,y,z)); wheelMesh.position.copy(turn.position).multiplyScalar(-1);
    spin.add(wheelMesh); turn.add(spin); root.add(turn); tires.push({turn,spin,stock:wheelMesh,side:-side,front:axle>0,radius:z});
  }
  let plate,plateNumber;
  function setNumber(number){
    const digits=String(number??wheelColor.id);
    if(digits===plateNumber)return;
    if(plate){plate.removeFromParent();plate.dispose();plate=null;}
    plateNumber=digits;
    if(!/^\d{1,2}$/.test(digits))return;
    const blocks=[];noseNumber(collect(blocks),id?.640:.422,id?.368:.358,{...wheelColor,id:digits});
    plate=batch(blocks);shellMesh.add(plate);
  }
  const chargeLight=new T.MeshBasicMaterial({color:turboColors[0]});
  const sparks=new T.Group();
  for(const y of [-.53,.53]){
    const light=new T.Mesh(cube,chargeLight);light.position.copy(vec(-.87,y,.12));light.scale.set(.22,.08,.09);sparks.add(light);
  }
  root.add(sparks);
  // Keep the original instance palette so switching teams and returning to training is reversible.
  const tintable=[];
  root.traverse(obj=>{
    if(!obj.isInstancedMesh||!obj.instanceColor)return;
    const replacements=[];
    const swatches=['main','dark','edge','suit','helmet','chin'].map(key=>[key,new T.Color(wheelColor[key])]);
    for(let i=0;i<obj.count;i++){
      const c=new T.Color();obj.getColorAt(i,c);
      const hit=swatches.find(([,src])=>Math.max(Math.abs(c.r-src.r),Math.abs(c.g-src.g),Math.abs(c.b-src.b))<1e-5);
      if(hit)replacements.push([i,hit[0],c]);
    }
    if(replacements.length)tintable.push([obj,replacements]);
  });
  let lastColor=null;
  function setColor(value){
    if(value===lastColor)return;lastColor=value;
    const palette={};
    if(value){
      const base=new T.Color(value);
      for(const [key,mix] of Object.entries({main:1,dark:.54,edge:1.22,suit:.78,helmet:1.1,chin:.67}))palette[key]=base.clone().multiplyScalar(mix);
    }
    for(const [obj,entries] of tintable){
      for(const [i,key,original] of entries)obj.setColorAt(i,palette[key]||original);
      obj.instanceColor.needsUpdate=true;
    }
  }
  function displayDefault(visible,wheelPaint){
    shellMesh.visible=defaultDriver.visible=visible;
    for(const tire of tires){
      if(tire.cover){
        tire.cover.removeFromParent();tire.cover.material.dispose();tire.cover.geometry.dispose();tire.cover=null;
      }
      tire.stock.visible=visible||!wheelPaint;
      if(!tire.stock.visible){
        tire.cover=wheelCover(tire.radius,tire.front?.238:.269,tire.side,wheelPaint);
        tire.cover.castShadow=tire.cover.receiveShadow=true;
        tire.cover.userData.owned=true;tire.spin.add(tire.cover);
      }
    }
  }
  return {displayDefault,root,seated,steering,tires,arms,brakeLight,hazardLights,setColor,setNumber,shellMesh,defaultDriver,effects:rearEffects(root),sparks,chargeLight};
}

function triangleStrip(track, sections) {
  const pos=[],colors=[],stations=[],offsets=[];
  for(let i=0;i<track.ribbon.length;i++) {
    const a=track.ribbon[i], b=track.ribbon[(i+1)%track.ribbon.length];
    for(const section of sections(a)) {
      const [d0,z0,d1,z1,color]=section;
      function vertex(r, [coeff,offset],z) {
        const d=r[5]*coeff+offset;
        stations.push(r===track.ribbon[0]&&i===track.ribbon.length-1?track.length:r[0]);offsets.push(d);
        pos.push(r[1]-r[4]*d,z,-r[2]-r[3]*d);
        ink.set(color);colors.push(ink.r,ink.g,ink.b);
      }
      vertex(a,d0,z0);vertex(b,d0,z0);vertex(b,d1,z1);
      vertex(a,d0,z0);vertex(b,d1,z1);vertex(a,d1,z1);
    }
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geometry.setAttribute('aS',new T.Float32BufferAttribute(stations,1));geometry.setAttribute('aD',new T.Float32BufferAttribute(offsets,1));
  geometry.computeVertexNormals();
  const mesh = new T.Mesh(geometry,new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}));
  const reveal={value:track.length+10};
  mesh.userData.reveal=reveal;
  mesh.material.onBeforeCompile=shader=>{
    shader.uniforms.uRevealS=reveal;
    shader.vertexShader='attribute float aS,aD;varying vec2 vStation;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vStation=vec2(aS,aD);');
    shader.fragmentShader='uniform float uRevealS;varying vec2 vStation;\n'+shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\n if(vStation.x>=uRevealS){vec2 grid=fract(vStation/2.0);diffuseColor.rgb=vStation.x<uRevealS+6.?diffuseColor.rgb*1.8:min(grid.x,grid.y)<.04?vec3(.28,.69,.85):diffuseColor.rgb*.15;}');
  };
  mesh.receiveShadow=true;
  return mesh;
}

function ribbonParts(r) {
  const parts = [[[.5,0],0,[-.5,0],0,'#556574']];
  for(const side of [-.5,.5]){
    const sign=Math.sign(side), white='#efead9', orange='#e9844c';
    const curb = Math.floor(r[0]/2)%2 ? white : orange;
    const edge=d=>[side,sign*d];
    parts.push([edge(-.33),.012,edge(-.23),.012,'#e3e0ca'],[edge(-.21),.018,edge(0),.018,curb],
      [edge(0),0,edge(0),.31,'#adb9ba'],[edge(0),.31,edge(.30),.31,'#e5e8de'],
      [edge(.3),.31,edge(.3),0,'#bbc3bb'],[edge(.3),-.01,edge(1.75),-.01,'#c7bd9c']);
  }
  return parts;
}

function signTexture(top, bottom, bg='#1e3238') {
  const c=document.createElement('canvas'); c.width=1024;c.height=192;
  const ctx=c.getContext('2d');ctx.fillStyle=bg;ctx.fillRect(0,0,c.width,c.height);
  ctx.fillStyle='#ff6638';ctx.fillRect(0,0,22,192);ctx.fillStyle='#f5f0dc';
  ctx.font='italic 900 82px Arial';ctx.fillText(top,44,99);
  ctx.font='600 34px monospace';ctx.fillText(bottom,52,153);
  for(let i=0;i<5;i++)for(let j=0;j<2;j++)if((i+j)%2===0)ctx.fillRect(836+i*36,54+j*36,36,36);
  const texture=new T.CanvasTexture(c);texture.colorSpace=T.SRGBColorSpace;
  return texture;
}

function makeTrack(track,managed,champion) {
  const root=new T.Group(),boxes=[];
  const corners=champion?grandCorners(track):null;
  root.add(triangleStrip(track,corners?r=>grandKerb(r,corners,ribbonParts(r)):ribbonParts));
  const landmarks=corners?addGrandLandmarks(root,track,corners,boxes):null;
  function put(s,d,height,len,w,h,color,turn=0){
    const p=sample(track,s);
    boxes.push([p.x-p.ty*d,p.y+p.tx*d,height,len,w,h,color,Math.atan2(p.ty,p.tx)+turn]);
  }
  const start=sample(track,0), yaw=Math.atan2(start.ty,start.tx);
  for(let i=0;i<2;i++)for(let j=0;j<20;j++){
    const cell=start.width/20;
    put(-.5+cell*i,cell*(j-9.5),.022,cell,cell,.021,(i+j)%2?'#f0edda':'#253038');
  }
  for(const d of [-1.5,1.5]) {
    put(-1.78,d,.025,.11,1.92,.03,'#e6dfc4');
    for(const edge of [-.95,.95])put(-2.22,d+edge,.025,.88,.1,.03,'#e6dfc4');
  }
  // Marshall posts and distance boards stay entirely behind the collision walls.
  for(let s=12;!managed&&s<track.length;s+=30) {
    put(s,sample(track,s).width/2+1.25,.58,.15,.15,1.16,'#ece7d3');
    put(s,sample(track,s).width/2+1.25,.84,.17,.17,.24,'#e3623b');
  }
  for(const d of [-start.width/2-1.4,start.width/2+1.4]) {
    put(.4,d,2.85,.27,.32,5.7,'#44575e');
    put(.4,d,.55,.55,.55,1.1,'#eef0df');
  }
  put(.4,0,5.22,.7,start.width+3.3,1.16,'#21323a');
  const texture=signTexture('KART CIRCUIT','SEASON 01    /    START - FINISH');
  const signMaterial=new T.MeshBasicMaterial({map:texture});
  for(const side of [-1,1]){
    const plane=new T.Mesh(new T.PlaneGeometry(start.width+3.18,1.08),signMaterial);
    plane.position.copy(vec(start.x+start.tx*(.4+.361*side),start.y+start.ty*(.4+.361*side),5.22));
    plane.rotation.y=yaw+side*Math.PI/2;root.add(plane);
  }
  // Small modular grandstands, the timing building and striped circuit flags.
  if(!managed){
  // The 19.5 m roof and all seats must fit on the starting straight.
  const standStation=Math.max(-12,11-track.start_offset_m);
  const frontRow=sample(track,standStation).width/2+4.5;
  const timingBuilding=-sample(track,22).width/2-8;
  for(let lane=0;lane<4;lane++){
    put(standStation,frontRow+lane*1.05,(lane+1)*.35,18,1.02,(lane+1)*.7,'#c8cbbf');
    for(let seat=0;seat<22;seat++){
      put(standStation-8.4+seat*.8,frontRow+lane*1.05,(lane+1)*.7+.1,.59,.64,.2,(lane+Math.floor(seat/4))%2?'#f5a866':'#457382');
    }
  }
  put(standStation,frontRow+4,5.4,19.5,5.7,.22,'#e9e6d8');
  for(const offset of [-8,0,8])put(standStation+offset,frontRow+5.2,2.65,.18,.18,5.3,'#475d5f');
  put(22,timingBuilding,1.6,13,4,3.2,'#d9d9c6');put(22,timingBuilding,3.7,10.8,3.9,1.3,'#678994');
  put(22,timingBuilding,4.46,13.25,4.5,.25,'#f2ede1');
  for(const s of [-28,-21,-14,12,21,30,40]){
    const d=sample(track,s).width/2+3.3;
    put(s,d,2.25,.09,.09,4.5,'#c8c7b6');put(s+.53,d,3.75,1.1,.045,1.35,s%2?'#fb894c':'#365966');
  }
  // Planted tree groups are derived from track rows and filtered against the full circuit.
  const nearby=(x,y)=>track.ribbon.some((r,i)=>i%8===0&&Math.hypot(r[1]-x,r[2]-y)<r[5]/2+6);
  for(let i=0;i<55;i++){
    const p=sample(track,i*track.length/55),side=i%3===0?-1:1;
    const d=side*(22+((i*37)%27)),x=p.x-p.ty*d,y=p.y+p.tx*d;
    if(nearby(x,y)||landmarks?.blocksTree(x,y))continue;
    const h=3+i%4;
    boxes.push([x,y,h*.29,.56,.56,h*.58,'#817b60'],[x,y,h*.7,2.8,2.8,h*.58,'#64856c'],
      [x+.12,y,h*.99,1.94,1.94,h*.4,'#789478'],[x,y,h*1.2,.95,.95,h*.17,'#90a281']);
  }
  }
  root.add(batch(boxes));
  root.userData.dispose=()=>{texture.dispose();signMaterial.dispose();landmarks?.dispose();};
  return root;
}

export function drawMap(canvas,track,cars=[],identities=[0,1],large=false) {
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w||!h)return;
  const ratio=Math.min(window.devicePixelRatio||1,2);
  if(canvas.width!==Math.round(w*ratio)||canvas.height!==Math.round(h*ratio)){
    canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
  }
  const ctx=canvas.getContext('2d');ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h);
  let layout=mapLayouts.get(canvas);
  if(!layout || layout.track!==track || layout.w!==w || layout.h!==h || layout.large!==large){
    const xs=track.ribbon.map(r=>r[1]),ys=track.ribbon.map(r=>r[2]);
    const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
    const pad=large?Math.min(20,h*.18):9;
    const scale=Math.min((w-pad*2)/(maxX-minX),(h-pad*2)/(maxY-minY));
    const px=x=>w/2+(x-(minX+maxX)/2)*scale,py=y=>h/2-(y-(minY+maxY)/2)*scale;
    const path=new Path2D();
    track.ribbon.forEach((r,i)=>i===0?path.moveTo(px(r[1]),py(r[2])):path.lineTo(px(r[1]),py(r[2])));
    path.closePath();
    layout={track,w,h,large,px,py,path};
    mapLayouts.set(canvas,layout);
  }
  const {px,py,path}=layout;
  ctx.lineJoin='round';
  ctx.strokeStyle='#23364a';ctx.lineWidth=large?7:4.5;ctx.stroke(path);
  ctx.strokeStyle=large?'#a8c2ce':'#d8e6ea';ctx.lineWidth=large?3:2.25;ctx.stroke(path);
  const [start,next]=track.ribbon;
  ctx.save();ctx.translate(px(start[1]),py(start[2]));ctx.rotate(Math.atan2(start[2]-next[2],next[1]-start[1]));
  ctx.fillStyle='#152335';ctx.fillRect(-2.5,-5,5,10);
  ctx.fillStyle='#ffcd54';ctx.fillRect(-1.5,-4,3,8);ctx.restore();
  cars.forEach((c,i)=>{
    if(!c)return;
    ctx.save();ctx.translate(px(c.x),py(c.y));ctx.rotate(-c.heading);
    ctx.beginPath();
    if(identities[i]===0){ctx.moveTo(6,0);ctx.lineTo(-4,-4);ctx.lineTo(-4,4);ctx.closePath();}
    else {ctx.arc(0,0,4.2,0,Math.PI*2);ctx.moveTo(3,0);ctx.lineTo(7,0);}
    ctx.fillStyle=colorOf(identities[i]);ctx.strokeStyle='white';ctx.lineWidth=1.5;ctx.fill();ctx.stroke();ctx.restore();
  });
}

function positionCarLabels(labels, points, names, ids, numbers, humanSlot, teams) {
  // Keep both markers readable when the cars run side by side in chase view.
  if(humanSlot>=0 && points[humanSlot] && points[1-humanSlot]){
    const own=points[humanSlot],other=points[1-humanSlot];
    if(Math.abs(own.x-other.x)<82 && Math.abs(own.y-other.y)<28){
      if(own.y>=54)other.y=own.y-28;
      else other.y=own.y+28;
    }
  }
  labels.forEach((label,i)=>{
    const point=points[i];
    label.hidden=!point;
    if(!point)return;
    let text=names[i];
    if(humanSlot>=0){
      const role=i===humanSlot?'self':'rival';
      if(label.dataset.driver!==role)label.dataset.driver=role;
      text=role==='self'
        ? '你 · '+String(numbers[i]??numberOf(ids[i])).padStart(2,'0')
        : teams?.[i]?.name || names[i] || '对手';
    }else if(label.hasAttribute('data-driver')){
      label.removeAttribute('data-driver');
    }
    if(label.textContent!==text)label.textContent=text;
    label.dataset.id=ids[i];
    label.style.transform='translate('+point.x+'px,'+point.y+'px) translate(-50%,-100%)';
  });
}

// Painted in metres so the same figures work at both racing and replay zoom.
function flatCheerArt() {
  return {
    top:new Path2D('M-.17,-.18 L-.07,-.21 Q0,-.13 .07,-.21 L.17,-.18 .115,.035 -.115,.035 Z'),
    chevron:new Path2D('M-.145,-.14 L0,-.075 .145,-.14 .133,-.085 0,-.022 -.133,-.085 Z'),
    skirt:new Path2D('M-.113,.035 L.113,.035 .245,.248 Q0,.315 -.245,.248 Z'),
    pleats:new Path2D('M-.082,.09 L-.145,.24 M.082,.09 L.145,.24'),
    head:new Path2D('M0,-.47 C.19,-.47 .18,-.18 0,-.15 C-.17,-.17 -.19,-.47 0,-.47 Z'),
    fringe:new Path2D('M-.15,-.31 Q-.18,-.53 0,-.51 Q.18,-.5 .15,-.30 Q.08,-.32 .05,-.413 Q-.045,-.31 -.15,-.31 Z'),
    hairstyles:[
      new Path2D('M-.095,-.433 C-.23,-.62 -.34,-.47 -.30,-.34 Q-.275,-.245 -.335,-.18 Q-.15,-.21 -.17,-.36 Q-.19,-.43 -.095,-.405 Z'),
      new Path2D('M-.097,-.45 C-.20,-.52 -.10,-.64 .015,-.62 C.155,-.625 .18,-.49 .063,-.45 Z'),
      new Path2D('M-.135,-.395 Q-.24,-.35 -.24,-.17 L-.11,-.195 -.087,-.36 .085,-.36 .105,-.19 .235,-.17 Q.24,-.395 .117,-.444 Z'),
    ],
    bow:new Path2D('M-.155,-.46 L-.22,-.53 -.237,-.43 -.156,-.447 -.104,-.51 -.07,-.435 Z'),
  };
}

const flatCheerSkin=['#b87953','#edbd94','#975d42'];
const flatCheerHair=['#39262a','#593629','#352d33'];

function paintFlatCheerleader(ctx,art,member,color,beat,settled,winning) {
  const skin=flatCheerSkin[member],hair=flatCheerHair[member],ivory='#fff4de';
  const wave=Math.sin(beat+member*.32);
  const spread=settled && !winning ? .18+.055*wave : .41;
  ctx.save();ctx.translate((member-1)*1.22,winning?-.055*(wave+1):0);
  ctx.lineCap='round';ctx.lineJoin='round';
  for(const side of [-1,1]){
    ctx.fillStyle=skin;ctx.fillRect(side*.113-.044,.19,.088,.19);
    ctx.fillStyle=ivory;ctx.fillRect(side*.12-.067,.345,.134,.073);
    const lift=winning?-.34-.06*wave:(settled?-.14:-.14+side*.14*wave);
    ctx.strokeStyle=skin;ctx.lineWidth=.077;ctx.beginPath();ctx.moveTo(side*.14,-.145);
    ctx.lineTo(side*(spread+.13)*.5,lift+.1);ctx.lineTo(side*spread,lift);ctx.stroke();
    ctx.fillStyle=side<0?ivory:color;
    ctx.beginPath();ctx.arc(side*spread,lift,.13,0,2*Math.PI);ctx.fill();
    ctx.fillStyle=side<0?color:ivory;ctx.fillRect(side*spread-.065,lift-.045,.071,.033);
  }
  ctx.fillStyle=color;ctx.fill(art.top);ctx.fill(art.skirt);
  ctx.fillStyle=ivory;ctx.fill(art.chevron);ctx.fillRect(-.122,.024,.244,.043);
  ctx.strokeStyle=ivory;ctx.lineWidth=.023;ctx.stroke(art.pleats);
  ctx.fillStyle=hair;ctx.fill(art.hairstyles[member]);
  ctx.fillStyle=skin;ctx.fill(art.head);
  ctx.fillStyle=hair;ctx.fill(art.fringe);
  ctx.fillStyle=ivory;ctx.fill(art.bow);ctx.fillStyle=color;ctx.fillRect(-.173,-.475,.038,.037);
  ctx.restore();
}

function flatScene(canvas, labelLayer) {
  const ctx=canvas.getContext('2d'),caption=winnerCaption(canvas.parentElement);let track,squads=[];
  const cheerArt=flatCheerArt(),sprites=new Map();
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const labels=[...labelLayer.children];
  return {fallback:true,setTrack(t,options={}){
    track=t;
    const teams=options.slotTeams||(Array.isArray(options.teams)?options.teams:[]);
    for(const team of teams){
      if(team.flatArt&&!sprites.has(team.flatArt)){
        const image=new Image();image.src=team.flatArt;sprites.set(team.flatArt,image);
      }
    }
    squads=cheerFormations(t,options.venue,teams).map(spot=>({
      ...offsetPoint(t,spot.s,spot.side,spot.gap),slot:spot.slot,side:spot.side,
      color:teams[spot.slot].color||teams[spot.slot].primaryColor||colorOf(spot.slot),
    }));
  },render(cars,{focus=0,hero=false,ids=[0,1],numbers=[],labels:names=[],humanSlot=-1,traces=[],tick=0,venueFrame={}}={}){
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h||!track)return;
    const dpr=Math.min(devicePixelRatio||1,2);
    if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}
    const ceremony=venueFrame.winnerCeremony;caption(ceremony,venueFrame.slotTeams,numbers,names);
    if(ceremony)focus=ceremony.slot==='right'?1:0;
    const stopped=cars.some(c=>c.phase==='forfeit'||c.phase==='timeout')?cooldownCars(cars,venueFrame,track):cars;
    cars=finishCoastCars(cars,venueFrame,track);
    const finishLine=venueFrame.finishCoverage?.mode==='line'&&!ceremony;
    let anchor=cars[focus];
    let scale=Math.min(w/(hero?18:25),h/(hero?12:22));
    if(finishLine){
      const line=sample(track,0);
      let minX=line.x,maxX=line.x,minY=line.y,maxY=line.y;
      for(const car of cars){
        const dx=car.x-line.x,dy=car.y-line.y;
        if(car.fade===0||car.parkedAge!=null||Math.hypot(dx,dy)>60||Math.abs(dx*line.ty-dy*line.tx)>line.width/2+2)continue;
        minX=Math.min(minX,car.x);maxX=Math.max(maxX,car.x);
        minY=Math.min(minY,car.y);maxY=Math.max(maxY,car.y);
      }
      anchor={x:(minX+maxX)/2,y:(minY+maxY)/2};
      scale=Math.min(w/Math.max(40,maxX-minX+16),h/Math.max(32,maxY-minY+16));
    }
    if(ceremony)scale=Math.min(w/5,h/4);
    const px=x=>w/2+(x-anchor.x)*scale,py=y=>h/2-(y-anchor.y)*scale;
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle='#bdc9a4';ctx.fillRect(0,0,w,h);
    const path=new Path2D();
    for(const [i,r] of track.ribbon.entries())i===0?path.moveTo(px(r[6]),py(r[7])):path.lineTo(px(r[6]),py(r[7]));
    path.closePath();for(const [i,r] of [...track.ribbon].reverse().entries())i===0?path.moveTo(px(r[8]),py(r[9])):path.lineTo(px(r[8]),py(r[9]));
    path.closePath();ctx.fillStyle='#536576';ctx.fill(path,'evenodd');ctx.lineWidth=scale*.25;ctx.strokeStyle='#e5ceaa';ctx.stroke(path);
    const g=track.ribbon[0];ctx.strokeStyle='#f7eedc';ctx.setLineDash([scale*.35,scale*.35]);
    ctx.beginPath();ctx.moveTo(px(g[6]),py(g[7]));ctx.lineTo(px(g[8]),py(g[9]));ctx.stroke();ctx.setLineDash([]);
    for(const group of squads){
      const x=px(group.x),y=py(group.y);
      if(x < -3*scale || x>w+3*scale || y < -3*scale || y>h+3*scale)continue;
      ctx.save();ctx.translate(x,y);ctx.rotate(-group.heading+(group.side==='R'?Math.PI:0));ctx.scale(scale,scale);
      ctx.fillStyle='#445465';ctx.fillRect(-1.95,-.54,3.9,1.04);
      const beat=reduced?0:(venueFrame.tickFloat??tick)/60*5;
      const result=venueFrame.settledResult,celebrating=result?.winner===['left','right'][group.slot];
      for(let member=0;member<3;member++)paintFlatCheerleader(ctx,cheerArt,member,group.color,beat,result,celebrating);
      ctx.restore();
    }
    ctx.beginPath();
    for(const {a,b} of traces){ctx.moveTo(px(a[0]),py(a[1]));ctx.lineTo(px(b[0]),py(b[1]));}
    ctx.strokeStyle='rgba(24,32,36,.58)';ctx.lineWidth=Math.max(1,.10*scale);ctx.stroke();
    cars.forEach((c,i)=>{
      if(c.fade===0)return;
      ctx.save();ctx.translate(px(c.x),py(c.y));ctx.rotate(-c.heading);
      for(const spec of Object.values(effects)){
        const length=effectLength(spec,c,tick);if(!length)continue;
        for(const stripe of spec.stripes){
          const x=-1.035*scale,y=-stripe.y*scale,half=stripe.width*scale/2;
          ctx.fillStyle=plumeColor(spec,stripe,c);ctx.beginPath();ctx.moveTo(x,y-half);ctx.lineTo(x,y+half);
          ctx.lineTo(x-stripe.length*scale*length,y);ctx.closePath();ctx.fill();
        }
      }
      const team=venueFrame.slotTeams?.[i],sprite=sprites.get(team?.flatArt);
      const ready=sprite?.complete&&sprite.naturalWidth>0;
      if(ready){
        const exit=stopped[i].exit||0,sw=sprite.naturalWidth,sh=sprite.naturalHeight/3;
        const layer=(row,offset=0)=>ctx.drawImage(sprite,0,row*sh,sw,sh,-1.2*scale,(offset-.8)*scale,2.4*scale,1.6*scale);
        layer(exit>0?1:0);
        if(exit>0&&exit<1)layer(2,exit*1.8*(i?1:-1));
      }else{
        ctx.fillStyle='#263237';
        for(const x of [-.67,.63])for(const y of [-.55,.55])ctx.fillRect((x-.23)*scale,(y-.13)*scale,.46*scale,.26*scale);
        ctx.fillStyle=team?.color||colorOf(ids[i]);ctx.fillRect(-scale*.96,-scale*.46,1.98*scale,.92*scale);
      }
      if(stopped[i].hazards){
        ctx.fillStyle='#ffb32c';
        for(const y of [-.39,.39])ctx.fillRect(-scale,scale*(y-.045),scale*.12,scale*.09);
      }
      if(!ready&&stopped[i].exit>0&&stopped[i].exit<1){
        ctx.fillStyle='#fff0d3';ctx.beginPath();ctx.arc(0,scale*stopped[i].exit*1.8*(i?1:-1),scale*.16,0,Math.PI*2);ctx.fill();
      }
      ctx.fillStyle='#fff0d3';ctx.font='bold '+Math.max(10,scale*.45)+'px Arial';ctx.textAlign='center';if(!ready)ctx.fillText(String(numbers[i]??numberOf(ids[i])).padStart(2,'0'),0,scale*.16);ctx.restore();
    });
    const points=cars.map((c,i)=>!ceremony&&c.fade!==0&&names[i]?{x:px(c.x),y:py(c.y)-scale*.8}:null);
    positionCarLabels(labels,points,names,ids,numbers,humanSlot,venueFrame.slotTeams);
    if(ceremony)flatSalute(ctx,ceremony.elapsed,w,h,venueFrame.slotTeams?.[focus]?.color||colorOf(ids[focus]));
  }};
}

export function createScene(host,labelLayer) {
  let canvas=document.createElement('canvas'),renderer;
  host.prepend(canvas);
  try{renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'});}
  catch{const other=document.createElement('canvas');canvas.replaceWith(other);return flatScene(other,labelLayer);}
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.7));
  renderer.info.autoReset=false;
  renderer.outputColorSpace=T.SRGBColorSpace;renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  const world=new T.Scene();world.background=new T.Color('#b7d4de');world.fog=new T.Fog('#bfd3d7',55,240);
  const hemi=new T.HemisphereLight('#f9f8e9','#c6b899',2.2);world.add(hemi);
  const sun=new T.DirectionalLight('#fff2cd',2.0);
  sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);
  Object.assign(sun.shadow.camera,{left:-20,right:20,top:20,bottom:-20,near:.5,far:110});sun.shadow.bias=-.0005;
  world.add(sun,sun.target);
  const ground=new T.Mesh(new T.PlaneGeometry(2400,2400),new T.MeshLambertMaterial({color:'#9caf88'}));
  const groundCut={value:new T.Vector3(0,0,-1)};
  ground.material.onBeforeCompile=shader=>{
    shader.uniforms.uGroundCut=groundCut;
    shader.vertexShader='varying vec2 vGround;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vGround=position.xy;');
    shader.fragmentShader='uniform vec3 uGroundCut;varying vec2 vGround;\n'+shader.fragmentShader.replace('#include <clipping_planes_fragment>','#include <clipping_planes_fragment>\n if(distance(vGround,uGroundCut.xy)<uGroundCut.z) discard;');
  };
  ground.rotation.x=-Math.PI/2;ground.position.y=-.036;ground.receiveShadow=true;world.add(ground);
  const karts=[buildKart(0),buildKart(1)];karts.forEach(k=>world.add(k.root));
  const feedback=new Map();
  function artFeedback(id,message){
    let line=feedback.get(id);
    if(!message){line?.remove();feedback.delete(id);return;}
    if(!line){
      line=document.createElement('div');line.className='team-art-feedback';line.setAttribute('role','status');
      line.style.cssText='position:absolute;left:8px;bottom:6%;max-width:90%;padding:4px 8px;color:white;background:#382717eb;z-index:5;font-size:13px;pointer-events:none';
      host.append(line);feedback.set(id,line);
    }
    line.textContent=message;
    [...feedback.values()].forEach((el,i)=>el.style.bottom='calc(6% + '+(i*28)+'px)');
  }
  let artRevision=0;
  const invalidateArt=()=>{artRevision++;};
  const artwork=karts.map((kart,i)=>createTeamArtBinding({group:kart.root,shell:true,
    displayDefault(visible,wheelPaint){kart.displayDefault(visible,wheelPaint);invalidateArt();},
    onError:message=>artFeedback(i,message)}));
  let configuredTeams=[];

  const skidGeometry=new T.BufferGeometry();
  const skidVerts=new T.BufferAttribute(new Float32Array(traceTicks*4*6*3),3).setUsage(T.DynamicDrawUsage);
  skidGeometry.setAttribute('position',skidVerts);skidGeometry.setDrawRange(0,0);
  const skids=new T.Mesh(skidGeometry,new T.MeshBasicMaterial({color:'#1b2931',transparent:true,opacity:.55,depthWrite:false,side:T.DoubleSide}));
  skids.frustumCulled=false;world.add(skids);
  let lastMark=null,markCount=-1;
  function redrawTraces(traces){
    if(lastMark===traces.at(-1)&&markCount===traces.length)return;
    lastMark=traces.at(-1);markCount=traces.length;
    let i=0;
    for(const {a,b} of traces){
      const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
      if(len<.0001)continue;
      const nx=-dy*.055/len,ny=dx*.055/len;
      for(const [p,side] of [[a,1],[a,-1],[b,1],[b,1],[a,-1],[b,-1]]){
        skidVerts.setXYZ(i++,p[0]+side*nx,.041,-p[1]-side*ny);
      }
    }
    skidVerts.needsUpdate=true;skidGeometry.setDrawRange(0,i);
  }
  const view=new T.PerspectiveCamera(42,1,.08,1500),eye=new T.Vector3(),target=new T.Vector3(),aim=new T.Vector3();
  const labels=[...labelLayer.children];
  let track,decor,modeKey='',lastFrame=0,slowCount=0,pixelRatio=renderer.getPixelRatio();
  let fixedEye,camWidth=0,camHeight=0,boostZoom=0;
  const caption=winnerCaption(host);
  let victorySalute=null,saluteKey='';
  const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const snapshot=new T.WebGLRenderTarget(384,216);
  const screenCamera=new T.PerspectiveCamera(44,384/216,.08,1500);
  snapshot.texture.colorSpace=T.SRGBColorSpace;
  const screenMat=new T.MeshBasicMaterial({map:snapshot.texture});
  let metrics={};
  let cheerSquads=null;
  let venue=null,venueKey='',quality='high',stats=[],degradation=0,liveStamp='',lastTick=-1;
  let sunOffset=new T.Vector3(-16,26,13);
  const fallbackEnv={fog:'#bfd3d7',near:55,far:240,ground:'#9caf88',skyLight:'#f9f8e9',earthLight:'#c6b899',ambient:2.2,sun:'#fff2cd',intensity:2,sunOffset:[-16,26,13]};
  function setTrack(t,options) {
    if(track===t&&!options)return;
    options=options||{};
    const manifest=loadVenue(t,options);
    const champion=isChampionCourse(t.id)||manifest?.visualBaseTrackId==='grand-circuit';
    const level=options.quality&&options.quality!=='auto'?options.quality:(matchMedia('(pointer:coarse)').matches&&Math.min(screen.width,screen.height)<=820?'mobile':'high');
    const key=JSON.stringify([manifest?.name,level,options.teams,options.slotTeams]);
    if(track===t&&key===venueKey)return;
    track=t;venueKey=key;quality=level;
    configuredTeams=options.slotTeams||(Array.isArray(options.teams)?options.teams:[]);
    if(cheerSquads){world.remove(cheerSquads.root);cheerSquads.dispose();}
    cheerSquads=createCheerSquads(t,manifest,configuredTeams,level,reduceMotion);world.add(cheerSquads.root);
    if(venue){for(const {mesh,mat} of venue.live)mesh.material=mat;world.remove(venue.root);venue.dispose();venue=null;}
    if(manifest){
      venue=buildVenue(t,manifest,{...options,quality:level,labelLayer});world.add(venue.root);
    }
    const e=venue?.env||fallbackEnv;
    const pond=manifest?.items.find(it=>it.kind==='lake');
    groundCut.value.set(pond?.xy[0]||0,pond?.xy[1]||0,pond?pond.size[1]/2:-1);
    ground.visible=!e.replaceGround;ground.material.color.set(e.ground);
    world.fog=new T.Fog(e.fog,quality==='mobile'?Math.min(e.near,100):e.near,quality==='mobile'?Math.min(e.far,360):e.far);
    hemi.color.set(e.skyLight);hemi.groundColor.set(e.earthLight);hemi.intensity=e.ambient;
    sun.color.set(e.sun);sun.intensity=e.intensity;sunOffset.fromArray(e.sunOffset);
    renderer.shadowMap.enabled=quality==='high'||quality==='mid';
    const resolution=quality==='high'&&venue?2048:1024;
    if(sun.shadow.mapSize.x!==resolution){sun.shadow.map?.dispose();sun.shadow.map=null;sun.shadow.mapSize.set(resolution,resolution);}
    pixelRatio=Math.min(devicePixelRatio||1,({high:1.7,mid:1.5,low:1.25,mobile:1.25})[quality]||1.7);
    renderer.setPixelRatio(pixelRatio);stats=[];degradation=0;slowCount=0;liveStamp='';lastTick=-1;
    view.layers.enable(1);
    hemi.layers.enable(1);sun.layers.enable(1);sun.shadow.camera.layers.enable(1);
    // The infield is a backdrop. Its long triangles can cover the flat asphalt
    // at grazing chase-camera angles on the champion circuit's back straight.
    ground.renderOrder=champion?-1:0;
    ground.material.depthWrite=!champion;
    if(decor){
      world.remove(decor);decor.userData.dispose();
      decor.traverse(n=>{if(n.geometry&&n.geometry!==cube)n.geometry.dispose();if(n.material&&n.material!==paint)n.material.dispose();if(n.isInstancedMesh)n.dispose();});
    }
    decor=makeTrack(t,!!venue,champion);world.add(decor);modeKey='';
    const s=champion?172:({'drift-school':90,'speed-ring':170,'tech-esses':165,'braking-funnel':124,'switchbacks':57,'long-loop':176}[t.id]||124);
    const p=sample(t,s);let turn=0;
    for(let dist=0;dist<=17&&!turn;dist++)for(const candidate of [s-dist,s+dist]){
      const a=sample(t,candidate-1),b=sample(t,candidate+1);
      const cross=a.tx*b.ty-a.ty*b.tx;if(Math.abs(cross)>.0002){turn=Math.sign(cross);break;}
    }
    const d=-(turn||1)*(p.width/2+6);
    fixedEye=vec(p.x-p.ty*d,p.y+p.tx*d,4.3);
  }
  // The opening cards use the same liveried kart and driver as the race when
  // the organizer has not supplied team artwork. Capture against a studio backdrop.
  async function teamPortrait(team,index){
    const kart=buildKart(index),art=new T.Scene(),w=384,h=224;
    kart.setColor(team.color);kart.setNumber(team.number);art.add(kart.root);
    art.background=new T.Color('#233044');
    art.add(new T.HemisphereLight('#ffedd7','#8492ab',2.6));
    const key=new T.DirectionalLight('#fff4df',2.5);key.position.set(3,6,3);art.add(key);
    const lens=new T.PerspectiveCamera(33,w/h,.1,30);
    lens.position.set(2.8,1.65,index?-2.4:2.4);lens.lookAt(0,.5,0);
    const appearance=createTeamArtBinding({group:kart.root,shell:true,
      displayDefault:kart.displayDefault,
      onError(message){if(message)artFeedback('portrait-'+index,message);}});
    await appearance.change(team);
    appearance.pose({clip:'seated',seconds:0});
    const image=new T.WebGLRenderTarget(w,h);
    image.texture.colorSpace=T.SRGBColorSpace;
    const old=renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(image);renderer.render(art,lens);
      const bytes=new Uint8Array(w*h*4);renderer.readRenderTargetPixels(image,0,0,w,h,bytes);
      const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
      const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(w,h);
      for(let y=0;y<h;y++)pixels.data.set(bytes.subarray(y*w*4,(y+1)*w*4),(h-1-y)*w*4);
      ctx.putImageData(pixels,0,0);return canvas.toDataURL();
    }finally{
      renderer.setRenderTarget(old);image.dispose();appearance.dispose();
      const resources=new Set();
      kart.root.traverse(obj=>{
        if(obj.isInstancedMesh)obj.dispose();
        if(obj.geometry&&obj.geometry!==cube)resources.add(obj.geometry);
        if(obj.material&&obj.material!==paint)resources.add(obj.material);
      });
      for(const r of resources)r.dispose();
    }
  }
  return {fallback:false,teamPortrait,artFeedback,invalidateArt,get artRevision(){return artRevision;},get venue(){return venue;},get metrics(){return metrics;},get world(){return world;},get camera(){return view;},setTrack,render(cars,{shotCamera,drivingChase=false,venueFrame={},camera=0,focus=0,ids=[0,1],numbers=[],hero=false,labels:names=[],humanSlot=-1,intro=4,orbit={yaw:2.7,pitch:.45,dist:8},blends=[],traces=[],tick=0}={}){
    const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h||!track)return;
    const judged=cars,cooled=cooldownCars(cars,venueFrame,track,venue?.paddocks);
    cars=finishCoastCars(judged,venueFrame,track,cooled);
    const lineShot=venueFrame.finishCoverage?.mode==='line'&&!venueFrame.winnerCeremony;
    if(lineShot)shotCamera=finishLineCamera(track,cars,w/h,reduceMotion);
    const ceremony=venueFrame.winnerCeremony;
    caption(ceremony,venueFrame.slotTeams,numbers,names);
    if(ceremony){
      const slot=ceremony.slot==='right'?1:0,team=venueFrame.slotTeams?.[slot];
      const key=[track.id,venueFrame.heatId,ceremony.slot,team?.color].join('/');
      if(key!==saluteKey){
        victorySalute?.dispose();victorySalute=createSalute(key,team?.color||colorOf(ids[slot]));
        world.add(victorySalute.root);saluteKey=key;
      }
      const line=sample(track,18),heading=Math.atan2(line.ty,line.tx);
      cars=cars.map((car,i)=>i===slot?{...car,x:line.x,y:line.y,heading,fade:1,exit:0,
        celebration:.35+Math.min(ceremony.elapsed,3.5),parkedAge:undefined}: {...car,fade:0});
      const stage=victorySalute.root;
      stage.visible=true;stage.position.set(line.x,0,-line.y);stage.rotation.y=heading+Math.PI/2;
      victorySalute.update(ceremony.elapsed,quality==='mobile'||reduceMotion);
      if(!ceremony.manualCamera)shotCamera=portraitCamera(stage,ceremony.elapsed,w/h,{reduced:reduceMotion});
    }else if(victorySalute)victorySalute.root.visible=false;
    redrawTraces(traces);
    karts.forEach((kart,id)=>{kart.root.visible=ids.includes(id);if(!kart.root.visible)artwork[id].change(null);});
    if(camWidth!==w||camHeight!==h){renderer.setSize(w,h,false);camWidth=w;camHeight=h;}
    const now=performance.now(),delta=now-lastFrame;lastFrame=now;
    if(venue&&lastFrame&&delta>0&&delta<150&&lastTick!==tick){
      stats.push(delta);
      if(stats.length===45){
        stats.sort((a,b)=>a-b);if(stats[22]>(quality==='mobile'?36:18))degradation=Math.min(7,degradation+1);stats=[];
      }
      if(degradation>=4)renderer.shadowMap.enabled=false;
      if(degradation>=5&&pixelRatio!==1){pixelRatio=1;renderer.setPixelRatio(1);}
    }
    lastTick=tick;
    if(!venue&&!hero&&delta>45&&delta<100&&pixelRatio>1)slowCount++;else slowCount=Math.max(0,slowCount-1);
    if(slowCount>45){pixelRatio=1;renderer.setPixelRatio(1);renderer.shadowMap.enabled=false;}
    for(const [i,c] of cars.entries()){
      const k=karts[ids[i]],steer=c.actualSteer||0;
      k.setColor(venueFrame.slotTeams?.[i]?.color||null);k.setNumber(numbers[i]);k.root.visible=(c.fade??1)>0;
      if(k.root.userData.fade!==(c.fade??1)){
        k.root.userData.fade=c.fade??1;k.root.traverse(o=>{
          if(!o.material||o.userData.teamArt)return;
          if(!o.userData.owned){o.material=o.material.clone();o.userData.owned=true;}
          o.material.transparent=(c.fade??1)<1;o.material.opacity=c.fade??1;
        });
      }
      k.root.position.copy(vec(c.x,c.y,0));k.root.rotation.y=c.heading;
      for(const {spec,effect} of k.effects){
        const length=effectLength(spec,c,tick);
        effect.visible=length>0;
        if(length){
          effect.scale.x=length;
          if(spec===effects.turbo)effect.children[0].material.color.set(plumeColor(spec,spec.stripes[0],c));
        }
      }
      k.sparks.visible=c.miniBoostPhase==='ready'&&c.miniBoostTier>0;
      if(k.sparks.visible)k.chargeLight.color.set(turboColors[c.miniBoostTier-1]);
      const mount=clamp((intro-1.5)/2.5,0,1),lift=Math.sin(mount*Math.PI)*.28;
      k.seated.position.copy(vec(0,(1-mount)*.97*(i?1:-1),lift));
      k.seated.rotation.z=intro<1.5?Math.sin(intro*7)*.08:-(blends[i]?.brake||0)*.07;
      k.steering.rotation.y=steer*.47;
      const wave=1-mount;
      k.arms[0].rotation.z=wave*(1.3+.22*Math.sin(intro*10));
      k.arms[0].rotation.y=steer*.10;
      k.arms[1].rotation.y=steer*.10;
      k.brakeLight.visible=c.hazards===undefined&&(blends[i]?.brake||0)>.12;
      k.hazardLights.visible=Boolean(c.hazards);
      driverActions(k,c,i);
      k.arms[1].rotation.x=0;
      if(ceremony&&i===(ceremony.slot==='right'?1:0)){
        const salute=Math.min(1,ceremony.elapsed/.24);
        k.arms[1].rotation.z=salute*(1.7+.11*Math.sin(6*ceremony.elapsed));
        k.arms[1].rotation.x=-salute*.56;
      }
      const team=venueFrame.slotTeams?.[i]||configuredTeams[i],art=artwork[ids[i]];
      art.change(team);
      if(team?.artManifest){
        const celebrate=ceremony?.slot===(i?'right':'left')?ceremony.elapsed:(c.parkedAge??c.celebration);
        const clip=celebrate!=null?'finish':intro<1.5?'greet':intro<4?'mount':c.exit>0?'mount':venueFrame.stage==='grid'?'seated':'drive';
        const seconds=celebrate??(intro<1.5?intro:intro<4?intro-1.5:c.exit>0?(1-c.exit)*2.5:tick/60);
        const contact=venueFrame.moments?.findLast(m=>['contact','rear-end','wall-heavy'].includes(m.type)&&
          (m.slot==null||m.slot===(i?'right':'left')||m.victim===(i?'right':'left'))&&m.tick<=tick&&m.tick>=tick-18);
        art.pose({clip,seconds,brake:blends[i]?.brake||0,steer,impact:contact?1-(tick-contact.tick)/18:0,
          fade:c.fade??1,driverVisible:!(c.exit>=1)});
      }
      for(const tire of k.tires){tire.turn.rotation.y=tire.front?steer*.44:0;tire.spin.rotation.z=-((c.s||0)+(c.completedLaps||0)*track.length)/tire.radius;}
    }
    const f=cars[focus],g=cars[1-focus]||f,dist=Math.hypot(f.x-g.x,f.y-g.y);
    const both=dist<24||hero, mx=both?(f.x+g.x)/2:f.x,my=both?(f.y+g.y)/2:f.y;
    const forward=vec(Math.cos(f.heading),Math.sin(f.heading),0),side=vec(-Math.sin(f.heading),Math.cos(f.heading),0);
    const key=[hero,camera,focus,track.id,intro<4,lineShot].join('-');
    view.aspect=w/h;view.fov=44;
    view.up.set(0,1,0);
    if(shotCamera){
      const assign=(v,p)=>Array.isArray(p)?v.fromArray(p):v.set(p.x,p.y,p.z);
      assign(eye,shotCamera.position);assign(target,shotCamera.target);view.fov=shotCamera.fov||44;
    }else if(camera===6){target.copy(vec(f.x,f.y,1.08)).addScaledVector(forward,8);eye.copy(vec(f.x,f.y,1.3)).addScaledVector(forward,-.45);view.fov=70;}
    else if(hero||intro<4){
      target.copy(vec(mx,my,.48));
      const zoom=Math.max(1,1.55/view.aspect);
      eye.copy(target).addScaledVector(forward,4.1*zoom).addScaledVector(side,-3.2*zoom);eye.y+=2.2*zoom;
      view.fov=hero?37:45;
    }else if(camera===2 && drivingChase){
      // Follow forward travel so that the yaw of a sliding kart stays visible.
      const along=f.vx*Math.cos(f.heading)+f.vy*Math.sin(f.heading);
      const travel=along>2 ? Math.atan2(f.vy,f.vx) : f.heading;
      const slip=Math.atan2(Math.sin(f.heading-travel),Math.cos(f.heading-travel));
      const yaw=travel+.12*slip;
      const chase=vec(Math.cos(yaw),Math.sin(yaw),0);
      target.copy(vec(f.x,f.y,.58)).addScaledVector(chase,3.3);
      eye.copy(vec(f.x,f.y,2.25)).addScaledVector(chase,-5.2);
      view.fov=view.aspect<1?69:64;
    }else if(camera===2){
      target.copy(vec(f.x,f.y,.62)).addScaledVector(forward,3.5);
      eye.copy(vec(f.x,f.y,1.9)).addScaledVector(forward,-4.45);
      view.fov=view.aspect<1?69:62;
    }else if(camera===1){
      target.copy(vec(mx,my,.1));eye.copy(target);eye.y+=Math.max(17,dist+8)/Math.min(1.5,view.aspect);eye.z+=.002;
    }else if(camera===3){target.copy(vec(mx,my,.55));eye.copy(fixedEye);view.fov=47;}
    else if(camera===4){
      target.copy(vec(f.x,f.y,.52));const r=orbit.dist*Math.cos(orbit.pitch);
      eye.copy(target).add(vec(Math.cos(orbit.yaw)*r,Math.sin(orbit.yaw)*r,orbit.dist*Math.sin(orbit.pitch)));
    }else{
      target.copy(vec(mx,my,.25)).addScaledVector(forward,2);
      const r=Math.max(11,both?dist*.84+6:11)/Math.min(1,view.aspect);
      eye.copy(target).addScaledVector(side,-.54*r).addScaledVector(forward,-.5*r);eye.y+=r;
    }
    const abrupt=!!shotCamera||modeKey!==key||view.position.distanceTo(eye)>35||!delta||delta>500;
    const a=abrupt?1:1-Math.exp(-Math.min(.15,delta/1000)*(camera===2?12:8));
    const targetZoom=!reduceMotion&&!hero&&camera===2&&f.miniBoostPhase==='boost'?5*Math.min(1,f.miniBoostTicks/8):0;
    boostZoom=abrupt?targetZoom:boostZoom+(targetZoom-boostZoom)*a;
    if(!shotCamera&&camera===2&&!hero)view.fov+=boostZoom;
    view.position.lerp(eye,a);aim.lerp(target,a);view.lookAt(aim);view.updateProjectionMatrix();
    sun.target.position.copy(aim);sun.position.copy(aim).add(sunOffset);
    view.updateMatrixWorld();
    if(venue){
      const ext=quality==='high'&&view.position.y>20?45:20;
      if(sun.shadow.camera.right!==ext){
        Object.assign(sun.shadow.camera,{left:-ext,right:ext,top:ext,bottom:-ext});sun.shadow.camera.updateProjectionMatrix();
      }
      decor.children[0].userData.reveal.value=venueFrame.revealS??track.length+10;
      const far=quality==='mobile'?Math.min(360,venue.env.far):venue.env.far;
      world.fog.far=venueFrame.revealTime==null?far:30+(far-30)*clamp(venueFrame.revealTime/5,0,1);
      world.fog.near=Math.min(venue.env.near,world.fog.far*.55);
      venue.update({...venueFrame,cars:judged,tickFloat:venueFrame.tickFloat??tick,hideBubbles:/AIR|ONBOARD/.test(venueFrame.shot?.cam||'')},view,quality,
        {density:Math.min(quality==='mobile'?.4:quality==='low'?.6:1,degradation>=3?.6:1),mid:degradation>=2?40:60,bubbleLimit:degradation>=6?3:6,staticWater:degradation>=7});
      const live=quality==='high'&&degradation===0&&!ceremony&&!['break','result','grid','final'].includes(venueFrame.stage);
      for(const {mesh,mat} of venue.live)mesh.material=live?screenMat:mat;
      const sampleTick=Math.max(0,Math.floor((venueFrame.tickFloat??tick)/3)*3), shot=venueFrame.shot;
      const stamp=[venueFrame.heatId,sampleTick,shot?.cam||camera,shot?.race?.from??'',focus].join('/');
      if(live&&liveStamp!==stamp){
        const snapshotCars=venueFrame.timeline?.pose(sampleTick)||judged;
        const snapshotRig=shot&&venueFrame.rigs?.evaluate?.(shot,sampleTick);
        if(snapshotRig){
          screenCamera.position.fromArray(snapshotRig.position);screenCamera.lookAt(...snapshotRig.target);screenCamera.fov=snapshotRig.fov;
        }else{
          const subject=snapshotCars[focus]||snapshotCars[0], q=sample(track,subject.s||0);
          screenCamera.position.copy(vec(q.x-q.ty*8-q.tx*3,q.y+q.tx*8-q.ty*3,4.8));
          screenCamera.lookAt(subject.x,.7,-subject.y);screenCamera.fov=44;
        }
        screenCamera.updateProjectionMatrix();
        const saved=snapshotCars.map((c,i)=>{
          const o=karts[ids[i]].root, pose=[o,o.position.clone(),o.rotation.y];
          o.position.copy(vec(c.x,c.y,0));o.rotation.y=c.heading;return pose;
        });
        renderer.setRenderTarget(snapshot);renderer.render(world,screenCamera);renderer.setRenderTarget(null);
        for(const [o,position,yaw] of saved){o.position.copy(position);o.rotation.y=yaw;}
        liveStamp=stamp;
      }
    }
    cheerSquads?.update(venueFrame.tickFloat??tick,judged,view,venueFrame.settledResult);
    renderer.info.reset();renderer.render(world,view);modeKey=key;
    const info=renderer.info.render;metrics={calls:info.calls,triangles:info.triangles,people:venue?.people||0,renderedPeople:venue?.renderedPeople||0,quality,degradation};
    host.dataset.sceneMetrics=JSON.stringify(metrics);
    const points=cars.map((c,i)=>{
      if(shotCamera||!names[i]||c.fade===0)return null;
      const v=vec(c.x,c.y,1.32).project(view);
      if(v.z<-.99||v.z>=1||Math.abs(v.x)>.95||Math.abs(v.y)>.95)return null;
      return {x:(v.x+1)*w/2,y:(1-v.y)*h/2};
    });
    positionCarLabels(labels,points,names,ids,numbers,humanSlot,venueFrame.slotTeams);
  }};
}
