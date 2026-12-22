import type { RoundPhase, TeamId, WeaponId } from '../game/types.ts';

export type VisorId = 'emerald' | 'cyan' | 'gold' | 'crimson' | 'violet';
export type ArmorId = 'obsidian' | 'carbon' | 'desert' | 'arctic';
export type HeadgearId = 'helmet' | 'hood' | 'cyber';

export const VISOR_COLORS: Record<VisorId, number> = {
  emerald: 0x00e676,
  cyan: 0x5ad0ff,
  gold: 0xe0b15a,
  crimson: 0xff3b4a,
  violet: 0xb388ff,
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
  kind: 'bot' | 'human';
  name: string;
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
  mag: number;
  reserve: number;
  reload: number;
  height: number;
  eye: number;
  kills: number;
  deaths: number;
  headshots: number;
  cash: number;
  primary: WeaponId | null;
  secondary: WeaponId;
  cosmetics: Cosmetics;
}

export interface ShotEvent {
  kind: 'shot';
  id: number;
  ox: number;
  oy: number;
  oz: number;
  tx: number;
  ty: number;
  tz: number;
  weapon: WeaponId;
}

export interface HitEvent {
  kind: 'hit';
  attacker: number;
  victim: number;
  damage: number;
  headshot: boolean;
  killed: boolean;
}

export interface KillFeedEvent {
  kind: 'kill';
  killer: string;
  victim: string;
  weapon: string;
  headshot: boolean;
}

export type GameEvent = ShotEvent | HitEvent | KillFeedEvent;

export interface LobbyPlayer {
  slot: number;
  name: string;
  team: TeamId;
  cosmetics: Cosmetics;
  primary: WeaponId;
}

export interface SnapshotMsg {
  type: 'snapshot';
  t: number;
  phase: RoundPhase;
  phaseTime: number;
  scoreEmerald: number;
  scoreCrimson: number;
  round: number;
  banner: string;
  online: number;
  humans: number;
  queue: number;
  fighters: FighterSnap[];
  lobby: LobbyPlayer[];
  events: GameEvent[];
}

export interface ChatMsg {
  type: 'chat';
  name: string;
  team: TeamId;
  text: string;
  t: number;
}

export interface InputMsg {
  type: 'input';
  seq: number;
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
  mobile?: boolean;
  rttMs?: number;
}

export interface WelcomeMsg {
  type: 'welcome';
  online: number;
}

export interface JoinedMsg {
  type: 'joined';
  slot: number;
  queued: boolean;
}

export interface ErrorMsg {
  type: 'error';
  message: string;
}

export type ServerMsg = SnapshotMsg | WelcomeMsg | JoinedMsg | ChatMsg | ErrorMsg | { type: 'status'; online: number; humans: number; queue: number; scoreEmerald: number; scoreCrimson: number; phaseTime: number };

export const DEFAULT_COSMETICS: Cosmetics = {
  visor: 'emerald',
  armor: 'obsidian',
  headgear: 'helmet',
};

export function emptyStats(): CareerStats {
  return { liquidations: 0, deaths: 0, headshots: 0, wins: 0, matches: 0, xp: 0, level: 1 };
}

export function authMessage(wallet: string, nonce: string): string {
  return `LIQUIDATED login\nwallet:${wallet}\nnonce:${nonce}`;
}
