import { MAX_ACTIVE_HOSTILES } from '../constants.ts';
import { Bot, type EnemyRef } from '../entities/bots.ts';
import type { Player } from '../entities/player.ts';
import { ENEMY_SPAWNS } from '../maps/map.ts';
import type { Brush, EnemyKind, Waypoint, WeaponId } from '../types.ts';

export interface WeaponUnlock {
  afterWave: number;
  id: WeaponId;
}

export const WEAPON_UNLOCKS: readonly WeaponUnlock[] = [
  { afterWave: 1, id: 'g18' },
  { afterWave: 2, id: 'deagle' },
  { afterWave: 3, id: 'smg' },
  { afterWave: 5, id: 'mpx' },
  { afterWave: 7, id: 'rifle' },
  { afterWave: 9, id: 'm4' },
  { afterWave: 11, id: 'vulcan' },
  { afterWave: 13, id: 'rail' },
];

export function weaponUnlockAfter(clearedWave: number): WeaponId | null {
  for (const unlock of WEAPON_UNLOCKS) if (unlock.afterWave === clearedWave) return unlock.id;
  return null;
}

export function unlockWaveFor(id: WeaponId): number {
  if (id === 'pistol' || id === 'knife') return 0;
  return WEAPON_UNLOCKS.find((unlock) => unlock.id === id)?.afterWave ?? 99;
}

export function waveQuota(round: number): number {
  if (round <= 1) return 5;
  if (round === 2) return 7;
  if (round === 3) return 9;
  return Math.min(18, 12 + (round - 4) * 2);
}

export function waveHp(round: number): number {
  if (round <= 1) return 75;
  if (round === 2) return 85;
  return 100;
}

export function enemyAt(round: number, index: number): EnemyKind {
  if (round % 5 === 0 && index === 0) return 'maker';
  if (round >= 3 && index % 5 === 4) return 'sniper';
  if (round >= 2 && index % 3 === 2) return 'bruiser';
  return 'scalper';
}

/** One permanent rig per slot. After wave 7 only the boss cadence changes. */
export class Gauntlet {
  readonly bots: Bot[] = [];
  readonly targets: EnemyRef[] = [{ id: 99, kind: 'player', x: 0, y: 0, z: 0, eye: 0, height: 0, alive: true }];
  spawns: readonly Waypoint[] = ENEMY_SPAWNS;
  round = 1;
  quota = 0;
  killed = 0;
  spawned = 0;
  private usedSpawns = 0;

  constructor() {
    for (const kind of ['scalper', 'bruiser', 'sniper', 'maker'] as const) {
      let slots = 0;
      for (let r = 1; r <= 10; r++) {
        let n = 0;
        for (let i = 0; i < waveQuota(r); i++) if (enemyAt(r, i) === kind) n++;
        slots = Math.max(slots, n);
      }
      for (let i = 0; i < slots; i++) {
        const bot = new Bot(this.bots.length);
        bot.setKind(kind);
        bot.active = bot.alive = false;
        this.bots.push(bot);
      }
    }
  }

  start(round: number, player: Player, brushes: readonly Brush[]): void {
    this.round = round;
    this.quota = waveQuota(round);
    this.killed = this.spawned = 0;
    this.usedSpawns = 0;
    for (const b of this.bots) {
      if (round === 1) {
        b.kills = b.deaths = b.headshots = b.damageDealt = 0;
        b.active = b.alive = false;
      }
    }
    this.reinforce(player, brushes);
  }

  reinforce(player: Player, brushes: readonly Brush[]): void {
    while (this.spawned < this.quota && this.spawned - this.killed < MAX_ACTIVE_HOSTILES) {
      const kind = enemyAt(this.round, this.spawned);
      let slot: Bot | undefined;
      for (const b of this.bots) {
        if (b.kind !== kind || b.alive) continue;
        if (!b.active) { slot = b; break; }
        if (!slot || b.deathTime > slot.deathTime) slot = b;
      }
      if (!slot) return;
      slot.setKind(kind, this.round);
      let best = -Infinity;
      for (let i = 0; i < this.spawns.length; i++) {
        const p = this.spawns[i]!;
        const dist = Math.hypot(p.x - player.pos.x, p.z - player.pos.z);
        let score = Math.min(dist, 650) - (this.usedSpawns & (1 << i) ? 500 : 0);
        if (dist < 260) score -= 900;
        for (const bot of this.bots) {
          if (bot.alive && Math.hypot(p.x - bot.pos.x, p.z - bot.pos.z) < 64) score -= 1000;
        }
        if (score > best) { best = score; slot.spawnIndex = i; }
      }
      this.usedSpawns |= 1 << slot.spawnIndex;
      slot.active = true;
      slot.spawn(brushes, this.spawns[slot.spawnIndex]);
      this.spawned++;
    }
  }

  track(player: Player): void {
    const target = this.targets[0]!;
    target.x = player.pos.x;
    target.y = player.pos.y;
    target.z = player.pos.z;
    target.eye = player.eye;
    target.height = player.height;
    target.alive = player.alive;
  }
}

export function waveClearBonus(round: number): number {
  return 500 + round * 150;
}

export function killScore(headshot: boolean, multiplier: number, boss: boolean): number {
  const base = (headshot ? 150 : 100) * (boss ? 5 : 1);
  return Math.round(base * multiplier);
}
