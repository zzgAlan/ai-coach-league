import data from './data/tracks.json' with {type:'json'};

export const DEFAULT_TRACK_ID='grand-circuit';
export const tracks = data.tracks.map(raw => ({...raw, length:raw.lap_length_m}));
export function getTrack(id) {
  const track = tracks.find(track => track.id === id);
  if (!track) throw new Error('未知赛道 '+id);
  return track;
}
const mod = (n,m) => ((n%m)+m)%m;

export function sample(track, station) {
  const s=mod(station,track.length), rows=track.ribbon;
  let lo=0,hi=rows.length;
  while (hi-lo>1) {
    const mid=(lo+hi)>>1;
    if (rows[mid][0]<=s) lo=mid;
    else hi=mid;
  }
  const a=rows[lo], b=rows[(lo+1)%rows.length];
  const u=(s-a[0])/((hi===rows.length?track.length:b[0])-a[0]);
  const at=i=>a[i]+u*(b[i]-a[i]);
  const tx=at(3),ty=at(4),length=Math.sqrt(tx*tx+ty*ty);
  return {s,x:at(1),y:at(2),tx:tx/length,ty:ty/length,width:at(5),index:lo};
}
export function gridPose(track,slot,grid='main',gridOffsetM=0) {
  const spec=data.grid[grid];
  if (!spec || !['left','right'].includes(slot)) throw new Error('发车位无效');
  return offsetPose(track,spec.center_s-gridOffsetM,spec[slot+'_d']);
}
export function offsetPose(track,s,d) {
  const p=sample(track,s);
  return {...p,x:p.x-p.ty*d,y:p.y+p.tx*d};
}

// Project only onto the requested consecutive ribbon segments, including a wrapped range.
export function project(track,x,y,start=0,count=track.ribbon.length) {
  const rows=track.ribbon, n=rows.length;
  let best=Infinity,bestIndex=0,t=0;
  let i=mod(start,n);
  for(let k=0;k<count;k++,i=(i+1)%n) {
    const a=rows[i],b=rows[(i+1)%n],dx=b[1]-a[1],dy=b[2]-a[2];
    const u=Math.max(0,Math.min(1,((x-a[1])*dx+(y-a[2])*dy)/(dx*dx+dy*dy)));
    const ex=x-a[1]-u*dx, ey=y-a[2]-u*dy, d=ex*ex+ey*ey;
    if (d<best) {best=d;bestIndex=i;t=u;}
  }
  const a=rows[bestIndex],b=rows[(bestIndex+1)%n];
  const at=j=>a[j]+t*(b[j]-a[j]),tx=at(3),ty=at(4);
  const s=a[0]+t*((bestIndex===n-1?track.length:b[0])-a[0]);
  return {s:s>=track.length?0:s,index:bestIndex,tx,ty,lateralM:(y-at(2))*tx-(x-at(1))*ty};
}

const EPS=1e-4;
// A baked road is the union of convex cells delimited by its two wall segments.
export function insideRibbon(track, x,y, nearest) {
  const rows=track.ribbon,n=rows.length;
  for(let i=nearest-2;i<=nearest+2;i++) {
    const a=rows[mod(i,n)], b=rows[mod(i+1,n)];
    const vertices=[[a[8],a[9]],[b[8],b[9]],[b[6],b[7]],[a[6],a[7]]];
    if(vertices.every(([ax,ay],j)=>{
      const [bx,by]=vertices[(j+1)%4], dx=bx-ax,dy=by-ay;
      return dx*(y-ay)-dy*(x-ax)>=-EPS*Math.sqrt(dx*dx+dy*dy);
    })) return true;
  }
  return false;
}
export function gateCross(track,gate,from,to,wasNegative) {
  const row=track.ribbon[gate.ribbon_index];
  const side=p=>(p.x-row[1])*row[3]+(p.y-row[2])*row[4];
  const start=side(from), end=side(to);
  if (!(start<0 || start<=EPS && wasNegative) || end<0 || end<=start) return null;
  const u=Math.max(0,-start/(end-start)),x=from.x+(to.x-from.x)*u,y=from.y+(to.y-from.y)*u;
  const dx=row[6]-row[8],dy=row[7]-row[9],lengthSq=dx*dx+dy*dy;
  const along=(x-row[8])*dx+(y-row[9])*dy;
  const tolerance=EPS*Math.sqrt(lengthSq);
  return along>=-tolerance && along<=lengthSq+tolerance ? u : null;
}
export function gateSide(track,gate,p) {
  const r=track.ribbon[gate.ribbon_index];
  return (p.x-r[1])*r[3]+(p.y-r[2])*r[4];
}

// A respawn car is tangent-aligned. Test all four expanded corners, the intervening
// wall vertices, and the other car's oriented rectangle (separating axis test).
function rectangle(p,margin=0) {
  const l=1.1+margin,w=.71+margin;
  return [[l,w],[l,-w],[-l,-w],[-l,w]].map(([x,y])=>({
    x:p.x+x*p.tx-y*p.ty,y:p.y+x*p.ty+y*p.tx
  }));
}
export function safePose(track,p,other) {
  const corners=rectangle(p,.15), row=p.index;
  for (const c of corners) {
    const q=project(track,c.x,c.y,row-6,13);
    if (!insideRibbon(track,c.x,c.y,q.index)) return false;
    const forbidden=track.narrow?.no_recovery_footprint_overlap_s_m;
    if (forbidden && q.s>=forbidden[0] && q.s<=forbidden[1]) return false;
  }
  const rows=track.ribbon;
  for(let j=-6;j<=6;j++) {
    const r=rows[mod(row+j,rows.length)];
    for(const k of [6,8]) {
      const dx=r[k]-p.x,dy=r[k+1]-p.y;
      if(Math.abs(dx*p.tx+dy*p.ty)<1.25 && Math.abs(-dx*p.ty+dy*p.tx)<.86) return false;
    }
  }
  if (!other) return true;
  const opponent=rectangle(other);
  return [[p.tx,p.ty],[-p.ty,p.tx],[other.tx,other.ty],[-other.ty,other.tx]].some(([x,y])=>{
    const a=corners.map(v=>v.x*x+v.y*y),b=opponent.map(v=>v.x*x+v.y*y);
    return Math.min(...a)>=Math.max(...b) || Math.min(...b)>=Math.max(...a);
  });
}
