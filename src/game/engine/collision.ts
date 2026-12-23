import { GROUND_SNAP, MAP_HALF, MAP_WALL, SKIN, STEP_HEIGHT } from '../constants.ts';
import type { AABB, Brush, RayHit, Vec3 } from '../types.ts';

const _hit: RayHit = {
  hit: false,
  dist: 0,
  nx: 0,
  ny: 1,
  nz: 0,
  px: 0,
  py: 0,
  pz: 0,
  brushIndex: -1,
};

export function makeRayHit(): RayHit {
  return {
    hit: false,
    dist: 0,
    nx: 0,
    ny: 1,
    nz: 0,
    px: 0,
    py: 0,
    pz: 0,
    brushIndex: -1,
  };
}

export function resetRayHit(h: RayHit): void {
  h.hit = false;
  h.dist = 0;
  h.nx = 0;
  h.ny = 1;
  h.nz = 0;
  h.px = 0;
  h.py = 0;
  h.pz = 0;
  h.brushIndex = -1;
}

function touchesFootprint(x: number, z: number, r: number, b: AABB): boolean {
  const dx = x - Math.max(b.minx, Math.min(b.maxx, x));
  const dz = z - Math.max(b.minz, Math.min(b.maxz, z));
  return dx * dx + dz * dz < r * r;
}

export function playerOverlaps(
  x: number,
  y: number,
  z: number,
  height: number,
  radius: number,
  b: AABB,
): boolean {
  return y < b.maxy && y + height > b.miny && touchesFootprint(x, z, radius, b);
}

export function fits(pos: Vec3, height: number, radius: number, brushes: readonly Brush[]): boolean {
  for (let i = 0; i < brushes.length; i++) {
    if (playerOverlaps(pos.x, pos.y, pos.z, height, radius, brushes[i]!)) return false;
  }
  return true;
}

export function rayAABB(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  b: AABB,
  maxDist: number,
): number {
  let tmin = 0;
  let tmax = maxDist;

  if (Math.abs(dx) < 1e-8) {
    if (ox < b.minx || ox > b.maxx) return -1;
  } else {
    const inv = 1 / dx;
    let t1 = (b.minx - ox) * inv;
    let t2 = (b.maxx - ox) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }

  if (Math.abs(dy) < 1e-8) {
    if (oy < b.miny || oy > b.maxy) return -1;
  } else {
    const inv = 1 / dy;
    let t1 = (b.miny - oy) * inv;
    let t2 = (b.maxy - oy) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }

  if (Math.abs(dz) < 1e-8) {
    if (oz < b.minz || oz > b.maxz) return -1;
  } else {
    const inv = 1 / dz;
    let t1 = (b.minz - oz) * inv;
    let t2 = (b.maxz - oz) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }

  return tmin;
}

function fillNormal(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  dist: number,
  b: AABB,
  out: RayHit,
): void {
  const px = ox + dx * dist;
  const py = oy + dy * dist;
  const pz = oz + dz * dist;
  out.px = px;
  out.py = py;
  out.pz = pz;
  const dx0 = Math.abs(px - b.minx);
  const dx1 = Math.abs(px - b.maxx);
  const dy0 = Math.abs(py - b.miny);
  const dy1 = Math.abs(py - b.maxy);
  const dz0 = Math.abs(pz - b.minz);
  const dz1 = Math.abs(pz - b.maxz);
  let best = dx0;
  out.nx = -1;
  out.ny = 0;
  out.nz = 0;
  if (dx1 < best) {
    best = dx1;
    out.nx = 1;
  }
  if (dy0 < best) {
    best = dy0;
    out.nx = 0;
    out.ny = -1;
    out.nz = 0;
  }
  if (dy1 < best) {
    best = dy1;
    out.nx = 0;
    out.ny = 1;
    out.nz = 0;
  }
  if (dz0 < best) {
    best = dz0;
    out.nx = 0;
    out.ny = 0;
    out.nz = -1;
  }
  if (dz1 < best) {
    out.nx = 0;
    out.ny = 0;
    out.nz = 1;
  }
}

export function raycastWorld(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  brushes: readonly Brush[],
  out: RayHit,
): boolean {
  resetRayHit(out);
  let best = maxDist;
  let hitIndex = -1;
  for (let i = 0; i < brushes.length; i++) {
    const b = brushes[i]!;
    if (b.clip) continue;
    const t = rayAABB(ox, oy, oz, dx, dy, dz, b, best);
    if (t >= 0 && t < best) {
      best = t;
      hitIndex = i;
    }
  }
  if (hitIndex < 0) return false;
  out.hit = true;
  out.dist = best;
  out.brushIndex = hitIndex;
  fillNormal(ox, oy, oz, dx, dy, dz, best, brushes[hitIndex]!, out);
  return true;
}

export function losClear(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  brushes: readonly Brush[],
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (dist < 1e-4) return true;
  const inv = 1 / dist;
  return !raycastWorld(ax, ay, az, dx * inv, dy * inv, dz * inv, dist - 0.5, brushes, _hit);
}

export interface MoveResult {
  onGround: boolean;
  stepped: boolean;
}

// At 128 Hz the fastest actor moves < 3 units/tick, well inside its radius.
// Resolve the horizontal contact along the rounded Minkowski boundary rather
// than treating the player as a box (which catches on the ends of walls).
function slide(pos: Vec3, vel: Vec3 | null, radius: number, b: Brush): void {
  const dx = pos.x - Math.max(b.minx, Math.min(b.maxx, pos.x));
  const dz = pos.z - Math.max(b.minz, Math.min(b.maxz, pos.z));
  const dist = Math.sqrt(dx * dx + dz * dz);
  if (dist < 1e-6) return; // Deep overlaps after spawn are handled by depenetrate.
  const nx = dx / dist, nz = dz / dist;
  pos.x += nx * (radius + SKIN - dist);
  pos.z += nz * (radius + SKIN - dist);
  if (!vel) return;
  const inward = Math.min(0, vel.x * nx + vel.z * nz);
  vel.x -= inward * nx;
  vel.z -= inward * nz;
}

export function moveActor(
  pos: Vec3,
  vel: Vec3,
  dt: number,
  height: number,
  radius: number,
  brushes: readonly Brush[],
  wasOnGround: boolean,
  out: MoveResult,
): MoveResult {
  const fromY = pos.y;
  const up = vel.y > 0;
  pos.y += vel.y * dt;
  if (vel.y !== 0) {
    for (let i = 0; i < brushes.length; i++) {
      const b = brushes[i]!;
      const crossed = up ? fromY + height <= b.miny && pos.y + height >= b.miny
                         : fromY >= b.maxy && pos.y <= b.maxy;
      if (!crossed || !touchesFootprint(pos.x, pos.z, radius, b)) continue;
      pos.y = up ? b.miny - height - SKIN : b.maxy + SKIN;
      vel.y = 0;
    }
  }
  pos.x += vel.x * dt;
  pos.z += vel.z * dt;
  const canStep = wasOnGround && !up;
  out.stepped = false;
  for (let pass = 0; pass < 3; pass++) {
    let contact = false;
    for (let i = 0; i < brushes.length; i++) {
      const b = brushes[i]!;
      if (!playerOverlaps(pos.x, pos.y, pos.z, height, radius, b)) continue;
      if (canStep && b.maxy <= fromY + STEP_HEIGHT) {
        const oldY = pos.y;
        pos.y = b.maxy + SKIN;
        if (fits(pos, height, radius, brushes)) {
          out.stepped = true;
          continue;
        }
        pos.y = oldY;
      }
      slide(pos, vel, radius, b);
      contact = true;
    }
    if (!contact) break;
  }
  let support = -Infinity;
  if (!up) {
    const down = canStep ? STEP_HEIGHT + SKIN : GROUND_SNAP;
    for (let i = 0; i < brushes.length; i++) {
      const b = brushes[i]!;
      if (b.maxy > pos.y || b.maxy < pos.y - down || b.maxy <= support) continue;
      if (touchesFootprint(pos.x, pos.z, radius, b)) support = b.maxy;
    }
  }
  out.onGround = support !== -Infinity;
  if (out.onGround) {
    pos.y = support + SKIN;
    vel.y = 0;
  }
  return out;
}

export function probeGround(
  pos: Vec3,
  height: number,
  radius: number,
  brushes: readonly Brush[],
): boolean {
  const y = pos.y - GROUND_SNAP;
  for (let i = 0; i < brushes.length; i++) {
    const b = brushes[i]!;
    if (
      y < b.maxy &&
      pos.y + height > b.miny &&
      pos.y <= b.maxy + GROUND_SNAP + 0.5 &&
      pos.y >= b.maxy - GROUND_SNAP - 0.6 &&
      touchesFootprint(pos.x, pos.z, radius, b)
    ) {
      return true;
    }
  }
  return false;
}

export function separateCircles(
  ax: { x: number; z: number },
  bx: { x: number; z: number },
  minDist: number,
  aShare: number,
): boolean {
  const dx = bx.x - ax.x;
  const dz = bx.z - ax.z;
  const d2 = dx * dx + dz * dz;
  if (d2 >= minDist * minDist) return false;
  const d = Math.sqrt(d2) || 0.0001;
  const push = (minDist - d) / d;
  const nx = dx * push;
  const nz = dz * push;
  ax.x -= nx * aShare;
  ax.z -= nz * aShare;
  bx.x += nx * (1 - aShare);
  bx.z += nz * (1 - aShare);
  return true;
}

export function arenaLimit(radius: number, half = MAP_HALF): number {
  return half - MAP_WALL - radius - SKIN;
}

export function clampToArena(pos: Vec3, radius: number, half = MAP_HALF): void {
  const limit = arenaLimit(radius, half);
  if (pos.x < -limit) pos.x = -limit;
  else if (pos.x > limit) pos.x = limit;
  if (pos.z < -limit) pos.z = -limit;
  else if (pos.z > limit) pos.z = limit;
}

export function offPlayableMap(pos: Vec3, half = MAP_HALF): boolean {
  return pos.y < -8 || Math.abs(pos.x) > half - 2 || Math.abs(pos.z) > half - 2;
}

export function depenetrate(
  pos: Vec3,
  height: number,
  radius: number,
  brushes: readonly Brush[],
): void {
  for (let iter = 0; iter < 6; iter++) {
    let stuck = false;
    for (let i = 0; i < brushes.length; i++) {
      const b = brushes[i]!;
      if (!playerOverlaps(pos.x, pos.y, pos.z, height, radius, b)) continue;
      stuck = true;
      const ox1 = pos.x + radius - b.minx;
      const ox2 = b.maxx - (pos.x - radius);
      const oy1 = pos.y + height - b.miny;
      const oy2 = b.maxy - pos.y;
      const oz1 = pos.z + radius - b.minz;
      const oz2 = b.maxz - (pos.z - radius);
      const px = ox1 < ox2 ? -ox1 : ox2;
      const py = oy1 < oy2 ? -oy1 : oy2;
      const pz = oz1 < oz2 ? -oz1 : oz2;
      const ax = Math.abs(px);
      const ay = Math.abs(py);
      const az = Math.abs(pz);
      if (ay <= ax && ay <= az) pos.y += py + Math.sign(py) * SKIN;
      else if (pos.x < b.minx || pos.x > b.maxx || pos.z < b.minz || pos.z > b.maxz) slide(pos, null, radius, b);
      else if (ax <= az) pos.x += px + Math.sign(px) * SKIN;
      else pos.z += pz + Math.sign(pz) * SKIN;
    }
    if (!stuck) break;
  }
}

