// Read-only rear tyre traces. The same 90 previous physics ticks are sampled after seeking.
export const traceTicks = 90;
export function captureTyres(traces,tick,before,after) {
  while(traces.length && traces[0].tick<=tick-traceTicks) traces.shift();
  for(let i=0;i<after.length;i++) {
    const a=before[i],b=after[i];
    if(!a||!b||!(b.driftBlend>.1)||Math.abs(b.slipAngle)<.045||a.phase!==b.phase)continue;
    const dx=b.x-a.x,dy=b.y-a.y;
    if(dx*dx+dy*dy>1||dx*dx+dy*dy<.0001)continue;
    for(const side of [-.53,.53]){
      const rear=c=>[c.x-.66*Math.cos(c.heading)-side*Math.sin(c.heading),c.y-.66*Math.sin(c.heading)+side*Math.cos(c.heading)];
      traces.push({tick,a:rear(a),b:rear(b)});
    }
  }
}
