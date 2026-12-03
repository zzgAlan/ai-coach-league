import * as T from 'three';

export function buildSeating(ctx,item,g){
  const {put,strip,beam,rng,people}=ctx,{length:L,depth:D,height:H,point}=g;
  const seats=[], rows=item.rows, base=rows?Math.max(.10,H-rows*.45-(item.roof?3.5:0)):0;
  const color='#d6d6c9',steel='#708184';
  if(rows){
    for(let r=0;r<rows;r++){
      const z=base+.45*(r+1), deck=item.roof?z:.14;
      strip(g,r*.8,(r+1)*.8,z-deck/2,deck,item.roof?color:'#c3c9c8');
      if(ctx.compact){
        for(let u=-L/2;u<L/2;u+=6){
          const end=Math.min(u+5.1,L/2);
          strip(g,r*.8+.19,r*.8+.61,z+.055,.11,Math.round((u+L/2)/6)%2?'#477987':'#e4a36b',u,end);
        }
      }
      const cols=Math.floor(L/.55);
      for(let c=0;c<cols;c++){
        const u=(c+.5-cols/2)*.55;
        if((u+L/2)%12<.9)continue;
        const p=point(u,r*.8+.4);
        if(!ctx.compact)put('box',p,z+.055,.45,.42,.11,Math.floor(c/7)%2?'#477987':'#e4a36b');
        seats.push({p,z:z+.12,u:u/L+.5,seated:true,rank:rng()*.8+r/rows*.22+Math.abs(u/L)*.6});
      }
    }
    const back=base+.45*rows;
    if(D>rows*.8)strip(g,rows*.8,D,back-.13,.26,color);
    for(let u=-L/2+1;u<L/2;u+=item.roof?8:3){
      const a=point(u,D-.4), b=point(u,rows*.8-.35);
      put('box',a,(item.roof?H:back)/2,.23,.23,item.roof?H:back,steel);
      if(!item.roof){
        const c=point(u,.4);put('box',c,base/2,.14,.14,base,steel);
        beam([c.x,c.y,.15],[b.x,b.y,back],.10,steel);
        beam([b.x,b.y,.15],[c.x,c.y,base],.10,steel);
      }
    }
    if(item.roof){
      strip(g,.15,D*.8+.15,H-.15,.30,'#f0eddd');strip(g,.10,.29,H-.49,.70,'#28565a');
      for(let u=-L/2+2;u<L/2;u+=8){
        const a=point(u,D-.4), b=point(u,.4);
        beam([a.x,a.y,H-2],[b.x,b.y,H-.2],.13,steel);
      }
    }
  }else if(item.kind==='spectatorBank'){
    const bands=Math.ceil(D/.5);
    for(let i=0;i<bands;i++){const z=(i+.5)/bands*H;strip(g,i*D/bands,(i+1)*D/bands,z/2,z,Math.floor(i/4)%2?'#89a967':'#93b574');}
  }else if(item.kind==='standingArea') strip(g,0,D,.04,.08,'#adb996');
  if(item.roof){
    const n=Math.ceil(L/8);
    for(let i=0;i<n;i++){
      const a=point((i+.5)*L/n-L/2,.08),yaw=a.heading+(g.sign===1?0:Math.PI);
      ctx.face(a,H-.52,L/n,.74,yaw,'led','',{scroll:true});
    }
  }
  if(!item.crowd)return;
  if(!rows){
    const edge=item.crowd.pose==='sitting-edge', cols=edge?item.crowd.count:Math.max(1,Math.floor(L/.79)), nr=edge?1:Math.max(1,Math.floor(D/.86));
    for(let r=0;r<nr;r++)for(let c=0;c<cols;c++){
      const u=(c+.5+(rng()-.5)*.18)/cols, depth=edge?.22:(r+.5+(rng()-.5)*.16)*D/nr;
      seats.push({p:point((u-.5)*L,depth),z:edge?H-1.6:item.kind==='spectatorBank'?depth/D*H:.085,u,
        seated:edge||(item.crowd.pose==='mixed'&&depth<D/2),rank:rng()*.9+depth/Math.max(1,D)*.2});
    }
  }
  seats.sort((a,b)=>a.rank-b.rank);
  if(seats.length<item.crowd.count)throw Error(item.id+' 观众超过实际座位');
  const selected=seats.slice(0,item.crowd.count).sort((a,b)=>a.u-b.u);
  const supporters=[0,0,0,0,0,0,0,1,1,1,1,1,1,1,2,2,2,2,2,2];
  for(let i=0;i<selected.length;i++){
    const p=selected[i];
    people.push({...p,id:item.id+'-'+i,zone:item.crowd.zone,heading:p.p.heading+(g.sign===1?-1:1)*Math.PI/2,
      team:supporters[(Math.floor(i/9)*7)%20],phase:rng(),temper:rng(),random:rng(),height:rng()<.08?1.1+.2*rng():1.55+.35*rng(),prop:rng()});
  }
}

export function buildFence(ctx,item,g){
  const H=g.height,base=item.meshBase||0, n=Math.max(1,Math.ceil(g.length/3)), vertices=[], uv=[];
  for(let i=0;i<=n;i++){
    const a=g.point((i/n-.5)*g.length);
    ctx.put('box',a,base+(H-base)/2,.085,.085,H-base,'#899697');
    if(i===n)break;
    const b=g.point(((i+1)/n-.5)*g.length);
    ctx.beam([a.x,a.y,H],[b.x,b.y,H],.045,'#889697');
    const v=[[a,base,0],[b,base,1],[b,H,1],[a,base,0],[b,H,1],[a,H,0]];
    for(const [p,z,u] of v){vertices.push(p.x,z,-p.y);uv.push(u*Math.hypot(b.x-a.x,b.y-a.y)/.25,(z-base)/.25);}
  }
  ctx.net.vertices.push(...vertices);ctx.net.uv.push(...uv);
}
export function netMesh(net){
  if(!net.vertices.length)return;
  const canvas=document.createElement('canvas');canvas.width=canvas.height=64;
  const c=canvas.getContext('2d');c.strokeStyle='#d2dad8';c.lineWidth=3;
  for(const y of [-32,32,96]){c.beginPath();c.moveTo(0,y);c.lineTo(64,y+64);c.moveTo(0,y);c.lineTo(64,y-64);c.stroke();}
  const tex=new T.CanvasTexture(canvas);tex.wrapS=tex.wrapT=T.RepeatWrapping;
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(net.vertices,3));geo.setAttribute('uv',new T.Float32BufferAttribute(net.uv,2));
  return new T.Mesh(geo,new T.MeshBasicMaterial({map:tex,alphaTest:.45,side:T.DoubleSide}));
}
