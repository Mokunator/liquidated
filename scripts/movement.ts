import assert from 'node:assert/strict';
import { CROUCH_FACTOR, SLIDE_CAP, TICK_DT, TICK_RATE } from '../src/game/constants.ts';
import { Player, SPEED_BOOST } from '../src/game/entities/player.ts';
import type { World } from '../src/game/types.ts';

// An endless flat floor, so nothing but the movement rules is being measured.
const plain = (gravity = 1): World => ({
  brushes: [{ kind: 'floor', minx: -1e5, maxx: 1e5, miny: -20, maxy: 0, minz: -1e5, maxz: 1e5 }], half: 1e5, gravity, pads: [],
});
const forward = { x: 0, y: 0, z: 0 }, right = { ...forward };
const p = new Player();
let world = plain();
function reset(gravity = 1): void {
  world = plain(gravity);
  p.applyLoadout('rifle', 'pistol');
  p.ads = 0;
  p.spawn(0, 0, 0, world.brushes);
}
function run(seconds: number, keys: { crouch?: boolean; jump?: boolean; walk?: boolean } = {}): void {
  for (let i = 0; i < Math.round(seconds * TICK_RATE); i++) {
    p.tickMove(TICK_DT, 0, 1, !!keys.walk, !!keys.crouch, !!keys.jump, world, forward, right);
    p.speedy = Math.max(0, p.speedy - TICK_DT);
  }
}
const until = (test: () => boolean, keys = {}) => { for (let i = 0; i < 6 * TICK_RATE && !test(); i++) run(1 / TICK_RATE, keys); };
const top = p.def.maxSpeed; // the sidearm until reset
reset();
const pace = p.def.maxSpeed;
assert.ok(top > 0);

run(1);
assert.ok(Math.abs(p.speed - pace) < 1, 'running speed');
const from = p.pos.z;
run(1 / TICK_RATE, { crouch: true });
assert.ok(p.slide > 0 && p.speed > pace * 1.2, 'crouching at a run slides, and gives a push');
run(0.35, { crouch: true });
assert.ok(p.speed > pace * 0.8 && p.height < 60, 'glides low');
run(1.5, { crouch: true });
assert.ok(!p.slide && Math.abs(p.speed - pace * CROUCH_FACTOR) < 3, 'then settles into a crouch-walk, without chaining into another slide');
assert.ok(from - p.pos.z > 180, 'having covered real ground');

reset();
run(1, { walk: true });
run(0.1, { crouch: true, walk: true });
assert.equal(p.slide, 0, 'walking never slides');

// Timed hops build speed. Holding both keys only keeps it.
function hops(n: number, timed: boolean): number[] {
  reset();
  run(1);
  const speeds: number[] = [];
  for (let i = 0; i < n; i++) {
    if (timed) {
      until(() => p.onGround && !p.slideCool);
      run(0.09, { crouch: true });
      run(1 / TICK_RATE, { jump: true });
      // Tap crouch again just before touching down.
      until(() => p.vel.y < 0 && p.pos.y < 22);
      until(() => p.onGround, { crouch: true });
    } else run(0.76, { crouch: true, jump: true });
    speeds.push(Math.round(p.speed));
  }
  return speeds;
}
const timed = hops(7, true), held = hops(7, false);
assert.ok(timed[3]! > pace * 1.35 && timed[6]! > pace * 1.5, `timed hops accelerate: ${timed}`);
assert.ok(Math.max(...timed) <= pace * SLIDE_CAP + 1, `up to a cap: ${timed}`);
assert.ok(Math.max(...held) < pace * 1.3, `mashing does not: ${held}`);
run(1.3);
assert.ok(p.speed <= pace + 1, 'and speed is gone soon after you stop');

// Turning in the air may trade speed for direction, never multiply it.
reset();
run(1);
let fastest = 0;
for (let i = 0; i < 20 * TICK_RATE; i++) {
  p.yaw = Math.sin(i / 22) * 0.9;
  p.tickMove(TICK_DT, Math.cos(i / 22) > 0 ? -1 : 1, 0, false, false, true, world, forward, right);
  fastest = Math.max(fastest, p.speed);
}
assert.ok(fastest <= pace * 2 + 1, `air strafing is capped: ${fastest.toFixed(0)}`);

reset();
p.speedy = 3;
run(1);
assert.ok(Math.abs(p.speed - pace * SPEED_BOOST) < 1, 'speed boost');
run(3);
assert.ok(Math.abs(p.speed - pace) < 1, 'and it wears off');

const apex = (gravity: number) => {
  reset(gravity);
  let high = 0;
  run(1 / TICK_RATE, { jump: true });
  for (let i = 0; i < 5 * TICK_RATE && !p.onGround; i++) { run(1 / TICK_RATE); high = Math.max(high, p.pos.y); }
  return high;
};
const earth = apex(1), moon = apex(0.45);
assert.ok(earth > 52 && earth < 60 && moon > earth * 2, `jump height ${earth.toFixed(0)} on Earth, ${moon.toFixed(0)} on the Moon`);
p.ads = 1;
run(1);
assert.ok(p.speed < pace * 0.8, 'aiming slows you down');
console.log(`Movement: slides, timed hops ${timed.join(' ')} u/s against ${held.at(-1)} held, caps, boosts and gravity passed.`);
