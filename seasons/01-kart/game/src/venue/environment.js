import * as T from 'three';
export const midday={zenith:'#9fd0f0',horizon:'#e9f3f5',fog:'#cfe0e4',near:140,far:520,
  skyLight:'#f9f8e9',earthLight:'#c6b899',ambient:2.2,sun:'#fff2cd',intensity:2,ground:'#9caf88',sunOffset:[-16,26,13]};
export function buildEnvironment(ctx,preset){
  const {root,track}=ctx,r=track.ribbon;
  const centerX=(Math.min(...r.map(r=>r[1]))+Math.max(...r.map(r=>r[1])))/2;
  const centerY=(Math.min(...r.map(r=>r[2]))+Math.max(...r.map(r=>r[2])))/2;
  const sky=new T.Mesh(new T.SphereGeometry(1150,36,16),new T.ShaderMaterial({side:T.BackSide,depthWrite:false,
    uniforms:{upper:{value:new T.Color(preset.zenith)},lower:{value:new T.Color(preset.horizon)}},
    vertexShader:'varying vec3 vDir; void main(){vDir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'uniform vec3 upper,lower;varying vec3 vDir;void main(){gl_FragColor=vec4(mix(lower,upper,smoothstep(-.04,.73,normalize(vDir).y)),1.);\n#include <colorspace_fragment>\n}'}));
  sky.position.set(centerX,0,-centerY);sky.renderOrder=-10;root.add(sky);
  if(preset.build){preset.build(ctx,centerX,centerY);return;}
  const geo=new T.ConeGeometry(1,1,7),mat=new T.MeshBasicMaterial({color:new T.Color('#8fa67c').lerp(new T.Color(preset.fog),.55),fog:false});
  const hills=new T.InstancedMesh(geo,mat,34),m=new T.Object3D();
  for(let i=0;i<34;i++){
    const a=i*2*Math.PI/34,d=650+ctx.rng()*160,h=40+ctx.rng()*80;
    m.position.set(centerX+d*Math.cos(a),h*.42,-centerY-d*Math.sin(a));m.scale.set(140,h,110);m.updateMatrix();hills.setMatrixAt(i,m.matrix);
  }root.add(hills);
  const clouds=new T.InstancedMesh(new T.IcosahedronGeometry(1,0),new T.MeshBasicMaterial({color:'#ebf0ec',fog:false}),36);
  const positions=Array.from({length:12},()=>[centerX+(ctx.rng()-.5)*1200,126+ctx.rng()*60,-centerY+(ctx.rng()-.5)*1000]);
  ctx.anim.push(t=>{positions.forEach(([x,h,z],i)=>{for(let j=0;j<3;j++){
    m.position.set(centerX+((x-centerX+t*1.5+900)%1800)-900+j*20,h+(j%2)*3,z);m.scale.set(27,7,17);m.updateMatrix();clouds.setMatrixAt(i*3+j,m.matrix);
  }});clouds.instanceMatrix.needsUpdate=true;});
  clouds.frustumCulled=false;root.add(clouds);
}
