import manifest from './audio-assets.json';
import {gain,locate,space,target} from './mixer.js';

export const commonAssets = manifest.assets.map(asset => ({
  ...asset,
  url: import.meta.env.BASE_URL + 'audio/' + asset.url,
}));
export function sampleBank(mixer,assets){
  const {ctx}=mixer,cache=new Map(),active=new Set(),loops=new Map();
  let epoch=0;
  async function load(a){
    if(!a?.url)return null;
    if(!cache.has(a.url))cache.set(a.url,(async()=>{
      try{const res=await fetch(a.url);if(!res.ok)return null;return await ctx.decodeAudioData(await res.arrayBuffer())}catch{return null}
    })());return cache.get(a.url);
  }
  function start(buffer,meta,bus,opt={}){
    const t=opt.time??ctx.currentTime,node=ctx.createBufferSource();
    const pos=opt.position?space(ctx,mixer.inputs[bus]):null,level=gain(ctx,pos||mixer.inputs[bus],opt.loop?0:opt.volume??1);
    if(pos)locate(pos,opt.position,t);
    node.buffer=buffer;node.connect(level);node.playbackRate.value=opt.rate||1;
    node.loop=!!opt.loop;node.loopStart=meta.loopStart||0;node.loopEnd=Math.min(buffer.duration,meta.loopEnd||buffer.duration);
    let done=false,free=null,ducked=false,stopped=false;
    function finish(){
      if(done)return;done=true;free?.();active.delete(handle);
      if(ducked)mixer.duck(bus,-1);node.disconnect();level.disconnect();pos?.disconnect();if(!stopped)opt.ended?.();
    }
    function stop(){if(done)return;stopped=true;try{node.stop()}catch{}finish()}
    const handle={stop,update(volume,p,rate){target(level.gain,volume,ctx.currentTime,.065);if(rate)target(node.playbackRate,rate,ctx.currentTime,.05);if(p&&pos)locate(pos,p,ctx.currentTime)},
      fadeOut(){if(done)return;const now=ctx.currentTime;target(level.gain,0,now,.055);try{node.stop(now+.3)}catch{}},get done(){return done}};
    free=mixer.reserve(opt.priority??40,stop);if(!free){stop();return null}
    if(bus==='pa'||bus==='commentary'){ducked=true;mixer.duck(bus,1,t)}
    node.onended=finish;active.add(handle);
    const width=node.loopEnd-node.loopStart,offset=node.loop&&width>0?node.loopStart+(opt.offset||0)%width:0;
    node.start(Math.max(t,ctx.currentTime),offset);
    if(opt.loop)handle.update(opt.volume??1,opt.position);
    return handle;
  }
  async function play(id,bus,opt={}){
    const seq=epoch,a=assets.get(id),buffer=await load(a);
    if(seq!==epoch||!buffer)return null;return start(buffer,a,bus,opt);
  }
  function layer(key,id,bus,volume,opt={}){
    let entry=loops.get(key);
    if(volume<=.0001||entry&&entry.id!==id){entry?.voice?.fadeOut();loops.delete(key);entry=null}
    if(volume<=.0001)return;
    if(entry&&!entry.voice?.done){entry.volume=volume;entry.position=opt.position;entry.rate=opt.rate;entry.voice?.update(volume,opt.position,opt.rate);return}
    entry={id,volume,position:opt.position,rate:opt.rate,voice:null};loops.set(key,entry);const a=assets.get(id);
    load(a).then(b=>{if(loops.get(key)!==entry||!b)return;entry.voice=start(b,a,bus,{...opt,volume:entry.volume,position:entry.position,rate:entry.rate,loop:true});if(!entry.voice)loops.delete(key)});
  }
  function sweep(keys,prefix){for(const [key,v] of loops)if(key.startsWith(prefix)&&!keys.has(key)){v.voice?.fadeOut();loops.delete(key)}}
  function clear(){epoch++;loops.clear();for(const n of [...active])n.stop()}
  return {load,play,start,layer,sweep,clear,get epoch(){return epoch}};
}
