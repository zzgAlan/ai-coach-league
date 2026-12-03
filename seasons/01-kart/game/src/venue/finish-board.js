const statusText={FINISHED:'完赛',FORFEIT:'弃权',TIMEOUT:'超时'};
const label=(team,i)=>String(team?.number??(i?21:7)).padStart(2,'0')+' 号 '+(team?.short||team?.displayName||team?.name||'车手');

// All times here come from the judge. A final lap record must never become a finishing margin.
export function settledBoard(result,teams){
  if(!result)return null;
  const rows=['left','right'].filter(slot=>result[slot]).map((slot,i)=>{
    const {status,finishTimeQ}=result[slot];
    return {slot,label:label(teams[i],i),time:finishTimeQ==null?null:finishTimeQ/6e7,status:statusText[status]||status};
  });
  const winner=rows.find(r=>r.slot===result.winner);
  if(winner)rows.sort((a,b)=>Number(b===winner)-Number(a===winner));
  const both=rows.length===2&&rows.every(r=>r.time!=null);
  const gap=both?Math.abs(result.left.finishTimeQ-result.right.finishTimeQ)/6e7:null;
  let headline=winner?'本场胜者 · '+winner.label:result.reason==='double-forfeit'?'双方弃权':'本场平局';
  if(rows.length===1)headline=rows[0].status+' · '+rows[0].label;
  const detail=both?'完赛差 '+gap.toFixed(3)+' s':rows.map(r=>r.label+' '+r.status).join(' · ');
  return {headline,detail,rows,gap};
}

export function chaseClock({tick,cars,finishTicks=[],settledResult}){
  if(cars.length!==2)return '';
  const finishes=cars.map((c,i)=>finishTicks[i]??(c.finishTimeQ==null?null:c.finishTimeQ/1e6))
    .filter(t=>Number.isFinite(t)&&t<=tick).sort((a,b)=>a-b);
  if(finishes.length===2)return '完赛差　+'+((finishes[1]-finishes[0])/60).toFixed(3)+' s';
  if(settledResult||finishes.length===0)return '';
  return '追击计时　+'+((tick-finishes[0])/60).toFixed(3)+' s';
}
