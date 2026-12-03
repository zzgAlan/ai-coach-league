export const db = level => 10 ** (level / 20);
export const clamp = (x, a=0, b=1) => Math.max(a, Math.min(b, x));
export const BUS_DB = {cars:-12,sfx:-14,crowd:-16,ambience:-22,pa:-18,commentary:-12,ceremony:-14,music:-20,ui:-22};
const group={cars:'cars',sfx:'cars',crowd:'crowd',ambience:'ambience',pa:'voice',commentary:'voice',ceremony:'ui',music:'ui',ui:'ui'};
const presets={
  track:[0,-4,-10,20000,20000], onboard:[0,-14,-20,20000,1500], aerial:[-16,-8,-6,2000,20000],
  reaction:[-10,0,-12,20000,20000], replay:[0,-10,-10,1200,20000], program:[-20,-12,-14,20000,20000]
};
export function gain(ctx, dest, level=1){const n=ctx.createGain();n.gain.value=level;n.connect(dest);return n}
export function filter(ctx, dest, type, hz, q=.707){const n=ctx.createBiquadFilter();n.type=type;n.frequency.value=hz;n.Q.value=q;n.connect(dest);return n}
export function curve(fn){return Float32Array.from({length:4097},(_,i)=>fn(i/2048-1))}
export function noise(ctx,seed,seconds=1){
  const b=ctx.createBuffer(1,Math.round(ctx.sampleRate*seconds),ctx.sampleRate),v=b.getChannelData(0);
  let x=seed||12345;for(let i=0;i<v.length;i++){x^=x<<13;x^=x>>>17;x^=x<<5;v[i]=(x>>>0)/2147483648-1}return b;
}
export function target(param,value,t,seconds=.03){if(Number.isFinite(value))param.setTargetAtTime(value,t,seconds)}
function reverb(ctx,dest,seconds,level,seed){
  const b=noise(ctx,seed,seconds),d=b.getChannelData(0);for(let i=0;i<d.length;i++)d[i]*=(1-i/d.length)**3;
  const n=ctx.createConvolver();n.buffer=b;n.connect(gain(ctx,dest,level));return n;
}
function paEffects(ctx, dest){
  const input=ctx.createGain(),sh=ctx.createWaveShaper();sh.curve=curve(x=>Math.tanh(1.6*x)/Math.tanh(1.6));
  const lo=filter(ctx,sh,'lowpass',5000);input.connect(filter(ctx,lo,'highpass',250));sh.connect(dest);
  for(const [delay,level] of [[.12,-8],[.26,-14]]){const n=ctx.createDelay(.4);n.delayTime.value=delay;sh.connect(n);n.connect(gain(ctx,dest,db(level)))}
  sh.connect(reverb(ctx,dest,2.2,.18,840));return input;
}
export function createMixer(ctx,opts={}){
  const output=gain(ctx,ctx.destination);
  const limit=ctx.createWaveShaper();limit.curve=curve(x=>.89*Math.tanh(x/.89));limit.connect(output);
  const comp=ctx.createDynamicsCompressor();Object.assign(comp.threshold,{value:-6});comp.knee.value=6;comp.ratio.value=12;comp.attack.value=.003;comp.release.value=.12;comp.connect(limit);
  const master=gain(ctx,comp),inputs={},busGain={},filters={};
  // Programme reference level, calibrated on an entire 40-heat show before limiting.
  const referenceGain=opts.programme?db(3.7):1;
  for(const k of Object.keys(BUS_DB)){
    const bus=gain(ctx,master,db(BUS_DB[k]));busGain[k]=bus;
    if(k==='cars'||k==='crowd')inputs[k]=filters[k]=filter(ctx,bus,'lowpass',20000);
    else inputs[k]=k==='pa'?paEffects(ctx,bus):bus;
  }
  const wet=gain(ctx,reverb(ctx,busGain.cars,1.25,.55,467),0);inputs.cars.connect(wet);
  let preset='track',settings={},muted=false;
  const duck={commentary:0,pa:0};
  function apply(t=ctx.currentTime,fade=.05){
    const [car,crowd,amb,carHz,crowdHz]=presets[preset]||presets.track;
    target(master.gain,muted?0:referenceGain*(settings.master??1),t,.012);
    target(filters.cars.frequency,carHz,t,.06);target(filters.crowd.frequency,crowdHz,t,.06);target(wet.gain,preset==='replay'?.4:0,t,.06);
    for(const k of Object.keys(inputs)){
      const predB=({cars:car,crowd,ambience:amb})[k]||0;
      const dip=(duck.commentary>0&&['crowd','ambience','music'].includes(k)?-5:0)+(duck.pa>0&&k==='crowd'?-4:0);
      target(busGain[k].gain,db(BUS_DB[k]+predB+dip)*(settings[group[k]]??1),t,fade);
    }
  }
  const voices=new Set(),budget=opts.mobile?14:24;
  function reserve(priority,release){
    if(voices.size>=budget){
      let quiet;for(const v of voices)if(!quiet||v.priority<quiet.priority)quiet=v;
      if(quiet.priority>priority)return null;
      voices.delete(quiet);quiet.release();
    }
    const v={priority,release};voices.add(v);return ()=>voices.delete(v);
  }
  return {ctx,inputs,master,busGain,reserve,budget,get voices(){return voices.size},get preset(){return preset},
    // Final mastering trim can lower a delivered programme while preserving the peak ceiling.
    setProgrammeTrim(level){output.gain.value=db(clamp(level,-18,0));},
    settings(s,m,t){settings=s;muted=m;apply(t)},setPreset(p,t){if(presets[p]&&p!==preset){preset=p;apply(t,.065)}},
    duck(k,delta,t){if(!(k in duck))return;duck[k]=Math.max(0,duck[k]+delta);apply(t,delta>0?.027:.13)},
    clear(){for(const v of [...voices])v.release();voices.clear()},dispose(){this.clear();master.disconnect();comp.disconnect();limit.disconnect();output.disconnect()}
  };
}
export function space(ctx,dest){
  const p=ctx.createPanner();p.panningModel='equalpower';p.distanceModel='inverse';p.refDistance=15;p.maxDistance=250;p.rolloffFactor=1;p.connect(dest);return p;
}
export function locate(node,p,t,smoothing=.025){
  if(!p)return;
  if(node.positionX){target(node.positionX,p.x,t,smoothing);target(node.positionY,p.y??0,t,smoothing);target(node.positionZ,p.z??0,t,smoothing)}
  else node.setPosition(p.x,p.y??0,p.z??0);
}
