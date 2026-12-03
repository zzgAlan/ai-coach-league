import {clamp,curve,db,filter,gain,locate,noise,space,target} from './mixer.js';
export function doppler(car,listener,vx=0,vz=0){
  const dx=listener.x-car.x,dz=listener.z+car.y,dist=Math.hypot(dx,dz)||1;
  const radial=((car.vx||0)*dx-(car.vy||0)*dz-vx*dx-vz*dz)/dist;
  return clamp(343/(343-radial),.85,1.18);
}
export function createEngine(mixer,index){
  const {ctx}=mixer,sources=[],panner=space(ctx,mixer.inputs.cars),out=gain(ctx,panner,0);
  const exhaust=gain(ctx,out,.55), low=filter(ctx,exhaust,'lowpass',900,.9);
  const saturator=ctx.createWaveShaper();saturator.curve=curve(x=>Math.tanh(2.5*x));saturator.connect(low);
  function oscillator(type,dest,volume,f=50){const o=ctx.createOscillator();o.type=type;o.frequency.value=f;o.connect(gain(ctx,dest,volume));o.start();sources.push(o);return o}
  const fundamental=oscillator('sawtooth',saturator,1), harmonic=oscillator('square',saturator,db(-9)),sub=oscillator('sawtooth',saturator,db(-12));
  sub.detune.value=-7;
  const reverseGain=gain(ctx,saturator,0),reverse=oscillator('sine',reverseGain,db(-18));
  const rng=ctx.createBufferSource();rng.buffer=noise(ctx,610+index);rng.loop=true;rng.start();sources.push(rng);
  const burn=gain(ctx,saturator,db(-10)),band=filter(ctx,burn,'bandpass',250,1.2);rng.connect(band);
  const pulse=oscillator('sine',burn.gain,db(-10)*.6);
  function noiseLayer(type,hz,q){
    const level=gain(ctx,out,0),tone=filter(ctx,level,type,hz,q);rng.connect(tone);return {level:level.gain,tone};
  }
  const tyre=noiseLayer('bandpass',1200,4),rub=noiseLayer('bandpass',400,1.5),wind=noiseLayer('lowpass',600,.7);
  const slip=noiseLayer('highpass',900,.8),pop=noiseLayer('highpass',1500,.7),kerb=noiseLayer('lowpass',200,.7);
  const kerbAmp=gain(ctx,kerb.tone,.5);rng.disconnect(kerb.tone);rng.connect(kerbAmp);oscillator('square',kerbAmp.gain,.5,30);
  let lastPop=-500,nextPop=0,lastTick=-1,finishTick=null,dead=false;
  let free=mixer.reserve(80,dispose);if(!free)dispose();
  function dispose(){
    if(dead)return;dead=true;free?.();for(const n of sources){try{n.stop()}catch{}n.disconnect()}
    out.disconnect();panner.disconnect();
  }
  return {dispose,update(c,a,opts,t=ctx.currentTime){
    if(dead||!c)return;
    const {tick,listener,onboard,own,preset}=opts, v=Math.hypot(c.vx||0,c.vy||0);
    if(tick<lastTick){lastPop=-500;nextPop=0;finishTick=null}lastTick=tick;
    if(c.phase==='finished')finishTick??=tick;else finishTick=null;
    const tail=finishTick==null?1:clamp(1-(tick-finishTick)/240);
    const throttle=finishTick!=null?.2*tail:clamp(a?.throttle??0),brake=clamp(a?.brake??0);
    const backing=c.driveGear==='reverse',cap=opts.shortGear?27.5:32;
    const rpm=2800+(backing?v/3*3000:v/cap*11000)*tail;
    const pos={x:c.x,y:.5,z:-c.y},dx=listener.x-pos.x,dz=listener.z-pos.z,dist=Math.hypot(dx,dz)||1;
    const shift=preset==='track'?doppler(c,listener,opts.listenerVX,opts.listenerVZ):1;
    const hz=rpm/60*shift*(preset==='replay'?.6:1), filt=900+5200*throttle;
    for(const [o,f] of [[fundamental,hz],[harmonic,2*hz],[sub,hz*.5],[reverse,1.2*hz],[pulse,hz]])target(o.frequency,f,t,.03);
    target(reverseGain.gain,backing?1:0,t);target(band.frequency,3*hz,t);target(low.frequency,filt,t);
    target(exhaust.gain,(.55+.45*throttle)*(1-.08*brake),t);
    const level=onboard&&!own?db(clamp(-6-dist*.12,-18,-6)):1;
    target(out.gain,(c.phase==='recovering'?0:level)*tail,t);locate(panner,onboard?listener:pos,t);
    target(tyre.tone.frequency,Math.min(2400,1100+v*40),t);
    target(tyre.level,clamp((Math.abs(c.slipAngle||0)-.08)/.25)*clamp(v/20),t);
    target(rub.level,(c.driftBlend||0)*.7,t);target(wind.level,onboard&&own?(v/32)**2:0,t);
    target(slip.level,(c.slipstreamCharge??(c.slipstreamPhase==='charging'?.4:0))*.32,t);
    target(kerb.level,Math.abs(c.lateralM||0)>(opts.width??12)/2-.92?db(-12):0,t);
    if(tick!==lastPop&&tick>=nextPop&&v>15&&throttle<.001){
      lastPop=tick;const h=Math.imul(tick+index+123,2654435761)>>>0;nextPop=tick+4+(h%7);
      pop.level.setValueAtTime(db(-8),t);pop.level.exponentialRampToValueAtTime(.0001,t+.012);
    }
  }};
}
