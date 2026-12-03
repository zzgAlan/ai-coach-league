import * as T from 'three';
import {offsetPoint} from './layout.js';

// Silver strips on each cone catch the light as the two pom-poms turn.
function pomGeometry() {
  const positions=[],colors=[];
  for(let i=0;i<36;i++){
    const y=1-(i+.5)*2/36,r=Math.sqrt(1-y*y),angle=i*Math.PI*(3-Math.sqrt(5));
    const normal=new T.Vector3(r*Math.cos(angle),y,r*Math.sin(angle));
    const cross=new T.Vector3(-Math.sin(angle),0,Math.cos(angle));
    const up=new T.Vector3().crossVectors(normal,cross),tip=normal.clone().multiplyScalar(i%3===0?.60:.51);
    const center=normal.clone().multiplyScalar(.20),corners=[];
    for(let j=0;j<3;j++){
      const a=j*2*Math.PI/3;
      corners.push(center.clone().addScaledVector(cross,Math.cos(a)*.27).addScaledVector(up,Math.sin(a)*.27));
    }
    for(let j=0;j<3;j++){
      const tone=[1,.62,.83][(i+j)%3];
      for(const v of [corners[j],corners[(j+1)%3],tip]){positions.push(v.x,v.y,v.z);colors.push(tone,tone,tone);}
    }
  }
  const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));geo.computeVertexNormals();return geo;
}

function teamBadge(team,color) {
  const canvas=document.createElement('canvas');canvas.width=384;canvas.height=160;
  const c=canvas.getContext('2d');c.fillStyle='#112139';c.fillRect(0,0,384,160);
  c.fillStyle=color;c.fillRect(0,0,122,160);c.fillRect(122,0,262,8);
  c.fillStyle='#fff9e9';c.textAlign='center';c.textBaseline='middle';
  c.font='italic 900 72px Arial';c.fillText((team.number==null?'—':String(team.number).padStart(2,'0')),61,85,102);
  c.textAlign='left';c.font='700 28px sans-serif';c.fillText('应援队',141,54);
  c.font='700 39px sans-serif';c.fillText(team.short||team.displayName||team.name||team.teamId||'',141,109,224);
  const tex=new T.CanvasTexture(canvas);tex.colorSpace=T.SRGBColorSpace;
  return new T.MeshBasicMaterial({map:tex,side:T.DoubleSide});
}

export function cheerFormations(track,venue,teams) {
  const managed=venue?.items.some(x=>x.id==='main-grandstand');
  // The home-straight groups use the service apron and the space between the
  // spectator fence and the first row. Other public circuits have smaller stands.
  const spots=managed?[{s:15,side:'L',gap:1.45,slot:0},{s:20,side:'R',gap:5.12,slot:1}]
    :[{s:7.4,side:'L',gap:2.05,slot:0},{s:13.6,side:'R',gap:2.12,slot:1}];
  if(managed)for(const [id,slot] of [['a-stand',0],['b-stand',1]]){
    const span=venue.items.find(it=>it.id===id)?.span;
    if(span)spots.push({s:(span.from+span.to)/2,side:span.side,gap:span.gap-.65,slot});
  }
  return spots.filter(spot=>teams[spot.slot]);
}

const skins=['#b27655','#eab890','#c78a68','#966143'];
const hair=['#432728','#71422e','#202536','#522f26'];
const white='#fff2d7',navy='#1b2a43';

// Each rigid part follows one joint. Skinning keeps the stage and the whole
// squad in one draw even though the athletes have different tailored uniforms.
function makeCast(shapes,material){
  const pos=[],rgb=[],joint=[],weight=[],bones=[],palette=new Map();
  const transform=new T.Object3D(),v=new T.Vector3();
  let active=0;
  function bone(){
    const b=new T.Bone();active=bones.length;bones.push(b);return b;
  }
  function vertex(x,y,z,c){
    pos.push(x,y,z);rgb.push(c.r,c.g,c.b);joint.push(active,0,0,0);weight.push(1,0,0,0);
  }
  function color(hex){
    if(!palette.has(hex))palette.set(hex,new T.Color(hex));
    return palette.get(hex);
  }
  function part(geometry,x,y,z,w,h,d,hex,roll=0){
    transform.position.set(x,y,z);transform.rotation.set(0,0,roll);
    transform.scale.set(w,h,d);transform.updateMatrix();
    const p=geometry.attributes.position,idx=geometry.index,c=color(hex);
    for(let i=0;i<(idx?.count??p.count);i++){
      v.fromBufferAttribute(p,idx?idx.getX(i):i).applyMatrix4(transform.matrix);vertex(v.x,v.y,v.z,c);
    }
  }
  function box(x,y,z,w,h,d,c,r){part(shapes.box,x,y,z,w,h,d,c,r);}
  function oval(x,y,z,w,h,d,c,r){part(shapes.round,x,y,z,w/2,h/2,d/2,c,r);}
  // Horizontal rings describe the jaw, fitted jersey and fan pleats. Odd
  // skirt vertices sit inside the fold and carry the inner fabric colour.
  function rings(levels,segments,colors,fold=0){
    const pts=levels.map(([y,rx,rz,cz=0])=>Array.from({length:segments},(_,i)=>{
      const a=(i+.5)*2*Math.PI/segments,k=1-(i%2)*fold;
      return [Math.sin(a)*rx*k,y,Math.cos(a)*rz*k+cz];
    }));
    function tri(a,b,d,c){vertex(...a,c);vertex(...b,c);vertex(...d,c);}
    for(let j=1;j<pts.length;j++)for(let i=0;i<segments;i++){
      const n=(i+1)%segments,a=pts[j-1],b=pts[j],cols=colors[j-1];
      const c=color(typeof cols==='string'?cols:cols[i%2]);
      tri(a[i],a[n],b[i],c);tri(a[n],b[n],b[i],c);
    }
    for(let i=1;i<segments-1;i++){
      tri(pts[0][0],pts[0][i+1],pts[0][i],color(navy));
      const top=pts.at(-1);tri(top[0],top[i],top[i+1],color(typeof colors.at(-1)==='string'?colors.at(-1):colors.at(-1)[0]));
    }
  }
  function finish(){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
    g.setAttribute('skinIndex',new T.Uint16BufferAttribute(joint,4));g.setAttribute('skinWeight',new T.Float32BufferAttribute(weight,4));
    g.computeVertexNormals();const mesh=new T.SkinnedMesh(g,material),skeleton=new T.Skeleton(bones);
    mesh.add(...bones);mesh.bind(skeleton);return mesh;
  }
  return {bone,box,oval,rings,finish};
}

function athlete(cast,i,slot,team){
  const {box,oval,rings,bone}=cast,body=bone(),variant=(i+slot)%4;
  const skin=skins[variant],locks=hair[variant],inset='#23354b';
  // Compression shorts under a pleated skirt with a contrast hem and dark
  // folded panels. The waistband joins the narrow waist of the athletic top.
  for(const side of [-1,1])oval(side*.119,.715,0,.205,.27,.23,navy);
  rings([[.61,.375,.232],[.628,.369,.229],[.658,.355,.221],[.725,.315,.205],[.9,.192,.151]],24,
    [[navy,inset],[white,'#d7c8af'],[team,inset],[team,inset]],.19);
  rings([[.878,.197,.155],[.917,.182,.143],[.966,.164,.135],[1.15,.208,.156],[1.235,.205,.142],[1.272,.093,.089]],10,
    [white,team,team,team,team]);
  for(const side of [-1,1])box(side*.082,1.143,.144,.192,.042,.021,white,side*.47);
  oval(0,1.293,.002,.121,.13,.13,skin);
  rings([[1.327,.078,.082,.025],[1.367,.118,.119,.016],[1.437,.147,.142,.008],[1.535,.143,.132],[1.575,.101,.106]],10,[skin,skin,skin,skin]);
  for(const side of [-1,1]){
    oval(side*.057,1.448,.134,.033,.032,.025,navy);
    box(side*.061,1.483,.127,.047,.015,.017,locks,side*.12);
  }
  oval(0,1.423,.145,.034,.036,.036,skin);box(0,1.385,.131,.054,.015,.014,'#8b4847');
  oval(0,1.548,-.019,.329,.196,.308,locks);
  oval(-.078,1.522,.096,.206,.098,.105,locks,.24);
  for(const a of [-1,1])oval(a*.127,1.456,.035,.065,.157,.105,locks,-a*.13);
  const side=variant===3?-1:1,bowX=side*.117;
  if(variant===1){
    // High topknot; its wrap and the two loops rise above the head.
    oval(-.048,1.696,-.051,.218,.211,.198,locks);
    oval(-.041,1.621,-.037,.215,.054,.162,team);
  }else if(variant===2){
    // Jaw-length bob, longer near the temple and shorter at the nape.
    oval(0,1.442,-.082,.344,.29,.221,locks);
    for(const sign of [-1,1])oval(sign*.138,1.43,-.012,.075,.241,.158,locks,-sign*.09);
  }else{
    // The high ponytail arcs out to the side before falling behind a shoulder.
    oval(side*.142,1.591,-.093,.25,.156,.177,locks,-side*.38);
    oval(side*.252,1.445,-.121,.197,.385,.188,locks,side*.30);
    oval(side*.287,1.285,-.115,.132,.20,.135,locks,-side*.34);
  }
  box(0,1.526,.12,.264,.027,.036,team);
  oval(bowX-side*.044,1.607,.055,.136,.099,.076,white,-side*.48);
  oval(bowX+side*.057,1.643,.046,.148,.103,.078,white,side*.53);
  oval(bowX,1.617,.083,.071,.068,.064,team);
  box(bowX+side*.045,1.565,.065,.045,.105,.031,white,side*.37);
  const sides=[];
  for(const sign of [-1,1]){
    const shoe=bone();oval(0,.071,.048,.154,.136,.285,white);
    box(0,.032,.046,.152,.037,.257,navy);box(0,.113,.087,.121,.018,.047,team);
    const leg=bone();oval(0,0,0,.128,1.18,.137,skin);oval(0,-.28,.003,.13,.26,.139,white);
    const upper=bone();oval(0,0,0,.141,1.16,.14,team);
    const lower=bone();oval(0,0,0,.105,1.18,.105,skin);
    sides.push({sign,shoe,leg,upper,lower});
  }
  return {body,sides};
}

function squad(point,spot,teamColor,badge,count,shapes,materials) {
  const root=new T.Group(),angle=point.heading+(spot.side==='R'?Math.PI:0);
  root.position.set(point.x,0,-point.y);root.rotation.y=angle;
  const stageY=.73,width=count*1.35+.45,upstream=spot.side==='L'?-1:1,pole=upstream*(width/2+.25);
  const cast=makeCast(shapes,materials.suit);
  cast.bone();cast.box(0,(stageY-.12)/2,0,width,stageY-.12,1.04,'#384959');
  cast.box(0,stageY-.06,0,width+.12,.12,1.12,'#e9e3d1');
  cast.box(0,stageY*.46,.525,width,.25,.03,teamColor);cast.box(pole,1.5,-.25,.08,3,.08,navy);
  const members=Array.from({length:count},(_,i)=>athlete(cast,i,spot.slot,teamColor));
  const bodies=cast.finish(),poms=new T.InstancedMesh(shapes.pom,materials.foil,count*2);
  poms.instanceMatrix.setUsage(T.DynamicDrawUsage);
  for(const mesh of [bodies,poms]){mesh.boundingSphere=new T.Sphere(new T.Vector3(0,1.7,0),width/2+1.9);root.add(mesh);}
  const banner=new T.Mesh(shapes.sign,badge);banner.position.set(pole+upstream*.14,2.96,.02);banner.rotation.y=upstream*.42;root.add(banner);
  const pose=new T.Object3D(),tint=new T.Color(),up=new T.Vector3(0,1,0),line=new T.Vector3();
  for(let i=0;i<count*2;i++)poms.setColorAt(i,tint.set(i%2?teamColor:white));
  function segment(b,x,y,z,dx,dy,dz){
    line.set(dx,dy,dz);const length=line.length();
    b.position.set(x+dx*.5,y+dy*.5,z+dz*.5);b.scale.y=length;b.quaternion.setFromUnitVectors(up,line.divideScalar(length));
  }
  function update(seconds,energy,reaction){
    let pom=0;
    for(const [i,member] of members.entries()){
      const x=(i-(count-1)/2)*1.35,phase=seconds*4.9+.18*i+spot.slot*.65;
      const sway=Math.sin(phase),cheering=reaction==='celebrate',clapping=reaction==='applaud';
      const bounce=clapping?0:(cheering?.19:energy*.13)*Math.max(0,Math.cos(phase*2));
      const z=.08*(i%2),base=stageY+bounce,shirtTop=base+1.24,shift=.055*sway;
      member.body.position.set(x+shift,base,z);
      for(const {sign,shoe,leg,upper,lower} of member.sides){
        const lift=(clapping?0:cheering?.15:energy*.12)*Math.max(0,sway*sign);
        shoe.position.set(x+sign*.13,base+lift,z);
        segment(leg,x+sign*.13,base+.105+lift,z,shift-sign*.014,.625-lift,-.008);
        const reach=.27+.28*energy+(.13+.39*energy)*Math.sin(phase+sign*.79);
        let dx=sign*(.24+.10*Math.cos(phase+sign*.79)),dy=reach-.16,dz=.15;
        if(cheering){dx=sign*(.24+.10*sway);dy=.53+.15*Math.cos(phase);}
        if(clapping){dx=sign*(.03+.15*Math.cos(phase*2));dy=.015+.045*sway;dz=.38;}
        const shoulder=x+shift+sign*.17;
        segment(upper,shoulder,shirtTop,z,dx*.6,dy*.55,dz*.56);
        segment(lower,shoulder+dx*.6,shirtTop+dy*.55,z+dz*.56,dx*.4,dy*.45,dz*.44);
        pose.position.set(shoulder+dx,shirtTop+dy,z+dz);
        pose.rotation.set(phase*sign,.4*phase,sign*.45);pose.scale.setScalar(.50);pose.updateMatrix();poms.setMatrixAt(pom++,pose.matrix);
      }
    }
    poms.instanceMatrix.needsUpdate=true;
  }
  update(0,0);return {root,update,slot:spot.slot,station:spot.s,lastFrame:null,dispose(){bodies.geometry.dispose();bodies.skeleton.dispose();poms.dispose();}};
}

export function createCheerSquads(track,venue,teams,quality,reduceMotion){
  const root=new T.Group();root.name='Sideline cheer squads';
  const compact=quality==='mobile'||quality==='low';
  const shapes={box:new T.BoxGeometry(),round:new T.IcosahedronGeometry(1,0),pom:pomGeometry(),sign:new T.PlaneGeometry(1.92,.78)};
  const materials={suit:new T.MeshLambertMaterial({vertexColors:true}),foil:new T.MeshLambertMaterial({vertexColors:true,flatShading:true,side:T.DoubleSide})};
  const colors=teams.map((t,i)=>t.color||t.primaryColor||['#df5137','#367ccb'][i]);
  const badges=teams.map((t,i)=>teamBadge(t,colors[i]));
  const groups=cheerFormations(track,venue,teams).map(spot=>{
    const point=offsetPoint(track,spot.s,spot.side,spot.gap);
    const group=squad(point,spot,colors[spot.slot],badges[spot.slot],compact?3:4,shapes,materials);
    group.root.name='Cheer '+(teams[spot.slot].teamId||spot.slot)+' at '+spot.s;
    group.root.userData.slot=spot.slot;
    root.add(group.root);return group;
  });
  root.traverse(n=>n.layers.set(1));
  return {root,update(tick,cars,camera,result){
    const step=reduceMotion?12:compact?4:2,frame=Math.floor(tick/step);
    for(const g of groups){
      g.root.visible=g.root.position.distanceToSquared(camera.position)<(compact?90:145)**2;
      const winner=result?.winner;
      const reaction=!result?'pass':winner===['left','right'][g.slot]?'celebrate':'applaud';
      if(!g.root.visible||(frame===g.lastFrame&&g.root.userData.reaction===reaction))continue;
      const own=cars[g.slot],gap=Number.isFinite(own?.s)?Math.abs(((own.s-g.station+track.length*1.5)%track.length)-track.length*.5):100;
      const intensity=1-Math.min(1,gap/55);
      g.update(reduceMotion?g.slot+.3:frame*step/60,reduceMotion?.3:intensity,reaction);
      g.lastFrame=frame;g.root.userData.reaction=reaction;
    }
  },dispose(){groups.forEach(g=>g.dispose());for(const x of [...Object.values(shapes),...Object.values(materials)])x.dispose();for(const material of badges){material.map.dispose();material.dispose();}}};
}
