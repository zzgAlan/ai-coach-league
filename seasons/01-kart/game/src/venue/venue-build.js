import * as THREE from 'three';
import {layout,offsetPoint,seed} from './layout.js';
import {createPrimitives} from './primitives.js';
import {buildSeating,buildFence,netMesh} from './kinds/stands.js';
import {facilities} from './kinds/facilities.js';
import {landscape,scatter,moving} from './landscape.js';
import {boardFactory} from './textboards.js';
import {createCrowd} from './crowd.js';
import {createZoneSignals} from './signals.js';
import {createActivity} from './activity.js';
import {buildEnvironment,midday} from './environment.js';

export function buildVenue(track,venue,options={}){
  const root=new THREE.Group(),people=[],walkways=[],anim=[],paddocks=[];
  const boards=boardFactory(root),kinds=options.kinds||{};
  const teams=options.slotTeams||(Array.isArray(options.teams)?options.teams:[]);
  const compact=['low','mobile'].includes(options.quality);
  const ctx={THREE,compact,root,track,venue,teams,kinds,people,walkways,anim,net:{vertices:[],uv:[]},
    offsetPoint:(s,side,d)=>offsetPoint(track,s,side,d),face:boards.face,...createPrimitives(root,compact),layout:it=>layout(track,it)};
  ctx.moving=(fn,model)=>moving(ctx,fn,model);
  const env=midday;
  for(const item of venue.items){
    if(item.existing)continue;
    const g=layout(track,item);ctx.rng=seed(venue.trackId+item.id);
    if(item.crowd||item.rows)buildSeating(ctx,item,g);
    if(kinds[item.kind]){
      const object=kinds[item.kind](ctx,item,g);if(object?.isObject3D)root.add(object);
    }else if(item.kind==='fenceLine')buildFence(ctx,item,g);
    else if(!item.crowd&&!facilities(ctx,item,g)&&!landscape(ctx,item,g))throw Error('未注册的场馆物体 '+item.kind);
    if(item.kind==='teamTent'){
      const {x,y,heading}=g.point(0,-1.75);paddocks[item.team==='right'?1:0]={x,y,heading};
    }
    if(item.props?.includes('picnic')){
      for(let i=0;i<g.length*g.depth/40;i++){
        const u=(ctx.rng()-.5)*g.length,v=(.45+ctx.rng()*.5)*g.depth,p=g.point(u,v),z=g.height*v/g.depth;
        if(i%3===0){ctx.put('canopy',p,z+1.85,2.1,2.1,.58,'#deb584');ctx.put('box',p,z+.85,.07,.07,1.7,'#897c68');}
        else if(i%3===1)ctx.put('cone',p,z+.64,2,2,1.28,'#978f62');
        else ctx.put('box',p,z+.04,1.6,1.2,.08,'#c18c70');
      }
    }
  }
  if(options.teamOrder&&teams.length){
    for(const person of people)if(person.team<2){
      const slot=teams.findIndex(team=>team.teamId===options.teamOrder[person.team]);
      if(slot>=0)person.team=slot;
    }
  }
  const districts=new Map();
  for(const p of people){
    if(!districts.has(p.zone))districts.set(p.zone,{id:p.zone,x:0,y:0,count:0,wave:false,members:[]});
    const d=districts.get(p.zone);d.x+=p.p.x;d.y+=p.p.y;d.count++;d.members.push(p);
  }
  const zones=[...districts.values()];
  for(const d of zones){d.x/=d.count;d.y/=d.count;d.wave=venue.items.some(it=>it.rows&&it.crowd?.zone===d.id);}
  ctx.zones=zones;ctx.rng=seed(venue.trackId+'environment');
  // Place the housing behind the optical centre, with a real support down to the roof or terrace.
  for(const cam of venue.cameras.filter(c=>c.mountedOn&&c.at)){
    const base=venue.items.find(it=>it.id===cam.mountedOn),g=layout(track,base);
    const eye=offsetPoint(track,cam.at.s,cam.at.side,cam.at.gap);
    const station=base.span||base.at,depth=cam.at.gap-station.gap;
    const h=base.rows&&!base.roof?Math.min(g.height,g.height-base.rows*.45+(Math.floor(depth/.8)+1)*.45):g.height;
    const rear=offsetPoint(track,cam.at.s,cam.at.side,cam.at.gap+.58);
    const span=Math.max(.2,cam.h-h-.35);
    ctx.put('box',rear,h+span/2,.13,.13,span,'#5c6a72');
    const body=offsetPoint(track,cam.at.s,cam.at.side,cam.at.gap+.62);
    ctx.put('box',body,cam.h-.18,.48,.68,.35,'#34454e');
    for(const sign of [-1,1]){
      const a=offsetPoint(track,cam.at.s+.34*sign,cam.at.side,cam.at.gap+.75);
      ctx.beam([a.x,a.y,h],[rear.x,rear.y,cam.h-.46],.07,'#72838a');
    }
  }
  const activity=createActivity(ctx,venue,people,options.labelLayer);
  const net=netMesh(ctx.net);if(net)root.add(net);
  scatter(ctx,venue);buildEnvironment(ctx,env);boards.batch();ctx.flush();
  const density=options.quality==='mobile'?.40:options.quality==='low'?.60:1;
  const activePeople=people.filter(p=>p.random<density);
  const crowd=createCrowd(activePeople,zones,teams,track.id==='grand-circuit'||venue.visualBaseTrackId==='grand-circuit');root.add(crowd.root);
  root.traverse(n=>n.layers.set(1));
  const tyreWalls=venue.items.filter(it=>it.kind==='tyreBarrier');
  let savedMoments,savedTape,calculate;
  const empty=[];
  const obj={root,zones,cams:venue.cameras,anchors:paddocks,paddocks,env,live:boards.live,people:people.length,renderedPeople:activePeople.length,
    signals:new Float32Array(zones.length*8),update(frame,cam,quality,settings={}){
      const moments=frame.moments||empty,t=frame.tickFloat??frame.tick??0;
      if(!calculate||moments!==savedMoments||frame.timeline!==savedTape){
        savedMoments=moments;savedTape=frame.timeline;calculate=createZoneSignals(track,zones,moments,savedTape);
      }
      const recentMoment=moments.findLast(e=>e.tick<=t&&e.tick>t-360&&['overtake','finish','last-lap','wall-heavy','reset','fastest-lap','tier3','contact'].includes(e.type));
      const f={...frame,staticWater:settings.staticWater,teams:frame.slotTeams||teams,moments,tickFloat:t,trackLength:track.length,recentMoment,bubbleLimit:settings.bubbleLimit};
      const wall=moments.findLast(e=>e.tick<=t&&e.tick>=t-24&&['wall-light','wall-heavy'].includes(e.type));
      const tyres=wall&&tyreWalls.find(it=>it.span.side===wall.side&&wall.s>=it.span.from&&wall.s<=it.span.to);
      if(tyres){
        const p=offsetPoint(track,wall.s,wall.side,tyres.span.gap+.3),age=(t-wall.tick)/24;
        ctx.setImpact(p.x,p.y,.64*(1-age)*Math.sin(age*Math.PI*4));
      }else ctx.setImpact(0,0,0);
      obj.signals=calculate(t,frame.cars);
      crowd.update(t/60,obj.signals,cam.position,settings.density??1,settings.mid??60);
      ctx.setWind(t/60);boards.update(f,venue);activity.update(f,cam,quality);anim.forEach(fn=>fn(t/60,f));
    },dispose(){
      activity.dispose();crowd.dispose();
      const resources=new Set();root.traverse(n=>{if(n.geometry)resources.add(n.geometry);if(n.isInstancedMesh)n.dispose();
        for(const m of [].concat(n.material||[])){if(m.map)resources.add(m.map);resources.add(m);}
      });for(const k of resources)k.dispose();
    }
  };return obj;
}
