import assert from 'node:assert/strict';
import { TICK_DT, TICK_RATE, START_CASH, KILL_HEAL } from '../src/game/constants.ts';
import { MatchClock } from '../src/game/engine/match.ts';
import { Gauntlet, killScore, waveQuota } from '../src/game/engine/gauntlet.ts';
import { fits, probeGround } from '../src/game/engine/collision.ts';
import { Player } from '../src/game/entities/player.ts';
import { Bot } from '../src/game/entities/bots.ts';
import { makeActorHit, raycastActor } from '../src/game/entities/hitboxes.ts';
import { enemyShotDamage, rangeFalloff } from '../src/game/weapons/ballistics.ts';
import { buildBrushes, createArena, PLAYER_SPAWN, findPath, nearestWaypoint } from '../src/game/maps/map.ts';
import { FIREARMS, type Brush } from '../src/game/types.ts';
import { RELOAD, WEAPONS } from '../src/game/weapons/weapons.ts';
import { applyXp, MAX_LEVEL, mergeProgress, rankForLevel, xpToNext } from '../src/game/persistence/progression.ts';
import { credits, points } from '../src/game/ui/format.ts';

const clock = new MatchClock();
const p = new Player();
const waves = new Gauntlet();
const brushes = buildBrushes();
clock.start();
p.gauntletStart();
assert.equal(p.cash, START_CASH);
assert.equal(p.weapon, 'pistol');
const cues = new Set<string>();
for (let i = 0; i < 4 * TICK_RATE; i++) {
  cues.add(clock.countdownLabel());
  clock.tick(TICK_DT, false, true);
}
assert.deepEqual([...cues], ['3', '2', '1', 'GO!', '']);
assert.deepEqual([1, 2, 3, 4].map(waveQuota), [5, 7, 9, 12]);
assert.deepEqual([...new Set(waves.bots.map(b => b.name))], ['SCOUT', 'HEAVY', 'SNIPER', 'WARDEN']);
assert.deepEqual([1, 10, 20, 30, 40, 50].map(rankForLevel),
  ['RECRUIT', 'SPECIALIST', 'SERGEANT', 'CAPTAIN', 'COMMANDER', 'COMMANDER']);
assert.equal(points(killScore(true, 10, false)), '1,500 PTS');
assert.equal(credits(1650), '1,650 CR');
clock.paused = true;
const time = clock.phaseTime;
clock.tick(2, true, true);
assert.equal(clock.phaseTime, time);
clock.paused = false;
for (let wave = 1; wave <= 25; wave++) {
  waves.start(clock.round, p, brushes);
  assert.equal(waves.bots.filter(b => b.alive && b.kind === 'warden').length, wave % 5 === 0 ? 1 : 0);
  assert.equal(clock.phase, 'live');
  assert.equal(clock.countdownLabel(), '');
  while (waves.killed < waves.quota) {
    const bot = waves.bots.find(b => b.alive);
    assert.ok(bot, `empty pool in wave ${wave}`);
    assert.ok(bot.applyDamage(1000));
    assert.equal(bot.applyDamage(1000), false);
    waves.killed++;
    waves.reinforce(p, brushes);
  }
  assert.equal(clock.tick(TICK_DT, true, true), 'wave_clear');
  clock.advance();
}
assert.equal(clock.tick(TICK_DT, false, false), 'death');
assert.equal(clock.tick(TICK_DT, false, false), 'none');
clock.start();
assert.equal(clock.round, 1);
assert.equal(clock.phase, 'countdown');
assert.ok(rangeFalloff('pistol', 1400) < rangeFalloff('pistol', 120));
assert.ok(enemyShotDamage('warden', 500, 'm4', 1, 'head') <= 12);
p.applyDamage(36);
p.applyDamage(100);
assert.equal(p.health, 64);
p.heal(KILL_HEAL);
assert.equal(p.health, 84);

const room: Brush[] = [
  { kind: 'floor', minx: -500, maxx: 500, miny: -20, maxy: 0, minz: -500, maxz: 500 },
  { kind: 'ramp', minx: 50, maxx: 100, miny: 0, maxy: 16, minz: -50, maxz: 50 },
  { kind: 'ramp', minx: 100, maxx: 150, miny: 0, maxy: 32, minz: -50, maxz: 50 },
  { kind: 'wall', minx: -200, maxx: -120, miny: 57, maxy: 120, minz: -50, maxz: 50 },
];
const forward = {x: 0, y: 0, z: 0}, right = {...forward};
function move(n: number, x: number, crouch = false, jump = false, mobile = false) {
  for (let i = 0; i < n; i++) {
    p.tickMove(TICK_DT, x, 0, false, crouch, jump, room, forward, right, mobile);
    assert.ok(fits(p.pos, p.height, 16, room));
  }
}
p.spawn(0, 0, 0, room);
move(66, 1);
assert.ok(p.pos.y >= 32 && p.speed > 200, 'step without losing speed');
move(7, -1);
assert.ok(p.speed < 60, 'counter-strafe stops promptly');
p.spawn(-60, 0, 0, room);
move(42, -1, true, false, true);
move(1, 0, true, false, true);
assert.equal(p.speed, 0);
move(130, -1, true);
move(16, 0);
assert.ok(p.crouching && p.eye < 47, 'no standing through the ceiling');
p.spawn(0, 0, 200, room);
move(1, 0, false, true);
move(4, 1);
assert.ok(!p.onGround && p.vel.x > 0 && p.vel.x <= 30);
const recon = new Bot(0);
recon.setKind('sniper', 3);
recon.spawn(room, { x: 225, y: 0, z: 330 });
const target = { id: 99, kind: 'player' as const, x: 225, y: 0, z: -280, height: 72, eye: 64, alive: true };
let signal = 0, fired = 0;
for (let i = 1; i < 3 * TICK_RATE; i++) {
  const shot = recon.tick(TICK_DT, room, [], [], [target], [recon]);
  if (!signal && recon.telegraph > 0) {
    signal = i;
    target.x += 125;
  }
  if (shot) {
    fired = i;
    assert.ok(Math.abs(shot.dirX) < 0.1, 'recon fires on locked point after dodge');
    break;
  }
}
assert.ok(signal && (fired - signal) / TICK_RATE >= 0.8 && (fired - signal) / TICK_RATE < 0.8 + TICK_DT);
const hit = makeActorHit();
assert.ok(raycastActor(0, 51, -125, 0, 0, 1, 150, 1, 0, 0, 0, 72, hit) && hit.core);
assert.ok(raycastActor(0, 65, -125, 0, 0, 1, 150, 1, 0, 0, 0, 72, hit) && !hit.core && hit.group === 'head');
const loadout = new Player();
loadout.gauntletStart(0x00e676, 50);
assert.equal(loadout.slotWeapon(3), 'knife');
assert.equal(loadout.slotWeapon(1), null);
assert.deepEqual([loadout.health, loadout.maxHealth], [50, 50]);
assert.ok(!loadout.buyWeapon('rail'));
assert.equal(loadout.cash, START_CASH);
assert.ok(loadout.buyWeapon('g18'));
assert.equal(loadout.cash, START_CASH - 550);
loadout.rewardWeapon('deagle');
loadout.rewardWeapon('smg');
assert.equal(loadout.weapon, 'g18', 'free unlocks must not replace a purchased loadout');
assert.equal(loadout.slotWeapon(1), 'smg');
assert.ok(loadout.buyWeapon('deagle'));
assert.equal(loadout.cash, START_CASH - 550, 'owned weapons are free to equip');
loadout.gauntletStart();
assert.ok(!loadout.owned.g18 && !loadout.owned.deagle && !loadout.owned.smg);
assert.equal(loadout.maxHealth, 100);
loadout.rewardWeapon('g18');
assert.equal(loadout.weapon, 'g18');
const stats = { level: 1, xp: xpToNext(1) - 10 };
const stored = { ...stats };
assert.ok(applyXp(stats, 25));
assert.deepEqual(stats, { level: 2, xp: 15 });
mergeProgress(stored, stats.level, stats.xp);
mergeProgress(stored, 1, 320);
assert.deepEqual(stored, stats);
assert.ok(applyXp(stats, 1000000));
assert.deepEqual(stats, { level: MAX_LEVEL, xp: 0 });
assert.ok(!applyXp(stats, 100));
assert.deepEqual(FIREARMS.map(id => WEAPONS[id].price), [150, 550, 950, 1650, 2400, 3800, 4500, 7500, 12500]);
assert.equal(WEAPONS.vulcan.magSize, 100);
assert.equal(WEAPONS.rail.pierce, 4);
for (const id of FIREARMS) {
  const def = WEAPONS[id];
  loadout.giveWeapon(id);
  const state = loadout.state;
  state.mag -= 4;
  assert.ok(loadout.tryReload());
  const n = Math.ceil(def.reloadTime * RELOAD.seat * TICK_RATE);
  for (let tick = 1; tick < n; tick++) loadout.tickWeapons(TICK_DT, tick * TICK_DT);
  assert.equal(state.mag, def.magSize - 4);
  loadout.tickWeapons(TICK_DT, n * TICK_DT);
  assert.ok(state.refilled);
  assert.equal(state.mag, def.magSize);
  assert.equal(state.reserve, def.reserve - 4);
  assert.ok(rangeFalloff(id, 100) >= rangeFalloff(id, 1200) && rangeFalloff(id, 2200) < 1);
  assert.ok(loadout.switchTo('knife'));
  assert.equal(state.reload, 0);
  assert.ok(!loadout.tryReload());
}
for (const id of ['mirage', 'apex'] as const) {
  const arena = createArena(id);
  const { points, edges } = arena.nav;
  const geometry = arena.brushes;
  const destination = nearestWaypoint(points, 0, PLAYER_SPAWN.z);
  for (const spot of arena.spawns) {
    const label = `${id}: ${JSON.stringify(spot)}`;
    assert.ok(fits(spot, 110, 16, geometry) && probeGround(spot, 110, 16, geometry), `blocked spawn ${label}`);
    const start = nearestWaypoint(points, spot.x, spot.z, spot.y);
    const waypoint = points[start]!;
    assert.ok(Math.hypot(spot.x - waypoint.x, spot.z - waypoint.z, spot.y - waypoint.y) < 80, `stranded spawn ${label}`);
    assert.ok(findPath(points, edges, start, destination, []), `no path ${label}`);
  }
  const x = id === 'mirage' ? 420 : 432, z = id === 'mirage' ? -264 : -408;
  p.spawn(x, 0, z, geometry);
  p.yaw = Math.PI;
  for (let i = 0; i < TICK_RATE; i++) {
    p.tickMove(TICK_DT, 0, 1, false, false, false, geometry, forward, right);
    assert.ok(fits(p.pos, 72, 16, geometry));
  }
  assert.ok(p.pos.y >= (id === 'mirage' ? 72 : 64) && p.onGround, `stairs: ${id}, ${JSON.stringify(p.pos)}`);
  console.log(`${id}: ${arena.spawns.length} clear spawns, ${points.length} connected waypoints, reached y=${p.pos.y}`);
}
console.log('Arena, gauntlet, movement, step-up, recon, critical zones, magazines, armory, career and restart checks passed');
