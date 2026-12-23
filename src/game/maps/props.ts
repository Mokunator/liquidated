import { SIDES, type Facets } from '../engine/geometry.ts';
import type { Solid } from './map.ts';
import { dimensions, type Art } from './materials.ts';

const IRON = 0x2b353f, STEEL = 0x8d9aa4, YELLOW = 0xeab021, WOOD = 0xb98149, DARK_WOOD = 0x8a5a31;

/** A shipping container, whichever way it lies. `name` goes on the long sides. */
export function container(a: Art, b: Solid, name: string, ink = '#fff3dc'): void {
  const { x, y, z, w, h, d } = dimensions(b), along = w > d, long = Math.max(w, d), wide = Math.min(w, d), m = a.steel;
  // u runs the length of it, v across.
  const box = (color: number, u: number, up: number, v: number, l: number, t: number, k: number, bevel = 0): void => {
    m.box(color, x + (along ? u : v), y + up, z + (along ? v : u), along ? l : k, t, along ? k : l, bevel);
  };
  box(b.color, 0, 0, 0, long - 4, h - 2, wide - 5);
  const ribs = Math.round(long / 12.5);
  for (const s of SIDES) {
    for (let i = 0; i < ribs; i++) box(b.color, (i - (ribs - 1) / 2) * (long - 14) / ribs, 0, s * (wide / 2 - 2.4), 6.4, h - 14, 3.6, 0.9);
    for (const q of SIDES) {
      box(IRON, 0, q * (h / 2 - 3), s * (wide / 2 - 2), long, 6, 4);
      box(IRON, s * (long / 2 - 3), 0, q * (wide / 2 - 3), 6, h, 6);
      box(IRON, s * (long / 2 - 2), q * (h / 2 - 3), 0, 4, 6, wide);
      for (const v of SIDES) box(YELLOW, s * (long / 2 - 5), q * (h / 2 - 4.5), v * (wide / 2 - 5), 10.6, 9.4, 10.6);
    }
    const yaw = along ? (s > 0 ? 0 : Math.PI) : s * Math.PI / 2, off = wide / 2 + 0.7;
    a.label(name, x + (along ? 0 : s * off), y + 6, z + (along ? s * off : 0), long * 0.62, ink, '', yaw);
  }
  // Doors on one end, a plain wall on the other.
  for (const q of SIDES) {
    box(b.color, long / 2 - 0.6, 0, q * wide * 0.235, 2.4, h - 17, wide * 0.44, 0.8);
    for (const v of [0.12, 0.33]) box(STEEL, long / 2 + 1, 0, q * wide * v, 1.8, h - 9, 1.8);
    box(STEEL, long / 2 + 1.8, -10, q * wide * 0.225, 1.6, 2.4, wide * 0.23);
  }
  for (let i = -3; i <= 3; i++) box(b.color, -long / 2 + 0.8, 0, i * wide / 8, 3, h - 17, 6);
}

export function crate(a: Art, b: Solid): void {
  const { x, y, z, w, h, d } = dimensions(b), t = a.trim;
  t.box(DARK_WOOD, x, y, z, w - 5, h - 3, d - 5);
  for (let i = 0; i < 4; i++) t.box(i % 2 ? WOOD : 0xa9733e, x, b.miny + (i + 0.5) * h / 4, z, w - 3, h / 4 - 1, d - 3);
  for (const s of SIDES) for (const q of SIDES) {
    t.box(0xd09a5d, x + s * (w / 2 - 3), y, z + q * (d / 2 - 3), 6, h, 6, 0.6);
    t.box(0xd09a5d, x, y + q * (h / 2 - 3), z + s * (d / 2 - 2), w - 9, 6, 4);
    t.box(0xd09a5d, x + s * (w / 2 - 2), y + q * (h / 2 - 3), z, 4, 6, d - 9);
  }
  for (const s of SIDES) t.box(0xc28b50, x, y, z + s * (d / 2 - 1.8), Math.hypot(w - 12, h - 12), 5, 2.6, 0, 0, 0, s * Math.atan2(h - 12, w - 12));
}

/** Posts, two rails and a kick plate, filling a thin box. */
export function railing(m: Facets, b: Solid, color = YELLOW, post = IRON): void {
  const { x, z, w, h, d } = dimensions(b), along = w > d, long = Math.max(w, d), n = Math.max(1, Math.round(long / 46));
  const bar = (y: number, t: number) => m.box(color, x, b.miny + y, z, along ? long : t, t, along ? t : long);
  bar(h - 1.6, 3.4);
  bar(h * 0.55, 2.2);
  m.box(post, x, b.miny + 4, z, along ? long : 2.4, 8, along ? 2.4 : long);
  for (let i = 0; i <= n; i++) {
    const u = (i / n - 0.5) * (long - 3);
    m.box(post, x + (along ? u : 0), b.miny + h / 2, z + (along ? 0 : u), 3, h, 3);
  }
}

/** Open steel treads over the solid steps, with a yellow nose on each. */
export function tread(a: Art, b: Solid, climbsX: boolean, body = 0x4a5763, nose = YELLOW, plate = 0x6b7986): void {
  const { x, z, w, h, d } = dimensions(b), top = b.maxy;
  a.steel.box(body, x, b.miny + h / 2 - 1, z, w - (climbsX ? 0 : 2), h - 2, d - (climbsX ? 2 : 0)).box(plate, x, top - 1.2, z, w, 2.4, d);
  for (const s of SIDES) a.steel.box(nose, x + (climbsX ? s * (w / 2 - 1.3) : 0), top - 0.5, z + (climbsX ? 0 : s * (d / 2 - 1.3)), climbsX ? 2.6 : w, 1.4, climbsX ? d : 2.6);
}

export function hazard(m: Facets, x: number, y: number, z: number, w: number, h: number, d: number): void {
  const along = w > d, long = Math.max(w, d), n = Math.max(2, Math.round(long / 18));
  for (let i = 0; i < n; i++) {
    const u = ((i + 0.5) / n - 0.5) * long;
    m.box(i % 2 ? 0x1f262d : YELLOW, x + (along ? u : 0), y, z + (along ? 0 : u), along ? long / n : w, h, along ? d : long / n);
  }
}

/** A lamp on a pole. The head faces `yaw`. */
export function lamp(a: Art, x: number, z: number, h: number, yaw: number, y = 0): void {
  const dx = Math.sin(yaw), dz = Math.cos(yaw);
  a.steel.tube(0x3c4852, [x, y, z], [x, y + h, z], 5, 3.4, 8).tube(0x3c4852, [x, y + h - 3, z], [x + dx * 34, y + h + 9, z + dz * 34], 3, 2.4, 6)
    .box(0x2b353f, x + dx * 42, y + h + 10, z + dz * 42, 14, 6, 30, 1.5, 0, yaw).box(0x59656f, x, y + 5, z, 17, 10, 17, 2);
  a.lamps.box(0xffe3ad, x + dx * 42, y + h + 6.6, z + dz * 42, 10, 1, 25, 0, 0, yaw);
}
