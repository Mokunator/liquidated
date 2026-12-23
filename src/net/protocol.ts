import type { Outfit } from '../game/cosmetics/catalog.ts';
import type { ArenaId } from '../game/maps/map.ts';
import type { ModeId, RoomConfig } from '../game/modes.ts';
import type { TeamId, WeaponId, WeaponState } from '../game/types.ts';

export const PROTOCOL_VERSION = 3;
export const SEATS = 12;
export const SERVER_HZ = 60;
export const SNAPSHOT_HZ = 30;
export const RECONNECT_MS = 10_000;
export const MAX_REWIND_MS = 200;
export const MAX_POWERS = 8;
export const PHASES = ['warmup', 'countdown', 'live', 'results'] as const;
export type ArenaPhase = typeof PHASES[number];

export const TEAM_COLORS: Record<TeamId, number> = {
  emerald: 0xefb50e,
  crimson: 0xff3b4a,
};

export interface CareerStats {
  liquidations: number;
  deaths: number;
  headshots: number;
  wins: number;
  matches: number;
  xp: number;
  level: number;
}

export interface RankedStats {
  season: string;
  rating: number;
  wins: number;
  losses: number;
}

export interface Challenge {
  id: string;
  text: string;
  goal: number;
  progress: number;
  xp: number;
}

export interface PlayerProfile {
  wallet: string;
  callsign: string;
  outfit: Outfit;
  /** Items beyond the free set. */
  items: string[];
  stats: CareerStats;
  ranked: RankedStats | null;
  challenges: Challenge[];
}

/** What everybody sees of everybody. Quantized on the wire. */
export interface FighterSnap {
  id: number;
  active: boolean;
  connected: boolean;
  /** A new generation for every spawn, including reuse of the same seat. */
  life: number;
  team: TeamId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  vx: number;
  vy: number;
  vz: number;
  height: number;
  ads: number;
  health: number;
  alive: boolean;
  onGround: boolean;
  sliding: boolean;
  speedy: boolean;
  double: boolean;
  weapon: WeaponId;
  respawn: number;
  spawnProtect: number;
  kills: number;
  deaths: number;
  headshots: number;
  /** Kills, or the rung on the Gun Game ladder. */
  score: number;
}

/** The recipient's own state at full precision, so prediction replays from
 * exactly what the server has. Nobody else's ammo ever leaves the server. */
export interface SelfSnap {
  slot: number;
  life: number;
  ack: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  punchP: number;
  punchY: number;
  height: number;
  eye: number;
  ads: number;
  switchTimer: number;
  health: number;
  armor: number;
  slide: number;
  slideCool: number;
  crouchHeld: number;
  speedy: number;
  double: number;
  respawn: number;
  spawnProtect: number;
  alive: boolean;
  onGround: boolean;
  crouching: boolean;
  weapon: WeaponId;
  primary: WeaponId | null;
  secondary: WeaponId | null;
  /** The primary a borrowed crate gun gives back. */
  stash: WeaponId | null;
  guns: WeaponState[];
}

/** Ordered separately from replaceable snapshots; the first impact includes the shot. */
export interface CombatEvent {
  id: number;
  round: number;
  attacker: number;
  victim: number; // -1 for a miss
  life: number;
  victimLife: number;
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
  /** Only on kills: medals earned, kills in quick succession, and since the last death. */
  medals: number;
  multi: number;
  streak: number;
}

export interface LobbyPlayer {
  id: number;
  name: string;
  team: TeamId;
  outfit: Outfit;
  level: number;
  bot: boolean;
}

export interface SnapshotMsg {
  /** Monotonic server time in milliseconds, shared with the pong clock. */
  t: number;
  tick: number;
  round: number;
  arena: ArenaId;
  mode: ModeId;
  phase: ArenaPhase;
  phaseTime: number;
  /** Shots count. True through a live match and while sparring in warm-up. */
  combat: boolean;
  overtime: boolean;
  humans: number;
  occupied: number;
  scoreEmerald: number;
  scoreCrimson: number;
  /** Seconds until each of the map's power-ups returns. 0 is ready to grab. */
  powers: number[];
  fighters: FighterSnap[];
  self: SelfSnap | null;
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
    id: 0, round: 0, attacker: 0, victim: -1, life: 0, victimLife: 0, continuation: false,
    ox: 0, oy: 0, oz: 0, tx: 0, ty: 0, tz: 0, weapon: 'rifle', damage: 0, headshot: false, killed: false,
    medals: 0, multi: 0, streak: 0,
  };
}

export function emptyFighter(_: unknown, id: number): FighterSnap {
  return {
    id, active: false, connected: false, life: 0, team: 'emerald',
    x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0, height: 72, ads: 0, health: 0,
    alive: false, onGround: false, sliding: false, speedy: false, double: false, weapon: 'rifle',
    respawn: 0, spawnProtect: 0, kills: 0, deaths: 0, headshots: 0, score: 0,
  };
}

export function emptySelf(): SelfSnap {
  return {
    slot: 0, life: 0, ack: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, punchP: 0, punchY: 0,
    height: 72, eye: 64, ads: 0, switchTimer: 0, health: 0, armor: 0, slide: 0, slideCool: 0, crouchHeld: 0,
    speedy: 0, double: 0, respawn: 0, spawnProtect: 0, alive: false, onGround: false, crouching: false,
    weapon: 'rifle', primary: null, secondary: null, stash: null,
    guns: Array.from({ length: 3 }, () => ({
      mag: 0, reserve: 0, cooldown: 0, reload: 0, sprayIndex: 0, lastFire: -999, refilled: false,
    })),
  };
}

export function emptySnapshot(): SnapshotMsg {
  return {
    t: 0, tick: 0, round: 0, arena: 'mirage', mode: 'tdm', phase: 'warmup', phaseTime: 0, combat: false, overtime: false,
    humans: 0, occupied: 0, scoreEmerald: 0, scoreCrimson: 0, powers: [],
    fighters: Array.from({ length: SEATS }, emptyFighter), self: null,
  };
}

// JSON is limited to connection control, rosters, chat and results, never simulation state.

/** A row in the lobby browser, and what an invite link previews. */
export interface RoomInfo {
  code: string;
  name: string;
  mode: ModeId;
  map: ArenaId;
  humans: number;
  bots: number;
  seats: number;
  open: boolean;
  /** Seconds left in the current match, or 0 between matches. */
  left: number;
}

export type JoinTarget =
  | { quick: ModeId | 'any' }
  | { code: string }
  | { create: RoomConfig };

export type ChatChannel = 'lobby' | 'match' | 'team';
export interface ChatLine { from: string; text: string; channel: ChatChannel; team?: TeamId }

export interface MatchReward {
  xp: number;
  parts: [label: string, xp: number][];
  before: { level: number; xp: number };
  after: { level: number; xp: number };
  /** Ids of items unlocked by this match. */
  items: string[];
  challenges: Challenge[];
  ranked?: { before: number; after: number; season: string };
}

export type ClientMsg =
  | { type: 'join'; version: number; ticket: string; target: JoinTarget; primary: WeaponId; secondary: WeaponId; resume?: boolean; lastEvent?: number }
  | { type: 'lobby'; version: number; ticket?: string }
  | { type: 'watch'; version: number }
  | { type: 'loadout'; primary: WeaponId; secondary: WeaponId }
  | { type: 'chat'; channel: ChatChannel; text: string }
  | { type: 'leave' };

export type ServerMsg =
  | { type: 'welcome'; version: number; region: string }
  | { type: 'joined'; slot: number; resumed: boolean; room: RoomInfo }
  | { type: 'roster'; players: LobbyPlayer[] }
  | { type: 'lobby'; online: number; rooms: RoomInfo[] }
  | ({ type: 'chat' } & ChatLine)
  | { type: 'reward'; reward: MatchReward }
  | { type: 'notice'; message: string }
  | { type: 'error'; message: string };

export function emptyStats(): CareerStats {
  return { liquidations: 0, deaths: 0, headshots: 0, wins: 0, matches: 0, xp: 0, level: 1 };
}

export function authMessage(wallet: string, nonce: string): string {
  return `LIQUIDATED login\nwallet:${wallet}\nnonce:${nonce}`;
}
