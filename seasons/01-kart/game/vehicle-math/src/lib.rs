// All vehicle calculations run in the same scalar Wasm module on both hosts.
use libm::{atan2f as atan2, cosf as cos, sinf as sin};

const DT: f32 = 1.0 / 60.0;
const REAR_GRIP_BIAS: f64 = 0.15;
const STEER_ANGLE: f32 = 28.0 * std::f32::consts::PI / 180.0;
static mut AXLES: [[f32; 8]; 2] = [[0.0; 8]; 2];

#[no_mangle]
pub extern "C" fn rear_grip_bias() -> f64 { REAR_GRIP_BIAS }

#[no_mangle]
pub extern "C" fn atan2f(y: f32, x: f32) -> f32 { atan2(y, x) }
#[no_mangle]
pub extern "C" fn sinf(x: f32) -> f32 { sin(x) }
#[no_mangle]
pub extern "C" fn cosf(x: f32) -> f32 { cos(x) }
#[no_mangle]
pub extern "C" fn magnitude(x: f32, y: f32) -> f32 { (x*x + y*y).sqrt() }
#[no_mangle]
pub extern "C" fn steer_next(q: f32, command: f32, rate: f32) -> f32 {
    q + (command - q).clamp(-rate*DT, rate*DT)
}

// Measure lateral slide relative to the rolling axis in either direction.
// When driving forward, positive means the nose is left of the travel vector.
#[no_mangle]
pub extern "C" fn body_slip(vx: f32, vy: f32, tx: f32, ty: f32) -> f32 {
    if vx*vx+vy*vy < 0.04 { return 0.0; }
    atan2(vx*ty-vy*tx,(vx*tx+vy*ty).abs())
}

// The steering rack responds to steering input and measured slide, with the
// same speed and angle stops as the grip setup. The assist commands the front
// wheels alone. Tire forces still decide whether the vehicle can hold the arc.
#[no_mangle]
pub extern "C" fn drift_steer(
    command: f32, direction: f32, blend: f32, recovering: i32, slip: f32, yaw: f32,
) -> f32 {
    if blend <= 0.0 { return command; }
    let along = command*direction;
    let target_slip = direction * (0.21 + 0.23*along)*blend;
    let bend = direction * (0.04 + 0.09*along);
    let angle = -slip + bend + 1.3*(target_slip-slip) - 0.20*yaw;
    let active = (angle / STEER_ANGLE).clamp(-1.0,1.0);
    if recovering != 0 { command + blend*(active-command) } else { active }
}

#[no_mangle]
pub extern "C" fn axles(
    x: f32, y: f32, angle: f32, vx: f32, vy: f32, yaw: f32,
    steer: f32, throttle: f32, brake: f32, power: f32, drive_limit: f32,
    brake_accel: f32, grip_accel: f32, drift_blend: f32, catch: f32, loss_front: f32, loss_rear: f32
) -> *const f32 {
    let (ex, ey) = (cos(angle), sin(angle));
    let delta = steer * STEER_ANGLE;
    let (dc, ds) = (cos(delta), sin(delta));
    let body_speed = vx*ex + vy*ey;
    let catch = if catch > 0.0 {
        catch.min(1.0)*((magnitude(vx,vy)-10.0)/7.0).clamp(0.0,1.0)
    } else { 0.0 };
    let catch_error = if catch > 0.0 {
        body_slip(vx,vy,ex,ey) + 0.52*yaw
    } else { 0.0 };
    let drive = if throttle < 0.0 {
        -(-throttle * power).min(((drive_limit + body_speed) / DT).max(0.0))
    } else {
        (throttle * power).min(((drive_limit - body_speed) / DT).max(0.0))
    };
    for i in 0..2 {
        let front = i == 0;
        let arm = if front {0.65} else {-0.65};
        let (rx, ry) = (arm*ex, arm*ey);
        let (fx, fy) = if front {(ex*dc-ey*ds, ey*dc+ex*ds)} else {(ex, ey)};
        let (wx, wy) = (vx-yaw*ry, vy+yaw*rx);
        let (u, v) = (wx*fx+wy*fy, wy*fx-wx*fy);
        let mut longitudinal = if brake > 0.0 || throttle == 0.0 {
            let decel = if brake > 0.0 {brake*brake_accel} else {0.16};
            if u == 0.0 {0.0} else {-u.signum() * (75.0*decel).min(75.0*u.abs()/DT)}
        } else { 75.0*drive };
        let mut lateral = -5500.0 * atan2(v, u.abs().max(2.5));
        // Soften both axles, especially the rear, in a commanded slide. Longitudinal
        // demand, each axle’s friction circle and the collider are unchanged.
        if drift_blend > 0.0 {
            let loss = if front {loss_front} else {loss_rear*(1.0-catch)};
            lateral *= 1.0-loss*drift_blend;
        }
        let requested = magnitude(longitudinal, lateral);
        let bias = if front {1.0} else {1.0 + REAR_GRIP_BIAS as f32*(1.0-drift_blend)};
        let limit = 75.0 * grip_accel * bias;
        if requested > limit {
            let scale = limit/requested;
            longitudinal *= scale;
            lateral *= scale;
        }
        // When catching a slide, reduce the axle force feeding the predicted
        // yaw error. Switch axles as the nose swings back to avoid overshoot.
        // This only removes lateral force from inside the axle's friction circle.
        if catch > 0.0 && arm*lateral*catch_error > 0.0 {
            lateral *= 1.0 - 0.85*catch*(catch_error.abs()/0.27).min(1.0);
        }
        let jx = (longitudinal*fx - lateral*fy)*DT;
        let jy = (longitudinal*fy + lateral*fx)*DT;
        unsafe { AXLES[i] = [jx,jy,x+rx,y+ry,requested,longitudinal,lateral,v]; }
    }
    std::ptr::addr_of!(AXLES).cast()
}

// Project a contact point attached to either collider using its pre-step pose.
// Both impulses share the midpoint of the two projected geometric points.
#[no_mangle]
pub extern "C" fn angular_impulse(
    ax: f32, ay: f32, a: f32, bx: f32, by: f32, b: f32,
    lx1: f32, ly1: f32, lx2: f32, ly2: f32,
    nx: f32, ny: f32, jn: f32, jt: f32, slot2: i32,
) -> f32 {
    let (ca, sa, cb, sb) = (cos(a),sin(a),cos(b),sin(b));
    let px = ((ax + (ca*lx1-sa*ly1)) + (bx + (cb*lx2-sb*ly2)))*0.5;
    let py = ((ay + (sa*lx1+ca*ly1)) + (by + (sb*lx2+cb*ly2)))*0.5;
    let (jx, jy) = (jn*nx-jt*ny, jn*ny+jt*nx);
    if slot2 == 1 {(px-bx)*jy-(py-by)*jx} else {-(px-ax)*jy+(py-ay)*jx}
}
