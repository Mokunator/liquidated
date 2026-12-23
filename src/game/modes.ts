import type { ArenaId } from './maps/map.ts';
import type { WeaponId } from './types.ts';

export const MODE_IDS = ['tdm', 'ffa', 'gungame', 'duel', 'ranked'] as const;
export type ModeId = typeof MODE_IDS[number];

export interface ModeRules {
  name: string;
  short: string;
  blurb: string;
  teams: boolean;
  /** The most fighters a room of this kind can hold. */
  seats: number;
  seconds: number;
  /** First to this score ends the match. 0 plays to the clock. */
  goal: number;
  maps: readonly ArenaId[];
}

export const MODES: Record<ModeId, ModeRules> = {
  tdm: {
    name: 'Team Deathmatch', short: 'TDM', blurb: 'Two teams. Most kills when the clock runs out.',
    teams: true, seats: 12, seconds: 300, goal: 0, maps: ['mirage', 'apex', 'harbour', 'moon'],
  },
  ffa: {
    name: 'Free-for-All', short: 'FFA', blurb: 'Everyone for themselves. First to 30 kills.',
    teams: false, seats: 12, seconds: 300, goal: 30, maps: ['apex', 'mirage', 'moon', 'harbour'],
  },
  gungame: {
    name: 'Gun Game', short: 'Gun Game', blurb: 'Every kill swaps your gun. A blade kill costs the victim a level.',
    teams: false, seats: 12, seconds: 480, goal: 10, maps: ['mirage', 'moon', 'apex'],
  },
  duel: {
    name: '1v1 Duel', short: '1v1', blurb: 'One opponent. First to 10.',
    teams: false, seats: 2, seconds: 300, goal: 10, maps: ['vault', 'apex', 'mirage'],
  },
  ranked: {
    name: 'Ranked 1v1', short: 'Ranked', blurb: 'First to 10, for rating.',
    teams: false, seats: 2, seconds: 300, goal: 10, maps: ['vault'],
  },
};

/** What Quick Play picks from. Few queues, so a small crowd still meets. */
export const PARTY_MODES = ['tdm', 'ffa', 'gungame'] as const satisfies readonly ModeId[];

export const GUN_LADDER: readonly WeaponId[] = [
  'smg', 'mpx', 'rifle', 'm4', 'vulcan', 'rail', 'g18', 'deagle', 'pistol', 'knife',
];

/** The Hyper-Rail kills in one hit, so it has to be won on the map. */
export const FREE_PRIMARIES: readonly WeaponId[] = ['smg', 'mpx', 'rifle', 'm4', 'vulcan'];
export const RAIL_ROUNDS = 3;

export const MIN_MINUTES = 2, MAX_MINUTES = 10;

export interface RoomConfig {
  mode: ModeId;
  map: ArenaId | 'rotate';
  seats: number;
  minutes: number;
  bots: boolean;
  open: boolean;
}

/** Medals are worked out by the server, so nobody can award themselves one. */
export const MEDALS = [
  ['first', 'First Blood'],
  ['head', 'Headshot'],
  ['blade', 'Blade Kill'],
  ['long', 'Long Shot'],
  ['air', 'Airborne'],
  ['slide', 'Slide Kill'],
  ['revenge', 'Revenge'],
  ['shutdown', 'Shutdown'],
  ['collateral', 'Collateral'],
  ['clutch', 'Clutch'],
] as const;
export type MedalId = typeof MEDALS[number][0];
export const medalBit = (id: MedalId): number => 1 << MEDALS.findIndex(m => m[0] === id);

export const MULTI_KILLS = ['', '', 'Double Kill', 'Triple Kill', 'Quad Kill', 'Penta Kill', 'Wipeout'];
/** Announced to the whole room at these streaks. */
export const STREAKS: readonly [kills: number, name: string][] = [
  [5, 'on a rampage'], [8, 'unstoppable'], [12, 'untouchable'], [16, 'liquidating everyone'],
];
