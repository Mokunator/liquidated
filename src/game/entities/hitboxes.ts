import { rayAABB } from '../engine/collision.ts';
import type { AABB, ActorHit, HitGroup } from '../types.ts';

const _box: AABB = { minx: 0, miny: 0, minz: 0, maxx: 0, maxy: 0, maxz: 0 };
const ZONES: readonly [HitGroup, number, number, number, number][] = [
  ['head', 5.4, 57, 73, 5.4],
  ['chest', 9.2, 35, 57, 6.6],
  ['limb', 8.4, 0, 35, 6.2],
  ['limb', 12.2, 42, 56, 4.4],
];

export function makeActorHit(): ActorHit {
  return { hit: false, dist: 0, group: 'chest', core: false, actorId: -1, px: 0, py: 0, pz: 0 };
}

function setBox(
  x: number,
  y: number,
  z: number,
  hx: number,
  ymin: number,
  ymax: number,
  hz: number,
): AABB {
  _box.minx = x - hx;
  _box.maxx = x + hx;
  _box.miny = y + ymin;
  _box.maxy = y + ymax;
  _box.minz = z - hz;
  _box.maxz = z + hz;
  return _box;
}

export function raycastActor(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  actorId: number,
  x: number,
  y: number,
  z: number,
  height: number,
  out: ActorHit,
): boolean {
  const scale = height / 72;
  let best = maxDist;
  let group: HitGroup | null = null;

  for (const zone of ZONES) {
    const box = setBox(x, y, z, zone[1] * scale, zone[2] * scale, zone[3] * scale, zone[4] * scale);
    const t = rayAABB(ox, oy, oz, dx, dy, dz, box, best);
    if (t >= 0 && t < best) {
      best = t;
      group = zone[0];
    }
  }

  if (!group) return false;
  out.hit = true;
  out.dist = best;
  out.group = group;
  out.core = group === 'chest' && rayAABB(ox, oy, oz, dx, dy, dz,
    setBox(x, y, z, 3.3 * scale, 48.2 * scale, 54.7 * scale, 3.3 * scale), maxDist) >= 0;
  out.actorId = actorId;
  out.px = ox + dx * best;
  out.py = oy + dy * best;
  out.pz = oz + dz * best;
  return true;
}
