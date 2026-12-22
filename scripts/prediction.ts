import assert from 'node:assert/strict';
import { ArenaCombat, PoseHistory, rewindMs } from '../server/src/arenaCombat.ts';
import { ArenaStep, capturePlayer } from '../src/game/engine/arenaStep.ts';
import { Player } from '../src/game/entities/player.ts';
import { buildBrushes } from '../src/game/maps/map.ts';
import { encodeSnapshot } from '../src/net/binary.ts';
import { Prediction } from '../src/net/prediction.ts';
import { emptyInput, emptySnapshot } from '../src/net/protocol.ts';
import { SnapshotBuffer } from '../src/net/snapshots.ts';

const world = buildBrushes();
const f = emptySnapshot(), fighter = f.fighters[0]!;
fighter.active = fighter.alive = fighter.connected = true;
fighter.life = 1;
fighter.vx = 100;
f.humans = f.occupied = 1;
f.phase = 'live';
const buffer = new SnapshotBuffer();
buffer.sync(0, 1000, 100);
for (let i = 0; i < 4; i++) {
  f.t = 1000 + i * 100 / 3;
  f.tick = i * 2;
  fighter.x = i * 100 / 30;
  fighter.yaw = i < 2 ? 3.1 : -3.1;
  buffer.push(encodeSnapshot(f), 100 + i * 100 / 3);
}
const mid = buffer.sample(200 + 100 / 6)[0]!;
assert.ok(Math.abs(mid.x - 5) < 0.01 && Math.abs(Math.abs(mid.yaw) - Math.PI) < 0.001);
assert.ok(Math.abs(buffer.sample(500)[0]!.x - 15) < 0.001, '50 ms extrapolation cap');
assert.ok(Math.abs(buffer.sample(900)[0]!.x - 15) < 0.001, 'freeze beyond cap');
fighter.life++; fighter.x = -300; fighter.vx = 0;
f.t += 100 / 3; f.tick += 2;
buffer.push(encodeSnapshot(f), 1000);
assert.equal(buffer.sample(1000)[0]!.x, -300, 'never interpolate across respawns');
assert.ok(buffer.delay >= 40 && buffer.delay <= 80 && buffer.late > 0);
const samples = buffer.sample(1000);
const ring = new Set();
for (let i = 1; i <= 90; i++) {
  f.tick += 2; f.t += 100 / 3;
  const now = 1000 + i * 100 / 3;
  const decoded = buffer.push(encodeSnapshot(f), now);
  ring.add(decoded);
  assert.equal(buffer.sample(now), samples, 'render should reuse the sampled pose array');
  assert.equal(samples[0], mid, 'render should reuse each seat');
  assert.notEqual(samples[0], decoded.fighters[0]);
}
assert.equal(ring.size, 12, 'snapshot decoder is bounded');

const p = new Player(), prediction = new Prediction(p);
p.reloadScale = 0.5;
const server = new Player();
server.applyLoadout('rifle', 'pistol');
server.spawn(0, 0, -510, world);
capturePlayer(fighter, server);
prediction.reconcile(fighter, 1000, true, world);
assert.equal(p.reloadScale, 1, 'solo upgrades must not affect online prediction');
for (let i = 0; i < 16; i++) {
  const cmd = prediction.begin();
  cmd.yaw = Math.PI; cmd.mz = 1;
  cmd.fire = i === 0; cmd.reload = i === 6;
  prediction.predict(cmd, world);
}
const z = p.pos.z, reload = p.state.reload;
assert.ok(z > -510 && p.state.mag === 29 && reload > 0);
prediction.reconcile(fighter, 1000, true, world);
assert.equal(p.pos.z, z);
assert.equal(p.state.reload, reload);
assert.equal(p.state.mag, 29, 'replayed shot consumes ammo exactly once');
fighter.x = 2;
prediction.reconcile(fighter, 1000, true, world);
assert.ok(Math.abs(prediction.offset.x + 2) < 0.001);
fighter.x = 100;
prediction.reconcile(fighter, 1000, true, world);
assert.equal(prediction.snaps, 1);
assert.equal(prediction.offset.x, 0);

const seats = (['emerald', 'crimson'] as const).map((team, id) => ({
  team, id, player: new Player(), history: new PoseHistory(), life: 1, connected: true, rtt: 100,
}));
const attacker = seats[0]!, target = seats[1]!;
attacker.player.applyLoadout('rail', 'pistol');
attacker.player.spawn(0, 0, -510, world);
target.player.spawn(0, 0, 510, world);
const step = new ArenaStep(), input = emptyInput();
input.yaw = Math.PI; input.fire = true; input.interpolation = 60;
assert.ok(step.run(attacker.player, input, world, 1, true));
target.history.push(840, target.player);
target.player.pos.x = 80;
target.history.push(1000, target.player);
const combat = new ArenaCombat();
assert.equal(combat.fire(attacker, seats, input, step, world, 1000, 1, () => {}), 1, 'moving target at the shooter’s view time');
assert.equal(rewindMs(180, 80), 200);
assert.equal(target.history.sample(840), null, 'dead pose history cleared');
target.player.spawn(0, 0, 510, world);
target.history.push(1100, target.player);
assert.equal(combat.fire(attacker, seats, input, step, world, 1200, 1, () => {}), 0, 'never rewind before spawn');
const blocked = [...world, { ...world[0]!, minz: -10, maxz: 10, maxy: 100 }];
assert.equal(combat.fire(attacker, seats, input, step, blocked, 1260, 1, () => {}), 0, 'solid cover blocks rewound hits');
console.log('Prediction, weapon replay, wraparound yaw, bounded extrapolation, moving target rewind, spawn and cover checks passed.');
