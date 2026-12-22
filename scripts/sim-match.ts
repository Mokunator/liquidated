import { applyDamage } from '../src/game/combat.ts';
import { killReward, lossBonus, winBonus } from '../src/game/economy.ts';
import { MatchClock } from '../src/game/match.ts';
import { Player } from '../src/game/player.ts';

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(msg);
}

function tally(players: Player[], teams: Array<'emerald' | 'crimson'>) {
  let emeraldAlive = 0;
  let crimsonAlive = 0;
  let emeraldDamage = 0;
  let crimsonDamage = 0;
  for (let i = 0; i < players.length; i++) {
    const p = players[i]!;
    const team = teams[i]!;
    if (team === 'emerald') {
      if (p.alive) emeraldAlive += 1;
      emeraldDamage += p.damageDealt;
    } else {
      if (p.alive) crimsonAlive += 1;
      crimsonDamage += p.damageDealt;
    }
  }
  return { emeraldAlive, crimsonAlive, emeraldDamage, crimsonDamage };
}

function step(clock: MatchClock, players: Player[], teams: Array<'emerald' | 'crimson'>, seconds: number): string[] {
  const events: string[] = [];
  const dt = 1 / 40;
  const ticks = Math.round(seconds / dt);
  for (let i = 0; i < ticks; i++) {
    const ev = clock.tick(dt, tally(players, teams));
    if (ev !== 'none') events.push(ev);
  }
  return events;
}

const clock = new MatchClock();
const players = [new Player(), new Player(), new Player(), new Player()];
const teams: Array<'emerald' | 'crimson'> = ['emerald', 'emerald', 'crimson', 'crimson'];
for (const p of players) p.pistolStart();

clock.start();
assert(clock.phase === 'buy', 'match should start in buy');
assert(clock.round === 1, 'round 1');
assert(players.every((p) => p.cash === 800 && p.weapon === 'pistol' && p.armor === 0 && p.health === 100), 'pistol start');

const buyEvents = step(clock, players, teams, 12.05);
assert(buyEvents.includes('live'), 'buy phase should enter live');
assert(clock.phase === 'live', 'live after buy');

const victim = players[2]!;
const killer = players[0]!;
const first = applyDamage(victim, 40);
assert(!first.killed && victim.health === 60, 'first hit should not kill');
const lethal = applyDamage(victim, 80);
assert(lethal.killed && victim.isDead && victim.deaths === 1, 'lethal hit registers once');
const again = applyDamage(victim, 80);
assert(!again.killed && victim.deaths === 1, 'dead target cannot die twice');
killer.kills += 1;
killer.cash += killReward(true);
killer.damageDealt += 120;
assert(killer.cash === 800 + 450, 'headshot kill pays 450');

const victim2 = players[3]!;
assert(applyDamage(victim2, 100).killed, 'second crimson dies');
killer.damageDealt += 100;
const wipeEvents = step(clock, players, teams, 0.1);
assert(clock.wipeBeat > 0 || clock.phase === 'live', 'wipe beat starts');
const afterBeat = step(clock, players, teams, 1.6);
assert(afterBeat.includes('round_end') || clock.phase === 'round_end', 'wipe ends the round');
assert(clock.scoreEmerald + clock.scoreCrimson === 1, 'one round awarded');

const winner = clock.roundWinner;
if (winner === 'emerald') {
  players[0]!.cash += clock.lastWinBonus;
  players[1]!.cash += clock.lastWinBonus;
  players[2]!.cash += clock.lastLossBonusCrimson;
  players[3]!.cash += clock.lastLossBonusCrimson;
} else if (winner === 'crimson') {
  players[2]!.cash += clock.lastWinBonus;
  players[3]!.cash += clock.lastWinBonus;
  players[0]!.cash += clock.lastLossBonusEmerald;
  players[1]!.cash += clock.lastLossBonusEmerald;
}
assert(clock.lastWinBonus === winBonus(), 'win bonus 1800');
assert(lossBonus(1) === 1100 && lossBonus(2) === 1400 && lossBonus(4) === 2000, 'loss bonus scales and caps');

for (const p of players) p.resetForRound(!p.alive);
assert(players[2]!.weapon === 'pistol', 'dead player resets to pistol');

const round2 = step(clock, players, teams, 4.05);
assert(round2.includes('next_buy'), 'round end advances');
assert(clock.phase === 'buy' && clock.round === 2, 'round 2 buy phase');

clock.scoreEmerald = 4;
clock.scoreCrimson = 0;
clock.phase = 'live';
clock.phaseTime = 0.01;
players[2]!.alive = false;
players[2]!.isDead = true;
players[3]!.alive = false;
players[3]!.isDead = true;
const close = step(clock, players, teams, 1.6);
assert(close.includes('round_end'), 'final round ends');
assert(clock.scoreEmerald === 5, 'first to 5');
const over = step(clock, players, teams, 4.05);
assert(over.includes('match') && clock.phase === 'match', 'match over after round end');
const stuck = step(clock, players, teams, 8);
assert(stuck.length === 0 && clock.phase === 'match', 'match over never auto-restarts');

clock.start();
for (const p of players) {
  p.pistolStart();
  p.kills = 0;
  p.deaths = 0;
}
assert(clock.phase === 'buy' && clock.round === 1 && clock.scoreEmerald === 0 && clock.scoreCrimson === 0, 'play again resets');
assert(players.every((p) => p.cash === 800 && p.weapon === 'pistol'), 'play again pistol cash');

console.log('sim-match ok', {
  phase: clock.phase,
  round: clock.round,
  score: `${clock.scoreEmerald}-${clock.scoreCrimson}`,
});
