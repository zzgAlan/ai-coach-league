// Human input is limited before the referee quantizes its three-tick command.
export function steerLock(speedMps,spec){
  const alphaSat=75*spec.gripAccel/5500;
  const required=1.3*spec.gripAccel/Math.max(speedMps*speedMps,1)+0.4*alphaSat;
  return Math.min(1,Math.max(0.10,required/spec.maxSteerRad));
}

export function humanSteering(rawSteer,speedMps,spec,drift,fine){
  const speedLimit=drift?1:steerLock(speedMps,spec);
  const fineFactor=fine&&!drift?0.4:1;
  return {rawSteer,speedMps,speedLimit,fineFactor,steer:rawSteer*speedLimit*fineFactor};
}

export const tierNames=['','一档','二档','三档'];
const reasons={wall:'擦墙',brake:'刹车',rammer:'追尾',car:'碰车',reverse:'倒车',recovery:'复位',
  route:'偏离行车方向',expired:'出喷超时',release:'提前松漂'};
export function cutReason(e){
  if(e?.type!=='mini-boost-phase'||e.payload.to!=='idle')return '';
  return reasons[e.payload.reason]||'';
}
