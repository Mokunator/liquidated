import type { EnemyKind, WeaponId } from './types.ts';

export interface WavePlan {
  round: number;
  quota: number;
  enemies: EnemyKind[];
  label: string;
}

export interface WeaponUnlock {
  afterWave: number;
  id: WeaponId;
}

export interface KillCallout {
  title: string;
  tag: string;
  kind: EnemyKind | 'generic';
}

export const WEAPON_UNLOCKS: readonly WeaponUnlock[] = [
  { afterWave: 1, id: 'g18' },
  { afterWave: 2, id: 'needle' },
  { afterWave: 3, id: 'smg' },
  { afterWave: 4, id: 'scatter' },
  { afterWave: 5, id: 'mpx' },
  { afterWave: 6, id: 'burst' },
  { afterWave: 7, id: 'deagle' },
  { afterWave: 8, id: 'rifle' },
  { afterWave: 9, id: 'arc' },
  { afterWave: 10, id: 'm4' },
  { afterWave: 11, id: 'vulcan' },
  { afterWave: 12, id: 'swan' },
  { afterWave: 13, id: 'rail' },
];

export function weaponUnlockAfter(clearedWave: number): WeaponId | null {
  return WEAPON_UNLOCKS.find((unlock) => unlock.afterWave === clearedWave)?.id ?? null;
}

export function nextWeaponUnlock(currentWave: number): WeaponUnlock | null {
  return WEAPON_UNLOCKS.find((unlock) => unlock.afterWave >= currentWave) ?? null;
}

export function unlockWaveFor(id: WeaponId): number {
  if (id === 'pistol' || id === 'knife') return 0;
  return WEAPON_UNLOCKS.find((unlock) => unlock.id === id)?.afterWave ?? 99;
}

export function killCallout(kind: EnemyKind | null, name: string): KillCallout {
  if (kind === 'scalper') return { title: 'LIQUIDATED SCALPER', tag: 'TICKER CLOSED', kind };
  if (kind === 'bruiser') return { title: 'LIQUIDATED BRUISER', tag: 'POSITION CRUSHED', kind };
  if (kind === 'sniper') return { title: 'LIQUIDATED SHORTER', tag: 'SHORT COVERED', kind };
  if (kind === 'maker') return { title: 'MARKET MAKER TERMINATED', tag: 'BOOK CLOSED', kind };
  return { title: `LIQUIDATED ${name}`, tag: 'TARGET DOWN', kind: 'generic' };
}

export function waveQuota(round: number): number {
  if (round <= 1) return 5;
  if (round === 2) return 7;
  if (round === 3) return 9;
  return Math.min(18, 10 + (round - 4) * 2);
}

export function waveHp(round: number): number {
  if (round <= 1) return 75;
  if (round === 2) return 85;
  return 100;
}

export function waveForRound(round: number): WavePlan {
  const quota = waveQuota(round);
  const enemies: EnemyKind[] = [];
  for (let i = 0; i < quota; i++) {
    if (round >= 5 && i === quota - 1 && round % 5 === 0) enemies.push('maker');
    else if (round >= 3 && i % 5 === 4) enemies.push('sniper');
    else if (round >= 2 && i % 3 === 2) enemies.push('bruiser');
    else enemies.push('scalper');
  }
  return { round, quota, enemies, label: `${quota} HOSTILES` };
}

export function waveClearBonus(round: number): number {
  return 500 + round * 150;
}

export function nextMultiplier(current: number): number {
  if (current < 1.5) return 1.5;
  if (current < 2) return 2;
  if (current < 3) return 3;
  return current + 0.5;
}

export function killScore(headshot: boolean, multiplier: number, boss: boolean): number {
  const base = (headshot ? 150 : 100) * (boss ? 5 : 1);
  return Math.round(base * multiplier);
}
