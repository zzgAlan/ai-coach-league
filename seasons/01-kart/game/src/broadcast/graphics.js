import './graphics.css';
import {chaseClock} from '../venue/finish-board.js';
import {slotTeam} from './commentary.js';
import {sample} from '../track.mjs';
import {brakePoints} from './moments.js';
import {lastAt} from './timeline.js';
const colors=['#f38a49','#5cadf0'];
const captions={overtake:'超越', 're-pass':'反超', 'rear-end':'追尾判定 · 断油 0.5 s',contact:'两车接触','wall-heavy':'撞墙','wall-light':'擦墙',
  tier3:'三档小喷就绪',turbo:'出弯小喷',reset:'复位',stall:'车辆停滞',spin:'车身失稳',finish:'冲过终点','close-finish':'接近冲线',
  'fastest-lap':'最快圈',record:'赛道纪录','last-lap':'最后一圈','side-by-side':'两车并排','slip-boost':'尾流助推',forfeit:'弃权',timeout:'达到时限',fault:'故障'};
const clock=t=>{const ms=Math.floor(t*1000);return String(Math.floor(ms/60000)).padStart(2,'0')+':'+String(Math.floor(ms/1000)%60).padStart(2,'0')+'.'+String(ms%1000).padStart(3,'0');};
function elt(tag,cls,parent,str){const n=document.createElement(tag);if(cls)n.className=cls;if(str)n.textContent=str;parent?.append(n);return n;}
function display(n,on,text){n.hidden=!on;if(on&&text!==undefined&&n.textContent!==text)n.textContent=text;}
function trackMap(canvas,track){
  const ctx=canvas.getContext('2d'),width=330,height=210,pad=18,rows=track.ribbon;
  canvas.width=width;canvas.height=height;
  let xmin=Infinity,xmax=-Infinity,ymin=Infinity,ymax=-Infinity;
  for(const [,x,y] of rows){xmin=Math.min(xmin,x);xmax=Math.max(xmax,x);ymin=Math.min(ymin,y);ymax=Math.max(ymax,y);}
  const scale=Math.min((width-pad*2)/(xmax-xmin||1),(height-pad*2)/(ymax-ymin||1));
  const point=(x,y)=>[width/2+(x-(xmin+xmax)/2)*scale,height/2-(y-(ymin+ymax)/2)*scale];
  const path=new Path2D();rows.forEach(([,x,y],i)=>path[i?'lineTo':'moveTo'](...point(x,y)));path.closePath();
  return (cars,teams,event,t)=>{
    ctx.clearRect(0,0,width,height);ctx.lineWidth=5;ctx.strokeStyle='#a8b7b8';ctx.stroke(path);
    if(event && t>=event.tick && t-event.tick<60){
      const p=sample(track,event.s),u=(t-event.tick)/60;ctx.strokeStyle='rgba(255,173,100,'+(1-u)+')';ctx.lineWidth=2;
      ctx.beginPath();ctx.arc(...point(p.x,p.y),6+u*15,0,Math.PI*2);ctx.stroke();
    }
    cars.forEach((c,i)=>{ctx.beginPath();ctx.arc(...point(c.x,c.y),6,0,2*Math.PI);ctx.fillStyle=teams[i].color??colors[i];ctx.fill();ctx.lineWidth=1.5;ctx.strokeStyle='white';ctx.stroke();});
  };
}
function roadProject(p,camera,aspect) {
  const [ex,ey,ez]=camera.position,[tx,ty,tz]=camera.target;
  const norm=v=>{const l=Math.hypot(...v)||1;return v.map(x=>x/l);};
  const f=norm([tx-ex,ty-ey,tz-ez]),right=norm([-f[2],0,f[0]]);
  const up=[right[1]*f[2]-right[2]*f[1],right[2]*f[0]-right[0]*f[2],right[0]*f[1]-right[1]*f[0]];
  const d=[p[0]-ex,p[1]-ey,p[2]-ez],dot=v=>v.reduce((s,x,i)=>s+x*d[i],0);
  const depth=dot(f)*Math.tan(camera.fov*Math.PI/360);if(depth<=.01)return null;
  return [.5+dot(right)/(2*depth*aspect),.5-dot(up)/(2*depth)];
}
export function createGraphics(rootEl,opts={}) {
  const {timeline:tl,venue,moments=[],lines=[]}=opts;
  const root=elt('div','kart-tv',rootEl),box=(cls,parent=root)=>elt('div','gbox '+cls,parent);
  const ar=elt('canvas','gar',root),tower=box('gtower'),timer=elt('div','gclock digits',tower);
  const rows=(tl?.slots??['left','right']).map(()=>{
    const el=elt('div','grow',tower);
    return {el,rank:elt('i','digits',el),num:elt('b','gbib digits',el),name:elt('span','gname',el),gap:elt('b','ggap digits',el),status:elt('span','gstatus',el)};
  });
  const mapWrap=elt('div','gmapwrap',root),mode=box('gmode',mapWrap),info=elt('button','gbox ginfo',mapWrap,'信息');
  info.type='button'; info.setAttribute('aria-expanded','false');
  info.onclick=()=>{info.setAttribute('aria-expanded',String(mapWrap.toggleAttribute('data-open')));};
  const pip=box('gpip'),pipCanvas=elt('canvas','',pip);elt('label','',pip,'画中画回放 ×0.5');
  pipCanvas.width=384;pipCanvas.height=216;
  const map=elt('canvas','gbox gmap',mapWrap),draw=tl?.track||opts.track?trackMap(map,tl?.track??opts.track):null;
  const sectors=box('gsector digits',mapWrap),splits=Array.from({length:3},(_,i)=>elt('span','',sectors,'S'+(i+1)));
  const ticker=elt('div','gticker',root),ribbons=[box('',ticker),box('',ticker)];
  const corner=box('gcorner'),battle=box('gbattle'),trap=box('gtrap'),cum=box('gcumulative'),cumText=elt('div','',cum),bar=elt('div','gbar',cum);
  const replay=box('greplay'),chase=box('gchase digits'),inst=box('ginst'),v=elt('strong','digits',inst);
  elt('span','',inst,'km/h');const gas=elt('meter','',inst),brake=elt('meter','',inst),steer=elt('span','',inst),lamps=elt('small','',inst);
  gas.title='油门';brake.title='刹车';
  const subs=box('gsub'),role=elt('b','',subs),words=elt('span','',subs);
  const result=box('gresult'),resultTitle=elt('strong','',result,'本场成绩'),resultBody=elt('div','',result);
  const wipe=elt('div','gwipe',root,'AI 教练卡丁车赛');const brakeCache=new Map();
  const finishTicks=tl?.slots?.map(slot=>{const q=tl.heat?.result?.[slot]?.finishTimeQ;return q==null?null:q/1e6;});
  let mapDrawn=-1;
  function drawPip(clip,teams){
    const ctx=pipCanvas.getContext('2d'),cars=clip.cars,track=tl?.track??opts.track;
    if(!cars?.length||!track)return;
    const cx=cars.reduce((s,c)=>s+c.x,0)/cars.length,cy=cars.reduce((s,c)=>s+c.y,0)/cars.length;
    const scale=Math.min(5.3,300/Math.max(42,...cars.map(c=>Math.hypot(c.x-cx,c.y-cy)*2+16)));
    ctx.fillStyle='#385447';ctx.fillRect(0,0,384,216);
    ctx.save();ctx.translate(192,108);ctx.scale(scale,-scale);ctx.translate(-cx,-cy);
    ctx.fillStyle='#4a5151';ctx.beginPath();const rows=track.ribbon;
    rows.forEach((r,i)=>ctx[i?'lineTo':'moveTo'](r[6],r[7]));ctx.closePath();
    for(let i=rows.length-1;i>=0;i--) ctx[i===rows.length-1?'moveTo':'lineTo'](rows[i][8],rows[i][9]);ctx.closePath();ctx.fill('evenodd');
    cars.forEach((c,i)=>{ctx.save();ctx.translate(c.x,c.y);ctx.rotate(c.heading);ctx.fillStyle=teams[i].color??colors[i];
      ctx.fillRect(-1.35,-.8,2.7,1.6);ctx.fillStyle='white';ctx.fillRect(.5,-.6,.4,1.2);ctx.restore();});ctx.restore();
  }
  function update(frame) {
    const t=frame.tickFloat??frame.tick??0,shot=frame.shot??{},slow=shot.kind==='replay',clockTick=slow?(frame.liveTick??shot.eventTick??t):t;
    const programTime=frame.programTime??t/60,cars=frame.cars??tl?.pose(t)??[],board=slow&&tl?tl.pose(clockTick):cars;
    if(!cars.length)return;
    const teams=cars.map((c,i)=>slotTeam(tl,frame.teams??opts.teams,c.slot??(i?'right':'left')));
    display(pip,!!frame.replay);if(frame.replay)drawPip(frame.replay,teams);
    const number=s=>teams[s==='right'?1:0]?.number??'—';
    const sorted=board.map((c,i)=>({c,i})).sort((a,b)=>a.c.rank-b.c.rank),gap=tl?.gapAt(clockTick)??frame.gap;
    timer.textContent='第 '+Math.min(3,1+Math.max(...board.map(c=>c.completedLaps??0)))+'/3 圈  ·  '+clock(clockTick/60);
    sorted.forEach(({c,i},j)=>{const row=rows[j],team=teams[i];if(!row)return;
      row.rank.textContent='P'+c.rank;row.num.textContent=String(team.number??(i+1)).padStart(2,'0');row.num.style.setProperty('--team',team.color??colors[i]);
      row.name.textContent=Array.from(team.short??team.name??team.displayName??'').slice(0,6).join('');
      row.gap.textContent=c.rank===1?(cars.length===1?'计时':'领先'):gap!=null?'+'+gap.toFixed(2):'—';
      row.status.textContent=c.phase==='finished'?'FIN':c.phase==='recovering'?'复位':c.miniBoostPhase==='boost'?'喷':c.slipstreamPhase==='boost'?'尾流':'';
    });
    const events=frame.moments??moments;
    const recent=events.filter(m=>m.tick<=t && m.tick>t-180 && captions[m.type])
      .sort((a,b)=>b.priority-a.priority||b.tick-a.tick);
    const top=recent.filter((m,i,a)=>a.findIndex(v=>v.tick===m.tick && v.slot===m.slot)===i).slice(0,2);
    ribbons.forEach((el,i)=>{const m=top[i];display(el,!!m,m?[captions[m.type],m.slot?number(m.slot)+' 号':'',m.corner,m.line,m.lapTime?.toFixed(3)].filter(Boolean).join(' · '):'');});
    const label=opts.mode==='program'?'赛事录像 · 导播版':opts.mode==='live'?'实时 · 延迟 3 s':'复盘';
    mode.textContent=label;
    const key=Math.floor(t/3);
    if(draw && mapDrawn!==key){draw(cars,teams,top[0],t);mapDrawn=key;}
    for(let i=0;i<3;i++){const sector=events.findLast(m=>m.type==='sector'&&m.index===i&&m.tick<=clockTick);
      splits[i].dataset.status=sector?.status??'';splits[i].title=sector?sector.seconds.toFixed(3)+' s':'';}
    const prior=tl?.gapAt(t-300);
    display(battle,gap!=null&&gap<=1&&cars.length===2&&!cars.some(c=>c.phase==='finished'),'差距 '+gap?.toFixed(2)+' s '+(prior==null?'':gap>prior?'▲':gap<prior?'▼':''));
    const st=events.findLast(m=>m.type==='speed-trap'&&m.tick<=t && m.tick>t-180);
    const same=st?events.filter(m=>m.type==='speed-trap'&&m.name===st.name&&m.tick<=t&&m.tick>t-240):[];
    display(trap,!!st,'测速 · '+(st?.name??'')+'　'+same.map(m=>number(m.slot)+'　'+m.speed.toFixed(1)+' km/h').join('　'));
    const name=venue?.corners?.find(z=>{const s=cars[0].s;return z.from<=z.to?s>=z.from&&s<=z.to:s>=z.from||s<=z.to;})?.name;
    display(corner,!!name&&venue?.cameras?.some(c=>c.id===shot.cam)&&programTime-(shot.start??programTime)<2,name);
    const cumulative=frame.cumulative;
    display(cum,!!cumulative);
    if(cumulative){const {delta,index,total=40,teams:match=teams}=cumulative;
      const who=delta>0?1:0,lead=match?.[who]??{};cumText.textContent='对阵累计 · 第 '+index+'/'+total+' 场　'+(delta===0?'持平':(lead.short??lead.name??(who?'乙队':'甲队'))+'领先 '+Math.abs(delta).toFixed(2)+' s');
      bar.style.setProperty('--a',match?.[0]?.color??colors[0]);bar.style.setProperty('--b',match?.[1]?.color??colors[1]);bar.style.setProperty('--p',(50-42*Math.tanh(delta/10))+'%');}
    display(replay,slow,shot.photo?'照片判定':'回放 ×'+shot.race?.rate);root.classList.toggle('gphoto',!!shot.photo);
    const pursuit=chaseClock({tick:clockTick,cars:board,finishTicks:frame.finishTicks??finishTicks,settledResult:frame.settledResult});
    display(chase,!!pursuit,pursuit);
    display(inst,shot.cam?.startsWith('ONBOARD'));
    if(!inst.hidden){const i=shot.subject?.slot==='right'&&cars[1]?1:0,c=cars[i],a=frame.actions?.[i]??{};
      v.textContent=Math.round(Math.hypot(c.vx,c.vy)*3.6);gas.value=a.throttle??0;brake.value=a.brake??0;
      steer.textContent=(c.actualSteer>0?'◀':'▶')+Math.abs(Math.round(c.actualSteer*100))+'%';lamps.textContent='小喷 '+'●'.repeat(c.miniBoostTier??0)+'○'.repeat(3-(c.miniBoostTier??0))+' · 尾流 '+Math.round((c.slipstreamCharge??0)*100)+'%';}
    const line=frame.line??lastAt(lines,programTime,l=>l.start);
    display(subs,frame.subtitles!==false&&line&&programTime<line.end);
    if(!subs.hidden){role.textContent=line.role??line.speaker;words.textContent=line.text;}
    display(result,!!frame.result);
    if(!result.hidden){const times=frame.result.times??teams.map((team,i)=>tl?.heat.result?.[i?'right':'left']?.finishTimeQ/6e7);
      resultTitle.textContent='本场成绩';resultBody.replaceChildren(...teams.map((team,i)=>{
        const row=elt('div','grow');elt('span','',row,(team.short??team.name??team.displayName)+' · '+(team.number??'')+' 号');
        elt('b','digits',row,Number.isFinite(times[i])&&times[i]>0?times[i].toFixed(3)+' s':(tl?.heat.result?.[team.slot]?.status??'—'));return row;}));
      if(times.length===2 && times.every(Number.isFinite))elt('div','',resultBody,'本场相差 '+Math.abs(times[0]-times[1]).toFixed(3)+' s');}
    const age=programTime-(shot.start??-Infinity);
    display(wipe,shot.transition==='wipe'&&age>=0&&age<.5);
    if(!wipe.hidden)wipe.style.transform='translateX('+((age*4-1)*100)+'%)';
    const moment=slow?events.find(m=>m.id===shot.reason):null,cam=frame.shotCamera??frame.camera;
    const canProject=Array.isArray(cam?.position)&&Array.isArray(cam?.target);
    display(ar,slow&&canProject&&!!moment);
    if(!ar.hidden && tl){
      if(!brakeCache.has(moment.id))brakeCache.set(moment.id,brakePoints(tl,moment,venue));
      const points=brakeCache.get(moment.id);const width=root.clientWidth||1,height=root.clientHeight||1;
      if(ar.width!==width||ar.height!==height){ar.width=width;ar.height=height;}
      const ctx=ar.getContext('2d');ctx.clearRect(0,0,width,height);
      for(const pt of points){const q=sample(tl.track,pt.s);
        const coords=[-1,1].map(k=>roadProject([q.x-k*q.ty*q.width/2,.08,-q.y-k*q.tx*q.width/2],cam,width/height));
        if(coords.some(v=>!v))continue;
        ctx.beginPath();coords.forEach(([x,y],i)=>ctx[i?'lineTo':'moveTo'](x*width,y*height));ctx.lineWidth=3;ctx.strokeStyle=teams[pt.slot==='right'?1:0].color??colors[pt.slot==='right'?1:0];ctx.stroke();
        const later=points.length===2 && pt.s===Math.max(...points.map(p=>p.s));
        ctx.fillStyle='white';ctx.font='bold 14px sans-serif';ctx.fillText(number(pt.slot)+' 号刹车'+(later?' · 晚 '+Math.abs(points[0].s-points[1].s).toFixed(1)+' m':''),coords[0][0]*width,coords[0][1]*height-4);
      }
    }
  }
  return {root,update,dispose(){root.remove();}};
}
