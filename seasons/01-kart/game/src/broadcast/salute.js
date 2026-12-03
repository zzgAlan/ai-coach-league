import * as T from 'three';
import {seed} from '../venue/layout.js';
import {confettiTimes, victoryDuration} from './victory.js';
import './salute.css';

const count = 260;
const dummy = new T.Object3D();
const colors = ['#fff3c6','#ffc64c','#fffef4','#63d5d4'];

export function winnerCaption(host) {
  const card = document.createElement('div');
  card.className = 'winner-caption';
  card.hidden = true;
  const number = document.createElement('b');
  const text = document.createElement('div');
  const title = document.createElement('small');
  const driver = document.createElement('strong');
  text.append(title, driver);
  card.append(number, text);
  host.append(card);
  return (ceremony, teams, numbers, names) => {
    card.hidden = !ceremony;
    if (!ceremony) return;
    const i = ceremony.slot === 'right' ? 1 : 0, team = teams?.[i];
    const who = team?.displayName || team?.name || names?.[i] || '车手';
    title.textContent = '本场胜者';
    driver.textContent = who;
    number.textContent = String(numbers[i] ?? team?.number ?? '').padStart(2,'0');
    card.style.setProperty('--winner-color', team?.color || '#da8547');
  };
}

// All trajectories are sampled from ceremony time. Seeking or pausing requires no particle history.
export function createSalute(key, paint) {
  const root = new T.Group(), random = seed(key);
  const geo = new T.PlaneGeometry(1,1);
  const mat = new T.MeshBasicMaterial({side:T.DoubleSide});
  const paper = new T.InstancedMesh(geo, mat, count);
  paper.frustumCulled = false;
  const palette = [...colors, paint, paint].map(color => new T.Color(color));
  const particles = Array.from({length:count}, (_, i) => {
    paper.setColorAt(i, palette[i % palette.length]);
    return {side:i%2 ? 1:-1, delay:random()*.22, up:2.4+random()*3.5,
      across:.55+random()*1.35, depth:(random()-.54)*1.9,
      spin:random()*6.28, speed:3+random()*6, size:.034+random()*.070};
  });
  root.add(paper);
  const tubeGeo = new T.CylinderGeometry(.105,.13,.41,12);
  const tubeMat = new T.MeshStandardMaterial({color:'#282f39',roughness:.58,metalness:.55});
  const rimGeo = new T.CylinderGeometry(.115,.115,.045,12);
  const rimMat = new T.MeshBasicMaterial({color:'#e8b75d'});
  const standGeo=new T.BoxGeometry(.31,.11,.32),boreGeo=new T.CircleGeometry(.087,12);
  const boreMat=new T.MeshBasicMaterial({color:'#141821'});
  for (const side of [-1,1]){
    const base=new T.Mesh(standGeo,tubeMat);base.position.set(side*1.65,.055,-.32);root.add(base);
    const tube = new T.Mesh(tubeGeo,tubeMat);
    tube.position.set(side*1.65,.22,-.32);tube.rotation.z=side*.32;
    const ring = new T.Mesh(rimGeo,rimMat);ring.position.y=.2;tube.add(ring);
    const bore=new T.Mesh(boreGeo,boreMat);bore.rotation.x=-Math.PI/2;bore.position.y=.224;tube.add(bore);
    root.add(tube);
  }
  function update(seconds,mobile=false) {
    const burst = confettiTimes.findLast(t=>seconds>=t);
    const elapsed = seconds - (burst ?? Infinity);
    paper.count = mobile ? 120 : count;
    for(let i=0;i<paper.count;i++){
      const p=particles[i],t=elapsed-p.delay;
      const y=.38+p.up*t-2.7*t*t;
      if(t<0||y<.03||t>3){dummy.scale.setScalar(0);}
      else {
        const x=p.side*(1.65-p.across*t)+.22*t*Math.sin(p.spin+3*t);
        dummy.position.set(x,y,-.32+p.depth*t+.09*Math.sin(p.spin+4*t));
        dummy.rotation.set(p.speed*t,p.spin+t*2,p.spin-t*3);
        dummy.scale.set(p.size,p.size*.52,1);
      }
      dummy.updateMatrix();paper.setMatrixAt(i,dummy.matrix);
    }
    paper.instanceMatrix.needsUpdate=true;
  }
  function dispose(){
    root.removeFromParent();paper.dispose();
    [geo,mat,tubeGeo,tubeMat,rimGeo,rimMat,standGeo,boreGeo,boreMat].forEach(resource=>resource.dispose());
  }
  return {root,update,dispose};
}

export function portraitCamera(stage,time,aspect,{podium=false,reduced=false}={}){
  const t=T.MathUtils.clamp(time/victoryDuration,0,1);
  const push=reduced?.9:T.MathUtils.smoothstep(t,0,.42);
  const orbit=reduced?0:Math.sin(t*Math.PI)*.19;
  const distance=(podium?4.4:4.0)-push*(podium?1.2:1.1);
  const angle=podium?.09+orbit:.31+orbit;
  const targetHeight=podium?1.05:.60;
  const fov=aspect<1?46:39;
  const retreat=Math.max(1,(podium?.75:1.0)/aspect);
  const eye=new T.Vector3(Math.sin(angle)*distance*retreat,targetHeight+.50+retreat*.16,Math.cos(angle)*distance*retreat);
  const aim=new T.Vector3(0,targetHeight,0);
  stage.updateWorldMatrix(true,false);
  return {position:stage.localToWorld(eye).toArray(),target:stage.localToWorld(aim).toArray(),fov};
}

export function flatSalute(ctx,seconds,w,h,color) {
  const from=confettiTimes.findLast(at=>seconds>=at);
  if(from===undefined)return;
  const age=seconds-from,unit=Math.min(w,h)/4;
  const random=seed('race-flat-celebration'),palette=[...colors,color];
  for(let i=0;i<100;i++){
    const side=i%2?1:-1,delay=random()*.18,k=age-delay;
    const x=side*(1.45-k*(.4+random()*.85)),height=k*(2+random()*2.1)-1.8*k*k;
    const phase=random()*7;
    if(k<0||height<0)continue;
    ctx.save();ctx.translate(w/2+x*unit,h*.74-height*unit);
    ctx.rotate(phase+k*3);ctx.fillStyle=palette[i%palette.length];
    ctx.fillRect(0,0,Math.max(3,unit*.055),Math.max(2,unit*.027));ctx.restore();
  }
}
