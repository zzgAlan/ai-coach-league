import * as T from 'three';
import {sample} from './track.mjs';

// The baked ribbon is the source of truth even after individual corners move.
// Match each circular fillet's tangent points to the nearest rendered row.
export function grandCorners(track){
  const v=track.vertices;
  const closest=(x,y)=>track.ribbon.reduce((best,row)=>Math.hypot(row[1]-x,row[2]-y)<Math.hypot(best[1]-x,best[2]-y)?row:best)[0];
  function arc(i){
    const {xy:[x,y],r}=v[i],before=v[(i+v.length-1)%v.length].xy,after=v[(i+1)%v.length].xy;
    const inH=Math.atan2(y-before[1],x-before[0]),outH=Math.atan2(after[1]-y,after[0]-x);
    const angle=Math.atan2(Math.sin(outH-inH),Math.cos(outH-inH)),trim=r*Math.tan(Math.abs(angle)/2);
    return {start:closest(x-trim*Math.cos(inH),y-trim*Math.sin(inH)),
      end:closest(x+trim*Math.cos(outH),y+trim*Math.sin(outH)),outside:-Math.sign(angle)};
  }
  const b=v.findIndex(p=>p.mark==='B');
  return {a:arc(v.findIndex(p=>p.mark==='A')),v5:arc(b-1),b:arc(b),v9:arc(v.length-2),v10:arc(v.length-1)};
}

// Only the outside wall cap and runoff are painted. The inner face stays put.
export function grandKerb(row,corners,parts){
  const s=row[0],v5=corners.v5,v10=corners.v10;
  const red=s>=v5.start-6&&s<v5.end+3,blue=s>=v10.start-7&&s<v10.end;
  if(!red&&!blue)return parts;
  const c=red?v5:v10,side=c.outside;
  const block=Math.floor((s-c.start+8)/2.4)%2===0;
  const accent=red?'#ba3f30':'#25778a';
  const color=red&&s>=v5.end+.5?'#333e41':block?accent:'#fff6dd';
  const edge=d=>[side/2,side*d];
  parts.push([edge(.02),.324,edge(1.15),.324,color],[edge(1.15),.324,edge(1.15),.045,color]);
  return parts;
}

export function addGrandLandmarks(root,track,corners,boxes){
  const textures=[],sightlines=[];
  const vec=(x,y,z)=>new T.Vector3(x,z,-y);
  function point(s,side,gap){
    const p=sample(track,s),d=side*(p.width/2+gap);
    return {x:p.x-p.ty*d,y:p.y+p.tx*d};
  }
  function reserve(from,to,object,radius){
    for(let s=from;s<=to;s+=5)sightlines.push([sample(track,s),object,radius]);
  }
  const board=(s,side,centerGap,w,h,text,amber)=>brakeBoard(root,track,{s,side,centerGap,w,h,text,amber},boxes,textures);
  for(const distance of [100,50,25])board(corners.a.start-distance,corners.a.outside,2.3,3.05,1.6,String(distance));
  // Mark the outside of the second turn with a pair of left-facing chevrons.
  const v10=corners.v10;
  const arrow=board(v10.start-2,v10.outside,2.1,2.8,1.35,'',true);
  const farArrow=board(v10.start+8,v10.outside,2.1,2.8,1.35,'',true);
  reserve(corners.v9.start-24,v10.start,arrow,4);
  reserve(corners.v9.start-24,v10.start,farArrow,4);
  reserve(corners.v9.start-24,v10.start,sample(track,v10.start),5);

  // The tank lies beyond the end of the back straight, outside B's right wall.
  const b=sample(track,corners.b.start),base=point(corners.b.start,corners.b.outside,11);
  const tower={x:base.x+23*b.tx,y:base.y+23*b.ty};
  reserve(corners.v5.end,corners.b.start,tower,6);
  const group=new T.Group();group.position.copy(vec(tower.x,tower.y,0));root.add(group);
  const mesh=(geo,col)=>new T.Mesh(geo,new T.MeshStandardMaterial({color:col,roughness:.83}));
  function cylinder(top,bottom,h,y,color){
    const m=mesh(new T.CylinderGeometry(top,bottom,h,14),color);m.position.y=y;m.castShadow=true;group.add(m);
  }
  function beam(a,b,width,color){
    const d=b.clone().sub(a),m=mesh(new T.BoxGeometry(width,d.length(),width),color);
    m.position.addVectors(a,b).multiplyScalar(.5);m.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),d.normalize());group.add(m);
  }
  const foot=[],rim=[];
  for(let i=0;i<4;i++){
    const rad=Math.PI*(i/2+.25),x=Math.cos(rad),z=Math.sin(rad);
    foot.push(new T.Vector3(3.7*x,0,3.7*z));rim.push(new T.Vector3(2.45*x,9.4,2.45*z));
  }
  for(let i=0;i<4;i++){
    beam(foot[i],rim[i],.48,'#384d55');beam(foot[i].clone().lerp(rim[i],.25),rim[(i+1)%4],.21,'#59696a');
    beam(foot[(i+1)%4].clone().lerp(rim[(i+1)%4],.25),rim[i],.21,'#59696a');
  }
  cylinder(4,1,2.3,9.45,'#355f71');cylinder(4,4,3.1,12.15,'#347790');
  cylinder(4.08,4.08,.52,12.35,'#f9e6bb');cylinder(4.15,4.15,.22,13.75,'#754332');
  cylinder(.32,4.2,1.42,14.55,'#bd6346');

  return {dispose(){textures.forEach(t=>t.dispose());},blocksTree(x,y){
    return sightlines.some(([a,b,r])=>{
      const dx=b.x-a.x,dy=b.y-a.y,t=Math.max(0,Math.min(1,((x-a.x)*dx+(y-a.y)*dy)/(dx*dx+dy*dy||1)));
      return Math.hypot(x-a.x-t*dx,y-a.y-t*dy)<r;
    });
  }};
}

export function brakeBoard(root,track,{s,side,centerGap,w,h,text,amber=false},boxes,textures=[]){
    const vec=(x,y,z)=>new T.Vector3(x,z,-y);
    const row=sample(track,s), d=(side==='L'?1:side==='R'?-1:side)*(row.width/2+centerGap);
    const center={x:row.x-row.ty*d,y:row.y+row.tx*d},p=sample(track,s-17);
    const c=document.createElement('canvas');c.width=512;c.height=256;
    const ctx=c.getContext('2d');ctx.fillStyle=amber?'#ffce51':'#fffcdf';ctx.fillRect(0,0,512,256);
    ctx.strokeStyle='#172a31';ctx.lineWidth=11;ctx.strokeRect(8,8,496,240);
    ctx.fillStyle='#172a31';
    if(amber){
      for(const x of [82,239]){
        ctx.beginPath();ctx.moveTo(x,128);ctx.lineTo(x+88,42);ctx.lineTo(x+150,42);ctx.lineTo(x+65,128);
        ctx.lineTo(x+150,214);ctx.lineTo(x+88,214);ctx.closePath();ctx.fill();
      }
    }else{
      ctx.font='900 184px Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,256,141);
    }
    const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;textures.push(tex);
    const face=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:tex,side:T.DoubleSide}));
    const height=amber?1.85:1.7;
    face.position.copy(vec(center.x,center.y,height));face.lookAt(vec(p.x,p.y,height));root.add(face);
    boxes.push([center.x,center.y,height/2,.16,.16,height,'#5f6e73']);
    return center;
  }
