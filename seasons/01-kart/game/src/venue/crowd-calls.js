import {seed} from './layout.js';
import {crowdChantEndings} from '../audio/crowd-names.js';

const chants=Object.entries(crowdChantEndings);
const reactions={
  pass:['过了，漂亮！','这一下真果断！','好机会，抓住了！','这次超车我看清了！'],
  chase:['跟住，还有机会！','稳住，下一弯再来！','咬住前车！','还有得追！'],
  impact:['稳住方向！','慢一点也没事！','找回节奏！','别急，接着跑！'],
  boost:['这脚小喷漂亮！','出弯好快！','这一下有劲！','小喷接上了！'],
  last:['最后一圈啦！','坚持到终点！','最后一圈，加把劲！','就看这一圈了！'],
  lap:['这圈跑得好！','好圈速！','这圈够快！','这圈漂亮！'],
  finish:['冲线啦！','跑完了，漂亮！','给你鼓掌！','好比赛！'],
  stand:['这边都在看！','听见我们了吗？','看台等你回来！','下一圈再给你喊！','这边在挥旗！','掌声跟上！'],
};
function shuffled(items,random){
  const bag=[...items];for(let i=bag.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[bag[i],bag[j]]=[bag[j],bag[i]];}
  return bag;
}
const teamName=t=>String(t?.displayName||t?.name||t?.short||t?.teamId||'').trim();
let previousKey,previousPlan;
export function standPlan(frame){
  const teams=frame.slotTeams||frame.teams||[], names=Array.isArray(teams)?teams.map(teamName):[teamName(teams.left),teamName(teams.right)];
  const key=JSON.stringify([frame.seed??0,frame.trackId||frame.track?.id||'',names]);
  if(previousKey===key)return previousPlan;
  const random=seed(key), deck=shuffled(chants,random), first=random()<.5?0:1;
  const offset=90+Math.floor(random()*85), unnamed=1+Math.floor(random()*3);
  const bags=Object.fromEntries(Object.entries(reactions).map(([id,rows])=>[id,shuffled(rows,random)]));
  const pair=[first,1-first,1-first,first];
  let cachedSlot,cachedCall;
  function forSlot(slot){
    if(slot<0)return null;
    const phase=slot%4;
    const team=names.length<2?0:(pair[phase]+Math.floor(slot/4))%2;
    const start=offset+slot*540+Math.floor(seed(key+'/time/'+slot)()*45);
    const [id,tail]=deck[(slot+Math.floor(slot/8)*2)%deck.length];
    const name=phase===unnamed?'':names[team]||'';
    return {slot,start,team,id,tail,name,text:name?name+'，'+tail:tail};
  }
  function callAt(tick){
    const slot=Math.floor((tick-offset)/540);
    if(slot<0)return null;
    if(slot!==cachedSlot){cachedSlot=slot;cachedCall=forSlot(slot);}
    return tick<cachedCall.start?forSlot(slot-1):cachedCall;
  }
  function reaction(moment,support,ordinal,voice=0){
    const actor=moment?.slot==='left'||moment?.slot===0?0:moment?.slot==='right'||moment?.slot===1?1:null;
    let group='stand';
    switch(moment?.type){
      case 'overtake':case 're-pass':group=support<2&&actor!==null&&support!==actor?'chase':'pass';break;
      case 'contact':case 'reset':case 'wall-heavy':group='impact';break;
      case 'tier3':case 'turbo':group='boost';break;
      case 'last-lap':group='last';break;
      case 'fastest-lap':group='lap';break;
      case 'finish':group='finish';break;
    }
    if(actor!==null&&support<2&&actor!==support&&group!=='chase'&&moment?.type!=='contact')group='stand';
    const lines=bags[group],line=lines[(ordinal+voice)%lines.length],name=names[support];
    return name&&(ordinal+voice)%3!==2?name+'，'+line:line;
  }
  previousKey=key;previousPlan={key,callAt,reaction};return previousPlan;
}

const reactionEvents=new Set(['overtake','re-pass','finish','last-lap','wall-heavy','reset','fastest-lap','tier3','contact']);
// A scrape or a tight duel can generate several moments within one spoken line.
export function standMoment(moments,tick){
  let last=moments.length;
  while(last>0&&moments[last-1].tick>tick)last--;
  let first=last;
  while(first>0&&moments[first-1].tick>tick-264)first--;
  let choice=null,priority=0;
  const previous=new Map();
  for(let i=first;i<last;i++){
    const m=moments[i];if(!reactionEvents.has(m.type))continue;
    const key=m.type+'/'+m.slot,prior=previous.get(key);
    previous.set(key,m.tick);
    if(m.tick<=tick-132||(prior!==undefined&&m.tick-prior<132))continue;
    const rank=m.type==='finish'?3:m.type==='last-lap'||m.type==='overtake'?2:1;
    if(rank>priority){choice=m;priority=rank;}
  }
  return choice;
}
