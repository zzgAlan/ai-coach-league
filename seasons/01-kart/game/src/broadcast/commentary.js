// Short, fact-bound cues. A speaker can lose a cue to a higher-priority moment.
const scripts={
  start:['灯灭，两台车驶离发车格！','比赛开始，看第一段加速。'],
  'first-corner':['首弯就在前方，两车的距离还很近。'],
  battle:['两车咬得很紧，计时点的差距只有 {gap} 秒。','差距 {gap} 秒，后车保持着进攻距离。'],
  'side-by-side':['并排了！两车选择了不同的线路。'],
  'slip-charge':['{num} 号跟在车后，正在积攒尾流。'],
  'slip-boost':['{num} 号获得尾流助推，注意接下来的走线。','尾流开始发力，{num} 号在加速。'],
  overtake:['{num} 号完成超越！{where}{line}','位置交换，{num} 号来到前面。'],
  're-pass':['{num} 号反超回来！刚刚的领先再次易手。'],
  tier3:['{num} 号已经攒到了三档小喷。'],
  turbo:['{num} 号出弯释放小喷，继续加速。'],
  contact:['两车发生接触，看看出弯时的车速。'],
  'rear-end':['裁判判定 {num} 号追尾，断油半秒。'],
  'wall-heavy':['{num} 号撞上边墙。{where}'],
  spin:['{num} 号的车头偏离行驶方向。'],
  reset:['{num} 号开始复位。'],
  stall:['{num} 号暂时停在赛道上。'],
  'fastest-lap':['{num} 号刷新本场最快圈，{lap} 秒！'],
  record:['新的赛道纪录，{num} 号用时 {lap} 秒。'],
  'last-lap':['领先车进入最后一圈！'],
  'close-finish':['两车几乎同时冲线，精确差距 {delta} 秒！'],
  finish:['{num} 号冲线，用时 {time} 秒！','{num} 号完成三圈，时间计入本组对阵。'],
  timeout:['{num} 号到达时限，按赛事规则计时。'],
  forfeit:['{num} 号本场弃权，裁判已记录。'],
  fault:['裁判记录了 {num} 号的一次故障。'],
  'gap-trend':['这圈两车的差距变化了 {change} 秒。']
};
const format=(text,vars)=>text.replace(/\{(\w+)\}/g,(_,k)=>vars[k]??'');
function pick(seed){let h=0;for(const ch of String(seed))h=(Math.imul(h,31)+ch.charCodeAt(0))>>>0;return h;}
export function slotTeam(tl,teams,slot) {
  const base=tl?.heat?.slots?.[slot]??{},i=slot==='right'?1:0;
  return {...base,...(Array.isArray(teams)?teams[i]:teams?.[slot]??teams?.[base.teamId]),
    slot};
}
export function scriptCommentary(tl,moments,shots,{teams,seed=tl.heat.heatId}={}) {
  const candidates=[],lines=[],used=new Map();
  for(const m of moments) {
    const shot=shots.find(s=>s.kind!=='replay' && m.tick>=s.race.from && m.tick<s.race.from+(s.end-s.start)*60*s.race.rate+.00001);
    if(!shot || !scripts[m.type])continue;
    const start=shot.start+(m.tick-shot.race.from)/60/shot.race.rate;
    const team=slotTeam(tl,teams,m.slot??'left'),gap=tl.gapAt(m.tick);
    const vars={num:team.number??'—',gap:gap?.toFixed(2),lap:m.lapTime?.toFixed(3),time:(m.timeQ/6e7).toFixed(3),
      where:m.corner?'地点在'+m.corner+'。':'',line:m.line?'走的是'+m.line+'。':'',delta:m.delta?.toFixed(3),change:Math.abs(m.change??0).toFixed(2)};
    let variants=scripts[m.type];
    if(tl.slots.length===1&&m.type==='start')variants=['灯灭，计时开始！'];
    candidates.push({m,start,variants,vars,role:'解说'});
  }
  for(let t=600;t<tl.ticks-480;t+=600){
    if(moments.some(m=>m.priority>=3 && m.tick<=t+480 && (m.endTick??m.tick)>=t-80))continue;
    const shot=shots.find(s=>s.kind!=='replay'&&s.race.from<=t&&t<s.race.from+(s.end-s.start)*60);
    if(!shot)continue;
    const car=tl.carAt(t,0),team=slotTeam(tl,teams,car.slot),notes=team.notes??[];
    candidates.push({m:{id:'analysis-'+t,type:'analysis',tick:t,priority:0},
      start:shot.start+(t-shot.race.from)/60,role:'嘉宾',vars:{num:team.number,speed:(car.speed*3.6).toFixed(1)},
      variants:['看此刻的遥测，{num} 号车速是 {speed} 公里每小时。',...notes.map(n=>(team.short??team.name??team.displayName)+'的教练笔记里写道：“'+n+'”')]});
  }
  candidates.sort((a,b)=>a.start-b.start||b.m.priority-a.m.priority);
  let next=0;
  for(let i=0;i<candidates.length;i++){
    const c=candidates[i],start=Math.max(next,c.start);
    if(start>c.start+1.5)continue;
    if(candidates.some(o=>o.start>=start && o.start<start+2 && o.m.priority>c.m.priority))continue;
    const choices=c.variants.filter(v=>(used.get(v)??0)<2);
    if(!choices.length)continue;
    const template=choices[pick(seed+c.m.id)%choices.length],text=format(template,c.vars);
    used.set(template,(used.get(template)??0)+1);
    if(lines.length)lines.at(-1).end=Math.min(lines.at(-1).end,start);
    lines.push({tick:c.m.tick,start,end:start+4.5,ttl:4.5,role:c.role,speaker:c.role,text,template,priority:c.m.priority});
    next=start+3.5;
  }
  return lines;
}
