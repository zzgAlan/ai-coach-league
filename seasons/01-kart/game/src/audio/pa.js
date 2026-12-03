const phrases={
 welcome:'各位观众，欢迎来到', 'start-soon':'比赛即将开始，请回到座位',ready:'两位车手已经就位',lastlap:'最后一圈',
 fastest:'刷新本场最快圈',finish:'冲过终点',reset:'正在复位','heat-end':'本场比赛结束，感谢各位',
 'result-soon':'本组对阵结果即将公布',applause:'请为两位车手鼓掌'
};
export function announcement(type,{trackId,trackName,number}={}){
  if(!(type in phrases))return null;
  const id='pa-'+type;
  if(type==='welcome')return {text:phrases[type]+(trackName||''),ids:['pa-welcome','pa-track-'+trackId]};
  if(['fastest','finish','reset'].includes(type)&&number!=null){
    const digits=String(number).replace(/\D/g,'').padStart(2,'0'),ids=[...[...digits].map(d=>'pa-digit-'+d),'pa-hao',id];
    if(type==='reset')ids.unshift('pa-attention');
    return {text:(type==='reset'?'请注意，':'')+digits+' 号'+phrases[type],ids};
  }
  return {text:phrases[type],ids:[id]};
}
export async function playLine(bank,assets,line){
  const epoch=bank.epoch,clips=await Promise.all(line.ids.map(async id=>{const a=assets.get(id);return [a,await bank.load(a)]}));
  if(bank.epoch!==epoch||clips.some(([,b])=>!b))return;
  let index=0;
  const next=()=>{if(epoch!==bank.epoch||index>=clips.length)return;const [a,b]=clips[index++];bank.start(b,a,'pa',{priority:65,ended:next})};
  next();
}
