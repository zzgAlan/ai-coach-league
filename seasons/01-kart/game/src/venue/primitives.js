import * as T from 'three';

export const world=(x,y,h=0)=>new T.Vector3(x,h,-y);
export function createPrimitives(root,compact=false){
  const shapes={box:new T.BoxGeometry(1,1,1),round:new T.CylinderGeometry(.5,.5,1,compact?6:10),
    cone:new T.ConeGeometry(.5,1,8),ball:new T.SphereGeometry(.5,compact?6:10,compact?4:7)};
  shapes.tyre=shapes.round;shapes.foliage=shapes.cone;shapes.leaves=shapes.ball;shapes.canopy=shapes.cone;
  shapes.flag=new T.BoxGeometry(1,1,1,8,2,1);
  const wind={value:0},soft=new T.MeshLambertMaterial({flatShading:true}),cloth=soft.clone();
  for(const [material,flag] of [[soft,false],[cloth,true]]){
    material.customProgramCacheKey=()=>flag?'flag-wave':'leaf-sway';
    material.onBeforeCompile=shader=>{
      shader.uniforms.uWind=wind;
      const bend=flag?'transformed.z+=(sin(uWind*4.+position.x*7.+phase)*2.2+cos(uWind*6.-position.x*10.)*.68)*(position.x+.5);'
        :'transformed.x+=sin(uWind*1.55+phase)*.018*(position.y+.5);';
      shader.vertexShader='uniform float uWind;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n float phase=instanceMatrix[3].x*.13+instanceMatrix[3].z*.09;'+bend);
    };
  }
  const impact={value:new T.Vector3(0,0,0)},impactMat=new T.MeshLambertMaterial({flatShading:true});
  impactMat.onBeforeCompile=s=>{
    s.uniforms.uImpact=impact;
    s.vertexShader='uniform vec3 uImpact;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n float wobble=max(0.,1.-distance(instanceMatrix[3].xz,uImpact.xy)/6.)*uImpact.z;transformed.x+=wobble*position.y;');
  };
  const temp=new T.Object3D(), color=new T.Color(), buckets=new Map();
  const matte=new T.MeshLambertMaterial({flatShading:true}), up=new T.Vector3(0,1,0);
  function put(shape,p,z,l,d,h,col,yaw=p.heading||0,rx=0,rz=0){
    temp.position.set(p.x,z,-p.y);temp.scale.set(l,h,d);temp.rotation.set(rx,yaw,rz,'YXZ');
    save(shape,col);
  }
  function save(shape,col){
    const key=shape;
    if(!buckets.has(key))buckets.set(key,{shape,items:[]});
    temp.updateMatrix();buckets.get(key).items.push([temp.matrix.clone(),col]);
  }
  function beam(a,b,width,col){
    const start=world(...a),end=world(...b),v=end.sub(start);
    temp.position.copy(start).addScaledVector(v,.5);temp.scale.set(width,v.length(),width);
    temp.quaternion.setFromUnitVectors(up,v.normalize());save('box',col);
  }
  function flush(){
    for(const {shape,items} of buckets.values()){
      const mesh=new T.InstancedMesh(shapes[shape],shape==='tyre'?impactMat:shape==='flag'?cloth:['leaves','foliage','canopy'].includes(shape)?soft:matte,items.length);
      items.forEach(([m,c],i)=>{mesh.setMatrixAt(i,m);mesh.setColorAt(i,color.set(c));});
      mesh.receiveShadow=mesh.castShadow=true;root.add(mesh);
    }
    buckets.clear();
  }
  function strip(g,lo,hi,z,h,color,start=-g.length/2,end=g.length/2){
    const n=Math.max(1,Math.ceil((end-start)/3)), v=(lo+hi)/2;
    for(let i=0;i<n;i++){
      const a=g.point(lerp(start,end,i/n),v),b=g.point(lerp(start,end,(i+1)/n),v);
      const dx=b.x-a.x,dy=b.y-a.y;
      put('box',{x:(a.x+b.x)/2,y:(a.y+b.y)/2},z,Math.hypot(dx,dy)+.008,hi-lo,h,color,Math.atan2(dy,dx));
    }
  }
  function lerp(a,b,t){return a+(b-a)*t;}
  return {put,beam,strip,flush,setWind(time){wind.value=time;},setImpact(x,y,amount){impact.value.set(x,-y,amount);}};
}
