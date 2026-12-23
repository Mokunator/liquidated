import assert from 'node:assert/strict';
import { ArenaSim, type RoundReport, type SimRules } from '../server/src/sim.ts';
import { COUNTDOWN_TIME, RESPAWN_TIME, ROUND_END_TIME } from '../src/game/constants.ts';
import { defaultOutfit } from '../src/game/cosmetics/catalog.ts';
import { loadMap } from '../src/game/maps/map.ts';
import { GUN_LADDER, medalBit, RAIL_ROUNDS } from '../src/game/modes.ts';
import { emptyInput, RECONNECT_MS, SEATS, SERVER_HZ, type CombatEvent } from '../src/net/protocol.ts';

const who = (n: number) => ({ wallet: `guest_${n}`, callsign: `Player${n}`, outfit: defaultOutfit(), level: 1 });

/** A room on a fake clock, with helpers that go through the public input path. */
class Room {
  readonly sim: ArenaSim;
  readonly reports: RoundReport[] = [];
  readonly events: CombatEvent[] = [];
  private tick = 0;
  private seq = 0;
  constructor(rules: SimRules) {
    this.sim = new ArenaSim(rules);
    this.sim.onResult = r => this.reports.push(r);
    this.sim.onEvent = e => this.events.push({ ...e });
  }
  get now() { return this.tick * 1000 / SERVER_HZ; }
  get kills() { return this.events.filter(e => e.killed); }
  run(ticks: number): void { for (let i = 0; i < ticks; i++) this.sim.tick(++this.tick * 1000 / SERVER_HZ); }
  seconds(s: number): void { this.run(Math.round(s * SERVER_HZ)); }
  join(n: number): number { return this.sim.join(who(n), 'rifle', 'deagle'); }
  body(id: number) { return this.sim.bodies[id]!; }
  live(): void { this.seconds(COUNTDOWN_TIME); assert.equal(this.sim.phase, 'live'); }
  press(id: number, keys: Partial<ReturnType<typeof emptyInput>>): void {
    const s = this.body(id);
    this.sim.setInput(id, { ...emptyInput(), yaw: s.player.yaw, pitch: s.player.pitch, life: s.life, seq: ++this.seq, ...keys });
  }
  /** Stand `a` in front of `b` in the open and put one round through the head.
   * Holds both in place, so bots brawling around them cannot interfere. */
  kill(a: number, b: number, gun?: 'knife'): CombatEvent {
    const p = this.body(a).player, q = this.body(b).player;
    const at = this.sim.map.id === 'vault' ? { x: 0, z: 262 } : { x: 0, z: 90 };
    const hold = () => {
      p.pos.x = at.x + (gun ? 40 : 180); q.pos.x = at.x;
      p.pos.z = q.pos.z = at.z; p.pos.y = q.pos.y = 0.04;
      p.vel.x = p.vel.y = p.vel.z = q.vel.x = q.vel.y = q.vel.z = 0;
      p.health = 100; q.health = 1; q.armor = q.spawnProtect = 0;
    };
    const mine = () => this.kills.filter(e => e.attacker === a && e.victim === b);
    const before = mine().length;
    hold();
    this.body(b).history.clear();
    this.press(a, { slot: gun ? 3 : p.def.slot });
    for (let i = 0; i < 120 && mine().length === before; i++) {
      hold();
      this.press(a, { yaw: Math.PI / 2, pitch: 0, fire: i > 20 });
      this.run(1);
    }
    assert.equal(mine().length, before + 1, `${a} should have killed ${b}`);
    return mine().at(-1)!;
  }
}

{ // Team Deathmatch between people only.
  const room = new Room({ mode: 'tdm', bots: false }), { sim } = room;
  assert.equal(room.join(0), 0);
  room.run(400);
  assert.equal(sim.phase, 'warmup');
  const full = room.body(0).player.state.mag;
  room.press(0, { fire: true });
  room.run(4);
  assert.equal(room.body(0).player.state.mag, full, 'no shooting before a match');
  assert.equal(room.join(1), 1);
  assert.equal(sim.phase, 'countdown');
  room.live();
  assert.equal(sim.phaseTime, 300);
  assert.notEqual(room.body(0).team, room.body(1).team);
  const before = room.body(1).life;
  const shot = room.kill(0, 1);
  assert.ok(shot.medals & medalBit('first') && shot.medals & medalBit('head'), 'first blood and headshot');
  assert.equal(shot.multi, 1);
  const victim = room.body(1);
  assert.ok(!victim.player.alive && victim.player.deaths === 1 && room.body(0).player.kills === 1);
  assert.equal(sim.snapshot().scoreEmerald + sim.snapshot().scoreCrimson, 1);
  room.run(RESPAWN_TIME * SERVER_HZ - 2);
  assert.ok(!victim.player.alive);
  room.run(2);
  assert.ok(victim.player.alive && victim.player.spawnProtect > 0 && victim.player.health === 100, `back after ${RESPAWN_TIME} s`);
  assert.notEqual(victim.life, before);
  room.press(1, { life: before, fire: true });
  room.run(1);
  assert.equal(sim.self(1)!.ack, 0, 'stale input from a prior life');
  room.press(1, { fire: true });
  room.run(1);
  assert.equal(victim.player.spawnProtect, 0, 'shooting gives up protection');
  const back = room.kill(1, 0);
  assert.ok(back.medals & medalBit('revenge') && !(back.medals & medalBit('first')), 'revenge');

  for (let i = 2; i < SEATS; i++) assert.equal(room.join(i), i);
  assert.equal(sim.phase, 'live', 'people drop into a running match');
  assert.equal(room.join(12), -1, 'twelve is full');
  const gold = sim.roster().filter(p => p.team === 'emerald').length;
  assert.equal(gold, 6, 'six a side');
  sim.disconnect(0, room.now);
  room.seconds(5);
  assert.equal(room.join(12), -1, 'a reservation keeps a dropped seat');
  assert.equal(room.join(0), 0);
  assert.equal(room.body(0).player.kills, 1, 'with their score intact');
  sim.disconnect(11, room.now);
  room.seconds(RECONNECT_MS / 1000 + 0.1);
  assert.equal(room.join(12), 11, 'then it is given away');
  const map = sim.map.id;
  room.seconds(sim.phaseTime + 0.1);
  assert.equal(sim.phase, 'results');
  assert.equal(room.reports.length, 1);
  const [report] = room.reports;
  const mine = report!.players.find(p => p.wallet === 'guest_0')!;
  assert.deepEqual([mine.kills, mine.botKills, mine.deaths, mine.headshots, mine.won], [1, 0, 1, 1, false], 'one all is a draw');
  assert.ok(mine.seconds > 200 && report!.players.length === 13, 'leavers are still in the report');
  room.seconds(ROUND_END_TIME);
  assert.notEqual(sim.map.id, map, 'the map rotates');
  assert.equal(sim.phase, 'countdown');
  for (let i = 0; i < SEATS; i++) sim.leave(i);
  assert.equal(sim.snapshot().occupied, 0);
  assert.equal(sim.phase, 'warmup');
}

{ // One person and bots: in a match three seconds after arriving.
  const room = new Room({ mode: 'tdm', bots: true, map: 'mirage' }), { sim } = room;
  room.join(0);
  assert.equal(sim.phase, 'countdown', 'nobody waits');
  room.live();
  const people = () => sim.roster().filter(p => !p.bot).length;
  const split = () => (['emerald', 'crimson'] as const).map(t => sim.roster().filter(p => p.team === t).length);
  assert.deepEqual([sim.humans, sim.botCount, split()], [1, 7, [4, 4]], 'filled to four a side');
  assert.equal(sim.roster().filter(p => p.bot).length, 7, 'bots are labelled');
  for (let i = 1; i < 8; i++) room.join(i);
  room.seconds(8);
  assert.deepEqual([people(), sim.botCount, split()], [8, 0, [4, 4]], 'bots leave as people join');
  for (let i = 8; i < 12; i++) assert.ok(room.join(i) >= 0);
  assert.deepEqual([people(), split()], [12, [6, 6]]);
  for (let i = 0; i < 12; i++) if (sim.bodies[i]?.wallet !== 'guest_0') sim.leave(i);
  assert.deepEqual([people(), sim.botCount], [1, 7], 'and come back when they go');
  const me = sim.slotOf('guest_0'), bot = sim.bodies.find(s => s?.bot && sim.hostile(s, room.body(me)))!;
  room.kill(me, bot.id);
  room.seconds(sim.phaseTime + 0.1);
  const mine = room.reports.at(-1)!.players.find(p => p.wallet === 'guest_0')!;
  assert.ok(mine.botKills >= 1 && mine.kills === 0 && mine.medals === 0, 'bot kills are kept apart');
  assert.ok(room.reports.at(-1)!.players.every(p => p.wallet.startsWith('guest_')), 'bots are never reported');
}

{ // Free-for-all: everyone is a target, and the goal ends it.
  const room = new Room({ mode: 'ffa', bots: false, map: 'apex' }), { sim } = room;
  for (let i = 0; i < 3; i++) room.join(i);
  room.live();
  assert.ok(sim.hostile(room.body(0), room.body(1)) && sim.hostile(room.body(1), room.body(2)) && !sim.hostile(room.body(0), room.body(0)));
  room.body(2).score = 29;
  room.body(0).score = 3;
  room.kill(2, 0);
  assert.equal(sim.phase, 'results', 'first to 30');
  const [report] = room.reports;
  assert.deepEqual(report!.players.filter(p => p.won).map(p => p.wallet), ['guest_2']);
  assert.deepEqual(report!.players.map(p => p.place).sort(), [1, 2, 3]);
}

{ // Gun Game: a new gun per kill, and the blade takes one away.
  const room = new Room({ mode: 'gungame', bots: false, map: 'apex' }), { sim } = room;
  room.join(0); room.join(1);
  room.live();
  const gun = () => room.body(0).player.weapon;
  assert.equal(gun(), GUN_LADDER[0]);
  assert.equal(sim.self(0)!.secondary, null, 'nothing else to switch to');
  room.kill(0, 1);
  assert.equal(gun(), GUN_LADDER[1], 'promoted on the spot');
  assert.ok(room.body(0).player.alive && sim.self(0)!.primary === GUN_LADDER[1]);
  room.seconds(2);
  room.kill(1, 0, 'knife');
  assert.equal(room.body(0).score, 0, 'a blade kill costs a level');
  room.seconds(2);
  assert.equal(gun(), GUN_LADDER[0]);
  assert.ok(sim.snapshot().powers.filter(t => t > 60).length === 1, 'no Hyper-Rail crate here');
  room.body(0).score = 9;
  room.body(0).player.carryOnly('knife');
  room.kill(0, 1, 'knife');
  assert.ok(sim.phase === 'results' && room.reports[0]!.players.find(p => p.won)?.wallet === 'guest_0');
}

{ // A duel is a real match against a bot until somebody turns up.
  const room = new Room({ mode: 'duel', bots: true }), { sim } = room;
  room.join(0);
  room.live();
  assert.deepEqual([sim.humans, sim.botCount, sim.map.id], [1, 1, 'vault']);
  room.kill(0, 1);
  assert.equal(room.join(1), 1);
  assert.deepEqual([sim.humans, sim.botCount, sim.phase], [2, 0, 'countdown'], 'restarts for the newcomer');
  assert.deepEqual([room.reports[0]!.players[0]!.botKills, room.reports[0]!.players[0]!.won], [1, false], 'the bot round is banked');
  assert.equal(room.join(2), -1);
  room.live();
  assert.equal(room.body(0).score, 0);
  room.seconds(sim.phaseTime + 0.05);
  assert.ok(sim.phase === 'live' && sim.snapshot().overtime, 'level at time: sudden death');
  room.kill(1, 0);
  assert.equal(sim.phase, 'results');
  assert.equal(room.reports[1]!.players.find(p => p.won)?.wallet, 'guest_1');
}

{ // Ranked: spar while you wait, nothing counts until there are two of you.
  const room = new Room({ mode: 'ranked' }), { sim } = room;
  room.join(0);
  room.seconds(6);
  assert.ok(sim.phase === 'warmup' && sim.fighting && sim.botCount === 1, 'sparring');
  room.kill(0, sim.bodies.find(s => s?.bot)!.id);
  assert.equal(sim.snapshot().fighters[0]!.score, 0);
  room.join(1);
  assert.deepEqual([sim.botCount, sim.phase], [0, 'countdown']);
  assert.equal(room.reports.length, 0, 'sparring is never reported');
  room.live();
  assert.equal(room.body(0).player.kills, 0);
  room.kill(1, 0);
  sim.leave(0);
  const [report] = room.reports;
  assert.ok(report!.rated && report!.people === 2);
  assert.deepEqual(report!.players.map(p => [p.wallet, p.won]).sort(), [['guest_0', false], ['guest_1', true]], 'walking out forfeits');
  assert.equal(sim.botCount, 0, 'nobody stands in on the scoreboard');
  room.seconds(ROUND_END_TIME + 1);
  assert.ok(sim.phase === 'warmup' && sim.fighting, 'and the winner goes back to sparring');
}

{ // Power-ups: shared timers, no waste, and a borrowed gun that gives itself back.
  const room = new Room({ mode: 'ffa', bots: false, map: 'mirage' }), { sim } = room;
  room.join(0); room.join(1);
  room.live();
  const { powers } = loadMap('mirage'), p = room.body(0).player;
  const stand = (kind: string) => {
    const i = powers.findIndex(s => s.kind === kind), s = powers[i]!;
    p.pos.x = s.x; p.pos.y = s.y + 0.04; p.pos.z = s.z;
    p.vel.x = p.vel.y = p.vel.z = 0;
    room.run(2);
    return sim.snapshot().powers[i]!;
  };
  assert.equal(stand('health'), 0, 'left alone at full health');
  p.health = 30;
  assert.ok(stand('health') > 19 && p.health === 80);
  p.health = 30;
  stand('health');
  assert.equal(p.health, 30, 'gone until the timer runs out');
  assert.ok(stand('rail') > 10 && p.weapon === 'rifle', 'the strong ones start late');
  room.seconds(20);
  assert.ok(stand('rail') > 44 && p.weapon === 'rail' && p.state.mag === RAIL_ROUNDS && !p.state.reserve);
  room.seconds(0.3);
  for (let i = 0; i < RAIL_ROUNDS; i++) { room.press(0, { fire: true, pitch: 1.2 }); room.seconds(0.7); }
  assert.ok(p.weapon === 'rifle' && p.primary === 'rifle' && !p.owned.rail, 'hands the rifle back when empty');
  stand('double');
  assert.ok(p.double > 7 && sim.snapshot().fighters[0]!.double, 'everyone can see who has double damage');
}
console.log('Matches: TDM, bots filling and leaving, free-for-all, Gun Game, duels, overtime, ranked sparring and forfeits, medals and power-ups passed.');
