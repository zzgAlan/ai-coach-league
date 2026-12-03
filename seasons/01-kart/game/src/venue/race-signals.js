// These signals are display-only and depend exclusively on the current race frame.
const slotId = i => i === 0 ? 'left' : 'right';
const celebrates = new Set(['overtake','re-pass','fastest-lap','finish']);
const setbacks = new Set(['wall-heavy','wall-light','spin','reset']);

export function teamReaction(frame, team, windowTicks = 180) {
  const own = slotId(team), tick = frame.tickFloat;
  return frame.moments?.findLast(event => {
    if (event.tick > tick || tick - event.tick >= windowTicks) return false;
    return (event.slot === own && (celebrates.has(event.type) || setbacks.has(event.type))) ||
      (event.victim === own && event.type === 'rear-end');
  });
}

export function coachMood(frame, team) {
  const event = teamReaction(frame,team);
  if (event && !celebrates.has(event.type)) return 'shock';
  if (event && (event.type !== 'finish' || frame.cars?.[team]?.rank === 1)) return 'happy';
  const gap = frame.gapSeconds ?? frame.gap ?? frame.timeline?.gapAt?.(frame.tickFloat);
  if (Number.isFinite(gap) && gap < .3 && frame.cars?.[team]?.rank === 1) return 'nervous';
  if (Number.isFinite(gap) && gap < 1) return 'focus';
  return 'calm';
}

export function crewGesture(frame, team) {
  const event = teamReaction(frame,team,150);
  if (!event) return 'idle';
  if (celebrates.has(event.type)) return frame.tickFloat - event.tick < 48 ? 'high-five' : 'idle';
  return 'head-hold';
}

export function blueFlagTarget(cars, length) {
  if (cars.length !== 2 || cars.some(car => car.phase && car.phase !== 'racing')) return null;
  const progress = car => car.progressMm == null ? car.completedLaps * length + car.s : car.progressMm / 1000;
  const [leader, trailer] = progress(cars[0]) >= progress(cars[1]) ? cars : [cars[1],cars[0]];
  const diff = progress(leader) - progress(trailer);
  if (diff < length - 150) return null;
  const remaining = (length - diff % length) % length;
  const speed = car => car.speed ?? Math.hypot(car.vx,car.vy);
  const closing = speed(leader) - speed(trailer);
  return closing > 0 && remaining <= Math.min(150,closing * 3) ? trailer : null;
}
