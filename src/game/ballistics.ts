import type { EnemyKind, HitGroup, WeaponId } from './types.ts';

export const UNITS_PER_METER = 40;
const CLOSE_M = 12;
const MED_M = 28;

function isRifleClass(id: WeaponId): boolean {
  return id === 'rifle' || id === 'm4' || id === 'rail' || id === 'vulcan' || id === 'burst' || id === 'arc' || id === 'swan';
}

export function rangeFalloff(weapon: WeaponId, distUnits: number): number {
  if (weapon === 'knife') return 1;
  const meters = distUnits / UNITS_PER_METER;
  if (weapon === 'scatter') {
    if (meters <= 8) return 1;
    if (meters <= 16) return 0.55;
    return 0.22;
  }
  const rifle = isRifleClass(weapon);
  const mid = rifle ? 0.82 : weapon === 'needle' ? 0.7 : 0.65;
  const far = rifle ? 0.68 : weapon === 'needle' ? 0.48 : 0.45;
  if (meters <= CLOSE_M) return 1;
  if (meters <= MED_M) {
    const t = (meters - CLOSE_M) / (MED_M - CLOSE_M);
    return 1 + (mid - 1) * t;
  }
  const t = Math.min(1, (meters - MED_M) / 24);
  return mid + (far - mid) * t;
}

export function playerHitMultiplier(group: HitGroup): number {
  if (group === 'head') return 2.5;
  if (group === 'limb') return 0.75;
  return 1;
}

export function playerShotDamage(base: number, weapon: WeaponId, distUnits: number, group: HitGroup): number {
  return base * rangeFalloff(weapon, distUnits) * playerHitMultiplier(group);
}

export function enemyShotDamage(
  kind: EnemyKind,
  round: number,
  weapon: WeaponId,
  distUnits: number,
  group: HitGroup,
): number {
  let base = 10;
  if (kind === 'scalper') base = round <= 2 ? 7 : 10;
  else if (kind === 'bruiser') base = round <= 2 ? 10 : 12;
  else if (kind === 'sniper') base = 12;
  else if (kind === 'maker') base = 12;
  const scaled = base * rangeFalloff(weapon, distUnits);
  const loc = group === 'head' ? 1.15 : group === 'limb' ? 0.85 : 1;
  const dmg = scaled * loc;
  return Math.min(12, Math.max(6, dmg));
}

export const DAMAGE_GRACE = 0.12;
export const KILL_HEAL = 20;
export const BOSS_SHOCKWAVE = 35;
