import {
  ACCELERATE,
  AIR_ACCELERATE,
  AIR_SPEED_CAP,
  CROUCH_FACTOR,
  FRICTION,
  STOP_SPEED,
  WALK_FACTOR,
} from '../constants.ts';
import type { Vec3 } from '../types.ts';
import { hypot2 } from './math.ts';

export function applyFriction(vel: Vec3, dt: number, onGround: boolean): void {
  if (!onGround) return;
  const speed = hypot2(vel.x, vel.z);
  if (speed < 0.1) {
    vel.x = 0;
    vel.z = 0;
    return;
  }
  const control = speed < STOP_SPEED ? STOP_SPEED : speed;
  const drop = control * FRICTION * dt;
  let next = speed - drop;
  if (next < 0) next = 0;
  next /= speed;
  vel.x *= next;
  vel.z *= next;
}

export function accelerate(
  vel: Vec3,
  wishx: number,
  wishz: number,
  wishspeed: number,
  accel: number,
  dt: number,
): void {
  const current = vel.x * wishx + vel.z * wishz;
  const add = wishspeed - current;
  if (add <= 0) return;
  // Walking and crouching still have to overcome stop-speed friction.
  let accelSpeed = accel * dt * Math.max(165, wishspeed);
  if (accelSpeed > add) accelSpeed = add;
  vel.x += accelSpeed * wishx;
  vel.z += accelSpeed * wishz;
}

export function airAccelerate(
  vel: Vec3,
  wishx: number,
  wishz: number,
  wishspeed: number,
  dt: number,
): void {
  const wishspd = wishspeed > AIR_SPEED_CAP ? AIR_SPEED_CAP : wishspeed;
  const current = vel.x * wishx + vel.z * wishz;
  const add = wishspd - current;
  if (add <= 0) return;
  let accelSpeed = AIR_ACCELERATE * wishspeed * dt;
  if (accelSpeed > add) accelSpeed = add;
  vel.x += accelSpeed * wishx;
  vel.z += accelSpeed * wishz;
}

export function wishSpeedFor(
  maxSpeed: number,
  walking: boolean,
  crouching: boolean,
): number {
  let s = maxSpeed;
  if (crouching) s *= CROUCH_FACTOR;
  else if (walking) s *= WALK_FACTOR;
  return s;
}

export function groundMove(
  vel: Vec3,
  wishx: number,
  wishz: number,
  wishspeed: number,
  dt: number,
): void {
  applyFriction(vel, dt, true);
  // Brake only the component opposing the new input. A diagonal tap mustn't
  // cancel momentum along the wall or give the player an extra speed boost.
  const opposing = -(vel.x * wishx + vel.z * wishz);
  if (opposing > 0) {
    const brake = Math.min(opposing, dt * 2900);
    vel.x += brake * wishx;
    vel.z += brake * wishz;
    if (brake === opposing) return;
  }
  accelerate(vel, wishx, wishz, wishspeed, ACCELERATE, dt);
}

export function airMove(
  vel: Vec3,
  wishx: number,
  wishz: number,
  wishspeed: number,
  dt: number,
): void {
  airAccelerate(vel, wishx, wishz, wishspeed, dt);
}
