import * as T from 'three';

function localURL(path, base) {
  if (typeof path !== 'string' || !path.trim()) throw Error('缺少美术资源路径');
  const url = new URL(path, base);
  if (url.origin !== location.origin || !['http:','https:'].includes(url.protocol)) throw Error('美术资源须来自同源站点');
  return url.href;
}

async function bytes(spec, base, signal) {
  const path = typeof spec === 'string' ? spec : spec?.path;
  const url = localURL(path,base);
  const response = await fetch(url,{mode:'same-origin',redirect:'error',signal});
  if (!response.ok) throw Error('读取美术资源失败（'+response.status+'）');
  const data = await response.arrayBuffer();
  if (spec?.sha256) {
    const digest = await crypto.subtle.digest('SHA-256',data);
    const hex = Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
    if (hex !== String(spec.sha256).toLowerCase()) throw Error('美术资源指纹不符');
  }
  return {data,url};
}

function release(model) {
  if (!model) return;
  const objects=new Set(),images=new Set();
  model.scene.removeFromParent();
  model.scene.traverse(node=>{
    if(node.geometry) objects.add(node.geometry);
    if(node.skeleton) objects.add(node.skeleton);
    for(const mat of [].concat(node.material||[])) {
      objects.add(mat);
      for(const value of Object.values(mat))if(value?.isTexture){objects.add(value);images.add(value.source?.data);}
    }
  });
  for(const object of objects)object.dispose();
  for(const img of images)img?.close?.();
}

async function modelFile(spec, base, signal) {
  const {data}=await bytes(spec,base,signal);
  const head=new DataView(data);
  if (data.byteLength<20 || head.getUint32(0,true)!==0x46546c67 || head.getUint32(4,true)!==2) throw Error('需要 glTF 2.0 二进制模型');
  const asset=JSON.parse(new TextDecoder().decode(new Uint8Array(data,20,head.getUint32(12,true))));
  if ([...(asset.buffers||[]),...(asset.images||[])].some(row=>row.uri&&!row.uri.startsWith('data:'))) throw Error('请将贴图和网格嵌入 GLB');
  const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js');
  const model=await new GLTFLoader().parseAsync(data,'');
  if(signal.aborted){release(model);signal.throwIfAborted();}
  model.scene.traverse(node=>{if(node.isMesh){node.castShadow=true;node.receiveShadow=true;node.userData.teamArt=true;}});
  return model;
}

function named(root, mapping, name) {
  const node=root.getObjectByName(mapping?.[name]||name);
  if(!node)throw Error('美术模型缺少挂点 '+name);
  return node;
}

function relative(node) {
  node.updateWorldMatrix(true,false);
  return node.matrixWorld.clone();
}

function aimedAt(joint,child,target) {
  const origin=joint.getWorldPosition(new T.Vector3());
  const from=child.getWorldPosition(new T.Vector3()).sub(origin).normalize();
  const to=target.clone().sub(origin).normalize();
  if(!from.lengthSq()||!to.lengthSq())return;
  const world=joint.getWorldQuaternion(new T.Quaternion()).premultiply(new T.Quaternion().setFromUnitVectors(from,to));
  joint.quaternion.copy(joint.parent.getWorldQuaternion(new T.Quaternion()).invert().multiply(world));
  joint.updateWorldMatrix(false,true);
}

// A two-link arm keeps its authored elbow plane while moving the hand to a wheel grip.
function grip(chain,target) {
  const [upper,lower,hand]=chain;
  const shoulder=upper.getWorldPosition(new T.Vector3()),elbow=lower.getWorldPosition(new T.Vector3());
  const wrist=hand.getWorldPosition(new T.Vector3()),a=shoulder.distanceTo(elbow),b=elbow.distanceTo(wrist);
  if(a*b<1e-8)return;
  const axis=target.clone().sub(shoulder).normalize(),bend=elbow.sub(shoulder);
  bend.addScaledVector(axis,-bend.dot(axis));
  if(bend.lengthSq()<1e-8){bend.set(0,-1,0);bend.addScaledVector(axis,-bend.dot(axis));}
  const d=T.MathUtils.clamp(shoulder.distanceTo(target),Math.abs(a-b)+1e-6,a+b-1e-6);
  const along=(a*a-b*b+d*d)/(2*d);
  const goal=shoulder.clone().addScaledVector(axis,along).addScaledVector(bend.normalize(),Math.sqrt(Math.max(0,a*a-along*along)));
  aimedAt(upper,lower,goal);aimedAt(lower,hand,target);
}

export function createTeamArtBinding({group,shell=false,displayDefault=()=>{},onError=()=>{}}) {
  let key='',lastTeam=null,controller,active,lastPose={clip:'seated',seconds:0};
  function clear(){
    controller?.abort();controller=null;displayDefault(true);
    if(active){
      active.mixer.stopAllAction();active.mixer.uncacheRoot(active.driver.scene);
      active.root.removeFromParent();release(active.driver);release(active.skin);active=null;
    }
    onError('');
  }
  function pose(state) {
    lastPose=state;if(!active)return;
    const {root,mixer,clips,torso,chains,grips,steering,rotations,driver}=active;
    const action=clips[state.clip]||clips.seated;
    for(const [node,quat] of rotations)node.quaternion.copy(quat);
    if(active.action!==action){
      active.action?.stop();action.reset().play();active.action=action;
    }
    // Reset authored arm transforms first. Unkeyed joints must not accumulate IK across seeks.
    const loop=state.clip==='drive'||state.clip==='seated';
    action.time=loop?Math.max(0,state.seconds)%action.getClip().duration:T.MathUtils.clamp(state.seconds,0,action.getClip().duration);
    mixer.update(0);
    for(const [node,quat] of rotations)quat.copy(node.quaternion);
    active.driver.scene.visible=state.driverVisible!==false;
    root.visible=state.visible!==false;
    if(state.clip==='drive'){
      torso.rotation.z-=.07*(state.brake||0)+.055*(state.impact||0);
      driver.scene.updateWorldMatrix(true,true);
      const center=steering, steer=.47*(state.steer||0);
      for(let i=0;i<2;i++){
        const target=grips[i].clone().sub(center).applyAxisAngle(new T.Vector3(0,1,0),steer).add(center);
        grip(chains[i],root.localToWorld(target));
      }
    }
    if(state.fade!=null && active.fade!==state.fade){
      active.fade=state.fade;
      for(const [mat,opacity,transparent] of active.materials){
        mat.opacity=opacity*state.fade;mat.transparent=transparent||state.fade<1;mat.needsUpdate=true;
      }
    }
  }
  function change(team){
    if(team===lastTeam)return;
    lastTeam=team;
    const source=team?.artManifest;
    const next=source?JSON.stringify([source,team.teamId,team.number,team.color]):'';
    if(key===next)return;
    key=next;clear();
    if(!source)return;
    return load(team,source,next);
  }
  async function load(team,source,next){
    const request=new AbortController();controller=request;const {signal}=request;
    let driver,skin;
    try{
      const {data,url}=await bytes(source,document.baseURI,signal);
      const manifest=JSON.parse(new TextDecoder().decode(data));
      if(!manifest.teamId||team.teamId&&manifest.teamId!==team.teamId||Number(manifest.number)!==Number(team.number))throw Error('美术清单的队伍或号码不符');
      driver=await modelFile(manifest.driver,url,signal);
      // The shell supplies the seat, steering and grip references in common chassis coordinates.
      skin=await modelFile(manifest.shell,url,signal);
      const anchor=n=>relative(named(skin.scene,manifest.anchors,n));
      const chassis=anchor('shellRoot').invert(),seat=new T.Matrix4().multiplyMatrices(chassis,anchor('seat'));
      const position=n=>new T.Vector3().setFromMatrixPosition(new T.Matrix4().multiplyMatrices(chassis,anchor(n)));
      position('headRef');
      const steering=position('steeringWheel'),grips=[position('gripL'),position('gripR')];
      const rig=n=>named(driver.scene,manifest.rig,n),origin=relative(rig('seat')).invert();
      const torso=rig('torso');rig('head');
      const chains=['L','R'].map(side=>['upperArm','forearm','hand'].map(n=>rig(n+side)));
      const trophyHand=manifest.rig?.trophyR?rig('trophyR'):chains[1][2];
      const rotations=[torso,...chains.flat()].map(node=>[node,node.quaternion.clone()]);
      const clips={},mixer=new T.AnimationMixer(driver.scene);
      for(const name of ['greet','mount','seated','drive','finish']){
        const clip=driver.animations.find(c=>c.name===(manifest.animations?.[name]||name));
        if(!clip||clip.duration<=0)throw Error('车手模型缺少有效动作 '+name);
        clips[name]=mixer.clipAction(clip);clips[name].clampWhenFinished=true;clips[name].setLoop(T.LoopOnce,1);
      }
      const root=new T.Group(),driverMount=new T.Group();
      if(shell){skin.scene.applyMatrix4(chassis);root.add(skin.scene);}
      driverMount.applyMatrix4(shell?seat.multiply(origin):origin);
      driverMount.add(driver.scene);root.add(driverMount);root.name='team-art:'+manifest.teamId;
      const materials=new Map();
      root.traverse(node=>{for(const m of [].concat(node.material||[]))if(!materials.has(m)){
        if(m.name==='team-primary'&&team.color)m.color?.set(team.color);
        materials.set(m,[m,m.opacity,m.transparent]);
      }});
      signal.throwIfAborted();group.add(root);
      active={root,skin,driver,mixer,clips,trophyHand,torso,chains,grips,steering,rotations,materials:[...materials.values()]};
      pose(lastPose);displayDefault(false,/^#[0-9a-f]{6}$/i.test(manifest.wheelPaint)?manifest.wheelPaint:null);
    }catch(error){
      if(controller===request)clear();
      release(driver);release(skin);
      if(error.name!=='AbortError'&&key===next)onError((team.short||team.name||team.teamId||'车队')+'美术加载失败，使用示范模型。'+error.message);
    }
  }
  return {change,pose,hand(side){return (side==='right'?active?.trophyHand:active?.chains[0][2])||null;},dispose(){key='';lastTeam=null;clear();}};
}
