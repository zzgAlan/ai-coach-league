import {toWorld,crowdPosition} from './crowd-audio.js';
import {sample} from '../track.mjs';
import {standPlan} from '../venue/crowd-calls.js';
// Extract only the current tick interval from chronological event tapes.
export function interval(list,from,to){
  if(!list?.length||from>=to)return [];
  let lo=0,hi=list.length;
  while(lo<hi){const mid=(lo+hi)>>1;if(list[mid].tick<=from)lo=mid+1;else hi=mid}
  const result=[];for(let i=lo;i<list.length&&list[i].tick<=to;i++)result.push(list[i]);return result;
}
export function sfxEvents(f,prior,api,state){
  const {play,cue,caption,say}=api, events=interval(f.events,prior,f.tick),moments=interval(f.moments,prior,f.tick);
  const done=new Set(),derived=f.moments?.length>0;
  function dispatch(kind,e){
    const slot=e.slot??'pair',i=slot==='right'||slot===1?1:0,c=f.cars?.[i]||{},p=e.payload||e;
    const key=[kind,e.tick,slot].join('/');if(done.has(key))return;done.add(key);
    const pos=toWorld(c),tick=e.tick,k=(tick%2)+1,team=(Array.isArray(f.teams)?f.teams[i]:f.teams?.[slot])||{};
    const num=team.number??c.number??(i?21:7);
    const effect=(id,opts={})=>play(id,'sfx',{position:pos,priority:60,...opts,rate:(opts.rate||1)*(f.audioDoppler?.[i]||1)});
    const crowd=(id,fan=false)=>play(id,'crowd',{position:crowdPosition(f,e,fan),priority:45});
    switch(kind){
      case 'start':if(!state.green)cue('green');break;
      case 'tier':effect('chime-tier',{rate:([1,1,1.33484,1.7818])[p.tier||1]});break;
      case 'turbo':effect('boost-release',{rate:[1,1,1.12,1.25][p.tier||1]});caption('小喷释放');break;
      case 'slip-boost':effect('slip-whoosh');caption('尾流助推');break;
      case 'wall-heavy':effect('impact-wall-heavy');effect('tyrewall-boing');crowd('crowd-gasp-'+k);crowd('crowd-sigh-'+k,true);caption('重撞墙');break;
      case 'wall-mid':effect('impact-wall-mid');crowd('crowd-gasp-'+k);caption('撞墙');break;
      case 'wall-light':caption('擦墙');break;
      case 'contact':effect('contact-clack');effect('contact-thump',{volume:.7});crowd('crowd-gasp-'+k);caption('车车接触');break;
      case 'rear-end':effect('contact-thump');caption('追尾');break;
      case 'reset':effect('radio-beep');effect('whistle');crowd('crowd-sigh-'+k,true);say('reset',num);caption('复位哨音');break;
      case 'reset-land':effect('reset-thunk');break;
      case 'overtake':case 're-pass':crowd('crowd-cheer-'+(tick%3+1));caption('观众欢呼');break;
      case 'side-by-side':case 'battle':if((state.lastChant??-600)+300<tick){
        state.lastChant=tick;
        crowd(tick%2?'crowd-whistle':'crowd-drum');
      }break;
      case 'fastest-lap':if((state.fastest||0)<2){state.fastest=(state.fastest||0)+1;say('fastest',num)}break;
      case 'last-lap':if(!state.lastLap){state.lastLap=true;cue('last-lap')}break;
      case 'finish':play('flag-wave','ceremony',{priority:95});play('airhorn-finish','ceremony',{priority:95});
        crowd('crowd-roar-'+k);crowd('crowd-applause-'+k);say('finish',num);caption('方格旗 · 冲线气笛');break;
    }
  }
  for(const e of events){
    const p=e.payload||{},c=f.cars?.[e.slot==='right'?1:0]||{};
    switch(e.type){
      case 'mini-boost-tier':dispatch('tier',e);break;
      case 'mini-boost-phase':if(p.to==='boost')dispatch('turbo',e);break;
      case 'slipstream-phase':if(p.to==='boost')dispatch('slip-boost',e);break;
      case 'wall-contact-begin':{
        state.wall[e.slot]=true;if(!derived){const q=f.track?.ribbon&&sample(f.track,c.s||0),vn=q?Math.abs(-q.ty*c.vx+q.tx*c.vy):0;
          dispatch(vn>=3?'wall-heavy':vn>=1.5?'wall-mid':'wall-light',e)}break;
      }
      case 'wall-contact-end':state.wall[e.slot]=false;break;
      case 'car-contact-begin':if(!derived)dispatch('contact',e);break;
      case 'impact':if(p.rearEndStart&&p.role==='rammer')dispatch('rear-end',e);break;
      case 'reset-request':dispatch('reset',e);break;
      case 'reset-land':case 'finish':dispatch(e.type,e);break;
      case 'lap':if(p.lap===2)dispatch('last-lap',e);break;
    }
  }
  for(const m of moments){if(m.type==='wall-light'&&m.normal>=1.5)dispatch('wall-mid',m);
    else if(m.type==='turbo'&&events.some(e=>e.type==='mini-boost-phase'&&e.tick===m.tick&&e.slot===m.slot))continue;
    else if(m.type==='tier3')dispatch('tier',{...m,payload:{tier:3}});
    else dispatch(m.type,m);
  }
  const call=standPlan(f).callAt(f.tick);
  if(call&&prior<call.start&&!f.settledResult){
    api.chant(call,crowdPosition(f,{slot:call.team},true));
  }
}
