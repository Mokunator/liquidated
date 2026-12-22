import { GROUND_SNAP, MAP_HALF, MAP_WALL, SKIN, STEP_HEIGHT } from './constants.ts';
import type { AABB, Brush, RayHit, Vec3 } from './types.ts';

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

function overlap1D(amin: number, amax: number, bmin: number, bmax: number): boolean {
  return amin < bmax && amax > bmin;
}

export function playerOverlaps(
  x: number,
  y: number,
  z: number,
  height: number,
  radius: number,
  b: AABB,
): boolean {
  return (
    overlap1D(x - radius, x + radius, b.minx, b.maxx) &&
    overlap1D(y, y + height, b.miny, b.maxy) &&
    overlap1D(z - radius, z + radius, b.minz, b.maxz)
  );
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

function resolveAxis(
  pos: Vec3,
  height: number,
  radius: number,
  brushes: readonly Brush[],
  axis: 0 | 1 | 2,
  delta: number,
): boolean {
  let blocked = false;
  for (let i = 0; i < brushes.length; i++) {
    const b = brushes[i]!;
    if (!playerOverlaps(pos.x, pos.y, pos.z, height, radius, b)) continue;
    blocked = true;
    if (axis === 0) {
      if (delta > 0) pos.x = b.minx - radius - SKIN;
      else if (delta < 0) pos.x = b.maxx + radius + SKIN;
      else {
        const left = pos.x + radius - b.minx;
        const right = b.maxx - (pos.x - radius);
        pos.x += left < right ? -left - SKIN : right + SKIN;
      }
    } else if (axis === 2) {
      if (delta > 0) pos.z = b.minz - radius - SKIN;
      else if (delta < 0) pos.z = b.maxz + radius + SKIN;
      else {
        const near = pos.z + radius - b.minz;
        const far = b.maxz - (pos.z - radius);
        pos.z += near < far ? -near - SKIN : far + SKIN;
      }
    } else {
      if (delta > 0) pos.y = b.miny - height - SKIN;
      else if (delta < 0) pos.y = b.maxy + SKIN;
      else {
        const down = pos.y + height - b.miny;
        const up = b.maxy - pos.y;
        pos.y += down < up ? -down - SKIN : up + SKIN;
      }
    }
  }
  return blocked;
}

function tryHorizontal(
  pos: Vec3,
  dx: number,
  dz: number,
  height: number,
  radius: number,
  brushes: readonly Brush[],
): { blockedX: boolean; blockedZ: boolean } {
  pos.x += dx;
  const blockedX = resolveAxis(pos, height, radius, brushes, 0, dx);
  pos.z += dz;
  const blockedZ = resolveAxis(pos, height, radius, brushes, 2, dz);
  return { blockedX, blockedZ };
}

export interface MoveResult {
  onGround: boolean;
  stepped: boolean;
}

const _saved: Vec3 = { x: 0, y: 0, z: 0 };
const _stepped: Vec3 = { x: 0, y: 0, z: 0 };

export function moveActor(
  pos: Vec3,
  vel: Vec3,
  dt: number,
  height: number,
  radius: number,
  brushes: readonly Brush[],
  wasOnGround: boolean,
): MoveResult {
  const dx = vel.x * dt;
  const dy = vel.y * dt;
  const dz = vel.z * dt;

  pos.y += dy;
  const hitY = resolveAxis(pos, height, radius, brushes, 1, dy);
  if (hitY && vel.y > 0) vel.y = 0;
  if (hitY && vel.y < 0) vel.y = 0;

  _saved.x = pos.x;
  _saved.y = pos.y;
  _saved.z = pos.z;

  const horiz = tryHorizontal(pos, dx, dz, height, radius, brushes);
  const blocked = horiz.blockedX || horiz.blockedZ;

  let stepped = false;
  if (blocked && (wasOnGround || vel.y <= 0) && (dx !== 0 || dz !== 0)) {
    _stepped.x = pos.x;
    _stepped.y = pos.y;
    _stepped.z = pos.z;
    const flatDist =
      (_stepped.x - _saved.x) * (_stepped.x - _saved.x) +
      (_stepped.z - _saved.z) * (_stepped.z - _saved.z);

    pos.x = _saved.x;
    pos.y = _saved.y + STEP_HEIGHT;
    pos.z = _saved.z;
    resolveAxis(pos, height, radius, brushes, 1, STEP_HEIGHT);
    tryHorizontal(pos, dx, dz, height, radius, brushes);
    pos.y -= STEP_HEIGHT + GROUND_SNAP;
    resolveAxis(pos, height, radius, brushes, 1, -STEP_HEIGHT - GROUND_SNAP);

    const stepDist = (pos.x - _saved.x) * (pos.x - _saved.x) + (pos.z - _saved.z) * (pos.z - _saved.z);
    if (stepDist > flatDist + 0.01 && pos.y >= _saved.y - 0.5) {
      stepped = true;
      if (horiz.blockedX) vel.x = 0;
      if (horiz.blockedZ) vel.z = 0;
    } else {
      pos.x = _stepped.x;
      pos.y = _stepped.y;
      pos.z = _stepped.z;
      if (horiz.blockedX) vel.x = 0;
      if (horiz.blockedZ) vel.z = 0;
    }
  } else {
    if (horiz.blockedX) vel.x = 0;
    if (horiz.blockedZ) vel.z = 0;
  }

  if (wasOnGround && vel.y <= 0 && !stepped) {
    const before = pos.y;
    pos.y -= STEP_HEIGHT;
    resolveAxis(pos, height, radius, brushes, 1, -STEP_HEIGHT);
    const ground = probeGround(pos, height, radius, brushes);
    if (!ground) pos.y = before;
  }

  const onGround = probeGround(pos, height, radius, brushes) && vel.y <= 0.1;
  if (onGround && vel.y < 0) vel.y = 0;

  return { onGround, stepped };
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
      overlap1D(pos.x - radius + 1, pos.x + radius - 1, b.minx, b.maxx) &&
      overlap1D(pos.z - radius + 1, pos.z + radius - 1, b.minz, b.maxz) &&
      y < b.maxy &&
      pos.y + height > b.miny &&
      pos.y <= b.maxy + GROUND_SNAP + 0.5 &&
      pos.y >= b.maxy - GROUND_SNAP - 0.6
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

export function arenaLimit(radius: number): number {
  return MAP_HALF - MAP_WALL - radius - SKIN;
}

export function clampToArena(pos: Vec3, radius: number): void {
  const limit = arenaLimit(radius);
  if (pos.x < -limit) pos.x = -limit;
  else if (pos.x > limit) pos.x = limit;
  if (pos.z < -limit) pos.z = -limit;
  else if (pos.z > limit) pos.z = limit;
}

export function offPlayableMap(pos: Vec3): boolean {
  return pos.y < -8 || Math.abs(pos.x) > MAP_HALF - 2 || Math.abs(pos.z) > MAP_HALF - 2;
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
      else if (ax <= az) pos.x += px + Math.sign(px) * SKIN;
      else pos.z += pz + Math.sign(pz) * SKIN;
    }
    if (!stuck) break;
  }
}

