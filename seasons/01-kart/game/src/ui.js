import { standardTiers, driftkitTiers, maxMiniBoostMultiplier } from './boost-mechanics.mjs';
import { getTrack, tracks } from './track.mjs';
import { practiceId, practiceCourse, exportLocalHeat } from './practice-course.mjs';
import { createScene, drawMap, views } from './ui-scene.js';
import {seasonAppearance,populateAppearances} from './season-art.js';
import { listHeats, saveHeat } from './ui-storage.js';
import { captureTyres, traceTicks } from './ui-skids.js';
import { humanSteering, tierNames, cutReason } from './ui-driving.js';
import {buildTimeline,timelinePlayer} from './broadcast/timeline.js';
import {loadVenue} from './venue/venue-loader.js';
import {detectMoments} from './broadcast/moments.js';
import {planShots} from './broadcast/director.js';
import {createRigs} from './broadcast/rigs.js';
import {createLiveDirector,createLiveMoments} from './broadcast/live.js';
import {scriptCommentary} from './broadcast/commentary.js';
import {createGraphics} from './broadcast/graphics.js';
import {createRaceAudio} from './audio/index.js';
import {winningSlot,heatVerdict,finishBeat,victoryDuration,confettiTimes} from './broadcast/victory.js';
import {planFinishCoverage,finishCoverageAt} from './broadcast/finish-coverage.js';
const $=id=>document.getElementById(id), side=['left','right'];
const returnLabel='返回挑战大厅';
const query=new URLSearchParams(location.search);
const trackInfo={
  [practiceId]:['04A','A EXIT PRACTICE','A 弯出弯后延缓收窄。用同一套车练习松漂、回正和准备下一弯。'],
  'long-loop':['01','LONG LOOP','在长直道积累速度，利用外侧超车区争夺领先。'],
  switchbacks:['02','SWITCHBACKS','连续变向考验入弯节奏，后半圈留有并排争位的空间。'],
  'braking-funnel':['03','BRAKING FUNNEL','从宽弯并排入场，在 2.88 米窄口前决定先后顺序。'],
  'grand-circuit':['04','GRAND CIRCUIT','首季正赛赛道。11 个弯串起两段长直道，在重刹、漂移与尾流超车之间选择线路。'],
  'drift-school':['05','DRIFT SCHOOL','左右发卡连续相接，练习掌握起漂位置、蓄力档位和出弯给油。'],
  'speed-ring':['06','SPEED RING','长直道后接重刹弯，练习判断跟车距离与刹车点。'],
  'tech-esses':['07','TECH ESSES','九个连续弯考验转向衔接，在窄路上比较抓地和漂移线路。']
};
let track=getTrack('grand-circuit'), scene, phase='home', serial=0, session, player, human=0, ids=[0,1], names=[], humanSpec;
let homeTrack=track, spectatorSwapped=false;
let focus=0, camera=2, intro=0, countdown=0, paused=false, replayRunning=false, seekBusy=false, currentHeat, cachedHeat, activeFault='';
let activeSeed, activeRoad='';
let latest=[],previous=[],last=0,retained=0,resetPointer=null;
let orbit=defaultOrbit(),savedView=2,pausedBeforeLoad=false;
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
const touch=matchMedia('(pointer: coarse)').matches||navigator.maxTouchPoints>0;
const tyreTraces=[];
let steerPointer=null, touchSteer=0, autoThrottle=touch;
const autoSetting='kart-drift-v3-auto-'+(touch?'touch':'keyboard');
try{const pref=localStorage.getItem(autoSetting);if(pref!==null)autoThrottle=pref==='on';}catch{}
const pointers=new Map(), keys=new Set(), gestures=new Map();
const keyMap={ArrowLeft:'left',KeyA:'left',ArrowRight:'right',KeyD:'right',ArrowUp:'throttle',KeyW:'throttle',ArrowDown:'brake',KeyS:'brake',ShiftLeft:'drift',ShiftRight:'drift',Space:'fine'};
const labelsByPhase={grid:'待过发车线',racing:'比赛中',recovering:'复位中',finished:'已冲线',timeout:'到时',forfeit:'弃权'};
const audio=createRaceAudio({button:$('sound'),settingsParent:$('sound').parentElement,captionParent:$('viewport')});
const tvLayer=document.createElement('div');tvLayer.className='race-telecast';tvLayer.hidden=true;$('viewport').append(tvLayer);
let spokenId='',liveFinishPoses=[],liveMoments=[],liveEventCount=0,timeline,venue,moments=[],edit,rigs,graphics,liveDirector,replayAbort,slotTeams=[],finishHold=0,toastTimer;
const reviewEdits=new Map();
let finishDelay=0,collectMoments;
let firstFinishField,liveFinishSequence;
const quality=()=> $('venueQuality').value;
function defaultOrbit(){return {yaw:-.9,pitch:.43,dist:6};}
const skinSelectors=['challengerSkin','opponentSkin'].map(id=>document.getElementById(id));
for(const select of skinSelectors)if(select)populateAppearances(select);
function setupPresentation(slots,skins={}) {
  slotTeams=side.filter(k=>slots[k]).map((k,i)=>{
    const entry=slots[k],official=seasonAppearance(entry.teamId);
    const appearance=official?.number===entry.number?official:seasonAppearance(skins?.[k]);
    return appearance ? {...entry,...appearance} : {...entry,short:entry.displayName||entry.teamId,
      name:entry.displayName||entry.teamId,color:ids[i]===1?'#387dce':'#e15a44'};
  });
  names=side.filter(k=>slots[k]).map((k,i)=>(slots[k].controller==='human'?'你':'AI')+' · '+String(slotTeams[i].number??'').padStart(2,'0')+' '+slotTeams[i].name);

  venue=loadVenue(track);
  collectMoments=human>=0?createLiveMoments():null;
  $('lockSlot').replaceChildren(new Option('自动',''),...slotTeams.map((team,i)=>
    new Option(String(team.number??i+1).padStart(2,'0')+' 号 · '+team.short,side[i])));

  const menu=$('camera');for(const opt of Array.from(menu.options).slice(7))opt.remove();
  if(timeline)for(const [i,c] of (venue?.cameras||[]).entries())menu.add(new Option(c.id+(c.role?' · '+c.role.split(' · ')[0]:''),String(i+7)));
  scene.setTrack(track,{venue,quality:quality(),teams:slotTeams});
  audio.configure({trackId:track.id,track,venue});
  if(timeline){
    moments=detectMoments(timeline,track,venue);
    edit=planShots(timeline,moments,venue,{mode:'review',seed:currentHeat.seed});
    reviewEdits.set(null,edit);
    rigs=createRigs(venue,track,timeline,{aspect:$('viewport').clientWidth/$('viewport').clientHeight,reducedMotion:reduced});
    const lines=scriptCommentary(timeline,moments,edit.shots,{teams:slotTeams,seed:currentHeat.seed});
    graphics=createGraphics(tvLayer,{timeline,venue,teams:slotTeams,moments,lines,mode:'review'});
  }else if(human<0){
    liveDirector=createLiveDirector(track,venue,{seed:activeSeed,aspect:$('viewport').clientWidth/$('viewport').clientHeight,reducedMotion:reduced});
    graphics=createGraphics(tvLayer,{track,venue,teams:slotTeams,mode:'live'});
    captureLive();
  }
}
function liveActions(){
  const a=race()?.actions.at(-1);
  return latest.map((_,i)=>({slot:side[i],steer:(a?.[1+i*4]??0)/1000,throttle:(a?.[2+i*4]??0)/1000,
    brake:(a?.[3+i*4]??0)/1000,drift:Boolean(a?.[4+i*4]&1)}));
}
function captureLive(){
  if(player)return;
  const events=race().events;
  const from=liveEventCount;
  while(liveEventCount<events.length){
    const e=events[liveEventCount++],i=e.slot==='right'?1:0;
    if(e.type==='finish'&&!liveFinishPoses[i]){
      liveFinishPoses[i]=previous[i]||latest[i];
      firstFinishField??=previous;
      liveFinishSequence=planFinishCoverage(track,events,firstFinishField);
    }
  }
  if(liveDirector){
    liveDirector.push({tick:race().tick,cars:latest,actions:liveActions(),events});
    liveMoments=liveDirector.moments;
  }else if(collectMoments)liveMoments=collectMoments(events.slice(from),latest,race().tick);
}
function toast(msg){clearTimeout(toastTimer);$('toast').textContent=msg;$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,3600);}
function resetInput(){
  steerPointer=null;setTouchSteer(0);keys.clear();pointers.clear();gestures.clear();resetPointer=null;$('reset').textContent='长按复位';$('reset').classList.remove('holding');document.querySelectorAll('.held').forEach(b=>b.classList.remove('held'));}
function setTouchSteer(value){
  touchSteer=value;
  $('steerPad').style.setProperty('--handle',(50-value*44)+'%');
  $('steerPad').classList.toggle('active',steerPointer!==null);
}
function syncAuto(){
  $('autoThrottle').setAttribute('aria-pressed',String(autoThrottle));
  $('autoThrottle').textContent='自动油门 '+(autoThrottle?'开':'关');
  document.querySelector('[data-key="throttle"]').hidden=autoThrottle;
  document.querySelector('[data-key="drift"]').textContent=autoThrottle?'漂移':'漂移给油';
}
function resetHeld(){return keys.has('KeyR')||resetPointer!==null;}
function input(){
  const held=new Set([...keys].map(code=>keyMap[code]));
  const pedals=new Set(pointers.values());
  const digital=Number(held.has('left'))-Number(held.has('right'));
  const brake=Number(held.has('brake')||pedals.has('brake'));
  const throttle=Number(!brake&&(autoThrottle||held.has('throttle')||pedals.has('throttle')||pedals.has('drift')));
  const drift=held.has('drift')||pedals.has('drift'), own=latest[human];
  const steering=humanSteering(steerPointer===null?digital:touchSteer,Math.hypot(own.vx,own.vy),humanSpec,drift,held.has('fine'));
  return {action:{steer:steering.steer,throttle,brake,drift,reset:resetHeld()},steering};
}
function race(){return player?.race??session?.race;}
function poses(){if(!race())return [];const o=race().observe('left');return o.other?[o.self,o.other]:[o.self];}
function time(ticks){
  const cs=Math.round(Math.max(0,ticks)*100/60);
  return String(Math.floor(cs/6000)).padStart(2,'0')+':'+String(Math.floor(cs/100)%60).padStart(2,'0')+'.'+String(cs%100).padStart(2,'0');
}
function panel(kicker,title,text,actions){
  $('overlay').hidden=false;$('overKicker').textContent=kicker;$('overTitle').textContent=title;$('overText').textContent=text;
  $('finishOrder').hidden=true;$('pauseHelp').hidden=true;$('pauseHelp').open=false;
  $('overButtons').replaceChildren(...actions.map(([label,fn])=>{const b=document.createElement('button');b.textContent=label;b.onclick=fn;return b;}));
}
function cleanPanel(){$('overlay').hidden=true;}
function showShell(inRace){
  $('viewOptions').setAttribute('aria-expanded','false');
  document.body.classList.toggle('inrace',inRace);
  $('arena').hidden=!inRace;$('library').hidden=true;$('home').hidden=inRace;
  (inRace?$('viewport'):$('garage')).prepend($('scene'));
  $('startlights').hidden=true;$('pads').hidden=true;$('replayBar').hidden=true;cleanPanel();
}
function clearRace(reason='left-race'){
  resetInput();
  serial++;session?.dispose();session=null;player?.dispose();player=null;currentHeat=null;
  replayAbort?.abort();replayAbort=null;graphics?.dispose();graphics=null;tvLayer.hidden=true;
  $('arena').classList.remove('directed','celebrating');$('endVictory').hidden=true;
  reviewEdits.clear();finishDelay=0;timeline=null;edit=null;rigs=null;liveDirector?.dispose();liveDirector=null;spokenId='';globalThis.speechSynthesis?.cancel();moments=[];liveMoments=[];liveFinishPoses=[];liveEventCount=0;finishHold=0;slotTeams=[];
  tyreTraces.length=0;audio.reset();audio.stop();paused=false;replayRunning=false;seekBusy=false;
  previous=[];latest=[];retained=0;last=0;activeFault='';pausedBeforeLoad=false;
  firstFinishField=null;liveFinishSequence=null;
}
function setTab(library=false){$('pitTab').classList.toggle('current',!library);$('archiveTab').classList.toggle('current',library);}
function home(){clearRace();phase='home';showShell(false);setTab();selectTrack(homeTrack);}
function selectTrack(t){
  track=t;homeTrack=t;const [i,code,desc]=trackInfo[t.id];
  $('featureName').textContent=t.name;$('featureCode').textContent='CIRCUIT '+i+' / '+code;$('featureDesc').textContent=desc;
  $('metricLength').replaceChildren(document.createTextNode(t.length.toFixed(1)+' '),Object.assign(document.createElement('em'),{textContent:'M'}));
  document.querySelectorAll('.track-card').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.id===t.id)));
  scene?.setTrack(t);
  drawMap($('courseMap'),t);
}
function renderCards(){
  const featured=['grand-circuit','drift-school','speed-ring','tech-esses'];
  const ordered=[...featured.map(getTrack),...tracks.filter(t=>!featured.includes(t.id))];
  $('trackCards').replaceChildren(...ordered.map(t=>{
    const b=document.createElement('button');b.className='track-card';b.dataset.id=t.id;b.onclick=()=>selectTrack(t);
    const c=document.createElement('canvas');c.className='card-map';c.setAttribute('aria-hidden','true');
    const copy=document.createElement('span');copy.className='card-copy';
    for(const [tag,value] of [['small','CIRCUIT '+trackInfo[t.id][0]],['b',t.name],['i',t.length.toFixed(1)+' m']]){
      const el=document.createElement(tag);el.textContent=value;copy.append(el);}
    b.append(c,copy);new ResizeObserver(()=>drawMap(c,t,[],[],true)).observe(c);return b;
  }));
}

function loadPanel(title){panel('PADDOCK',title,'',[[returnLabel,home]]);}
function initArena(){
  $('lockSlot').disabled=false;
  scene??=createScene($('scene'),$('labels'));
  scene.setTrack(track);
  showShell(true);$('raceRules').textContent='';$('raceTitle').textContent=track.name;
  $('hud').hidden=true;$('pause').disabled=true;$('focus').disabled=true;$('reset').disabled=true;$('camera').disabled=true;
  $('scene').classList.remove('driving');$('arena').classList.remove('driving');
  $('status').textContent='';$('ranks').replaceChildren();
}
function cameraUI(){
  if(scene.fallback && camera>4)camera=0;
  for(const opt of $('camera').options)if(Number(opt.value)>4)opt.disabled=human>=0;
  $('camera').value=String(camera);$('orbitReset').hidden=camera!==4;
  const directing=camera===5&&Boolean(liveDirector||timeline)&&latest.length===2;
  $('directorFocus').hidden=!directing;$('focus').hidden=directing;
  $('camera').disabled=scene.fallback||phase==='loading';$('focus').disabled=latest.length<2;
}
function setDirectorFocus() {
  const slot=$('lockSlot').value||null;
  if(slot)focus=side.indexOf(slot);
  if(timeline){
    if(!reviewEdits.has(slot))
      reviewEdits.set(slot,planShots(timeline,moments,venue,{mode:'review',seed:currentHeat.seed,lockSlot:slot}));
    edit=reviewEdits.get(slot);
  }
  liveDirector?.setLock(slot);
  render();
}
function selectedRules(){
  return {slipstream:$('ruleSlipstream').checked,miniTurbo:$('ruleMiniTurbo').checked};
}
const parts={'':'不装',motor:'动力',grip:'抓地轮胎',brakes:'制动',bumper:'护杠',driftkit:'漂移套件'};
function selectedKit(){
  const upgrades=[$('humanPart1').value,$('humanPart2').value].filter(Boolean);
  const kit={schemaVersion:2,gear:$('humanGear').value,upgrades};
  if (upgrades.includes('driftkit')) {
    const ticks=driftkitTiers.map((_,i)=>Number($('boostTier'+(i+1)).value));
    if (ticks.some((value,i)=>value!==driftkitTiers[i].boost)) kit.miniBoostDurations=ticks.map(value=>value/60);
  }
  return kit;
}
function kitLabel(kit){
  return kit?[kit.gear==='short'?'短齿':'长齿',...(kit.upgrades.length?kit.upgrades.map(id=>parts[id]):['无配件'])].join(' · '):'';
}
function initKit(){
  for (const [i,tier] of standardTiers.entries()) {
    const select=$('boostTier'+(i+1));
    for (let ticks=tier.boost; ticks<=tier.boost*maxMiniBoostMultiplier; ticks++) {
      select.add(new Option((ticks/60).toFixed(2)+' 秒',String(ticks)));
    }
    select.value=String(driftkitTiers[i].boost);
  }
  const selects=[$('humanPart1'),$('humanPart2')];
  function refresh(){
    for(const [i,select] of selects.entries()){
      for(const option of select.options)option.disabled=Boolean(option.value)&&option.value===selects[1-i].value;
    }
    const {upgrades}=selectedKit();
    $('boostSetup').hidden=!upgrades.includes('driftkit');
    $('kitBudget').textContent=(60+20*upgrades.length)+' / 100 点';
    $('kitHint').textContent=[upgrades.includes('driftkit')?'三档小喷时长在发车时锁定':'',
      upgrades.includes('bumper')?'护杠加强并排碰撞时的稳定性':''].filter(Boolean).join('。');
  }
  for(const [i,select] of selects.entries()){
    select.replaceChildren(...Object.entries(parts).map(([id,name])=>new Option(name,id)));
    select.value=i?'brakes':'grip';select.onchange=refresh;
  }
  refresh();
}
function ruleLabel(rules){
  if(rules.slipstream&&rules.miniTurbo)return '尾流＋小喷';
  if(rules.slipstream)return '仅尾流';
  if(rules.miniTurbo)return '仅小喷';
  return '助推全关';
}
function chooseSeed() {
  const field=$('raceSeed'), value=field.value.trim();
  if (!value) {
    const random=new Uint32Array(1);
    do {crypto.getRandomValues(random);} while (!random[0]);
    return random[0];
  }
  if (/^\d+$/.test(value) && Number(value)<=0xffffffff) return Number(value);
  field.setCustomValidity('请输入 0 到 4294967295 之间的整数，或留空随机。');
  if(!$('garageSetup').open)$('garageSetup').showModal();
  field.reportValidity();
  return null;
}
function roadLabel(seed, conditions) {
  return '种子 '+seed+' · 抓地 '+(conditions.gripScale*100).toFixed(2)+'% · 发车后移 '+conditions.gridOffsetM.toFixed(2)+' 米';
}
function swapGrid(){
  if(human<0)return start(-1,true,race().rules,!spectatorSwapped);
  return start(1-human,true,race().rules);
}
async function start(slot,skipIntro=false,rules=skipIntro&&race()?.rules?race().rules:selectedRules(),swapSeats=slot<0&&skipIntro&&spectatorSwapped,seed=skipIntro?activeSeed:chooseSeed()){
  if(seed==null)return;
  activeSeed=seed;
  spectatorSwapped=slot<0&&swapSeats;
  clearRace(skipIntro?'restart':'new-race');phase='loading';const token=serial;human=slot;focus=Math.max(slot,0);camera=slot<0?5:2;ids=slot===1||spectatorSwapped?[1,0]:[0,1];
  initArena();$('arena').classList.toggle('spectating',slot<0);
  const mode=slot>=0?'真人挑战':'陪练对跑';
  $('raceMode').textContent=mode+(scene.fallback?' · 二维':'');loadPanel('准备发车');audio.ready();
  try{
    const {createLiveRace}=await import('./live.js');
    if(serial!==token)return;
    const options={trackId:track.id,humanSlot:slot,seed,rules,swapSeats,sparringLevel:$('sparringLevel').value,humanLoadout:selectedKit()};
    const live=await createLiveRace(options);
    if(serial!==token){live.dispose();return;}
    session=live;activeRoad=roadLabel(seed,live.race.conditions);$('raceRules').textContent=ruleLabel(live.race.rules);latest=previous=poses();setupPresentation(live.race.slots,Object.fromEntries(side.map((k,i)=>[k,skinSelectors[ids[i]]?.value])));
    cleanPanel();phase=skipIntro?'countdown':'intro';intro=skipIntro?4:0;countdown=3;
    $('hud').hidden=false;$('pause').disabled=false;$('reset').disabled=human<0;$('reset').hidden=human<0;
    $('startlights').hidden=false;$('skip').hidden=skipIntro;$('pause').textContent='暂停';
    if(slot>=0)humanSpec=live.race.info(side[slot]).spec;
    cameraUI();updateIntro();last=0;
    if(document.hidden||pausedBeforeLoad)pauseGame('background-during-start');
  }catch(e){if(token===serial)failure(e,()=>start(slot,skipIntro,rules,swapSeats,seed));}
}
function updateIntro(){
  const launch=phase==='countdown';
  $('startText').textContent=launch?String(Math.max(1,Math.ceil(countdown))):'发车见！';
  $('startHint').textContent=launch?activeRoad:names.join('　／　')+' · '+activeRoad;$('skip').hidden=launch;
}
function finishCountdown(){
  phase='racing';$('startlights').hidden=true;retained=0;
  $('pads').hidden=!(touch&&human>=0);$('arena').classList.toggle('driving',touch&&human>=0);audio.cue('green');
}
function skip(){if(phase!=='intro'||paused)return;phase='countdown';intro=4;countdown=3;updateIntro();audio.cue('countdown');}
function failure(error,retry){
  activeFault=error.message||String(error);phase='error';paused=true;resetInput();audio.stop();
  $('startlights').hidden=true;$('pads').hidden=true;
  panel('PADDOCK','加载或校验失败',activeFault,[['重试',retry],[returnLabel,home]]);
}
function pauseGame(reason='user'){
  if(phase==='loading'){pausedBeforeLoad=true;return;}
  if(phase==='cooldown'){paused=true;audio.stop();$('pause').textContent='继续';return;}
  if(!['racing','intro','countdown','replay'].includes(phase)||paused)return;
  if(phase==='replay'){replayRunning=false;syncReplay();audio.stop();return;}
  paused=true;resetInput('pause');audio.stop();$('pause').textContent='继续';$('pads').hidden=true;$('startlights').hidden=true;
  buildPause();
}
function buildPause(){
  const actions=[['继续',resume],['同条件重赛',()=>start(human,true)],['换位重赛',swapGrid]];
  if(!scene.fallback)actions.push(['环绕查看',()=>{camera=4;cameraUI();cleanPanel();toast('拖动环绕，选择「继续」恢复比赛');}]);
  actions.push([returnLabel,home]);
  panel('RACE CONTROL','比赛暂停',activeRoad,actions);
  if(human>=0){
    const help=$('pauseHelp');help.hidden=false;
    const handling=touch?'左侧滑杆调舵。右手按住漂移，松手后可反打回正。自动油门可在底栏切换。':'方向键或 WASD 驾驶，Shift＋方向起漂。松开 Shift 回抓，反向舵修正。空格＋方向键可微调至 40% 舵量。';
    help.querySelector('p').textContent=handling+' 前向车速约 29 km/h、转向至少 25% 可起漂。高速打大舵入漂时可按住油门收速。停稳后继续按刹车约 0.35 秒挂倒挡，给油切回前进。卡住时可倒车，或长按 R 或复位键 1 秒。';
  }
}
function resume(){
  if(!paused)return;paused=false;resetInput('resume');last=0;retained=0;if(human>=0&&camera===4){camera=savedView===4?2:savedView;cameraUI();}
  cleanPanel();$('pause').textContent='暂停';$('pads').hidden=!(phase==='racing'&&touch&&human>=0);
  $('startlights').hidden=!['intro','countdown'].includes(phase);audio.ready();
}
function leave(){
  if(!['racing','intro','countdown'].includes(phase)){home();return;}
  pauseGame('leave');panel('RACE CONTROL','离开本场？','当前场次尚未结算。',[['继续本场',resume],['离开比赛',home]]);
}
function downloadJson(data,name){
  const blob=new Blob([typeof data==='string'?data:JSON.stringify(data)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=name+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function exportHeat(h){downloadJson(h,h.heatId||'kart-heat');}
function showFinishOrder(h){
  const result=h.result,slots=side.filter(slot=>result[slot]);
  if(result.winner==='right')slots.reverse();
  const list=$('finishOrder');
  list.replaceChildren(...slots.map((slot,index)=>{
    const car=result[slot],name=document.createElement('span'),timeCell=document.createElement('strong'),place=document.createElement('b'),row=document.createElement('li');
    row.dataset.winner=String(slot===result.winner);
    place.textContent=result.winner?'P'+(index+1):'—';
    name.textContent=names[side.indexOf(slot)];
    timeCell.textContent=car.finishTimeQ==null?labelsByPhase[car.status.toLowerCase()]+' · '+(car.progressMm/1000).toFixed(1)+' m':time(car.finishTimeQ/1e6);
    row.append(place,name,timeCell);return row;
  }));
  list.hidden=false;
}
// A 3 s delayed broadcast must show the final car crossing before the winner is revealed.
function endingLength(){
  return winningSlot(currentHeat?.result)?finishBeat+victoryDuration:victoryDuration;
}
function replayVictory(){
  if(player){
    jump(currentHeat.ticks+finishBeat*60).then(()=>{
      if(phase!=='replay')return;
      replayRunning=true;syncReplay();audio.ready();audio.cue('victory');audio.cue('confetti');
    });
  }else{
    finishHold=finishDelay+finishBeat;phase='cooldown';paused=false;last=0;cleanPanel();
    $('pause').disabled=false;$('pause').textContent='暂停';audio.ready();audio.cue('victory');audio.cue('confetti');
  }
}
function showFinalScore(){
  if(player){
    finishHold=endingLength();replayRunning=false;syncReplay();
  }else{
    phase='finished';paused=true;$('pause').disabled=true;
  }
  $('endVictory').hidden=true;audio.stop();resultPanel(currentHeat);
}
function advanceEnding(elapsed){
  const before=finishHold;
  finishHold+=elapsed;
  const hasWinner=Boolean(winningSlot(currentHeat.result));
  if(hasWinner){
    for(const burst of confettiTimes){
      const when=finishDelay+finishBeat+burst;
      if(before<when&&finishHold>=when){
        if(burst===0)audio.cue('victory');
        audio.cue('confetti');
      }
    }
  }
  const stop=finishDelay+endingLength();
  if(finishHold>=stop){finishHold=stop;showFinalScore();}
}
function resultPanel(h){
  const title=human>=0 && h.result.reason==='finish-time'
    ? (h.result.winner===side[human]?'你率先冲线':'你获得第二名')
    : heatVerdict(h.result,names.map(name=>name.replace(/^(AI|你) · /,'')));
  const back=[returnLabel,home];
  const actions=player?[['从头回放',()=>replay(h)],back]:[['再跑一场',()=>start(human,true)],back,['本场回放',()=>replay(h)],['换位重赛',swapGrid]];
  if(winningSlot(h.result))actions.push(['重看获胜特写',replayVictory]);
  actions.push(['导出 JSON',()=>exportHeat(h)]);
  panel('CHEQUERED FLAG',title,'',actions);
  showFinishOrder(h);
}
function finish(){
  phase='cooldown';finishHold=0;finishDelay=liveDirector&&camera>=5?3:0;
  resetInput('finish');$('pads').hidden=true;$('pause').disabled=false;
  $('camera').disabled=$('lockSlot').disabled=$('focus').disabled=true;
  const heat=exportLocalHeat(session.race.heat());const appearances=Object.fromEntries(slotTeams.flatMap((t,i)=>t.artManifest?[[side[i],t.teamId]]:[]));
  if(Object.keys(appearances).length)heat.appearances=appearances;
  currentHeat=cachedHeat=heat;
  saveHeat(heat).then(evicted=>{if(evicted)toast('本机空间不足，已清理最早的回放。');}).catch(()=>toast('设备存储不可用，本场可直接导出。'));
}
async function archive(){
  clearRace();phase='library';const token=serial;showShell(false);setTab(true);$('home').hidden=true;$('library').hidden=false;
  $('heatList').textContent='读取比赛记录…';
  let items=[];try{items=await listHeats();}catch{toast('此浏览器无法读取比赛记录。');}
  if(token!==serial)return;
  if(cachedHeat&&!items.some(i=>i.id===cachedHeat.heatId))items.unshift({saved:Date.now(),heat:cachedHeat});
  $('heatList').replaceChildren();
  if(!items.length){
    const empty=document.createElement('div');empty.className='empty';const p=document.createElement('p');p.textContent='还没有完赛记录。跑完一场挑战，就能在这里回看。';
    const b=document.createElement('button');b.className='outline';b.textContent='返回挑战大厅';b.onclick=home;empty.append(p,b);$('heatList').append(empty);return;
  }
  for(const {heat:h,saved} of items){
    const row=document.createElement('div');row.className='librow';
    const title=document.createElement('strong');title.textContent=(h.trackId===practiceId?practiceCourse():getTrack(h.trackId)).name;
    const humanSlot=side.find(slot=>h.slots[slot]?.controller==='human');
    const meta=document.createElement('small');meta.textContent=humanSlot?'真人挑战':('陪练对跑');
    meta.textContent+=' · '+ruleLabel(h.rules)+(h.conditions?' · '+roadLabel(h.seed,h.conditions):'');
    const date=document.createElement('time');date.textContent=new Date(saved).toLocaleString('zh-CN',{hour12:false});
    const b=document.createElement('button');b.className='outline';b.textContent='查看回放';b.onclick=()=>replay(h);
    if(h.result){
      const result=h.result;
      const summary=document.createElement('span');summary.className='archive-result';
      const referenceSlot=humanSlot || (side.includes(result.winner)?result.winner:'left');
      const classified=result[referenceSlot];
      const entrant=h.slots[referenceSlot];
      const verdict=document.createElement('b');
      verdict.textContent=heatVerdict(result,side.map(slot=>
        h.slots[slot]?.controller==='human'?'你':(h.slots[slot]?.displayName || h.slots[slot]?.teamId || '陪练')));
      const elapsed=document.createElement('span');
      if(classified?.finishTimeQ!=null){
        elapsed.textContent=(humanSlot?'你的用时':(entrant?.displayName || entrant?.teamId || '赛车')+'用时')+' '+time(classified.finishTimeQ/1e6);
      }else if(classified?.status){
        elapsed.textContent=(labelsByPhase[classified.status.toLowerCase()] || classified.status)+' · '+((classified.progressMm||0)/1000).toFixed(0)+' m';
      }
      summary.append(verdict,elapsed);
      const details=document.createElement('details');details.className='archive-details';
      const toggle=document.createElement('summary');toggle.textContent='赛况';
      details.append(toggle,meta);
      row.append(title,date,summary,b,details);
    }else{
      row.append(title,meta,date,b);
    }
    $('heatList').append(row);
  }
}
const eventNames={'drift-phase':'抓地状态变化',lap:'完成圈',finish:'冲线',rank:'名次变化','car-contact-begin':'两车接触','wall-contact-begin':'接触边墙','reset-request':'申请恢复','reset-land':'复位落地',timeout:'到时',forfeit:'弃权',end:'终局'};
function replayEvent(e){
  const {type,payload}=e;
  if(type==='reset-request')return payload.reason==='manual'?'主动复位':payload.reason==='outside'?'越界复位':'复位';
  if(type==='impact'&&payload.role==='rammer')return '追尾 · 断油';
  if(type==='impact'&&payload.role==='victim')return '被追尾';
  if(type==='mini-boost-tier')return '蓄至'+tierNames[payload.tier]+'小喷';
  if(cutReason(e))return '小喷中断 · '+cutReason(e);
  if(type==='gear-change')return payload.to==='reverse'?'挂入倒挡':'切回前进';
  if(type==='wall-impact'){
    const yaw=Math.round(payload.afterRadS*180/Math.PI);
    return '撞墙限转 · '+(yaw>0?'左旋 ':yaw<0?'右旋 ':'')+Math.abs(yaw)+'°/秒';
  }
  if(type==='drift-phase')return {drift:'开始漂移',recover:'开始回抓',grip:'恢复抓地'}[payload.to];
  if(type==='slipstream-phase'||type==='mini-boost-phase'){
    const action={ready:'就绪',boost:'加速'}[payload.to];
    return action?(type==='slipstream-phase'?'尾流':'出弯小喷')+action:null;
  }
  return eventNames[type];
}
async function replay(h,{focusSlot='left',startTick=0,demo=false}={}){
  clearRace();const token=serial;phase='loading';initArena();$('arena').classList.add('spectating');$('raceMode').textContent=(demo||'本地回放')+(scene.fallback?' · 二维':'');loadPanel('校验动作带');audio.ready();
  try{
    replayAbort=new AbortController();
    const tl=await buildTimeline(h,{signal:replayAbort.signal,onProgress:f=>{if(token===serial)$('overText').textContent='正在验证回放和比赛成绩　'+Math.round(100*f)+'%';}});
    if(token!==serial)return;
    timeline=tl;const t=tl.track,pb=timelinePlayer(tl);
    player=pb;currentHeat=h;$('raceRules').textContent=ruleLabel(h.rules);track=t;focus=side.indexOf(focusSlot);camera=0;human=-1;ids=side.filter(k=>h.slots[k]).map((k,i)=>h.slots[k].number===21?1:h.slots[k].number===7?0:i);
    setupPresentation(h.slots,h.appearances);camera=scene.fallback?0:5;
    if(startTick)await pb.seek(startTick);if(token!==serial)return;
    latest=previous=poses();phase='replay';replayRunning=!document.hidden&&!pausedBeforeLoad;
    retained=0;last=0;$('raceTitle').textContent=t.name;$('hud').hidden=false;cleanPanel();
    $('pause').disabled=false;$('reset').hidden=true;$('replayBar').hidden=false;$('seek').max=h.ticks+endingLength()*60;$('seek').value=0;
    const menu=[new Option('跳到事件','')];
    for(const e of h.events){
      const caption=replayEvent(e);if(!caption)continue;
      const who=side.includes(e.slot)?names[side.indexOf(e.slot)]+' ':'';
      menu.push(new Option(time(e.tick)+' '+who+caption,Math.min(h.ticks,e.tick+1)));
    }
    if(winningSlot(h.result))menu.push(new Option('获胜者特写',h.ticks+finishBeat*60));
    $('events').replaceChildren(...menu);
    cameraUI();syncReplay();
  }catch(e){if(token===serial)failure(e,()=>replay(h,{focusSlot,startTick,demo}));}
}
function syncReplay(){$('play').textContent=$('pause').textContent=replayRunning?'暂停':'播放';}
async function jump(value){
  if(phase!=='replay'||seekBusy)return;
  const token=serial;seekBusy=true;
  try{
    const playhead=Math.max(0,Math.min(Number($('seek').max),Math.round(Number(value))));
    const end=Math.min(currentHeat.ticks,playhead);
    finishHold=(playhead-end)/60;audio.reset();cleanPanel();
    await player.seek(Math.max(0,end-traceTicks));
    if(token!==serial)return;
    tyreTraces.length=0;latest=poses();
    while(player.race.tick<end){const before=latest;player.step();latest=poses();captureTyres(tyreTraces,player.race.tick,before,latest);}
    previous=latest;retained=0;last=0;render();}
  catch(e){if(token===serial)failure(e,()=>replay(currentHeat));}finally{seekBusy=false;}
}
async function replayToggle(){
  if(phase!=='replay')return;
  if(player.race.done && finishHold>=endingLength())await jump(0);
  replayRunning=!replayRunning;retained=0;last=0;syncReplay();if(!replayRunning)audio.stop();else audio.ready();
}
function boostMeter(element,enabled,phase,charge,ticks,hints,readyText=hints.ready){
  let value,text,state;
  if(!enabled){state='off';text='关闭';value=0;}
  else{
    state=phase;
    value=state==='ready'||state==='boost'?1:Math.max(0,Math.min(1,charge));
    if(state==='boost')text='加速 '+(Math.ceil(ticks/6)/10).toFixed(1)+' s';
    else if(state==='ready')text=readyText;
    else if(state==='charging')text=hints.charging+' '+Math.round(value*100)+'%';
    else text=hints.idle;
  }
  element.dataset.phase=state;
  element.querySelector('span').textContent=text;
  element.style.setProperty('--level',value);
}
const draftHints={idle:'寻找车尾',charging:'跟车',ready:'就绪 · 拉出给油'};
const turboHints={idle:'等待漂移',charging:'积累',ready:'就绪 · 给油'};
function turboHUD(car,rules,viewedSlot){
  const meter=$('turboMeter'),tier=car.miniBoostTier||0,phase=car.miniBoostPhase;
  const releaseCue=car.driftPhase==='drift'?'松漂回正给油':'回正给油';
  const readyText=(tierNames[tier]||'')+'就绪'+(human===viewedSlot && !player?' · '+releaseCue:'');
  boostMeter(meter,rules.miniTurbo,phase,car.miniBoostCharge,car.miniBoostTicks,turboHints,readyText);
  meter.dataset.tier=String(tier);
  const charging=phase==='ready'||phase==='charging';
  const next=charging?(car.miniBoostNextCharge??car.miniBoostCharge??0):0;
  if(rules.miniTurbo&&tier&&phase==='boost'){
    meter.querySelector('span').textContent=tierNames[tier]+'加速 '+(Math.ceil(car.miniBoostTicks/6)/10).toFixed(1)+' s';
  }
  meter.querySelectorAll('.tier-track i').forEach((bar,i)=>{
    const fill=!rules.miniTurbo?0:i<tier?1:i===tier?next:0;
    bar.style.setProperty('--fill',(100*Math.max(0,Math.min(1,fill)))+'%');
  });
}
function recentFeedback(viewedSlot){
  const {events,tick}=race(),slot=side[viewedSlot];
  let interruption='',impact='';
  for(let i=events.length-1;i>=0;i--){
    const e=events[i];if(tick-e.tick>85)break;
    if(e.slot!==slot||e.tick>=tick)continue;
    interruption||=cutReason(e);
    if(!impact&&e.type==='impact')impact=e.payload.role==='rammer'?'追尾 · 断油':e.payload.role==='victim'?'被追尾':'';
    if(interruption&&impact)break;
  }
  return {interruption,impact};
}
function updateHUD(shown=latest,shownTick=race()?.tick,viewedSlot=focus,coverage){
  if(!race()||!latest.length)return;
  const f=shown[viewedSlot],v=Math.hypot(f.vx,f.vy);$('clock').textContent=time(shownTick);
  $('speed').textContent=Math.round(v*3.6);$('lap').textContent=Math.min(3,Math.max(1,f.completedLaps+1))+' / 3 圈';
  if($('ranks').children.length!==latest.length)$('ranks').replaceChildren(...latest.map(()=>{const d=document.createElement('div');d.append(document.createElement('i'),document.createTextNode(''));return d;}));
  const sorted=shown.map((c,i)=>({c,i})).sort((a,b)=>a.c.rank-b.c.rank);
  for(const [index,{c,i}] of sorted.entries()){
    const d=$('ranks').children[index];d.dataset.focus=String(i===viewedSlot);d.firstChild.textContent='P'+c.rank;d.lastChild.nodeValue=names[i]+(phase==='replay'?' · G'+String(c.nextGate).padStart(2,'0'):'');
  }
  const reverse=f.driveGear==='reverse';
  const hold=f.reverseHoldTicks||0;
  const gear=$('driveGear');
  gear.hidden=!reverse&&!hold;
  gear.textContent=reverse?'R 倒车':'预备倒挡 '+Math.min(99,Math.round(hold/21*100))+'%';
  gear.dataset.gear=reverse?'reverse':'forward';
  if(human>=0){
    const own=latest[human];
    const held=resetHeld();
    $('reset').classList.toggle('holding',held);
    $('reset').textContent=!held?'长按复位':own.resetHoldTicks>=60?'已申请':'复位 '+Math.floor((own.resetHoldTicks||0)/60*100)+'%';
    const pedal=document.querySelector('[data-key="brake"]');
    pedal.children[0].textContent=own.driveGear==='reverse'?'R 倒车':'刹车';
    pedal.children[1].textContent=own.driveGear==='reverse'?'按住后退':'长按倒车';
  }
  const drift=f.driftPhase||'grip',direction=f.driftDirection>0?'左':'右';
  $('driftState').dataset.phase=drift;
  $('driftState').textContent=drift==='drift'?direction+'漂移':drift==='recover'?'回抓中':'抓地';
  const degrees=Math.round((f.slipAngle||0)*180/Math.PI);
  $('slipAngle').textContent='侧滑 '+(degrees>0?'+':'')+degrees+'°';
  const steer=Math.round((f.actualSteer||0)*100);
  $('steerReadout').textContent='舵量 '+(steer>0?'左 ':steer<0?'右 ':'')+Math.abs(steer)+'%';
  const {rules}=race();
  $('kitHUD').textContent=kitLabel(race().slots[side[viewedSlot]]?.loadout);
  boostMeter($('draftMeter'),rules.slipstream,f.slipstreamPhase,f.slipstreamCharge,f.slipstreamTicks,draftHints);
  turboHUD(f,rules,viewedSlot);
  const {interruption,impact}=recentFeedback(viewedSlot);
  $('turboReason').hidden=!interruption;
  $('turboReason').textContent=interruption?'小喷中断 · '+interruption:'';
  const held=race().actions.at(-1);
  const wantDrift=Boolean(held?.[4+viewedSlot*4]&1);
  const waiting=phase==='racing'&&viewedSlot===human&&wantDrift&&drift==='grip';
  const e=race().events.at(-1),recent=e&&race().tick-e.tick<70;
  const stuck=phase==='racing'&&viewedSlot===human&&f.stalled;
  const escapeHint=stuck?(touch?'长按刹车倒车，或长按复位键 1 秒':'按住 S / ↓ 倒车，或长按 R 1 秒复位'):'';
  let following='';
  if(coverage?.mode==='chase')following=(human===coverage.slot?'你已冲线 · ':'')+'跟拍 '+(slotTeams[viewedSlot]?.short||names[viewedSlot]);
  else if(coverage&&shown.length===2&&f.finishTimeQ!=null&&shown[0].finishTimeQ===shown[1].finishTimeQ)following='两车同时冲线';
  $('status').textContent=following||escapeHint||impact||(f.wrongWay?'逆行':f.phase==='recovering'?'复位中':f.phase==='finished'?'已冲线':recent&&e.type==='reset-land'?'已返回赛道':waiting?(f.vx*Math.cos(f.heading)+f.vy*Math.sin(f.heading)<8?'起漂需约 29 km/h':'起漂需至少 25% 转向'):'');
  drawMap($('mini'),track,shown,ids);
  if(phase==='replay')$('seek').value=race().tick+Math.round(finishHold*60);

}
function render(){
  if(['home','library','loading'].includes(phase))return;
  if(!latest.length)return;
  const fraction=Math.min(1,retained*60);
  let cars=latest.map((c,i)=>{
    const p=previous[i];if(!p||paused||phase==='replay'&&!replayRunning||p.phase!==c.phase||Math.hypot(c.x-p.x,c.y-p.y)>3)return c;
    const da=Math.atan2(Math.sin(c.heading-p.heading),Math.cos(c.heading-p.heading));
    return {...c,x:p.x+(c.x-p.x)*fraction,y:p.y+(c.y-p.y)*fraction,heading:p.heading+da*fraction};
  });
  let tick=race().tick;
  let motionTime=tick,shot,shotCamera,delayed,actions=liveActions(),visibleMoments=timeline?moments:liveMoments,events=race().events;
  let directedFocus=focus;
  if(timeline){
    motionTime=Math.min(timeline.ticks,tick+((replayRunning&&!seekBusy)?fraction:0));
    cars=timeline.pose(motionTime);actions=timeline.actionsAt(tick);
    if(camera>=5){
      shot=edit.at(motionTime/60).shot;
      if(camera===6)shot={cam:'ONBOARD-T',race:{from:Math.floor(tick/300)*300,rate:1},subject:{type:'car',slot:side[focus]},framing:'medium'};
      if(camera>=7)shot={cam:venue.cameras[camera-7].id,race:{from:Math.floor(tick/300)*300,rate:1},subject:{type:'car',slot:side[focus]},framing:'medium'};
      shotCamera=rigs.evaluate(shot,motionTime);
      directedFocus=shot.subject?.slot==='right'?1:0;
    }
  }else if(liveDirector && (camera===5||camera===6)){
    const frame=delayed=liveDirector.at(tick+finishHold*60);
    if(frame){
      cars=frame.cars;motionTime=tick=frame.tick;shot=frame.shot;actions=frame.actions||actions;
      visibleMoments=frame.moments||[];events=frame.events||[];
      shotCamera=frame.shotCamera??frame.camera;directedFocus=shot?.subject?.slot==='right'?1:0;
      if(camera===6){const c=cars[focus],dx=Math.cos(c.heading),dy=Math.sin(c.heading);
        shot={cam:'ONBOARD-T',subject:{type:'car',slot:side[focus]}};
        shotCamera={position:[c.x-dx*.45,1.35,-c.y+dy*.45],target:[c.x+dx*8,.6,-c.y-dy*8],fov:70};directedFocus=focus;}
    }
  }
  const settled=race().done&&(phase==='cooldown'||phase==='finished'||phase==='replay');
  const afterFinish=settled?finishHold-finishDelay:0;
  if(settled)motionTime+=Math.max(0,afterFinish)*60;
  const winner=settled&&winningSlot(currentHeat?.result);
  const winnerCeremony=winner&&afterFinish>=finishBeat?{slot:winner,elapsed:Math.min(victoryDuration,afterFinish-finishBeat)}:null;
  const sequence=timeline?timeline.finishSequence:liveFinishSequence;
  const autoFinish=camera<=3||(camera===5&&!$('lockSlot').value);
  const coverage=autoFinish&&!winnerCeremony?finishCoverageAt(sequence,cars,motionTime,human):null;
  let sceneCamera=camera>4?0:camera;
  if(coverage){
    const chasing=coverage.mode==='chase';
    directedFocus=chasing||motionTime>=sequence.otherTick?coverage.other:coverage.slot;
    sceneCamera=chasing?2:0;
    shotCamera=undefined;
    shot={cam:chasing?'CHASE':'FINISH-LINE',kind:'live',subject:sequence.tied?{type:'pair'}:{type:'car',slot:side[directedFocus]}};
  }
  if(winnerCeremony)directedFocus=side.indexOf(winnerCeremony.slot);
  const finishTicks=cars.map((c,i)=>{
    const crossing=sequence?(i===sequence.slot?sequence.firstTick:sequence.otherTick):c.finishTimeQ==null?null:c.finishTimeQ/1e6;
    return crossing!=null&&crossing<=motionTime?crossing:null;
  });
  const frame={...delayed,rigs,track,trackId:track.id,seed:currentHeat?.seed??activeSeed,heatId:currentHeat?.heatId||'live-'+activeSeed,timeline,cars,tick,tickFloat:motionTime,raceTime:motionTime/60,
    settledResult:settled&&afterFinish>=0?currentHeat?.result:null,winnerCeremony,finishCoverage:coverage,liveTick:tick,events,moments:visibleMoments,actions,teams:slotTeams,slotTeams,finishTicks,finishPoses:liveFinishPoses,quality:quality(),
    focus:directedFocus,shot,shotCamera,cameraName:coverage?(coverage.mode==='line'?'终点线':'追车'):views[camera],camera:shotCamera??scene.camera,stage:phase==='countdown'?'grid':phase==='intro'?'intro':'race',
    countdown:phase==='countdown'?countdown:undefined,elapsed:phase==='intro'?intro:undefined,
    playing:!paused&&(['racing','cooldown'].includes(phase)||phase==='replay'&&replayRunning),programTime:motionTime/60};
  scene.render(cars,{camera:sceneCamera,drivingChase:human>=0 && directedFocus===human,focus:directedFocus,ids,numbers:slotTeams.map(t=>t.number),labels:names,humanSlot:human,
    shotCamera,venueFrame:frame,intro:phase==='intro'&&!reduced?intro:4,orbit,blends:actions,traces:tyreTraces,tick:motionTime});
  $('arena').classList.toggle('celebrating',Boolean(winnerCeremony));
  $('endVictory').hidden=!(winnerCeremony||settled&&!winner&&afterFinish>=0)||!$('overlay').hidden;
  const tv=!winnerCeremony&&camera>=5&&!!graphics&&['replay','racing','cooldown'].includes(phase);
  if(!winnerCeremony && delayed && camera===5){
    const event=visibleMoments.findLast(m=>m.tick<=tick&&m.tick>tick-235&&['overtake','finish','last-lap','reset','start'].includes(m.type));
    if(event){
      const who=event.slot?slotTeams[event.slot==='right'?1:0]?.short||'':'';
      const spoken=who+({overtake:'完成超越！',finish:'冲过终点线。','last-lap':'进入最后一圈。',reset:'申请复位。',start:'发车灯灭。'}[event.type]);
      frame.line={start:event.tick/60,end:event.tick/60+4,role:'解说',text:spoken};
      if(spokenId!==event.id && !audio.muted && $('speakLive').checked && frame.playing){
        const synth=globalThis.speechSynthesis,voice=synth?.getVoices().find(v=>v.localService && /^zh/i.test(v.lang));
        if(voice)audio.speak(spoken,voice);
        spokenId=event.id;
      }
    }
  }
  $('liveVoice').hidden=!(liveDirector&&camera===5);tvLayer.hidden=!tv;$('arena').classList.toggle('directed',tv);
  if(tv)graphics.update(frame);
  if(!winnerCeremony || frame.playing)
    audio.update({...frame,stage:winnerCeremony?'victory':frame.stage,signals:scene.venue?.signals,zones:scene.venue?.zones});
  updateHUD(cars,tick,coverage||winnerCeremony?directedFocus:focus,coverage);
}
async function frame(now){
  const elapsed=last?Math.min(.25,Math.max(0,(now-last)/1000)):0;last=now;
  const token=serial;
  try{
    if(!paused&&(phase==='intro'||phase==='countdown')){
      if(phase==='intro'){intro+=elapsed;if(intro>=4)skip();}
      else{const n=Math.ceil(countdown);countdown-=elapsed;if(countdown<=0)finishCountdown();else if(Math.ceil(countdown)!==n)audio.cue('countdown');}
      if(phase!=='racing')updateIntro();
    }else if(!paused && phase==='cooldown'){
      advanceEnding(elapsed);
    }else if(phase==='replay'&&replayRunning&&!seekBusy&&player.race.done){
      advanceEnding(elapsed*Number($('rate').value));
    }else if(!paused&&(phase==='racing'||phase==='replay'&&replayRunning&&!seekBusy)){
      retained+=elapsed*(phase==='replay'?Number($('rate').value):1);
      for(let n=0;retained>=1/60&&n<24;n++){
        if(token!==serial||paused||seekBusy||phase==='replay'&&!replayRunning)break;
        previous=latest;
        const control=!player&&human>=0?input():null;
        if(player)player.step();else await session.step(control?.action);
        if(token!==serial)break;
        latest=poses();captureTyres(tyreTraces,race().tick,previous,latest);retained=Math.max(0,retained-1/60);
        captureLive();
        if(race().done){
          if(phase!=='replay')finish();
          break;
        }
      }
    }
    render();
  }catch(e){if(token===serial)failure(e,()=>currentHeat?replay(currentHeat):start(human,true));}
  finally{requestAnimationFrame(frame);}
}
function cameraChanged(){
  const next=Number($('camera').value);
  if(next===4&&human>=0&&!paused){savedView=camera;pauseGame();cleanPanel();toast('环绕视角已暂停比赛，选择「继续」恢复驾驶');}
  camera=next;cameraUI();$('camera').blur();
}
function bind(){
  if(['weak','mid','strong'].includes(query.get('opponent'))) $('sparringLevel').value=query.get('opponent');
  if(query.has('seed'))$('raceSeed').value=query.get('seed');
  $('raceSeed').oninput=()=>{ $('raceSeed').setCustomValidity(''); };
  $('challenge').onclick=()=>start(0);
  $('archiveTab').onclick=archive;$('pitTab').onclick=$('brand').onclick=home;
  $('spectate').onclick=()=>start(-1);
  $('autoThrottle').onclick=e=>{resetInput('auto-throttle');autoThrottle=!autoThrottle;syncAuto();try{localStorage.setItem(autoSetting,autoThrottle?'on':'off');}catch{}};
  const viewOptions=$('viewOptions');
  viewOptions.onclick=()=>viewOptions.setAttribute('aria-expanded',String(viewOptions.getAttribute('aria-expanded')!=='true'));
  document.addEventListener('pointerdown',event=>{
    if(viewOptions.getAttribute('aria-expanded')==='true'&&!event.target.closest('#viewOptions,#viewControls'))viewOptions.setAttribute('aria-expanded','false');
  });
  $('viewControls').addEventListener('keydown',event=>{
    if(event.key==='Escape'&&viewOptions.getAttribute('aria-expanded')==='true'){
      event.stopPropagation();viewOptions.setAttribute('aria-expanded','false');viewOptions.focus();
    }
  });
  $('help').onclick=()=>{if(!paused)pauseGame();else buildPause();if(!$('pauseHelp').hidden)$('pauseHelp').open=true;};
  $('back').setAttribute('aria-label','返回挑战大厅');
  $('back').onclick=leave;$('skip').onclick=skip;$('endVictory').onclick=showFinalScore;
  $('pause').onclick=()=>phase==='replay'?replayToggle():paused?resume():pauseGame();
  $('camera').replaceChildren(...[...views.slice(0,5),'电视导播','车载镜头'].map((v,i)=>new Option(v,i)));$('camera').onchange=cameraChanged;
  $('venueQuality').value=touch&&Math.min(screen.width,screen.height)<=820?'mobile':'high';
  $('venueQuality').onchange=()=>{scene?.setTrack(track,{venue,teams:slotTeams,quality:quality()});};
  $('lockSlot').onchange=setDirectorFocus;
  $('focus').onclick=()=>{focus=latest.length===2?1-focus:0;toast('跟随 '+names[focus]);};
  $('orbitReset').onclick=()=>{orbit=defaultOrbit();};
  $('play').onclick=replayToggle;$('seek').oninput=e=>jump(e.target.value);
  $('events').onchange=e=>{if(e.target.value!==''){jump(e.target.value);e.target.selectedIndex=0;}};

  $('reset').onpointerdown=e=>{
    if(paused||phase!=='racing'||human<0||resetPointer!==null)return;
    e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);resetPointer=e.pointerId;
  };
  $('reset').onpointerup=$('reset').onpointercancel=$('reset').onlostpointercapture=e=>{
    if(resetPointer===e.pointerId){resetPointer=null;}
  };
  $('reset').oncontextmenu=e=>e.preventDefault();
  const steering=$('steerPad');
  function sampleSlider(e){
    const box=steering.getBoundingClientRect(),delta=(box.left+box.width/2-e.clientX)/(box.width*.44);
    const magnitude=Math.min(1,Math.max(0,(Math.abs(delta)-.04)/.96));
    setTouchSteer(Math.sign(delta)*magnitude);
  }
  steering.onpointerdown=e=>{
    if(phase!=='racing'||paused||steerPointer!==null)return;
    e.preventDefault();steerPointer=e.pointerId;steering.setPointerCapture(e.pointerId);sampleSlider(e);
  };
  steering.onpointermove=e=>{if(e.pointerId===steerPointer)sampleSlider(e);};
  steering.onpointerup=steering.onpointercancel=steering.onlostpointercapture=e=>{
    if(e.pointerId===steerPointer){steerPointer=null;setTouchSteer(0);}
  };
  steering.oncontextmenu=e=>e.preventDefault();
  for(const b of document.querySelectorAll('[data-key]')){
    b.onpointerdown=e=>{if(paused||phase!=='racing')return;e.preventDefault();b.setPointerCapture(e.pointerId);pointers.set(e.pointerId,b.dataset.key);b.classList.add('held');};
    b.onpointerup=b.onpointercancel=b.onlostpointercapture=e=>{pointers.delete(e.pointerId);if(![...pointers.values()].includes(b.dataset.key))b.classList.remove('held');};
    b.oncontextmenu=e=>e.preventDefault();
  }
  window.addEventListener('keydown',e=>{
    if(phase==='home'||phase==='library'||e.ctrlKey||e.metaKey||e.altKey)return;
    const pause=e.code==='Escape',control=keyMap[e.code]||(e.code==='KeyR'?'reset':pause?'pause':null);
    if(!control||(!pause&&e.target.matches?.('select,input,textarea,[contenteditable=true]')))return;
    const waitingForGreen=(phase==='intro'||phase==='countdown')&&control!=='reset'&&control!=='fine';
    const active=human>=0&&!paused&&(phase==='racing'||waitingForGreen);
    const accepted=pause?!e.repeat:active&&(!e.repeat||keys.has(e.code));

    if(pause){e.preventDefault();if(!e.repeat)$('pause').click();return;}
    if(!active)return;
    e.preventDefault();
    if(accepted)keys.add(e.code);
  });
  window.addEventListener('keyup',e=>{
    const control=keyMap[e.code]||(e.code==='KeyR'?'reset':e.code==='Escape'?'pause':null);
    if(!control)return;
    keys.delete(e.code);
  });
  function suspend(reason){
    resetInput(reason);pauseGame(reason);
  }
  window.addEventListener('blur',()=>suspend('window-blur'));
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)suspend('visibility-hidden');
  });
  window.addEventListener('pagehide',e=>{
    if(e.persisted){suspend('page-cache');return;}
    resetInput('pagehide');
  });
  const s=$('scene');
  const canOrbit=()=>camera===4&&(paused||human<0)&&!['home','library','loading'].includes(phase);
  s.onpointerdown=e=>{if(!canOrbit())return;e.preventDefault();s.setPointerCapture(e.pointerId);gestures.set(e.pointerId,[e.clientX,e.clientY]);};
  s.onpointermove=e=>{
    if(!gestures.has(e.pointerId)||!canOrbit())return;
    const prev=gestures.get(e.pointerId),other=[...gestures].find(([id])=>id!==e.pointerId)?.[1];
    if(other){const a=Math.hypot(prev[0]-other[0],prev[1]-other[1]),b=Math.hypot(e.clientX-other[0],e.clientY-other[1]);if(b>0)orbit.dist=Math.min(32,Math.max(3.2,orbit.dist*a/b));}
    else {orbit.yaw-=(e.clientX-prev[0])*.012;orbit.pitch=Math.min(1.5,Math.max(.12,orbit.pitch+(e.clientY-prev[1])*.009));}
    gestures.set(e.pointerId,[e.clientX,e.clientY]);
  };
  s.onpointerup=s.onpointercancel=s.onlostpointercapture=e=>gestures.delete(e.pointerId);
  s.addEventListener('wheel',e=>{if(canOrbit()){e.preventDefault();orbit.dist=Math.max(3.2,Math.min(32,orbit.dist*Math.exp(e.deltaY*.002)));}},{passive:false});
}
new ResizeObserver(()=>drawMap($('courseMap'),homeTrack)).observe($('courseMap'));
bind();initKit();renderCards();syncAuto();home();requestAnimationFrame(frame);
