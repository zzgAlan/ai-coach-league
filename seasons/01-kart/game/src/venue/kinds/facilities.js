import {brakeBoard} from '../../ui-grand.js';
import {layout} from '../layout.js';
const cream='#e5dfcb',steel='#526972',glass='#88acb7',orange='#e37d48';
export function facilities(ctx,it,g){
  const {length:L,depth:D,height:H,point:p,sign,side}=g,{put,strip,beam,face}=ctx;
  const box=(u,v,z,l,d,h,col)=>put('box',p(u,v),z,l,d,h,col);
  const front=(u,v,z,w,h,type,text='',opts={})=>{const a=p(u,v);return face(a,z,w,h,a.heading+(sign===1?0:Math.PI),type,text,opts);};
  const team=it.team==='right'?1:0,teamCol=ctx.teams[team]?.color||(team?'#4a779e':'#bd6248');
  switch(it.kind){
    case 'brakeBoard': {
      const boxes=[],textures=[];
      brakeBoard(ctx.root,ctx.track,{s:it.at.s,side,centerGap:it.at.gap+D/2,w:D,h:1.6,text:it.id.split('-').at(-1)},boxes,textures);
      boxes.forEach(([x,y,z,l,d,h,col])=>put('box',{x,y},z,l,d,h,col));return true;
    }
    case 'tyreBarrier': {
      const n=Math.ceil(L/.61);
      for(let i=0;i<n;i++)for(let j=0;j<2;j++)for(let k=0;k<3;k++){
        const q=p(((i+.5)/n-.5)*L,(j+.5)*D/2);
        put(j===0?'tyre':'round',q,.14+k*.25,.58,.58,.245,['#343c41','#cb5241','#d6d9d0'][Math.floor(i/4)%3]);
      }
      strip(g,0,.08,.35,.16,'#414345');break;
    }
    case 'pitWall':
      strip(g,0,D,H/2,H,'#c5c4b4');
      for(let u=-L/2;u<=L/2;u+=3)box(u,D*.5,H+.45,.08,.08,.9,steel);
      strip(g,D/2-.025,D/2+.025,H+.85,.065,steel);
      box(0,D+1.6,2.65,4.4,2.25,.16,'#f3e2bb');
      for(const u of [-1.95,1.95])box(u,D+2.45,1.28,.16,.16,2.56,steel);
      for(let i=0;i<2;i++){
        box((i-.5)*1.7,D+1.5,1.85,1.48,.17,1,ctx.teams[i]?.color||[orange,glass][i]);
        front((i-.5)*1.7,D+1.4,1.85,1.36,.85,'coach','',{team:i});
      }break;
    case 'pitLane':
      strip(g,0,D,.013,.026,'#b9b7a9');strip(g,.12,.25,.03,.012,cream);
      for(let u=-L/2+2;u<L/2;u+=8)box(u,D-2,.031,.10,3.2,.012,cream);break;
    case 'pitBuilding':
      box(0,D/2,H*.46,L,D,H*.92,'#d9d4c0');box(0,D/2,H*.73,L+.12,D+.12,H*.3,glass);
      box(0,D/2,H-.17,L,D,.34,cream);
      for(let i=0;i<it.garages;i++){
        const u=((i+.5)/it.garages-.5)*L, col=i<2?(ctx.teams[i]?.color||[orange,steel][i]):'#8e9b99';
        box(u,-.025,1.73,L/it.garages-.52,.12,3.45,col);
        for(let k=0;k<6;k++)box(u,-.097,.42+k*.45,L/it.garages-.72,.025,.035,'#bdc6be');
        box(u,-.035,H*.73,.22,.22,H*.31,cream);
      }
      if(it.booth){box(0,2.4,H+1.17,6,3,2.35,glass);box(0,2.4,H+2.42,6.3,3.2,.15,cream);}
      for(const v of [.2,D-.2]){box(0,v,H+1.05,L,.09,.09,steel);for(let u=-L/2+.2;u<L/2;u+=4)box(u,v,H+.52,.07,.07,1.05,steel);}
      break;
    case 'teamTent':
      for(const u of [-L/2+.2,L/2-.2])for(const v of [.2,D-.2])box(u,v,1.55,.16,.16,3.1,steel);
      box(0,D/2,3.02,L,D,.42,teamCol);put('cone',p(),3.75,L*1.29,D*1.29,1.6,teamCol,p().heading+Math.PI/4);
      box(0,D-1,1,L*.88,.8,.15,cream);front(0,-.04,3,Math.min(7,L),.55,'sign',ctx.teams[team]?.displayName||'车队维修区');
      break;
    case 'podium':
      for(let i=0;i<3;i++){const z=[.9,1.5,.62][i];box((i-1)*L*.27,D*.53,z/2,L*.26,D*.52,z,cream);front((i-1)*L*.27,D*.26,z*.54,L*.19,z*.75,'sign',String([2,1,3][i]));}
      box(0,D-.25,H/2,L,.32,H,steel);front(0,D-.43,H*.7,L*.85,.9,'sign','AI 教练卡丁车赛');break;
    case 'bigScreen':case 'billboard':case 'timingTower':{
      const tower=it.kind==='timingTower', sh=tower?H*.42:Math.min(H*.66,L*9/16);
      if(tower)box(0,D/2,(H-sh)/2,L*.65,D*.65,H-sh,steel);
      else for(const u of [-L*.32,L*.32])box(u,D/2,(H-sh)/2,.45,.45,H-sh,steel);
      box(0,D/2,H-sh/2,L,D,sh,'#263a40');
      const type=tower?'tower':it.kind==='billboard'?'sign':'screen';
      const board=p();
      for(let i=0;i<(tower?4:2);i++){
        const yaw=board.heading+i*(tower?Math.PI/2:Math.PI)+(sign===1?0:Math.PI);
        face({x:board.x+Math.sin(yaw)*(D/2+.02),y:board.y-Math.cos(yaw)*(D/2+.02)},H-sh*.49,L*.97,sh*.90,yaw,type,'AI 教练卡丁车赛 · 第一赛季');
      }break;
    }
    case 'ledRibbon':{
      strip(g,0,D,H/2,H,'#192120');
      const n=Math.ceil(L/6);
      for(let i=0;i<n;i++)front(((i+.5)/n-.5)*L,-.035,.53,L/n,.88,'led',it.text==='speed'?'直道测速':'', {scroll:true});
      break;
    }
    case 'footBridge':{
      const [a,b]=it.legs.map(leg=>layout(ctx.track,{at:leg,size:leg.size}).point());
      const mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2,heading:a.heading},dist=Math.hypot(a.x-b.x,a.y-b.y);
      put('box',mid,it.deckHeight+.16,L,dist+.5,.32,cream);
      [a,b].forEach(k=>put('box',k,it.deckHeight/2,2.6,1.75,it.deckHeight,steel));
      for(const dir of [-1,1]){
        const pos={x:mid.x+Math.cos(a.heading)*L/2*dir,y:mid.y+Math.sin(a.heading)*L/2*dir};
        put('box',pos,it.deckHeight+.84,.18,dist+.5,1,steel,a.heading);
        const yaw=a.heading+dir*Math.PI/2;
        face({x:pos.x+.12*Math.sin(yaw),y:pos.y-.12*Math.cos(yaw)},it.deckHeight+.85,dist,1,yaw,'bridge','',{team:dir<0?1:0});
      }
      ctx.walkways.push({a,b,h:it.deckHeight+.32});break;
    }
    case 'parking':case 'propCluster':{
      const parking=it.kind==='parking',n=parking?it.cars:Number(it.props.split('*')[1]),cols=parking?Math.max(2,Math.floor(L/3.4)):n;
      if(parking)box(0,D/2,.02,L,D,.04,'#9b9e96');
      for(let i=0;i<n;i++){
        const u=((i%cols+.5)/cols-.5)*L,v=(Math.floor(i/cols)+.5)/Math.ceil(n/cols)*D,q=p(u,v);
        const l=parking?2:Math.min(8,L/n-.5),d=parking?4:3,h=parking?.75:2.7,col=['#8b9ca3','#c8c9b5','#bc765c','#667983','#d7d7c3'][i%5];
        put('box',q,h*.65,l,d,h,col);put('box',p(u,v-.3),h*1.32,l*.85,d*.55,h*.65,glass);
        for(const x of [-1,1])for(const y of [-1,1])put('box',p(u+l*.39*x,v+d*.4*y),.32,.35,.48,.57,'#41494b');
      }break;
    }
    case 'marshalPost':box(0,D/2,.7,.16,.16,1.4,cream);box(0,D/2,1.04,.18,.18,.22,orange);break;
    case 'photographer':box(0,D/2,.86,.32,.46,.24,'#25343a');break;
    default:return false;
  }
  return true;
}
