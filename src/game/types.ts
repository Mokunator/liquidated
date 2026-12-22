export type WeaponId =
  | 'smg'
  | 'rifle'
  | 'm4'
  | 'pistol'
  | 'deagle'
  | 'rail'
  | 'g18'
  | 'mpx'
  | 'vulcan'
  | 'needle'
  | 'scatter'
  | 'burst'
  | 'arc'
  | 'swan'
  | 'knife';
export type WeaponSlot = 1 | 2 | 3;
export type HitGroup = 'head' | 'chest' | 'limb';
export type BrushKind = 'floor' | 'wall' | 'crate' | 'metal' | 'siteA' | 'siteB' | 'trim' | 'ramp';
export type RoundPhase = 'lobby' | 'countdown' | 'buy' | 'live' | 'round_end' | 'match' | 'extract' | 'liquidated' | 'banked';
export type TeamId = 'emerald' | 'crimson';
export type SpecCam = 'pov' | 'chase';
export type GameMode = 'lobby' | 'play';
export type EnemyKind = 'scalper' | 'bruiser' | 'sniper' | 'maker';

export const WEAPON_IDS: WeaponId[] = [
  'smg',
  'rifle',
  'm4',
  'pistol',
  'deagle',
  'rail',
  'g18',
  'mpx',
  'vulcan',
  'needle',
  'scatter',
  'burst',
  'arc',
  'swan',
  'knife',
];
export const PRIMARY_IDS: WeaponId[] = ['smg', 'mpx', 'rifle', 'm4', 'vulcan', 'rail', 'needle', 'scatter', 'burst', 'arc', 'swan'];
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
  pellets?: number;
  burst?: number;
  pierce?: number;
  chain?: number;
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
