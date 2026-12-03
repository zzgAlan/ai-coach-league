// Pure pursuit on the published road ribbon. All distances are in metres.
let rows, length, spec, slot, mergeStart, mergeEnd, yields;
let lastDriftTick, rules, passSide;
const allowDrift = true;

let escapeAttempt;

export function init(info) {
  escapeAttempt = null;
  rows = info.ribbon;
  length = info.trackLengthM;
  spec = info.spec;
  slot = info.slot;
  rules = info.rules;
  passSide = 0;
  const singleFile = rows.filter(row => row[5] < 2 * spec.widthM + 0.25);
  mergeStart = singleFile.length ? singleFile[0][0] - 35 : Infinity;
  mergeEnd = singleFile.length ? singleFile[singleFile.length-1][0] + 10 : -Infinity;
  yields = null;
  lastDriftTick = -1000;
}

function sample(s) {
  s = (s % length + length) % length;
  let lo = 0, hi = rows.length;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (rows[mid][0] <= s) lo = mid;
    else hi = mid;
  }
  return rows[lo];
}

function bend(s) {
  const a = sample(s - 2), b = sample(s + 2);
  return Math.abs(Math.atan2(a[3]*b[4] - a[4]*b[3], a[3]*b[3] + a[4]*b[4])) / 4;
}

function clamp(v, low, high) { return Math.max(low, Math.min(high, v)); }

export function drive({self, other, tick}) {
  // The referee skips decisions during recovery. Start fresh after landing.
  if (escapeAttempt && (tick !== escapeAttempt.lastTick + 3 || self.phase === 'recovering')) escapeAttempt = null;
  if (self.stalled && !escapeAttempt) {
    const nearby = other && (other.phase === 'racing' || other.phase === 'grid') &&
      Math.abs(other.progressMm - self.progressMm) < 3000;
    // When wedged together, let the trailing kart request first.
    const ahead = nearby && (self.progressMm === other.progressMm ? self.rank === 1 : self.progressMm > other.progressMm);
    escapeAttempt = {start:tick, lastTick:tick, progress:self.progressMm, requestAfter:ahead ? 312 : 192, requesting:false};
  }
  if (escapeAttempt) {
    escapeAttempt.lastTick = tick;
    const age = tick - escapeAttempt.start;
    if (!escapeAttempt.requesting && self.progressMm >= escapeAttempt.progress + 6000) escapeAttempt = null;
    else if (age < 72) return {steer:0, throttle:0, brake:1};
    else if (age >= escapeAttempt.requestAfter && (self.stalled || escapeAttempt.requesting)) {
      escapeAttempt.requesting = true;
      return {steer:0, throttle:0, brake:0, reset:true};
    }
    // Keep trying the ordinary line while moving; a short lurch can still leave the kart trapped.
  }
  const speed = Math.hypot(self.vx, self.vy);
  const lead = clamp(2.8 + speed * 0.32, 3, 9);
  const aim = sample(self.s + lead);
  let line = 0;
  let targetSpeed = Math.min(27, spec.driveLimitMps);
  if (other && (other.phase === 'racing' || other.phase === 'grid')) {
    const gap = (other.s - self.s + length * 1.5) % length - length * 0.5;
    if (gap > -2.5 && gap < 12 && Math.abs(self.lateralM - other.lateralM) < 2.5) {
      const room = Math.max(0, aim[5] * 0.5 - 1.2);
      line = (self.lateralM >= other.lateralM ? 1 : -1) * Math.min(room * 0.85, 1.55);
      if (aim[5] < 4.0 && gap > 0 && gap < 6) {
        targetSpeed = Math.max(3, Math.hypot(other.vx, other.vy) - 0.9);
        line = 0;
      }
    }
    // Tuck in on a wide straight, then commit to the passing side with more room.
    // Keep the line through the overlap so that both cars can run alongside.
    const straight = aim[5] >= 6 && bend(self.s + 3) < 0.012 && bend(self.s + 15) < 0.012;
    if (rules.slipstream && straight && gap > -3 && gap <= 12) {
      if (!passSide && self.slipstreamPhase === 'ready') passSide = other.lateralM > 0 ? -1 : 1;
      const edge = aim[5] * 0.5 - 1.2;
      if (passSide) {
        line = clamp(other.lateralM + 2.15 * passSide, -edge, edge);
        targetSpeed = spec.driveLimitMps + 3;
      } else if (gap > 3.5) {
        line = clamp(other.lateralM, -edge, edge);
      }
    } else {
      passSide = 0;
    }
    // Reserve one position before the single-file throat. Keep the same order
    // during braking, including a small tie window resolved by starting slot.
    if (self.s >= mergeStart && self.s < mergeEnd && Math.abs(gap) < 12) {
      if (yields === null) yields = Math.abs(gap) < 0.15 ? slot === 'right' : gap > 0;
      const follower = yields && gap > -3;
      if (follower && gap < 4) targetSpeed = Math.min(targetSpeed, Math.max(0, Math.hypot(other.vx,other.vy)-7));
      const alongside = Math.abs(gap) < 3;
      const side = self.lateralM > other.lateralM ? 1 : -1;
      const room = Math.max(0, aim[5] * 0.5 - 0.90);
      line = alongside && follower ? side * Math.min(1.15,room) : side * Math.min(0.65,room) * Math.max(0,1-Math.abs(gap));
      if (Math.abs(self.lateralM) > 0.22) targetSpeed = Math.min(targetSpeed, 25);
    } else {
      yields = null;
    }
  }
  // Preview the braking distance, keeping a margin for the combined-force limit.
  for (let ahead = 0; ahead <= 62; ahead += 2) {
    const lateral = spec.gripAccel * 0.64;
    const cornerSpeedSq = lateral / Math.max(0.001, bend(self.s + ahead));
    const safeSpeed = Math.sqrt(cornerSpeedSq + 2 * spec.brakeAccel * 0.70 * Math.max(0, ahead - 4));
    targetSpeed = Math.min(targetSpeed, safeSpeed);
  }
  const dx = aim[1] - aim[4] * line - self.x;
  const dy = aim[2] + aim[3] * line - self.y;
  const distance = Math.max(0.5, Math.hypot(dx, dy));
  const h = self.heading;
  const side = (-Math.sin(h)*dx + Math.cos(h)*dy) / distance;
  const forward = Math.cos(h)*dx + Math.sin(h)*dy;
  const desired = forward < 0 ? Math.sign(side || 1) : Math.atan2(2 * spec.wheelbaseM * side, distance) / spec.maxSteerRad;
  let steer = clamp(desired * 1.35 - self.yawRate * 0.06, -1, 1);
  if (forward < 0 || Math.abs(side) > 0.80) targetSpeed = Math.min(targetSpeed, 4);
  const error = targetSpeed - speed;
  // Initiate in a wide, tightening corner. Reassess angle and room every decision.
  const tight = bend(self.s + 3) > 0.053;
  const room = aim[5] >= 8 && Math.abs(self.lateralM) < 1.9;
  const clear = !other || Math.abs(other.progressMm - self.progressMm) > 2900 ||
    Math.abs(other.lateralM - self.lateralM) > 2.1;
  // Finish the heavy braking before trying to charge a clean slide.
  const ready = rules.miniTurbo && self.miniBoostPhase === 'ready';
  const initiate = tick - lastDriftTick > 180 && room && tight && clear && speed >= 8.5 &&
    (!rules.miniTurbo || error >= -0.65);
  const holding = self.driftPhase === 'drift' && tick - lastDriftTick < 45 &&
    !ready && Math.abs(self.slipAngle) < 0.37 && Math.abs(self.lateralM) < 2.0 && tight;
  const drift = allowDrift && (self.driftPhase === 'grip' ? initiate : holding);
  if (drift && self.driftPhase === 'grip') {
    const sign = Math.sign(side);
    steer = sign * Math.max(Math.abs(steer), 0.60);
    lastDriftTick = tick;
  }
  // Hold the arc while the rear slides. The pursuit error still opens the line
  // when the nose rotates past the target. Normal tracking resumes on release.
  if (holding && allowDrift) steer = clamp(steer + 0.8 * self.driftDirection, -1, 1);
  let throttle = clamp(error * 0.75, 0, 1), brake = clamp(-error * 0.55, 0, 1);
  if (rules.miniTurbo && drift && error >= -2) {
    brake = 0;
    throttle = Math.min(throttle, 0.4);
  } else if (!drift && ready && error >= -2) {
    brake = 0;
    throttle = Math.max(throttle, 0.35);
  } else if (self.miniBoostPhase === 'boost' && error >= -1.2) {
    brake = 0;
    throttle = Math.max(throttle, 0.25);
  }
  return {steer, drift, throttle, brake};
}
