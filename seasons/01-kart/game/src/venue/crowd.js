import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

const neutral=['#674e55','#839594','#d3cdb7','#ac9375','#576c91','#8c534d','#648463','#c4b57f'];
const skins=['#d7a581','#bf8865','#e0b899','#935f48','#c79f7c'];
const xyBox=(w,h,d,x,y,z)=>new T.BoxGeometry(w,h,d).translate(x,y,z);
const glslHeader=`
attribute vec4 aPerson;
attribute vec4 aSeat;
uniform float uTime,uDensity,uMid;
uniform sampler2D uSignals;
attribute float aYaw;
varying vec2 vPropUV;
varying float vProp,vTeam;
varying vec3 vTint;
vec3 spinZ(vec3 p,float a){return vec3(cos(a)*p.x-sin(a)*p.y,sin(a)*p.x+cos(a)*p.y,p.z);}
`;
export function createCrowd(people,zones,teams=[],allowParasols=false){
  const group=new T.Group(), data=new Float32Array(16*3*4), tex=new T.DataTexture(data,16,3,T.RGBAFormat,T.FloatType);
  tex.needsUpdate=true;
  const uniforms={uSignals:{value:tex},uTime:{value:0},uDensity:{value:1},uMid:{value:60}};
  const lower=mergeGeometries([xyBox(.19,.42,.12,0,.21,.105),xyBox(.19,.42,.12,0,.21,-.105),
    xyBox(.20,.42,.13,0,.63,.105),xyBox(.20,.42,.13,0,.63,-.105)]);
  const parts=[lower,xyBox(.23,.51,.40,0,1.055,0),xyBox(.23,.24,.225,0,1.46,0),
    xyBox(.11,.57,.11,0,-.285,0),xyBox(.11,.57,.11,0,-.285,0),xyBox(.25,.095,.25,-.01,1.597,0),
    new T.BoxGeometry(1,1,1),
    mergeGeometries([xyBox(.22,.09,.082,0,0,-.067),xyBox(.22,.09,.082,0,0,.067),xyBox(.1,.055,.14,-.03,0,0)]),
    mergeGeometries([xyBox(.022,.72,.022,0,.3,0),new T.ConeGeometry(.51,.25,8).translate(0,.74,0)])];
  const canvas=document.createElement('canvas');canvas.width=512;canvas.height=256;
  const ctx=canvas.getContext('2d');
  for(let row=0;row<4;row++){
    ctx.fillStyle=['#b16349','#497299','#44665b','#73586b'][row];ctx.fillRect(0,row*64,512,64);
    ctx.font='bold 45px "PingFang SC","Microsoft YaHei",sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#fff9db';
    const team=teams[row];ctx.fillText(row<2?(team?.short||team?.displayName||team?.number||[7,21][row])+' 加油！':['漂起来！','刹车晚一点'][row-2],256,row*64+34,495);
  }
  const placards=new T.CanvasTexture(canvas);placards.colorSpace=T.SRGBColorSpace;uniforms.uSigns={value:placards};
  const ids=new Map(zones.map((z,i)=>[z.id,i])),tmp=new T.Object3D(),col=new T.Color();
  parts.forEach((geo,part)=>{
    const members=part===7?people.filter(k=>k.prop>=.41&&k.prop<.44)
      :part===8?people.filter(k=>allowParasols&&!k.seated&&k.prop>=.44&&k.prop<.48):people;
    if(!members.length){geo.dispose();return;}
    const person=[],seat=[],yaws=[];
    for(const k of members){
      yaws.push(k.heading);person.push(k.phase,k.team,k.temper,k.prop);
      seat.push(ids.get(k.zone),k.seated?1:0,k.u,k.random);
    }
    geo.setAttribute('aYaw',new T.InstancedBufferAttribute(new Float32Array(yaws),1));
    geo.setAttribute('aPerson',new T.InstancedBufferAttribute(new Float32Array(person),4));
    geo.setAttribute('aSeat',new T.InstancedBufferAttribute(new Float32Array(seat),4));
    const mat=new T.MeshLambertMaterial();
    mat.customProgramCacheKey=()=>String(part);
    mat.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,uniforms);
      shader.vertexShader=glslHeader+shader.vertexShader.replace('#include <begin_vertex>',`
      vec3 transformed=position;
      vProp=aPerson.w;vTeam=aPerson.y;vPropUV=uv;
      float zone=aSeat.x, phase=aPerson.x*6.28318;
      vec4 s0=texture2D(uSignals,vec2((zone+.5)/16.,1./6.)),s1=texture2D(uSignals,vec2((zone+.5)/16.,.5)),state=texture2D(uSignals,vec2((zone+.5)/16.,5./6.));
      float joy=aPerson.y<.5?s0.y:aPerson.y<1.5?s0.z:0., despair=aPerson.y<.5?s0.w:aPerson.y<1.5?s1.x:0.;
      float wave=s1.z>=0.?exp(-pow((aSeat.z-s1.z)/.065,2.)):0.;
      float E=clamp(max(s0.x,wave),0.,1.),arm=mix(.1,1.0+sin(uTime*20.+phase)*.26,smoothstep(.26,.49,E+aPerson.z*.11));
      arm=mix(arm,2.62+.22*sin(uTime*11.+phase),smoothstep(.56,.8,E+aPerson.z*.15));
      arm=mix(arm,2.76,smoothstep(.2,.48,max(joy,despair)));arm=mix(arm,1.98,smoothstep(.3,.62,s1.y));
      float seated=aSeat.y*(1.-smoothstep(.30,.50,max(E,joy)+aPerson.z*.10));
      float jump=.22*abs(sin(uTime*13.82+phase))*smoothstep(.27,.6,joy)+.06*wave;
      float hip=-.52*seated;
      `+[
        `if(position.y>=.42){transformed.x+=(.84-position.y)*seated;transformed.y+=(.84-position.y)*seated;}else{transformed.x+=.42*seated;transformed.y+=.42*seated;}transformed.y+=hip;`,
        `transformed.y+=hip;transformed.x+=.02*sin(uTime*1.8+phase);`,
        `float ang=clamp(atan(sin(s1.w-aYaw),cos(s1.w-aYaw)),-1.22,1.22)+.12*sin(phase);
          transformed.xz=mat2(cos(ang),-sin(ang),sin(ang),cos(ang))*transformed.xz;
          transformed.y+=hip;transformed.x+=.025*sin(phase+uTime*1.4);`,
        `transformed=spinZ(transformed,arm)+vec3(0.,1.26+hip,-.245+.1*despair);`,
        `if(aPerson.w>=.41&&aPerson.w<.44)arm=1.95;if(aPerson.w<.12 && E>.27)arm=2.60+.23*sin(uTime*7.5+phase);if(aPerson.w>=.27&&aPerson.w<.33)arm=2.82;transformed=spinZ(transformed,arm)+vec3(0.,1.26+hip,.245-.10*despair);`,
        `transformed.y+=hip;`,
        `vec3 dims=aPerson.w<.12?vec3(.045,.41,.59):aPerson.w<.27?vec3(.045,.16,.092):aPerson.w<.33?vec3(.055,.49,.80):vec3(.095,.14,.09);
        if(aPerson.w<.12&&E>.27)arm=2.6+.23*sin(uTime*7.5+phase);
        if(aPerson.w<.33&&aPerson.w>=.27)arm=2.82;
        transformed=position*dims+spinZ(vec3(0.,-.53,0.),arm)+vec3(.01,1.29+hip,.25);`,
        `transformed+=vec3(.21,1.46+hip,0.);`,
        `transformed=spinZ(transformed,.095*sin(uTime*1.7+phase)) + vec3(.05,1.25+hip,.26);`
      ][part]+`
      transformed.y+=jump;
      if(aSeat.y>.5)transformed.y-=.30;
      if(aSeat.w>=uDensity || (state.x>uMid && ${[0,5,6,7,8].includes(part)?'true':'false'}) || (state.x>160.) ${part===6?'|| aPerson.w>=.41':''})transformed=vec3(0.);
      `);
      if(part===6)shader.fragmentShader='uniform sampler2D uSigns;varying vec2 vPropUV;varying float vProp,vTeam;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      if(vProp>=.27&&vProp<.33){
        vec2 uv=vec2(vPropUV.x,1.-(vTeam+1.-vPropUV.y)/4.);
        diffuseColor.rgb=texture2D(uSigns,uv).rgb;
      }else if(vProp<.12){diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.91,.89,.74),step(.44,vPropUV.y)*step(vPropUV.y,.58));}
      `);
    };
    const mesh=new T.InstancedMesh(geo,mat,members.length);
    members.forEach((k,i)=>{
      const j=Math.floor(k.temper*431),h=k.height/1.66;
      tmp.position.set(k.p.x,k.z,-k.p.y);tmp.scale.setScalar(h);tmp.rotation.y=k.heading;tmp.updateMatrix();mesh.setMatrixAt(i,tmp.matrix);
      const shirt=k.team<2?teams[k.team]?.color||['#c47a60','#507a9b'][k.team]:neutral[j%neutral.length];
      const skin=skins[j%skins.length];col.set([neutral[(j+2)%8],shirt,skin,shirt,shirt,k.phase<.3?shirt:'#574743',
        k.prop<.12?shirt:k.prop<.27?'#b6d6d8':k.prop<.33?'#f8edc7':'#e4906e','#334952',shirt][part]);
      mesh.setColorAt(i,col);
    });
    mesh.computeBoundingSphere();group.add(mesh);
  });
  // Distant people share one alpha-cut silhouette batch. Keep their seat colours and
  // wave positions so crossing the distance boundary does not reshuffle the stands.
  const vertices=[],colours=[],uv=[],zoneIds=[],indices=[];
  people.forEach((person,i)=>{
    const h=person.height*(person.seated?.66:1),w=person.height*.145,c=Math.cos(person.heading+Math.PI/2),s=Math.sin(person.heading+Math.PI/2);
    const shirt=person.team<2?teams[person.team]?.color||['#bd7459','#557d9e'][person.team]:neutral[i%neutral.length];
    const tint=new T.Color(shirt);
    for(const [u,v] of [[-1,0],[1,0],[1,1],[-1,1]]){
      vertices.push(person.p.x+u*c*w,person.z+v*h,-person.p.y-u*s*w);
      colours.push(tint.r,tint.g,tint.b);uv.push((u+1)/2,v);zoneIds.push(ids.get(person.zone));
    }
    const k=i*4;indices.push(k,k+1,k+2,k,k+2,k+3);
  });
  const proxyGeo=new T.BufferGeometry();proxyGeo.setIndex(indices);
  for(const [name,array,size] of [['position',vertices,3],['color',colours,3],['uv',uv,2],['zone',zoneIds,1]])proxyGeo.setAttribute(name,new T.Float32BufferAttribute(array,size));
  const proxy=new T.Mesh(proxyGeo,new T.ShaderMaterial({side:T.DoubleSide,vertexColors:true,uniforms,
    vertexShader:`attribute float zone;uniform sampler2D uSignals;uniform float uTime;varying vec3 c;varying vec2 p;varying float hide;
      void main(){p=uv;c=color;float z=(zone+.5)/16.;vec4 a=texture2D(uSignals,vec2(z,1./6.));hide=step(160.,texture2D(uSignals,vec2(z,5./6.)).x);
      vec3 pos=position;pos.y+=a.x*.12*sin(uTime*(3.+8.*a.x)+position.x*.28);
      gl_Position=projectionMatrix*modelViewMatrix*vec4(pos,1.);}`,
    fragmentShader:`varying vec3 c;varying vec2 p;varying float hide;void main(){
      if(hide<.5||p.y>.78&&abs(p.x-.5)>.23||p.y<.35&&abs(p.x-.5)<.08)discard;
      gl_FragColor=vec4(p.y>.78?vec3(.69,.49,.34):p.y<.35?c*.38:c,1.);
      #include <colorspace_fragment>
    }`}));
  group.add(proxy);
  return {root:group,update(t,sig,eye,density=1,mid=60){
    uniforms.uTime.value=t;uniforms.uDensity.value=density;uniforms.uMid.value=mid;
    zones.forEach((z,i)=>{
      data.set(sig.subarray(i*8,i*8+4),i*4);data.set(sig.subarray(i*8+4,i*8+8),64+i*4);
      data[128+i*4]=Math.hypot(z.x-eye.x,z.y+eye.z,eye.y);
    });tex.needsUpdate=true;
  },dispose(){tex.dispose();placards.dispose();}};
}
