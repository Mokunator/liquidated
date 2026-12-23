import assert from 'node:assert/strict';
import { PLAYER_RADIUS, STAND_HEIGHT, TICK_DT, TICK_RATE } from '../src/game/constants.ts';
import { fits, probeGround } from '../src/game/engine/collision.ts';
import { Player } from '../src/game/entities/player.ts';
import { ARENA_IDS, battleNav, findPath, loadMap, nearestWaypoint } from '../src/game/maps/map.ts';
import type { Waypoint } from '../src/game/types.ts';

const forward = { x: 0, y: 0, z: 0 }, right = { ...forward };
for (const id of ARENA_IDS) {
  const map = loadMap(id), { brushes, half } = map;
  const problems: string[] = [];
  const stand = (spot: Waypoint, what: string) => {
    if (!fits(spot, STAND_HEIGHT, PLAYER_RADIUS, brushes)) problems.push(`${what} is inside something: ${JSON.stringify(spot)}`);
    if (!probeGround(spot, STAND_HEIGHT, PLAYER_RADIUS, brushes)) problems.push(`${what} floats: ${JSON.stringify(spot)}`);
    if (Math.max(Math.abs(spot.x), Math.abs(spot.z)) > half - 40) problems.push(`${what} is out of bounds: ${JSON.stringify(spot)}`);
  };
  for (const side of ['emerald', 'crimson'] as const) map[side].forEach(p => stand(p, `${side} spawn`));
  assert.ok(map.emerald.length * 2 >= Math.min(12, map.crowd), `${id}: enough team starts`);
  map.solo.forEach(p => stand(p, 'solo spawn'));
  map.powers.forEach(p => stand(p, p.kind));

  // A pad must work from its centre and from every edge, standing still or sprinting across.
  const p = new Player();
  p.applyLoadout('rifle', 'pistol');
  for (const pad of map.pads) {
    for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      p.spawn(pad.x + dx * (pad.r - 1), pad.y, pad.z + dz * (pad.r - 1), brushes);
      p.vel.x = -dx * 300; p.vel.z = -dz * 300;
      let ticks = 0, launches = 0;
      do {
        p.tickMove(TICK_DT, 0, 0, false, false, false, map, forward, right);
        if (p.launched) launches++;
      } while ((!launches || !p.onGround) && ++ticks < 8 * TICK_RATE);
      const miss = Math.hypot(p.pos.x - pad.tx, p.pos.z - pad.tz);
      if (launches !== 1 || Math.abs(p.pos.y - pad.ty) > 1 || miss > 14) {
        problems.push(`pad ${pad.x},${pad.z} from ${dx},${dz}: ${launches} launches, landed ${p.pos.x.toFixed(0)},${p.pos.y.toFixed(0)},${p.pos.z.toFixed(0)}`);
      }
    }
  }

  const began = performance.now();
  const { points, edges } = battleNav(id);
  const ms = Math.round(performance.now() - began);
  const near = (spot: Waypoint) => {
    const n = nearestWaypoint(points, spot.x, spot.z, spot.y), q = points[n]!;
    if (Math.abs(q.y - spot.y) > 2 || Math.hypot(q.x - spot.x, q.z - spot.z) > 60) problems.push(`no waypoint near ${JSON.stringify(spot)}`);
    return n;
  };
  const starts = [...map.emerald, ...map.crimson, ...map.solo].map(near);
  const goals = [...map.powers, ...map.pads, ...map.solo].map(near);
  let longest = 0;
  for (const a of starts) for (const b of goals) {
    const route: number[] = [];
    if (!findPath(points, edges, a, b, route)) problems.push(`no route ${JSON.stringify(points[a])} -> ${JSON.stringify(points[b])}`);
    longest = Math.max(longest, route.length);
  }
  assert.deepEqual(problems.slice(0, 12), [], id);
  console.log(`${id}: ${brushes.length} solids, ${points.length} waypoints in ${ms} ms, ${map.pads.length} pads, ${map.powers.length} power-ups, longest route ${longest}`);
}
console.log('Maps: every spawn, pad landing, power-up and route on all five maps passed');
