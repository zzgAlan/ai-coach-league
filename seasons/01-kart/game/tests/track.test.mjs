import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import RAPIER from '@dimforge/rapier2d-deterministic-compat';
import {createPhysics,initPhysics} from '../src/physics.mjs';
import {getTrack,tracks,insideRibbon,project,sample} from '../src/track.mjs';

function orient(a,b,c) {return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);}
function cross(a,b) {
  return orient(a.p,a.q,b.p)*orient(a.p,a.q,b.q)<=0 && orient(b.p,b.q,a.p)*orient(b.p,b.q,a.q)<=0;
}
function verifyRings(t) {
  const rings=[[],[],[],[],[]], n=t.ribbon.length;
  for(const [s,x,y,tx,ty,w,lx,ly,rx,ry] of t.ribbon) {
    [[x,y],[lx,ly],[lx-ty*.30,ly+tx*.30],[rx,ry],[rx+ty*.30,ry-tx*.30]].forEach((p,i)=>rings[i].push(p));
    assert.ok(Math.abs(Math.hypot(lx-rx,ly-ry)-w)<.000003,'净宽 '+s);
  }
  const segments=rings.flatMap((ring,loop)=>ring.map((p,i)=>{
    const q=ring[(i+1)%n];
    return {p,q,i,loop,minX:Math.min(p[0],q[0]),maxX:Math.max(p[0],q[0]),minY:Math.min(p[1],q[1]),maxY:Math.max(p[1],q[1])};
  })).sort((a,b)=>a.minX-b.minX);
  // Sweep x, excluding only neighboring segments that intentionally share a vertex.
  const active=[];
  for(const a of segments) {
    for(let j=active.length-1;j>=0;j--){
      const b=active[j];
      if(b.maxX<a.minX){active.splice(j,1);continue;}
      if(a.minY>b.maxY||b.minY>a.maxY) continue;
      if(a.loop===b.loop && [1,n-1].includes(Math.abs(a.i-b.i))) continue;
      assert.ok(!cross(a,b),t.id+' 赛道闭环相交');
    }
    active.push(a);
  }
  for(const [i,r] of t.ribbon.entries()) {
    for(const a of [-1.1,1.1]) for(const b of [-.71,.71]) {
      const x=r[1]+a*r[3]-b*r[4],y=r[2]+a*r[4]+b*r[3];
      assert.ok(insideRibbon(t,x,y,project(t,x,y,i-5,11).index),'居中车体越界');
    }
  }
}
test('baked ribbons and four wall loops are disjoint; centered full-size kart fits every station',()=>{
  for(const t of tracks) verifyRings(t);
  assert.deepEqual(tracks.map(t=>Math.min(...t.ribbon.map(r=>r[5]))),[6.6,6.6,2.88,7.8,9.6,9.6,7.8]);
  const width=tracks[2].narrow.clear_w_m;
  assert.ok(Math.abs(width-2*1.42-.04)<1e-8);
});


test('the widened two-exit championship layout matches the approved centreline, gates and physical walls',async()=>{
  const t=getTrack('grand-circuit');
  const geometry={center:t.ribbon.map(row=>row.slice(0,5)),gates:t.gate_list};
  const twoExitGeometry='0ed04a8e0973e4e6893cbf5798e6b0ca084dae68377647e027873680ea61e762';
  assert.equal(createHash('sha256').update(JSON.stringify(geometry)).digest('hex'),twoExitGeometry);
  const start=926.537270,end=1002.551066;
  assert.ok(t.ribbon.some(row=>row[0]===start) && t.ribbon.some(row=>row[0]===end));
  for(const [s,,,,,width] of t.ribbon) {
    if(s<852.488391 || s>1050) continue;
    const u=Math.max(0,Math.min(1,(s-start)/(end-start)));
    assert.ok(Math.abs(width-(12-2.4*u*u*(3-2*u)))<1e-6,'B exit width at '+s);
  }

  await initPhysics();
  const sim=createPhysics(t,[sample(t,0)]);
  const world=RAPIER.World.restoreSnapshot(sim.snapshot());
  try {
    world.step();
    // Measure clearance from each flank of a centred, aligned 1.42 m kart.
    for(const [station,clearance] of [[865,5.29],[start,5.29],[(start+end)/2,4.69],[end,4.09]]) {
      const p=sample(t,station);
      for(const side of [-1,1]) {
        const dx=-side*p.ty,dy=side*p.tx;
        const ray=new RAPIER.Ray({x:p.x+.71*dx,y:p.y+.71*dy},{x:dx,y:dy});
        const hit=world.castRay(ray,10,true);
        assert.ok(hit && Math.abs(hit.timeOfImpact-clearance)<.00005,'wall clearance at '+station);
      }
    }
  } finally {world.free();sim.free();}
});
