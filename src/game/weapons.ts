import type { RecoilKick, WeaponDef, WeaponId, WeaponState } from './types.ts';

function spray(pairs: Array<[number, number]>): RecoilKick[] {
  return pairs.map(([p, y]) => ({ p, y }));
}

const RIFLE_PATTERN = spray([
  [0.42, 0.0], [0.78, 0.02], [1.05, -0.04], [1.18, 0.06], [1.22, -0.08], [1.16, 0.12],
  [1.02, 0.28], [0.86, 0.46], [0.7, 0.62], [0.58, 0.74], [0.5, 0.7], [0.46, 0.48],
  [0.44, 0.18], [0.42, -0.16], [0.4, -0.48], [0.38, -0.72], [0.36, -0.86], [0.34, -0.78],
  [0.32, -0.52], [0.3, -0.18], [0.3, 0.2], [0.28, 0.54], [0.28, 0.78], [0.26, 0.86],
  [0.26, 0.7], [0.24, 0.4], [0.24, 0.08], [0.22, -0.28], [0.22, -0.58], [0.2, -0.8],
]);

const SMG_PATTERN = spray([
  [0.22, 0.0], [0.28, 0.03], [0.32, -0.03], [0.34, 0.04], [0.36, -0.02], [0.34, 0.05],
  [0.32, 0.08], [0.3, -0.06], [0.28, 0.07], [0.26, -0.05], [0.24, 0.04], [0.22, -0.03],
  [0.22, 0.02], [0.2, -0.02], [0.2, 0.03], [0.18, -0.02], [0.18, 0.02], [0.16, -0.01],
  [0.16, 0.02], [0.15, -0.02], [0.15, 0.01], [0.14, -0.01], [0.14, 0.01], [0.13, -0.01],
  [0.13, 0.01], [0.12, -0.01], [0.12, 0.01], [0.12, 0.0], [0.11, 0.01], [0.11, -0.01],
]);

const M4_PATTERN = spray([
  [0.28, 0.0], [0.4, 0.01], [0.5, -0.02], [0.56, 0.03], [0.58, -0.03], [0.56, 0.05],
  [0.52, 0.1], [0.46, 0.16], [0.4, 0.2], [0.36, 0.18], [0.32, 0.1], [0.3, 0.02],
  [0.28, -0.08], [0.26, -0.14], [0.24, -0.16], [0.24, -0.1], [0.22, -0.02], [0.22, 0.08],
  [0.2, 0.14], [0.2, 0.16], [0.18, 0.1], [0.18, 0.02], [0.18, -0.06], [0.16, -0.12],
  [0.16, -0.1], [0.16, -0.04], [0.15, 0.04], [0.15, 0.1], [0.14, 0.08], [0.14, 0.02],
]);

const PISTOL_PATTERN = spray([
  [0.55, 0.0], [0.7, 0.04], [0.82, -0.05], [0.9, 0.06], [0.94, -0.04], [0.9, 0.03],
  [0.86, -0.02], [0.82, 0.04], [0.8, -0.03], [0.78, 0.02], [0.76, -0.02], [0.74, 0.01],
]);

const DEAGLE_PATTERN = spray([
  [1.15, 0.0], [1.35, 0.06], [1.45, -0.05], [1.5, 0.04], [1.48, -0.03], [1.4, 0.02], [1.35, -0.02],
]);

const KNIFE_PATTERN = spray([[0.12, 0.0]]);

function def(partial: WeaponDef): WeaponDef {
  return partial;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  smg: def({
    id: 'smg', name: 'K-9 SMG', slot: 1, price: 1200, magSize: 30, reserve: 90,
    fireInterval: 0.07, reloadTime: 1.9, damage: 22, range: 4096, automatic: true,
    maxSpeed: 240, baseSpread: 0.0034, moveSpread: 0.03, airSpread: 0.07, crouchSpread: 0.0022,
    recoilRecovery: 11.5, punchScale: 0.62, pattern: SMG_PATTERN, scoped: false, suppressed: false,
  }),
  rifle: def({
    id: 'rifle', name: 'V-47', slot: 1, price: 2700, magSize: 30, reserve: 90,
    fireInterval: 0.1, reloadTime: 2.1, damage: 33, range: 8192, automatic: true,
    maxSpeed: 215, baseSpread: 0.0022, moveSpread: 0.055, airSpread: 0.09, crouchSpread: 0.0014,
    recoilRecovery: 9.4, punchScale: 1, pattern: RIFLE_PATTERN, scoped: false, suppressed: false,
  }),
  m4: def({
    id: 'm4', name: 'M4-S', slot: 1, price: 2900, magSize: 30, reserve: 90,
    fireInterval: 0.09, reloadTime: 1.85, damage: 30, range: 8192, automatic: true,
    maxSpeed: 220, baseSpread: 0.0016, moveSpread: 0.04, airSpread: 0.08, crouchSpread: 0.001,
    recoilRecovery: 10.6, punchScale: 0.78, pattern: M4_PATTERN, scoped: false, suppressed: true,
  }),
  pistol: def({
    id: 'pistol', name: 'P-12', slot: 2, price: 200, magSize: 12, reserve: 24,
    fireInterval: 0.17, reloadTime: 1.6, damage: 28, range: 4096, automatic: false,
    maxSpeed: 240, baseSpread: 0.0011, moveSpread: 0.04, airSpread: 0.08, crouchSpread: 0.0007,
    recoilRecovery: 12.2, punchScale: 0.85, pattern: PISTOL_PATTERN, scoped: false, suppressed: false,
  }),
  deagle: def({
    id: 'deagle', name: 'D-50', slot: 2, price: 700, magSize: 7, reserve: 21,
    fireInterval: 0.28, reloadTime: 1.9, damage: 54, range: 4096, automatic: false,
    maxSpeed: 230, baseSpread: 0.0018, moveSpread: 0.05, airSpread: 0.1, crouchSpread: 0.001,
    recoilRecovery: 8.2, punchScale: 1.55, pattern: DEAGLE_PATTERN, scoped: false, suppressed: false,
  }),
  knife: def({
    id: 'knife', name: 'KATANA', slot: 3, price: 0, magSize: 0, reserve: 0,
    fireInterval: 0.4, reloadTime: 0, damage: 55, range: 92, automatic: false,
    maxSpeed: 250, baseSpread: 0, moveSpread: 0, airSpread: 0, crouchSpread: 0,
    recoilRecovery: 14, punchScale: 0.2, pattern: KNIFE_PATTERN, scoped: false, suppressed: false,
  }),
};

export function createWeaponState(id: WeaponId): WeaponState {
  const d = WEAPONS[id];
  return {
    mag: d.magSize,
    reserve: d.reserve,
    cooldown: 0,
    reload: 0,
    sprayIndex: 0,
    lastFire: -999,
    refilled: false,
  };
}

export function weaponSpread(
  defn: WeaponDef,
  speed: number,
  maxSpeed: number,
  onGround: boolean,
  crouching: boolean,
  sprayIndex: number,
): number {
  if (defn.id === 'knife') return 0;
  let spread = crouching && onGround ? defn.crouchSpread : defn.baseSpread;
  const move = Math.min(1, speed / Math.max(1, maxSpeed));
  spread += defn.moveSpread * move * move;
  if (!onGround) spread += defn.airSpread;
  spread += Math.min(0.03, sprayIndex * 0.0016);
  return spread;
}

export function hitMultiplier(group: 'head' | 'chest' | 'limb', helmet = false): number {
  if (group === 'head') return helmet ? 2 : 4;
  if (group === 'limb') return 0.75;
  return 1;
}

export function isPrimary(id: WeaponId): boolean {
  return WEAPONS[id].slot === 1;
}

export function isSecondary(id: WeaponId): boolean {
  return WEAPONS[id].slot === 2;
}
