import assert from 'node:assert/strict';
import { ArenaSim, type RoundReport } from '../server/src/sim.ts';
import { COUNTDOWN_TIME, PLAYER_RADIUS, RESPAWN_TIME, ROUND_END_TIME, STAND_HEIGHT } from '../src/game/constants.ts';
import { fits, probeGround } from '../src/game/engine/collision.ts';
import { buildBrushes, teamSpawns } from '../src/game/maps/map.ts';
import { DEFAULT_COSMETICS, emptyInput, RECONNECT_MS, ROUND_SECONDS, SEATS, SERVER_HZ } from '../src/net/protocol.ts';

const guest = (n: number) => ({ ...DEFAULT_COSMETICS, wallet: `guest_${n}`, callsign: `Player${n}` });
for (const map of ['mirage', 'apex'] as const) {
  const brushes = buildBrushes(map);
  for (const side of ['emerald', 'crimson'] as const) {
    const spawns = teamSpawns(side);
    assert.ok(spawns.length >= 4);
    for (const point of spawns) {
      assert.ok(fits(point, STAND_HEIGHT, PLAYER_RADIUS, brushes), `${map} spawn ${JSON.stringify(point)}`);
      assert.ok(probeGround(point, STAND_HEIGHT, PLAYER_RADIUS, brushes));
    }
  }
}

const room = new ArenaSim();
const reports: RoundReport[] = [];
let tick = 0, kills = 0;
const advance = (ticks: number) => {
  for (let i = 0; i < ticks; i++) room.tick(++tick * 1000 / SERVER_HZ);
};
const join = (n: number) => room.join(guest(n), 'rail', 'pistol');
const fighter = (id: number) => room.snapshot().fighters[id]!;
room.onResult = report => reports.push(report);
room.onEvent = e => { if (e.killed) kills++; };
assert.equal(join(0), 0);
advance(400);
assert.equal(room.phase, 'warmup');
assert.equal(room.snapshot().scoreEmerald, 0);
const warmupMag = fighter(0).guns[0]!.mag;
const warmupShot = emptyInput();
warmupShot.yaw = Math.PI; warmupShot.life = fighter(0).life; warmupShot.seq = 1; warmupShot.fire = true;
room.setInput(0, warmupShot);
advance(4);
assert.equal(fighter(0).guns[0]!.mag, warmupMag, 'warmup must not fire');
assert.equal(kills, 0);
assert.equal(join(1), 1);
assert.equal(room.phase, 'countdown');
advance(COUNTDOWN_TIME * SERVER_HZ);
assert.equal(room.phase, 'live');
assert.equal(room.phaseTime, 300);
assert.equal(fighter(1).team, 'crimson');
assert.equal(fighter(0).team, 'emerald');
advance(12);

const fire = emptyInput();
fire.yaw = Math.PI; fire.life = fighter(0).life; fire.seq = 1; fire.fire = true;
const life = fighter(1).life;
room.setInput(0, fire);
advance(1);
assert.equal(fighter(1).alive, false);
assert.equal(fighter(1).deaths, 1);
assert.equal(fighter(0).kills, 1);
assert.equal(kills, 1);
assert.equal(room.snapshot().scoreEmerald, 1);
const remaining = room.phaseTime;
assert.equal(join(2), 2);
assert.equal(room.phaseTime, remaining);
assert.equal(room.snapshot().scoreEmerald, 1);
advance(RESPAWN_TIME * SERVER_HZ - 1);
assert.equal(fighter(1).alive, false);
advance(1);
assert.ok(fighter(1).alive && fighter(1).spawnProtect > 0);
assert.equal(fighter(1).health, 100);
assert.notEqual(fighter(1).life, life);
room.setInput(1, { ...fire, life });
advance(1);
assert.equal(fighter(1).ack, 0, 'stale input from a prior life');
room.setInput(1, { ...fire, life: fighter(1).life, yaw: 0 });
advance(1);
assert.equal(fighter(1).spawnProtect, 0);

for (let i = 3; i < SEATS; i++) assert.equal(join(i), i);
assert.equal(join(8), -1);
assert.equal(room.roster().filter(p => p.team === 'emerald').length, 4);
const before = fighter(0).life;
room.disconnect(0, tick * 1000 / SERVER_HZ);
advance(5 * SERVER_HZ);
assert.equal(join(8), -1, 'reservation keeps a disconnected seat');
assert.equal(join(0), 0);
assert.equal(fighter(0).life, before);
assert.equal(fighter(0).kills, 1);
room.disconnect(7, tick * 1000 / SERVER_HZ);
advance(RECONNECT_MS * SERVER_HZ / 1000 + 1);
assert.equal(join(8), 7);
advance(Math.round(room.phaseTime * SERVER_HZ) - 1);
assert.equal(room.phase, 'live');
advance(1);
assert.equal(room.phase, 'results');
assert.equal(reports.length, 1);
assert.equal(reports[0]!.players.filter(p => p.wallet === 'guest_0').length, 1);
assert.equal(reports[0]!.players.find(p => p.wallet === 'guest_0')?.liquidations, 1);
advance(ROUND_END_TIME * SERVER_HZ);
assert.equal(room.arena, 'apex');
assert.equal(room.snapshot().scoreEmerald, 0);
advance((COUNTDOWN_TIME + ROUND_SECONDS) * SERVER_HZ);
assert.equal(room.phase, 'results');
assert.equal(reports.length, 2);
assert.ok(reports[1]!.players.every(p => !p.wins), 'draw must not grant a win');
for (let i = 0; i < SEATS; i++) room.leave(i);
assert.equal(room.status().occupied, 0);
assert.equal(room.phase, 'warmup');
console.log('TDM: two 300-second rounds, kills, protection, 150-tick respawns, 4v4, reservation, late join, draw and rotation passed.');
