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

const RAIL_PATTERN = spray([[0.9, 0.0], [1.1, 0.02], [1.2, -0.02]]);

const NEEDLE_PATTERN = spray([
  [0.08, 0.0], [0.1, 0.01], [0.11, -0.01], [0.12, 0.012], [0.12, -0.01], [0.11, 0.01],
  [0.1, -0.008], [0.1, 0.008], [0.09, -0.006], [0.09, 0.006], [0.08, -0.004], [0.08, 0.004],
]);

const SCATTER_PATTERN = spray([[1.4, 0.0], [1.55, 0.08], [1.5, -0.06]]);

const BURST_PATTERN = spray([
  [0.34, 0.0], [0.42, 0.02], [0.48, -0.02], [0.4, 0.03], [0.46, -0.03], [0.5, 0.02],
]);

const ARC_PATTERN = spray([[0.5, 0.0], [0.62, 0.03], [0.7, -0.02], [0.66, 0.02]]);

const SWAN_PATTERN = spray([[1.6, 0.0], [1.85, 0.05], [1.9, -0.04]]);

function def(partial: WeaponDef): WeaponDef {
  return partial;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  smg: def({
    id: 'smg', name: 'K-9 Vector SMG', slot: 1, price: 1650, magSize: 30, reserve: 90,
    fireInterval: 0.07, reloadTime: 1.9, damage: 22, range: 4096, automatic: true,
    maxSpeed: 240, baseSpread: 0.0034, moveSpread: 0.03, airSpread: 0.07, crouchSpread: 0.0022,
    recoilRecovery: 11.5, punchScale: 0.62, pattern: SMG_PATTERN, scoped: false, suppressed: false,
  }),
  mpx: def({
    id: 'mpx', name: 'MP-X Suppressor', slot: 1, price: 2400, magSize: 40, reserve: 120,
    fireInterval: 0.075, reloadTime: 1.8, damage: 20, range: 4096, automatic: true,
    maxSpeed: 235, baseSpread: 0.0018, moveSpread: 0.028, airSpread: 0.06, crouchSpread: 0.0012,
    recoilRecovery: 12.2, punchScale: 0.5, pattern: SMG_PATTERN, scoped: false, suppressed: true,
  }),
  rifle: def({
    id: 'rifle', name: 'V-47 Assault Rifle', slot: 1, price: 3800, magSize: 30, reserve: 90,
    fireInterval: 0.1, reloadTime: 2.1, damage: 34, range: 8192, automatic: true,
    maxSpeed: 215, baseSpread: 0.0022, moveSpread: 0.055, airSpread: 0.09, crouchSpread: 0.0014,
    recoilRecovery: 9.4, punchScale: 1, pattern: RIFLE_PATTERN, scoped: false, suppressed: false,
  }),
  m4: def({
    id: 'm4', name: 'M4-S Phantom Carbine', slot: 1, price: 4500, magSize: 30, reserve: 90,
    fireInterval: 0.09, reloadTime: 1.7, damage: 30, range: 8192, automatic: true,
    maxSpeed: 220, baseSpread: 0.0016, moveSpread: 0.04, airSpread: 0.08, crouchSpread: 0.001,
    recoilRecovery: 10.6, punchScale: 0.78, pattern: M4_PATTERN, scoped: false, suppressed: true,
  }),
  vulcan: def({
    id: 'vulcan', name: 'VULCAN-7 Heavy LMG', slot: 1, price: 7500, magSize: 100, reserve: 200,
    fireInterval: 0.08, reloadTime: 3.4, damage: 26, range: 8192, automatic: true,
    maxSpeed: 190, baseSpread: 0.003, moveSpread: 0.06, airSpread: 0.1, crouchSpread: 0.0018,
    recoilRecovery: 8.6, punchScale: 0.9, pattern: RIFLE_PATTERN, scoped: false, suppressed: false,
  }),
  pistol: def({
    id: 'pistol', name: 'P-12 Sidearm', slot: 2, price: 150, magSize: 12, reserve: 24,
    fireInterval: 0.17, reloadTime: 1.6, damage: 32, range: 4096, automatic: false,
    maxSpeed: 240, baseSpread: 0.0011, moveSpread: 0.04, airSpread: 0.08, crouchSpread: 0.0007,
    recoilRecovery: 12.2, punchScale: 0.85, pattern: PISTOL_PATTERN, scoped: false, suppressed: false,
  }),
  g18: def({
    id: 'g18', name: 'G-18 Auto Pistol', slot: 2, price: 550, magSize: 20, reserve: 60,
    fireInterval: 0.08, reloadTime: 1.7, damage: 18, range: 4096, automatic: true,
    maxSpeed: 245, baseSpread: 0.003, moveSpread: 0.04, airSpread: 0.08, crouchSpread: 0.002,
    recoilRecovery: 12.4, punchScale: 0.55, pattern: PISTOL_PATTERN, scoped: false, suppressed: false,
  }),
  deagle: def({
    id: 'deagle', name: 'D-50 Heavy Cannon', slot: 2, price: 950, magSize: 7, reserve: 21,
    fireInterval: 0.28, reloadTime: 1.9, damage: 54, range: 4096, automatic: false,
    maxSpeed: 230, baseSpread: 0.0018, moveSpread: 0.05, airSpread: 0.1, crouchSpread: 0.001,
    recoilRecovery: 8.2, punchScale: 1.55, pattern: DEAGLE_PATTERN, scoped: false, suppressed: false,
  }),
  rail: def({
    id: 'rail', name: 'HYPER-RAIL X1', slot: 1, price: 12500, magSize: 8, reserve: 24,
    fireInterval: 0.55, reloadTime: 2.2, damage: 110, range: 8192, automatic: false,
    maxSpeed: 200, baseSpread: 0.0005, moveSpread: 0.035, airSpread: 0.07, crouchSpread: 0.0003,
    recoilRecovery: 7.4, punchScale: 1.7, pattern: RAIL_PATTERN, scoped: false, suppressed: false,
  }),
  needle: def({
    id: 'needle', name: 'TICKER NEEDLER', slot: 1, price: 2800, magSize: 60, reserve: 180,
    fireInterval: 0.038, reloadTime: 1.7, damage: 9, range: 4096, automatic: true,
    maxSpeed: 250, baseSpread: 0.0012, moveSpread: 0.022, airSpread: 0.05, crouchSpread: 0.0008,
    recoilRecovery: 14, punchScale: 0.28, pattern: NEEDLE_PATTERN, scoped: false, suppressed: false,
  }),
  scatter: def({
    id: 'scatter', name: 'MARGIN CALL', slot: 1, price: 3200, magSize: 8, reserve: 32,
    fireInterval: 0.72, reloadTime: 2.4, damage: 14, range: 1800, automatic: false,
    maxSpeed: 220, baseSpread: 0.045, moveSpread: 0.03, airSpread: 0.05, crouchSpread: 0.032,
    recoilRecovery: 7.2, punchScale: 1.85, pattern: SCATTER_PATTERN, scoped: false, suppressed: false,
    pellets: 8,
  }),
  burst: def({
    id: 'burst', name: 'FLASH CRASH', slot: 1, price: 3600, magSize: 30, reserve: 90,
    fireInterval: 0.42, reloadTime: 1.9, damage: 28, range: 8192, automatic: false,
    maxSpeed: 225, baseSpread: 0.0018, moveSpread: 0.04, airSpread: 0.08, crouchSpread: 0.0011,
    recoilRecovery: 10.2, punchScale: 0.92, pattern: BURST_PATTERN, scoped: false, suppressed: false,
    burst: 3,
  }),
  arc: def({
    id: 'arc', name: 'SHORT CIRCUIT', slot: 1, price: 5200, magSize: 18, reserve: 54,
    fireInterval: 0.22, reloadTime: 2.0, damage: 26, range: 5200, automatic: false,
    maxSpeed: 215, baseSpread: 0.0024, moveSpread: 0.038, airSpread: 0.07, crouchSpread: 0.0014,
    recoilRecovery: 9.6, punchScale: 0.8, pattern: ARC_PATTERN, scoped: false, suppressed: false,
    chain: 220,
  }),
  swan: def({
    id: 'swan', name: 'BLACK SWAN', slot: 1, price: 9000, magSize: 5, reserve: 20,
    fireInterval: 0.85, reloadTime: 2.5, damage: 72, range: 8192, automatic: false,
    maxSpeed: 195, baseSpread: 0.0008, moveSpread: 0.04, airSpread: 0.08, crouchSpread: 0.0005,
    recoilRecovery: 6.6, punchScale: 2.1, pattern: SWAN_PATTERN, scoped: false, suppressed: false,
    pierce: 4,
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
  void helmet;
  if (group === 'head') return 2.5;
  if (group === 'limb') return 0.75;
  return 1;
}

export function isPrimary(id: WeaponId): boolean {
  return WEAPONS[id].slot === 1;
}

export function isSecondary(id: WeaponId): boolean {
  return WEAPONS[id].slot === 2;
}
