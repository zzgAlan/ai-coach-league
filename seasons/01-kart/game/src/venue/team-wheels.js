import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// The original axle pivot, track width, rolling radius and steering animation drive both wheel styles.
export function wheelCover(radius,width,side,alloy){
  const pieces=[],rubber='#242932',bead='#171d24',metal='#879294',hub='#34414b';
  function piece(geometry,color,x=0,y=0,z=0){
    const g=geometry.index?geometry.toNonIndexed():geometry;
    g.translate(x,y,z);
    const c=new T.Color(color),rgb=new Float32Array(g.attributes.position.count*3);
    for(let i=0;i<rgb.length;i+=3)c.toArray(rgb,i);
    g.setAttribute('color',new T.BufferAttribute(rgb,3));pieces.push(g);
  }
  const half=width/2;
  const profile=[[.50,-1],[.79,-1],[.94,-.91],[.995,-.71],[1,-.55],[1,.55],[.995,.71],[.94,.91],[.79,1],[.50,1]];
  const tire=new T.LatheGeometry(profile.map(([r,z])=>new T.Vector2(radius*r,half*z)),32);
  piece(tire.rotateX(Math.PI/2),rubber);
  const face=side*(half+.003);
  const ring=(r,tube,color,z)=>piece(new T.TorusGeometry(r,tube,8,32),color,0,0,z);
  const disc=(r,h,n,color,z)=>piece(new T.CylinderGeometry(r,r,h,n).rotateX(Math.PI/2),color,0,0,z);
  disc(radius*.60,width*.93,24,hub,0);
  ring(radius*.75,.0035,bead,face);
  ring(radius*.57,.011,alloy,face);
  for(let k=0;k<6;k++){
    const angle=k*Math.PI/3;
    const g=new T.BoxGeometry(radius*.4,radius*.095,.012);
    g.translate(radius*.33,0,0).rotateZ(angle+.18);piece(g,alloy,0,0,face);
  }
  disc(radius*.195,.025,12,metal,face);
  disc(radius*.105,.017,6,bead,face+side*.012);
  return new T.Mesh(mergeGeometries(pieces),new T.MeshStandardMaterial({vertexColors:true,roughness:.71,metalness:.16,side:T.DoubleSide}));
}
