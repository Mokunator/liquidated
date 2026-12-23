export const FIREARMS = ['pistol', 'g18', 'deagle', 'smg', 'mpx', 'rifle', 'm4', 'vulcan', 'rail'] as const;
export type Firearm = typeof FIREARMS[number];
export type WeaponId = Firearm | 'knife';
export type WeaponSlot = 1 | 2 | 3;
export type HitGroup = 'head' | 'chest' | 'limb';
export type BrushKind = 'floor' | 'wall' | 'crate' | 'metal' | 'siteA' | 'siteB' | 'trim' | 'ramp';
export type RoundPhase = 'lobby' | 'countdown' | 'buy' | 'live' | 'round_end' | 'match' | 'extract' | 'liquidated' | 'banked';
export type TeamId = 'emerald' | 'crimson';
export type SpecCam = 'pov' | 'chase';
export type GameMode = 'lobby' | 'play';
export const ENEMY_KINDS = ['scout', 'heavy', 'sniper', 'warden'] as const;
export type EnemyKind = typeof ENEMY_KINDS[number];

export const WEAPON_IDS: WeaponId[] = [...FIREARMS, 'knife'];
export const PRIMARY_IDS: WeaponId[] = ['smg', 'mpx', 'rifle', 'm4', 'vulcan', 'rail'];
export const SECONDARY_IDS: WeaponId[] = ['pistol', 'g18', 'deagle'];

export interface AABB {
  minx: number;
  miny: number;
  minz: number;
  maxx: number;
  maxy: number;
  maxz: number;
}

export interface Brush extends AABB {
  kind: BrushKind;
  surface?: 'stone' | 'metal' | 'wood';
  /** Stops players but not bullets: an open quay edge, a window onto the skyline. */
  clip?: boolean;
  /** A roof nobody can walk up to, but a jump pad can reach. */
  deck?: boolean;
}

/** Throws whoever stands on it onto one exact spot, however they stepped on. */
export interface JumpPad {
  x: number;
  y: number;
  z: number;
  r: number;
  tx: number;
  ty: number;
  tz: number;
  /** Launch speed, and seconds until the landing. */
  vy: number;
  time: number;
}

/** Everything the shared movement step has to know about a place. */
export interface World {
  readonly brushes: readonly Brush[];
  /** Half the side of the square play area, in units. */
  readonly half: number;
  /** 1 is Earth. */
  readonly gravity: number;
  readonly pads: readonly JumpPad[];
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface RayHit {
  hit: boolean;
  dist: number;
  nx: number;
  ny: number;
  nz: number;
  px: number;
  py: number;
  pz: number;
  brushIndex: number;
}

export interface ActorHit {
  hit: boolean;
  dist: number;
  group: HitGroup;
  core: boolean;
  actorId: number;
  px: number;
  py: number;
  pz: number;
}

export interface RecoilKick {
  p: number;
  y: number;
}

export interface WeaponDef {
  id: WeaponId;
  name: string;
  slot: WeaponSlot;
  price: number;
  magSize: number;
  reserve: number;
  fireInterval: number;
  reloadTime: number;
  damage: number;
  range: number;
  automatic: boolean;
  maxSpeed: number;
  baseSpread: number;
  moveSpread: number;
  airSpread: number;
  crouchSpread: number;
  recoilRecovery: number;
  punchScale: number;
  pattern: RecoilKick[];
  scoped: boolean;
  suppressed: boolean;
  pierce?: number;
}

export interface WeaponState {
  mag: number;
  reserve: number;
  cooldown: number;
  reload: number;
  sprayIndex: number;
  lastFire: number;
  refilled: boolean;
}

export interface KillEvent {
  killer: string;
  victim: string;
  weapon: string;
  headshot: boolean;
  ttl: number;
  callout?: string;
}

export interface DamagePopup {
  active: boolean;
  x: number;
  y: number;
  z: number;
  amount: number;
  headshot: boolean;
  life: number;
  maxLife: number;
  label?: string;
}

export interface Waypoint {
  x: number;
  y: number;
  z: number;
}
