import * as T from 'three';
import {settledBoard,chaseClock} from './finish-board.js';
import {coachMood} from './race-signals.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
const font='"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",Arial,sans-serif';
export function boardFactory(root){
  const boards=[], resources=new Map(), live=[];
  function face(p,z,w,h,yaw,type,value,opts={}){
    const key=[type,value,opts.team??'',opts.scroll||false].join('/');
    let resource=resources.get(key);
    if(!resource){
      const c=document.createElement('canvas');c.width=type==='tower'||type==='coach'?512:1024;c.height=type==='coach'?256:128;
      const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;tex.wrapS=T.RepeatWrapping;
      const mat=new T.MeshBasicMaterial({map:tex,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1});
      resource={ctx:c.getContext('2d'),tex,mat,last:'',type,value,opts};
      resources.set(key,resource);
    }
    const mesh=new T.Mesh(new T.PlaneGeometry(w,h),resource.mat);mesh.position.set(p.x,z,-p.y);mesh.rotation.y=yaw;
    root.add(mesh);boards.push(mesh);
    if(type==='screen')live.push({mesh,mat:resource.mat});
    return mesh;
  }
  function batch(){
    const groups=new Map();
    for(const mesh of boards){
      if(mesh.parent!==root||mesh.userData.animatedBoard||live.some(e=>e.mesh===mesh))continue;
      if(!groups.has(mesh.material))groups.set(mesh.material,[]);
      groups.get(mesh.material).push(mesh);
    }
    for(const [mat,meshes] of groups){
      if(meshes.length<2)continue;
      const geos=meshes.map(m=>{m.updateMatrix();return m.geometry.applyMatrix4(m.matrix);});
      const output=new T.Mesh(mergeGeometries(geos),mat);root.add(output);
      meshes.forEach(m=>{root.remove(m);m.geometry.dispose();});
    }
  }
  const name=t=>t?.short||t?.displayName||t?.name||'车队';
  const number=(t,i)=>String(t?.number??(i?21:7)).padStart(2,'0');
  function update(frame,venue){
    const teams=frame.teams||[],t=(frame.tickFloat??frame.tick??0)/60, slot=frame.cars?.findIndex(c=>c.rank===1)===1?1:0, gap=frame.gapSeconds??frame.gap;
    const event=frame.recentMoment,kind=event?.type||event?.kind, eventSlot=event?.slot==='right'?1:0;
    const result=settledBoard(frame.settledResult,teams),fixture=frame.fixtureAward;
    const finalTitle=fixture?(fixture.winner?(fixture.champion?'赛季冠军':'本组晋级')+' · '+number(fixture.winner,0)+' 号 '+name(fixture.winner):'对阵结果待裁定'):result?.headline;
    const finalDetail=fixture?'对阵累计差 '+Math.abs(fixture.gap).toFixed(3)+' s':result?.detail;
    const chase=chaseClock({tick:frame.tickFloat,cars:frame.cars||[],finishTicks:frame.finishTicks,settledResult:frame.settledResult});
    const labels={overtake:'超越！','fastest-lap':'最快圈','last-lap':'最后一圈',finish:'冲线！',reset:'车辆复位'};
    for(const r of resources.values()){
      let line=r.value||'',bottom='', bg='#162d35', fg='#fff5d9', mood='';
      const betweenHeats=r.type==='screen'&&['break','result','grid'].includes(frame.stage);
      if(finalTitle&&!betweenHeats&&['air','bridge','led','tower','screen'].includes(r.type)){
        if(r.type==='tower'&&result&&!fixture){
          const rows=result.rows.map((row,i)=>(result.rows.length>1&&frame.settledResult.winner?'P'+(i+1)+'  ':'')+row.label+'  '+(row.time!=null?'FIN '+row.time.toFixed(3)+' s':row.status));
          [line,bottom='']=rows;
        }else if(r.type==='tower'||r.type==='screen'){
          line=finalTitle;bottom=finalDetail;
        }else{
          line=r.type==='bridge'&&r.opts.team?finalDetail:finalTitle;
          if(r.opts.scroll)r.tex.offset.x=0;
        }
        fg='#ffe1a0';bg='#19252a';
      }else if(r.type==='air'){
        line=Math.floor(Math.max(0,t)/6)%2?'第 '+Math.min(3,(frame.cars?.[slot]?.completedLaps||0)+1)+' / 3 圈':'LIVE · '+number(teams[0],0)+' VS '+number(teams[1],1);
      }else if(r.type==='led'){
        const title=labels[kind];fg=title?'#fffdf1':'#ffb543';bg=title&&Math.floor(t*5)%2&&t-event.tick/60<.6?'#705128':'#171e21';
        const prefix=frame.heatNumber?'第 '+frame.heatNumber+'/'+frame.heatCount+' 场 · ':'';
        const playlist=['AI 教练卡丁车赛 · 第一赛季',name(teams[0])+' '+number(teams[0],0)+'  VS  '+number(teams[1],1)+' '+name(teams[1]),prefix+venue.name+' · '+Math.round(frame.trackLength)+' 米','为 '+name(teams[Math.floor(t/36)%2])+' 加油！'];
        if(line==='直道测速'){
          const speeds=(frame.moments||[]).filter(m=>m.type==='speed-trap'&&m.tick<=frame.tickFloat);
          if(speeds.length)playlist.push('直道测速 · 本场最高 '+Math.round(Math.max(...speeds.map(m=>m.speed)))+' km/h');
        }
        line=title?title+' '+number(teams[eventSlot],eventSlot)+' 号 '+name(teams[eventSlot])+(event.lapTime?' '+event.lapTime.toFixed(3)+' s':''):playlist[Math.floor(Math.max(0,t)/9)%playlist.length];
        if(chase)line=chase;else if(!title && frame.message?.text)line=frame.message.text;
        if(r.opts.scroll)r.tex.offset.x=(t*1.5/18)%1;
      }else if(r.type==='screen'||r.type==='tower'){
        const sampled=Math.floor(frame.tickFloat/30)*30;
        const boardCars=frame.timeline?.pose?.(sampled)||frame.cars||[];
        const leader=boardCars[1]?.rank===1?1:0;
        const delta=frame.timeline?.gapAt?.(sampled)??gap;
        const row=(i,position)=>{
          const car=boardCars[i], finish=(frame.moments||[]).find(m=>m.type==='finish'&&m.slot===(i?'right':'left')&&m.tick<=sampled);
          return 'P'+position+'   '+number(teams[i],i)+'   '+(finish?'FIN '+((finish.timeQ??car?.finishTimeQ??finish.tick*1e6)/6e7).toFixed(3)+' s':position===1?name(teams[i]):Number.isFinite(delta)?'+'+delta.toFixed(2):'—');
        };
        line=row(leader,1);bottom=boardCars.length>1?row(1-leader,2):'';
        if(betweenHeats){
          line=teams.map((team,i)=>number(team,i)+' '+name(team)).join('  ·  ');
          bottom=frame.stage==='grid'?'发车就位':'累计差 '+Math.abs(frame.cumulativeGap||0).toFixed(3)+' s';
        }
      }else if(r.type==='bridge'){
        line=r.opts.team?'第 '+Math.min(3,(frame.cars?.[slot]?.completedLaps||0)+1)+' / 3 圈':number(teams[slot],slot)+' 号领先  '+(Number.isFinite(gap)?gap.toFixed(2)+' s':'');
      }else if(r.type==='clock'){line=Math.floor(t/60).toString().padStart(2,'0')+':'+Math.floor(t%60).toString().padStart(2,'0');}
      else if(r.type==='coach'){
        const i=r.opts.team||0;
        mood=coachMood(frame,i);
        line=name(teams[i])+' · '+(teams[i]?.coachModel||'教练席');
        bottom={calm:'按计划行驶',focus:'跟车中…',happy:'计划通 ✓',nervous:'守住内线！',shock:'重新规划路线…'}[mood];
      }
      const key=[line,bottom,bg,fg,mood].join('/');if(key===r.last)continue;r.last=key;
      const c=r.ctx,W=c.canvas.width,H=c.canvas.height;c.fillStyle=bg;c.fillRect(0,0,W,H);
      c.fillStyle=r.type==='led'?'#ff9c21':'#f47640';c.fillRect(0,0,8,H);
      c.fillStyle=fg;c.textAlign='center';c.textBaseline='middle';
      c.font='bold '+(bottom?H*.34:H*.62)+'px '+font;c.fillText(line,W/2,H*(bottom?.32:.51),W*.95);
      if(r.type==='coach'){
        const happy=mood==='happy',shock=mood==='shock',tight=mood==='focus'||mood==='nervous';
        c.fillStyle=shock?'#ffad8f':mood==='nervous'?'#ffe196':'#9fe9ca';const eyeY=H*.47,unit=H*.035;
        for(const v of [-1,1]){
          c.fillRect(W/2+v*unit*4-unit*.5,eyeY,unit,shock?unit*1.8:unit);
          if(tight)c.fillRect(W/2+v*unit*4-unit*.8,eyeY-unit*.7,unit*1.6,unit*.4);
        }
        c.fillRect(W/2-unit*1.5,eyeY+unit*2,unit*3,shock?unit*1.3:unit*.45);
        if(happy)for(const v of [-1,1])c.fillRect(W/2+v*unit*1.5,eyeY+unit*1.4,unit*.45,unit*.75);
      }
      if(r.type==='led'){c.fillStyle='#11111138';for(let x=0;x<W;x+=6)c.fillRect(x,0,1,H);for(let y=0;y<H;y+=5)c.fillRect(0,y,W,1);}
      if(bottom){c.font='bold '+H*.32+'px '+font;c.fillStyle='#d3efdc';c.fillText(bottom,W/2,H*.74,W*.95);}
      r.tex.needsUpdate=true;
    }
  }
  return {face,batch,update,live};
}
