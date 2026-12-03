import {sample} from '../track.mjs';
import {createMixer,locate,target,gain} from './mixer.js';
import {createEngine,doppler} from './engine-synth.js';
import {sampleBank,commonAssets} from './samples.js';
import {audioSettings} from './settings.js';
import {ambience} from './ambience.js';
import {crowdMix,toWorld} from './crowd-audio.js';
import {announcement,playLine} from './pa.js';
import {sfxEvents} from './sfx.js';
import {crowdNameClips} from './crowd-names.js';

function point(p){
  if(Array.isArray(p)||ArrayBuffer.isView(p))return {x:p[0],y:p[1],z:p[2]};
  return p&&Number.isFinite(p.x)&&Number.isFinite(p.z)?p:null;
}
function perspective(frame){
  const shot=frame.shot||{},name=String(shot.cam||shot.rig||shot.id||frame.cameraName||frame.camera||'').toUpperCase();
  if(frame.replaySlow||shot.kind==='replay'||shot.race?.rate<1)return 'replay';
  if(frame.stage&&!['race','racing','live','replay','heat','clip','all'].includes(frame.stage))return 'program';
  if(/ONBOARD|车载/.test(name))return 'onboard';
  if(frame.venue?.cameras?.some(cam=>cam.id===shot.cam&&cam.type==='aerial') || /DRONE|OVERHEAD|正俯|双车斜俯/.test(name))return 'aerial';
  if(/REACTION|CROWD|COACH|PIT|TEAM/.test(name))return 'reaction';
  return 'track';
}
function actionAt(actions,i,slot){
  if(!actions)return {};
  if(typeof actions[0]==='number')return {throttle:actions[2+i*4]/1000,brake:actions[3+i*4]/1000};
  return actions[i]||actions[slot]||{};
}
const startingState=()=>({wall:{},green:false});
export function createRaceAudio(opts={}){
  let programmeTrim=0;
  let ctx,mixer,bank,engines=[],lastTick=null,lastEye=null,active=false,lastFrame={},trackId='',venue,closed=false,state=startingState(),utterance=null;
  const assets=new Map(commonAssets.map(a=>[a.id,a])),mobile=opts.mobile??globalThis.matchMedia?.('(pointer:coarse)')?.matches;
  const ui=audioSettings(opts,(values,muted)=>{if(closed)return;if(muted)stop();else ready();mixer?.settings(values,muted)});
  function ready(){
    if(closed||ui.muted)return;
    try{if(!ctx){const Audio=globalThis.AudioContext||globalThis.webkitAudioContext;if(!Audio)return;ctx=new Audio();mixer=createMixer(ctx,{mobile,programme:opts.programme});mixer.setProgrammeTrim(programmeTrim);bank=sampleBank(mixer,assets);mixer.settings(ui.values,false)}
      if(ctx.state==='suspended')ctx.resume().catch(()=>{});
    }catch{ /* Subtitles remain available when Web Audio is unavailable. */ }
  }
  globalThis.addEventListener?.('pointerdown',ready);globalThis.addEventListener?.('keydown',ready);
  function configure(options={}) {
    if (options.trackId !== trackId) reset();
    trackId = options.trackId || '';
    venue = options.venue;
  }
  const caption=text=>ui.caption(text);
  function play(id,bus,opt={}){
    if(!bank||ui.muted)return;
    const epoch=bank.epoch;
    return bank.play(id,bus,opt).then(h=>{if(!h&&opt.fallback&&bank.epoch===epoch)return bank.play(opt.fallback,bus,opt);return h});
  }
  function say(type,number){
    const line=announcement(type,{trackId:lastFrame.trackId||trackId,trackName:lastFrame.venue?.name||venue?.name||((lastFrame.trackId||trackId)==='grand-circuit'?'冠军环道':''),number});
    if(!line)return;caption('场内广播 · '+line.text);if(bank&&!ui.muted)playLine(bank,assets,line);
  }
  function tone(hz,seconds,delay=0){
    if(!ctx||ui.muted)return;const t=ctx.currentTime+delay,o=ctx.createOscillator(),g=gain(ctx,mixer.inputs.ceremony,0);o.connect(g);
    let ended=false,release;
    function end(){if(ended)return;ended=true;try{o.stop()}catch{}o.disconnect();g.disconnect();release?.()}
    release=mixer.reserve(98,end);if(!release){end();return}
    o.frequency.value=hz;g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.74,t+.007);g.gain.setValueAtTime(.74,t+seconds-.015);g.gain.linearRampToValueAtTime(0,t+seconds);
    o.onended=end;o.start(t);o.stop(t+seconds);
  }
  async function chant(call,position){
    caption('看台 · '+call.text);
    if(ui.muted||!bank||ui.values.crowd===0)return;
    const nameId=Object.hasOwn(crowdNameClips,call.name)?crowdNameClips[call.name]:null;
    if(call.name&&!nameId){
      const synth=globalThis.speechSynthesis,voice=synth?.getVoices().find(v=>v.localService&&/^zh/i.test(v.lang));
      if(voice&&!synth.speaking&&!synth.pending&&!utterance&&globalThis.SpeechSynthesisUtterance){
        const u=new SpeechSynthesisUtterance(call.text);u.voice=voice;u.lang=voice.lang;u.rate=1.09;
        u.volume=ui.values.master*ui.values.crowd;utterance=u;
        u.onend=u.onerror=()=>{if(utterance===u)utterance=null};synth.speak(u);return;
      }
    }
    const ids=nameId?[nameId,call.id]:[call.id],epoch=bank.epoch;
    const clips=await Promise.all(ids.map(async id=>[assets.get(id),await bank.load(assets.get(id))]));
    if(epoch!==bank.epoch||ui.muted)return;
    let time=ctx.currentTime;
    for(const [asset,clip] of clips){
      if(!clip)continue;
      bank.start(clip,asset,'crowd',{position,priority:54,time});time+=clip.duration+.045;
    }
  }
  function cue(type){
    switch(type){
      case 'countdown':tone(880,.15);caption('发车倒计时');break;
      case 'green':state.green=true;tone(1760,.45);play('crowd-roar-1','crowd',{priority:76});caption('灯灭 · 发车');break;
      case 'last-lap':{
        const a=assets.get('bell-lastlap'),epoch=bank?.epoch;
        if(bank&&!ui.muted)bank.load(a).then(b=>{if(!b||bank.epoch!==epoch)return;const now=ctx.currentTime;for(const delay of [0,.55,1.1])bank.start(b,a,'ceremony',{time:now+delay,priority:94})});
        say('lastlap');caption('最后一圈铃声');break;
      }
      case 'wipe':case 'replay':play('stinger-'+type,'ui',{priority:55});break;
      case 'victory':play('victory-fanfare','ceremony',{priority:98});play('crowd-applause-2','crowd',{priority:55});caption('胜利号角 · 掌声');break;
      case 'confetti':play('confetti-pop','ceremony',{priority:96});caption('庆祝礼炮');break;
      case 'toast':play('ui-toast','ui',{priority:42});break;
      default:say(type);break;
    }
  }
  function stop(){
    if(utterance){const u=utterance;globalThis.speechSynthesis?.cancel();u.onend?.();utterance=null}
    active=false;lastEye=null;bank?.clear();for(const e of engines)e?.dispose();engines=[];mixer?.clear();ui.clear();
  }
  function reset(){stop();lastTick=null;state=startingState()}
  function update(raw){
    if(closed||!raw)return;
    const f={...raw,tick:Math.max(0,Math.floor(raw.tick||0)),trackId:raw.trackId||trackId,venue:raw.venue||venue};lastFrame=f;
    if(f.playing===false){if(active)stop();lastTick=f.tick;return}
    if(lastTick!=null&&(f.tick<lastTick||f.tick-lastTick>90))reset();
    const prior=lastTick??f.tick-1;active=true;
    if(lastTick==null&&f.tick>0){
      for(const e of f.events||[]){if(e.tick>=f.tick)break;
        if(e.type==='wall-contact-begin'||e.type==='wall-contact-end')state.wall[e.slot]=e.type==='wall-contact-begin';
        if(e.type==='lap'&&e.payload?.lap===2)state.lastLap=true;
      }
      state.fastest=(f.moments||[]).filter(m=>m.tick<f.tick&&m.type==='fastest-lap').length;
    }
    const preset=perspective(f),slot=f.shot?.subject?.slot,focus=slot==='right'?1:slot==='left'?0:f.focus||0;
    if(bank&&!ui.muted){
      const cars=f.cars||[],c=cars[focus]||cars[0]||{};
      const camera=f.camera||f.shot?.camera,eye=point(camera?.position)||point(f.cameraPosition)||{x:c.x||0,y:4,z:-(c.y||0)};
      const aim=point(camera?.target)||point(f.cameraTarget);
      let front;
      if(aim){front=[aim.x-eye.x,aim.y-eye.y,aim.z-eye.z]}
      else if(camera?.matrixWorld){const m=camera.matrixWorld.elements;front=[-m[8],-m[9],-m[10]]}
      else front=[Math.cos(c.heading||0),-.09,-Math.sin(c.heading||0)];
      const t=ctx.currentTime,listener=ctx.listener,length=Math.hypot(...front)||1;
      locate(listener,eye,t,.018);
      if(listener.forwardX){for(const [i,axis] of ['X','Y','Z'].entries())target(listener['forward'+axis],front[i]/length,t,.018)}
      else listener.setOrientation(...front.map(v=>v/length),0,1,0);
      const was=mixer.preset;mixer.setPreset(preset,t);if(preset==='replay'&&was!=='replay')cue('replay');
      const dt=(f.tick-prior)/60, smooth=lastEye&&dt>0&&dt<.15&&preset===was&&Math.hypot(eye.x-lastEye.x,eye.z-lastEye.z)<8;
      const vx=smooth?(eye.x-lastEye.x)/dt:0,vz=smooth?(eye.z-lastEye.z)/dt:0;
      lastEye={...eye};
      f.audioDoppler=cars.map(car=>preset==='track'?doppler(car,eye,vx,vz):1);
      cars.forEach((car,i)=>{
        const s=car.slot??(i?'right':'left'),a=actionAt(f.actions,i,s),team=Array.isArray(f.teams)?f.teams[i]:f.teams?.[s];
        engines[i]??=createEngine(mixer,i);
        engines[i].update(car,a,{tick:f.tick,own:i===focus,onboard:preset==='onboard',listener:eye,listenerVX:vx,listenerVZ:vz,preset,
          width:f.track?.ribbon&&Number.isFinite(car.s)?sample(f.track,car.s).width:undefined,shortGear:(car.loadout||team?.loadout)?.gear==='short'},t);
        bank.layer('flame/'+i,'boost-flame-loop','sfx',car.miniBoostPhase==='boost'?.72:0,{position:toWorld(car),offset:f.tick/60,priority:49,rate:f.audioDoppler[i]});
        bank.layer('scrape/'+i,'scrape-loop','sfx',state.wall[s]?Math.min(1,Math.hypot(car.vx,car.vy)/28):0,{position:toWorld(car),offset:f.tick/60,priority:48,rate:f.audioDoppler[i]});
      });
      while(engines.length>cars.length)engines.pop()?.dispose();
      crowdMix(bank,f,eye,mobile);ambience(bank,f,eye,prior);
      bank.layer('program/music',/result|victory|final/i.test(f.stage||'')?'music-results':'music-intro','music',preset==='program'?1:0,{priority:25,offset:f.tick/60});
    }
    if(preset!=='program')sfxEvents(f,prior,{play,cue,caption,say,chant},state);
    state.stage=f.stage;state.elapsed=f.elapsed;lastTick=f.tick;
  }
  async function voice(url){
    if(!url||ui.muted||!bank)return;const a={url},epoch=bank.epoch,b=await bank.load(a);
    if(b&&epoch===bank.epoch)bank.start(b,a,'commentary',{priority:88});
  }
  function speak(text,localVoice){
    if(!localVoice?.localService||ui.muted||!globalThis.speechSynthesis||!text||utterance)return;
    const u=new SpeechSynthesisUtterance(text);u.voice=localVoice;u.lang=localVoice.lang;
    u.volume=ui.values.master*ui.values.voice;utterance=u;let ducked=false;
    u.onstart=()=>{if(utterance!==u)return;ducked=true;mixer?.duck('commentary',1)};
    u.onend=u.onerror=()=>{if(ducked){ducked=false;mixer?.duck('commentary',-1)}if(utterance===u)utterance=null};
    globalThis.speechSynthesis.speak(u);
  }
  function dispose(){closed=true;reset();ui.dispose();globalThis.removeEventListener?.('pointerdown',ready);globalThis.removeEventListener?.('keydown',ready);mixer?.dispose();ctx?.close()?.catch(()=>{})}
  function setProgrammeTrim(level){programmeTrim=opts.programme&&Number.isFinite(level)?level:0;mixer?.setProgrammeTrim(programmeTrim);}
  return {ready,update,configure,cue,voice,speak,stop,reset,dispose,setProgrammeTrim,get muted(){return ui.muted}};
}
