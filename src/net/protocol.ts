import type { ArenaId } from '../game/maps/map.ts';
import type { TeamId, WeaponId, WeaponState } from '../game/types.ts';

export const PROTOCOL_VERSION = 2;
export const SEATS = 8;
export const SERVER_HZ = 60;
export const SNAPSHOT_HZ = 30;
export const ROUND_SECONDS = 5 * 60;
export const RECONNECT_MS = 10_000;
export const MAX_REWIND_MS = 200;
export const PHASES = ['warmup', 'countdown', 'live', 'results'] as const;
export type ArenaPhase = typeof PHASES[number];

export type VisorId = 'emerald' | 'cyan' | 'gold' | 'crimson' | 'violet';
export type ArmorId = 'obsidian' | 'carbon' | 'desert' | 'arctic';
export type HeadgearId = 'helmet' | 'hood' | 'cyber';

export const VISOR_COLORS: Record<VisorId, number> = {
  emerald: 0xd4a017,
  cyan: 0x5ad0ff,
  gold: 0xefb50e,
  crimson: 0xff3b4a,
  violet: 0xb388ff,
};

export const TEAM_COLORS: Record<TeamId, number> = {
  emerald: 0xefb50e,
  crimson: 0xff3b4a,
};

export interface Cosmetics {
  visor: VisorId;
  armor: ArmorId;
  headgear: HeadgearId;
}

export interface CareerStats {
  liquidations: number;
  deaths: number;
  headshots: number;
  wins: number;
  matches: number;
  xp: number;
  level: number;
}

export interface PlayerProfile extends Cosmetics {
  wallet: string;
  callsign: string;
  stats: CareerStats;
}

export interface FighterSnap {
  id: number;
  active: boolean;
  connected: boolean;
  /** A new generation for every spawn, including reuse of the same seat. */
  life: number;
  ack: number;
  team: TeamId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  vx: number;
  vy: number;
  vz: number;
  health: number;
  armor: number;
  alive: boolean;
  onGround: boolean;
  crouching: boolean;
  weapon: WeaponId;
  primary: WeaponId;
  secondary: WeaponId;
  guns: WeaponState[];
  ads: number;
  switchTimer: number;
  punchP: number;
  punchY: number;
  respawn: number;
  spawnProtect: number;
  height: number;
  eye: number;
  kills: number;
  deaths: number;
  headshots: number;
}

/** Ordered separately from replaceable snapshots; the first impact includes the shot. */
export interface CombatEvent {
  id: number;
  round: number;
  attacker: number;
  victim: number; // -1 for a miss
  life: number;
  victimLife: number;
  seq: number;
  continuation: boolean;
  ox: number;
  oy: number;
  oz: number;
  tx: number;
  ty: number;
  tz: number;
  weapon: WeaponId;
  damage: number;
  headshot: boolean;
  killed: boolean;
}

export interface LobbyPlayer {
  id: number;
  name: string;
  team: TeamId;
  cosmetics: Cosmetics;
  primary: WeaponId;
  secondary: WeaponId;
}

export interface RoomStatus {
  arena: ArenaId;
  phase: ArenaPhase;
  phaseTime: number;
  humans: number;
  occupied: number;
}

export interface SnapshotMsg extends RoomStatus {
  /** Monotonic server time in milliseconds, shared with the pong clock. */
  t: number;
  tick: number;
  scoreEmerald: number;
  scoreCrimson: number;
  round: number;
  fighters: FighterSnap[];
}

export interface InputMsg {
  seq: number;
  life: number;
  interpolation: number;
  mx: number;
  mz: number;
  yaw: number;
  pitch: number;
  fire: boolean;
  ads: boolean;
  jump: boolean;
  crouch: boolean;
  reload: boolean;
  walk: boolean;
  slot: 0 | 1 | 2 | 3;
}

export function emptyInput(): InputMsg {
  return {
    seq: 0, life: 0, interpolation: 67, mx: 0, mz: 0, yaw: 0, pitch: 0,
    fire: false, ads: false, jump: false, crouch: false, reload: false, walk: false, slot: 0,
  };
}

export function emptyEvent(): CombatEvent {
  return {
    id: 0, round: 0, attacker: 0, victim: -1, life: 0, victimLife: 0, seq: 0, continuation: false,
    ox: 0, oy: 0, oz: 0, tx: 0, ty: 0, tz: 0, weapon: 'rifle', damage: 0, headshot: false, killed: false,
  };
}

function emptyFighter(_: unknown, id: number): FighterSnap {
  return {
    id, active: false, connected: false, life: 0, ack: 0, team: 'emerald',
    x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0, health: 0, armor: 0,
    alive: false, onGround: false, crouching: false, weapon: 'rifle', primary: 'rifle', secondary: 'pistol',
    guns: Array.from({ length: 3 }, () => ({
      mag: 0, reserve: 0, cooldown: 0, reload: 0, sprayIndex: 0, lastFire: -999, refilled: false,
    })),
    ads: 0, switchTimer: 0, punchP: 0, punchY: 0, respawn: 0, spawnProtect: 0,
    height: 72, eye: 64, kills: 0, deaths: 0, headshots: 0,
  };
}

export function emptySnapshot(): SnapshotMsg {
  return {
    t: 0, tick: 0, phase: 'warmup', phaseTime: 0, arena: 'mirage',
    scoreEmerald: 0, scoreCrimson: 0, round: 0, humans: 0, occupied: 0,
    fighters: Array.from({ length: SEATS }, emptyFighter),
  };
}

// JSON is limited to connection control and roster changes, never simulation state.
export type ServerMsg =
  | ({ type: 'welcome'; version: number; region: string } & RoomStatus)
  | { type: 'joined'; slot: number; resumed: boolean }
  | { type: 'waiting'; position: number }
  | { type: 'roster'; players: LobbyPlayer[] }
  | { type: 'error'; message: string };

export const DEFAULT_COSMETICS: Cosmetics = {
  visor: 'gold',
  armor: 'obsidian',
  headgear: 'helmet',
};

export function emptyStats(): CareerStats {
  return { liquidations: 0, deaths: 0, headshots: 0, wins: 0, matches: 0, xp: 0, level: 1 };
}

export function authMessage(wallet: string, nonce: string): string {
  return `LIQUIDATED login\nwallet:${wallet}\nnonce:${nonce}`;
}
