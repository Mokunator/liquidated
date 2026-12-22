import type { Vec3 } from '../types.ts';

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function damp(current: number, target: number, lambda: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

export function hypot2(x: number, z: number): number {
  return Math.sqrt(x * x + z * z);
}

export function copyVec(out: Vec3, x: number, y: number, z: number): void {
  out.x = x;
  out.y = y;
  out.z = z;
}

export function yawForward(yaw: number, out: Vec3): void {
  out.x = -Math.sin(yaw);
  out.y = 0;
  out.z = -Math.cos(yaw);
}

export function yawRight(yaw: number, out: Vec3): void {
  out.x = Math.cos(yaw);
  out.y = 0;
  out.z = -Math.sin(yaw);
}

export function lookDir(yaw: number, pitch: number, out: Vec3): void {
  const cp = Math.cos(pitch);
  out.x = -Math.sin(yaw) * cp;
  out.y = Math.sin(pitch);
  out.z = -Math.cos(yaw) * cp;
}

export function angDelta(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function approachAngle(current: number, target: number, maxStep: number): number {
  const d = angDelta(current, target);
  if (Math.abs(d) <= maxStep) return target;
  return current + Math.sign(d) * maxStep;
}

let rngState = 0x9e3779b9;

export function seedRng(seed: number): void {
  rngState = seed >>> 0 || 1;
}

export function rand(): number {
  rngState = (Math.imul(rngState, 1664525) + 1013904223) >>> 0;
  return rngState / 4294967296;
}

export function randRange(a: number, b: number): number {
  return a + (b - a) * rand();
}

export function randSpread(scale: number, out: Vec3): void {
  const u = rand() * 2 - 1;
  const v = rand() * 2 - 1;
  out.x = u * scale;
  out.y = v * scale;
  out.z = 0;
}
