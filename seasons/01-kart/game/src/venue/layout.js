import {sample} from '../track.mjs';

export function seed(text) {
  let h=2166136261;
  for(const ch of String(text))h=Math.imul(h^ch.codePointAt(0),16777619);
  return ()=>{h=(Math.imul(h,1664525)+1013904223)>>>0;return h/4294967296;};
}
export function offsetPoint(track,s,side,d){
  const p=sample(track,s), sign=side==='L'?1:-1, lat=sign*(p.width/2+d);
  return {x:p.x-p.ty*lat,y:p.y+p.tx*lat,heading:Math.atan2(p.ty,p.tx)};
}

// Along is measured from the object's midpoint. Across runs from its road-facing edge to its back.
export function layout(track,item){
  const sp=item.span, at=item.at, side=(sp||at)?.side||'L', sign=side==='L'?1:-1;
  const [length,depth,height]=item.size||[sp.to-sp.from,sp.depth,sp.height];
  const station=sp?(sp.to+sp.from)/2:at?.s;
  const origin=sp?null:at?offsetPoint(track,station,side,at.gap+depth/2):{x:item.xy[0],y:item.xy[1],heading:0};
  const yaw=(origin?.heading||0)+(item.yaw||0)*Math.PI/180;
  function point(along=0,across=depth/2){
    if(sp)return offsetPoint(track,station+along,side,sp.gap+across);
    const lat=sign*(across-depth/2), c=Math.cos(yaw), s=Math.sin(yaw);
    return {x:origin.x+along*c-lat*s,y:origin.y+along*s+lat*c,heading:yaw};
  }
  return {length,depth,height,sign,station,point,side};
}
export const lerp=(a,b,k)=>a+(b-a)*k;
export const clamp=(n,lo=0,hi=1)=>Math.max(lo,Math.min(hi,n));
