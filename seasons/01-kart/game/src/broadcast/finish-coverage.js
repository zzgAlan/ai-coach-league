// Judge timeQ is in millionths of a simulation tick, including the fraction
// at which the kart crossed the finish line.
export function planFinishCoverage(track, events, crossingField) {
  const finishes=events.filter(event=>event.type==='finish').map(event=>({
    slot:event.slot==='right'?1:0,
    tick:event.payload?.timeQ==null?event.tick+1:event.payload.timeQ/1e6,
  })).sort((a,b)=>a.tick-b.tick);
  if(!finishes.length)return null;
  const first=finishes[0],other=1-first.slot;
  const trailing=crossingField[other];
  if(!trailing)return null;
  const remaining=Math.max(0,(Math.round(track.length*3000)-trailing.progressMm)/1000);
  const speed=trailing.speed??Math.hypot(trailing.vx,trailing.vy);
  // Make this choice once, from the field at the first crossing. A replay
  // makes the same cut even when the next finisher is already in its tape.
  const close=trailing.phase==='racing'&&!trailing.wrongWay&&remaining<=60&&remaining<=speed*4;
  const otherTick=finishes[1]?.tick??Infinity;
  return {slot:first.slot,other,firstTick:first.tick,otherTick,tied:first.tick===otherTick,close};
}

export function finishCoverageAt(plan, cars, shownTick, humanSlot=-1) {
  if(!plan||shownTick<plan.firstTick)return null;
  const {slot,other,firstTick,otherTick,close}=plan;
  const otherFinished=shownTick>=otherTick;
  if(humanSlot===other&&!otherFinished&&!['timeout','forfeit'].includes(cars[other]?.phase))return null;
  const elapsed=(shownTick-firstTick)/60;
  const stillRacing=!otherFinished&&!['finished','timeout','forfeit'].includes(cars[other]?.phase);
  const chase=stillRacing&&elapsed>=(close?4:1.5);
  return {mode:chase?'chase':'line',slot,other,elapsed};
}
