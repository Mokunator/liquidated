import { rayAABB } from './collision.ts';
import type { AABB, ActorHit, HitGroup } from './types.ts';

const _box: AABB = { minx: 0, miny: 0, minz: 0, maxx: 0, maxy: 0, maxz: 0 };

export function makeActorHit(): ActorHit {
  return { hit: false, dist: 0, group: 'chest', actorId: -1, px: 0, py: 0, pz: 0 };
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

  const tests: Array<[HitGroup, number, number, number, number]> = [
    ['head', 5.4 * scale, 58 * scale, 73 * scale, 5.4 * scale],
    ['chest', 9.2 * scale, 36 * scale, 57 * scale, 6.6 * scale],
    ['limb', 8.4 * scale, 0, 35 * scale, 6.2 * scale],
    ['limb', 12.2 * scale, 42 * scale, 56 * scale, 4.4 * scale],
  ];

  for (const [g, hx, ymin, ymax, hz] of tests) {
    const box = setBox(x, y, z, hx, ymin, ymax, hz);
    const t = rayAABB(ox, oy, oz, dx, dy, dz, box, best);
    if (t >= 0 && t < best) {
      best = t;
      group = g;
    }
  }

  if (!group) return false;
  out.hit = true;
  out.dist = best;
  out.group = group;
  out.actorId = actorId;
  out.px = ox + dx * best;
  out.py = oy + dy * best;
  out.pz = oz + dz * best;
  return true;
}
