import * as T from 'three';
import {sample,project} from '../track.mjs';
import {layout,offsetPoint,seed} from './layout.js';
import {createPrimitives} from './primitives.js';

export function moving(ctx,fn,model){
  const obj=new T.Group(), primitives=createPrimitives(obj);
  model(primitives);primitives.flush();ctx.root.add(obj);ctx.anim.push(t=>fn(t,obj));return obj;
}
function pointDist(x,y,a,b){
  const dx=b.x-a.x,dy=b.y-a.y,k=Math.max(0,Math.min(1,((x-a.x)*dx+(y-a.y)*dy)/(dx*dx+dy*dy||1)));
  return Math.hypot(x-a.x-k*dx,y-a.y-k*dy);
}
export function landscape(ctx,item,g){
  const p=g.point(), {put,rng}=ctx;
  if(item.kind==='lake'){
    const r=g.depth/2,shore=new T.Mesh(new T.RingGeometry(r-.7,r+2.7,72).rotateX(-Math.PI/2),new T.MeshLambertMaterial({color:'#cabb93',side:T.DoubleSide}));
    shore.position.set(p.x,.006,-p.y);ctx.root.add(shore);
    const geom=new T.RingGeometry(.001,r,80,18).rotateX(-Math.PI/2);
    const water=new T.MeshPhongMaterial({color:'#6397aa',shininess:75,specular:'#b8d1d4'}),clock={value:0};
    water.onBeforeCompile=s=>{
      s.uniforms.uPondTime=clock;
      s.vertexShader='uniform float uPondTime;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n transformed.y+=.04*sin(position.x*1.0472+uPondTime)+.02*cos(position.z*.4189+uPondTime*1.2);');
    };
    const surface=new T.Mesh(geom,water);surface.position.set(p.x,-.38,-p.y);ctx.root.add(surface);
    ctx.anim.push((t,f)=>clock.value=f.staticWater?0:t);
    for(let i=0;i<135;i++){
      const a=rng()*Math.PI*2,r=g.depth/2-.2+rng()*.6;
      put('box',{x:p.x+r*Math.cos(a),y:p.y+r*Math.sin(a)},.55,.065,.07,1.10,'#83905e',a,.17);
    }
    put('box',{x:p.x-g.depth/2+3,y:p.y},.5,10,2,.28,'#a08060');
    for(let i=0;i<5;i++)moving(ctx,(t,o)=>{
      const a=t*.04+i*.24;o.position.set(p.x+8*Math.cos(a),-.39,-p.y-6*Math.sin(a));o.rotation.y=a+Math.PI/2;
    },({put})=>{put('ball',{x:0,y:0},.23,.62,.34,.37,'#e9d6ac');put('ball',{x:.23,y:0},.47,.20,.20,.20,'#778863');put('box',{x:.36,y:0},.43,.14,.115,.07,'#eeae54');});
  }else if(item.kind==='hotAirBalloon'){
    for(let i=0;i<item.count;i++)moving(ctx,(t,o)=>{
      const d=(t*.85+i*180)%680;o.position.set(p.x-150+d,120+i*27,-p.y+150-d*.6);},({put})=>{
      const cols=i?['#dba566','#eee7c9']:['#be6f60','#ede0ca'];
      for(let j=0;j<8;j++){const w=14*Math.sqrt(1-((j-3.5)/4.25)**2);put('round',{x:0,y:0},j*2.1,w,w,2.3,cols[Math.floor(j/2)%2]);}
      put('box',{x:0,y:0},-3,1.6,1.4,1.2,'#9a7852');
      for(const a of [-.7,.7])put('box',{x:a,y:0},-1.5,.07,.07,3,'#715f4d');
    });
  }else if(item.kind==='blimp'){
    const o=moving(ctx,(t,o)=>{const a=t*6/item.orbitRadius;o.position.set(p.x+item.orbitRadius*Math.cos(a),item.altitude,-p.y-item.orbitRadius*Math.sin(a));o.rotation.y=a+Math.PI/2;},({put})=>{
      put('ball',{x:0,y:0},0,40,10,10,'#d9dccd');put('box',{x:3,y:0},-5.8,5,2.7,2.2,'#587c86');
      for(const y of [-1,1])put('box',{x:-15,y:y*3.1},0,6.5,5,.55,'#a75d42',0,y*.35);
      put('box',{x:-15,y:0},2.6,5.5,.45,5,'#a75d42');
    });
    const led=ctx.face({x:0,y:-4.9},0,16,3.2,0,'air','');o.add(led);
  }else return false;
  return true;
}

export function scatter(ctx,venue){
  const {track,put}=ctx,items=venue.items,layouts=new Map(items.map(it=>[it.id,layout(track,it)]));
  const barriers=[],rays=[];
  for(const it of items){
    if(it.overhead)continue;
    const g=layouts.get(it.id), n=it.span?Math.ceil(g.length/4):1;
    for(let i=0;i<n;i++){
      const a=g.point(((i+.5)/n-.5)*g.length,g.depth/2);
      barriers.push([a.x,a.y,Math.cos(a.heading),Math.sin(a.heading),Math.max(.1,g.length/n)/2,g.depth/2,it.round]);
    }
  }
  for(const res of venue.reserve||[]){
    const g=layouts.get(res.target);if(!g&&!res.xy)continue;
    const target=res.xy?{x:res.xy[0],y:res.xy[1]}:g.point();
    for(let s=res.from;s<=res.to;s+=3)rays.push([sample(track,s),target,res.radius+2]);
  }
  for(const cam of venue.cameras.filter(c=>c.at&&c.cover)){
    const eye=offsetPoint(track,cam.at.s,cam.at.side,cam.at.gap);
    for(let s=cam.cover[0];s<=cam.cover[1];s+=4)rays.push([eye,sample(track,s),3.3]);
  }
  function blocked(p,pad){
    if(barriers.some(([x,y,c,s,l,d,round])=>round?Math.hypot(p.x-x,p.y-y)<d+pad:
      Math.abs(c*(p.x-x)+s*(p.y-y))<l+pad&&Math.abs(-s*(p.x-x)+c*(p.y-y))<d+pad))return true;
    return rays.some(([a,b,r])=>pointDist(p.x,p.y,a,b)<r);
  }
  for(const it of venue.scatter||[]){
    const rand=seed(venue.trackId+it.id+it.seed);
    if(it.kind==='tree'){
      let count=0;
      for(let i=0;i<it.count*20&&count<it.count;i++){
        const p=offsetPoint(track,rand()*track.length,rand()<.5?'L':'R',it.minRoadGap+rand()*(it.maxRoadGap-it.minRoadGap));
        if(blocked(p,it.minItemGap+1.5))continue;
        const nearest=project(track,p.x,p.y),row=sample(track,nearest.s);
        if(Math.hypot(row.x-p.x,row.y-p.y)-row.width/2<it.minRoadGap+1.5)continue;
        const kind=it.species[Math.floor(rand()*it.species.length)],h=5+rand()*7;
        if(ctx.kinds[kind])ctx.kinds[kind](ctx,{xy:[p.x,p.y],size:[1,1,h],kind},null);
        else{
          put('box',p,h*.27,.39,.39,h*.54,'#8d8064');
          if(kind==='pine')for(let j=0;j<3;j++){const w=h*(.62-j*.13);put('foliage',p,h*(.46+j*.19),w,w,h*.43,['#587f6c','#689174','#79977a'][j]);}
          else put('leaves',p,h*.69,h*(kind==='poplar'?.31:.55),h*(kind==='poplar'?.32:.53),h*.66,'#86a27a');
        }
        count++;
      }
    }else if(it.kind==='flagPole'){
      let count=0;
      for(let i=0;count<it.count&&i<it.count*20;i++){
        const g=layouts.get(it.near[count%it.near.length]),p=g.point((rand()-.5)*g.length,g.depth+2+4*rand());
        if(blocked(p,.10))continue;put('box',p,3,.10,.10,6,'#a7b1ab');
        put('flag',{x:p.x+.68,y:p.y,heading:0},5.38,1.45,.045,.98,['#db845d','#668899','#ebe4ca'][count%3]);count++;
      }
    }else if(ctx.kinds[it.kind]){
      for(let s=0;s<track.length;s+=it.every||24)for(const side of it.spanSides||['L']){
        const p=offsetPoint(track,s,side,it.gap);if(!blocked(p,.2))ctx.kinds[it.kind](ctx,{xy:[p.x,p.y],size:[.3,.3,7]},null);
      }
    }
  }
}
