import type { EnemyKind, Firearm, HitGroup, WeaponId } from '../types.ts';

export const UNITS_PER_METER = 40;
// Full-power distance, falloff end, retained energy. The compact arena is 32 m across.
const ENERGY: Record<Firearm, [number, number, number]> = {
  pistol: [10, 36, 0.56], g18: [7, 32, 0.46], deagle: [15, 47, 0.73],
  smg: [9, 33, 0.53], mpx: [12, 38, 0.61],
  rifle: [15, 50, 0.72], m4: [18, 51, 0.75], vulcan: [16, 48, 0.69], rail: [26, 68, 0.91],
};

export function rangeFalloff(weapon: WeaponId, distUnits: number): number {
  if (weapon === 'knife') return 1;
  const e = ENERGY[weapon];
  const t = Math.max(0, Math.min(1, (distUnits / UNITS_PER_METER - e[0]) / (e[1] - e[0])));
  return 1 - (1 - e[2]) * t;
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
export const BOSS_SHOCKWAVE = 35;
